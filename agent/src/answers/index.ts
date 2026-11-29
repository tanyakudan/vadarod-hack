//выбор и сборка ответов Веры по шаблонам agent/src/answers/templates.json,
//проверка через verify.ts и подстановка значений из банка для отображения
import {
  money,
  type Counterparty,
  type Invoice,
  type Money,
  type PaymentDocument,
  type RuleCheck,
  type TaxItem,
} from '@vera/domain';
import uiJson from '../../../web/src/copy/ui.json' with { type: 'json' };
import templatesJson from './templates.json' with { type: 'json' };
import {
  placeholders,
  render,
  toPlainText,
  type ListItem,
  type Segment,
  type Value,
  type Values,
} from './render.ts';
import { verify, type VerifyProblem } from './verify.ts';

export * from './render.ts';
export * from './verify.ts';

export type AnswerCardKind =
  'answer' | 'understood' | 'clarify' | 'warning' | 'result' | 'refusal' | 'error' | 'step';

export type AnswerCard = {
  template: string;
  kind: AnswerCardKind;
  values: Record<string, unknown>;
  displayValues: Values;
  segments: Segment[];
  text: string;
  actions: string[];
};

export type BuiltCheckLine = {
  rule: RuleCheck['rule'];
  result: RuleCheck['result'];
  reason: string | null;
  ruleRef: string;
  text: string;
  sourceLine: string;
  on?: string[];
};

export type AnswerCatalog = {
  counterparties: Map<string, Counterparty>;
  invoices: Map<string, Invoice>;
  taxes: Map<string, TaxItem>;
  documents: Map<string, PaymentDocument>;
};

const CATEGORY_LABELS = uiJson.labels.statement.categories as Record<string, string>;

function getTemplateNode(path: string): {
  kind?: AnswerCardKind;
  text?: string;
  actions?: string[];
} | null {
  let node: unknown = templatesJson;
  for (const key of path.split('.')) {
    if (!node || typeof node !== 'object') return null;
    node = (node as Record<string, unknown>)[key];
  }
  if (typeof node === 'string') return { text: node };
  if (node && typeof node === 'object') {
    return node as { kind?: AnswerCardKind; text?: string; actions?: string[] };
  }
  return null;
}

function resolveTemplateString(path: string): string {
  const node = getTemplateNode(path);
  return node?.text ?? path;
}

function toInvoiceDisplayNumber(idOrNum: string, catalog?: AnswerCatalog): string {
  const inv = catalog?.invoices.get(idOrNum);
  if (inv?.number) return inv.number;
  return idOrNum.startsWith('inv_') ? idOrNum.slice(4) : idOrNum;
}

function toCounterpartyDisplayName(idOrName: string, catalog?: AnswerCatalog): string {
  const cp = catalog?.counterparties.get(idOrName);
  if (cp) return cp.name;
  return idOrName;
}

//переводит канонические значения из eval/cases (cp_21, inv_17, goods, rejectReasons.*)
//в значения для render.ts (ООО «Вектор», 17, Товары, текст причины отказа)
export function toDisplayValues(
  rawValues: Record<string, unknown>,
  catalog?: AnswerCatalog,
): Values {
  const out: Values = {};
  for (const [key, raw] of Object.entries(rawValues)) {
    if (raw === undefined || raw === null) continue;
    const def = placeholders[key];
    if (!def) continue;

    if (def.type === 'name' && typeof raw === 'string') {
      out[key] = toCounterpartyDisplayName(raw, catalog);
      continue;
    }

    if (def.type === 'invoiceRef' && typeof raw === 'string') {
      out[key] = toInvoiceDisplayNumber(raw, catalog);
      continue;
    }

    if (def.type === 'invoiceList' && Array.isArray(raw)) {
      out[key] = raw.map((item) => toInvoiceDisplayNumber(String(item), catalog));
      continue;
    }

    if (def.type === 'docRef' && typeof raw === 'string') {
      const doc = catalog?.documents.get(raw);
      out[key] = doc ? doc.number : raw.replace(/^d_/, '');
      continue;
    }

    if (def.type === 'list' && Array.isArray(raw)) {
      const listItems: ListItem[] = raw.map((item) => {
        const obj = item as { category?: string; label?: string; amount: Money };
        const code = obj.category ?? obj.label ?? '';
        const label = CATEGORY_LABELS[code] ?? code;
        return { label, amount: obj.amount };
      });
      out[key] = listItems;
      continue;
    }

    if (key === 'changeCategory' && typeof raw === 'string') {
      out[key] = CATEGORY_LABELS[raw] ?? raw;
      continue;
    }

    if ((key === 'rejectReason' || key === 'rejectFix') && typeof raw === 'string') {
      out[key] = raw.startsWith('rejectReasons.') ? resolveTemplateString(raw) : raw;
      continue;
    }

    out[key] = raw as Value;
  }
  return out;
}

export type BuildCardResult =
  { ok: true; card: AnswerCard } | { ok: false; problems: VerifyProblem[]; fallback: AnswerCard };

export function buildFallbackVerifyFailedCard(): AnswerCard {
  const path = 'errors.answer_verify_failed';
  const node = getTemplateNode(path);
  const rendered = render(path, {});
  const segments = rendered.ok ? rendered.segments : [];
  return {
    template: path,
    kind: node?.kind ?? 'error',
    values: {},
    displayValues: {},
    segments,
    text: toPlainText(segments),
    actions: node?.actions ?? ['openStatement'],
  };
}

export function buildAnswerCard(
  template: string,
  values: Record<string, unknown>,
  options?: {
    catalog?: AnswerCatalog;
    extraDisplayValues?: Record<string, unknown>;
  },
): BuildCardResult {
  const node = getTemplateNode(template);
  const combinedRaw = {
    ...(options?.extraDisplayValues ?? {}),
    ...values,
  };
  const displayValues = toDisplayValues(combinedRaw, options?.catalog);
  const rendered = render(template, displayValues);
  if (!rendered.ok) {
    return {
      ok: false,
      problems: [{ code: 'unresolved_placeholder', text: rendered.name }],
      fallback: buildFallbackVerifyFailedCard(),
    };
  }
  const verified = verify(rendered.segments);
  if (!verified.ok) {
    return {
      ok: false,
      problems: verified.problems,
      fallback: buildFallbackVerifyFailedCard(),
    };
  }
  return {
    ok: true,
    card: {
      template,
      kind: node?.kind ?? 'answer',
      values,
      displayValues,
      segments: rendered.segments,
      text: toPlainText(rendered.segments),
      actions: node?.actions ?? [],
    },
  };
}

export function formatRuleCheckLine(
  check: RuleCheck,
  context?: {
    bic?: string;
    unp?: string;
    balance?: Money;
    amount?: Money;
    prevDate?: string;
    taxName?: string;
    postponeDate?: string;
    on?: string[];
  },
): BuiltCheckLine {
  const key =
    check.rule === 'check_bank_day' && check.reason === 'after_due_date'
      ? 'checks.check_bank_day.warn_after_due'
      : `checks.${check.rule}.${check.result}`;

  const rawParams: Values = {
    maxLines: typeof check.params.maxLines === 'number' ? check.params.maxLines : 3,
    maxLineLength: typeof check.params.maxLineLength === 'number' ? check.params.maxLineLength : 35,
    duplicateDays: typeof check.params.duplicateDays === 'number' ? check.params.duplicateDays : 30,
    draftDays: typeof check.params.draftDays === 'number' ? check.params.draftDays : 10,
    bic: context?.bic ?? 'DEMOBY2X',
    unp: context?.unp ?? '000000000',
    balance: context?.balance ?? money(0),
    amount: context?.amount ?? money(0),
    shortage:
      typeof check.params.shortage === 'object' && !Array.isArray(check.params.shortage)
        ? check.params.shortage
        : money(0),
    prevDate: context?.prevDate ?? '2026-11-20',
    taxDueDate:
      typeof check.params.taxDueDate === 'string' ? check.params.taxDueDate : '2026-11-23',
    taxName: context?.taxName ?? 'налоги',
    postponeDate: context?.postponeDate ?? '2026-11-28',
    nextBankDay:
      typeof check.params.nextBankDay === 'string' ? check.params.nextBankDay : '2026-11-24',
  };

  const rendered = render(key, rawParams);
  const text = rendered.ok ? toPlainText(rendered.segments) : key;
  const sourceRendered = render('checks.sourceLine', { ruleRef: check.ruleRef });
  const sourceLine = sourceRendered.ok ? toPlainText(sourceRendered.segments) : check.ruleRef;

  return {
    rule: check.rule,
    result: check.result,
    reason: check.reason,
    ruleRef: check.ruleRef,
    text,
    sourceLine,
    ...(context?.on ? { on: context.on } : {}),
  };
}
