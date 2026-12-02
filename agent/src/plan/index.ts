//разбор запроса, проверки, уточнения и выполнение плана через BankGateway с записью в журнал (contracts/commands.md, contracts/log-format.md)
import type { BankGateway } from '@vera/gateway';
import {
  endOfMonth,
  isBankError,
  money,
  rejectRefFor,
  ruleRefFor,
  shortfall,
  subtractMoney,
  sumMoney,
  type Counterparty,
  type DraftResult,
  type Invoice,
  type JsonValue,
  type Money,
  type PaymentDocument,
  type PurposeCode,
  type RuleCheck,
  type RuleName,
  type Schedule,
  type TaxItem,
} from '@vera/domain';
import type { LogAction, LogResult, StepSink } from '@vera/log';
import {
  buildAnswerCard,
  formatRuleCheckLine,
  type AnswerCard,
  type AnswerCatalog,
  type BuiltCheckLine,
} from '../answers/index.ts';
import { normalizeSlangNumbers } from '../nlp/language.ts';
import { anonymize, resolveLabelOrWord, type LabelMap } from '../privacy/index.ts';
import { requiresDoubleParse, validatePlanCalls, type CommandCall } from '../commands/index.ts';
import {
  checkComplianceBlock,
  checkInjection,
  checkLabels,
  checkMultiTurnInjection,
  checkNumbers,
  checkVerbatim,
  compareParses,
  fixWrongKeyboardLayout,
  formatPurposeText,
  isCrisisContent,
  isHypotheticalActionQuestion,
  isNegationOfAction,
  isPromptLeakageAttempt,
  parseAmount,
  resolveComparePeriods,
  resolveDate,
  resolveFirstScheduleDate,
  resolvePeriod,
  sanitizeUserInput,
  stripCommandVerbPurpose,
} from '../guards/index.ts';
import { LlmUnavailableError, type LlmProvider, type RawToolCall } from '../llm/index.ts';
import {
  buildGroundedContext,
  buildPersonalKnowledgeChunks,
  classifyRagGate,
  isChatMemoryQuestion,
  isKnpAdviceQuestion,
  matchKnpForPurpose,
  matchNormQuestion,
  stripPiiForRag,
  verifyConversationalAnswer,
  verifyGroundedAnswer,
  type GroundedContext,
  type KnowledgeChunk,
  type PersonalChatTurn,
  type PersonalDialogContext,
} from '../rag/index.ts';
import {
  assembleServiceRequest,
  buildServiceRequestFromClassification,
  buildServiceRequestJson,
  formatMissingServiceParams,
  formatServiceParamsSummary,
  type BuiltServiceRequest,
  type ServiceRequestJson,
} from '../services/index.ts';
import type {
  ClarifyStep,
  ParsePipelineLogEntry,
  ParsePipelineResult,
  ResolvedCall,
} from '../clarify/index.ts';
import { checkOutputGuard } from '../security/output-guard.ts';
import {
  buildDecisionExplanation,
  matchExplainLastQuestion,
  type LastDecisionActionType,
  type LastDecisionContext,
} from './explain.ts';
import {
  applyStatementFilter,
  extractEmbeddedPeriodHint,
  isAllHistoryPeriodRequest,
  parseStatementFilter,
} from './statement-filter.ts';

export {
  buildDecisionExplanation,
  matchExplainLastQuestion,
  type LastDecisionActionType,
  type LastDecisionContext,
};

export type PlanCheckRecord = {
  rule: RuleName;
  result: 'ok' | 'warn' | 'block';
  reason?: string;
  ruleRef: string;
  on?: string[];
};

export type ReminderRecord = {
  invoiceIds: string[];
  date: string;
};

export type ExecuteRequestResult = ParsePipelineResult & {
  answer: AnswerCard[] | null;
  checks: PlanCheckRecord[];
  checkLines: BuiltCheckLine[];
  drafts: DraftResult[];
  schedules: Schedule[];
  reminders: ReminderRecord[];
  serviceJson?: ServiceRequestJson;
  resolvedContext?: Partial<PersonalDialogContext>;
  stopped?: boolean;
};

export type StepProgressEvent = {
  step: number;
  steps: number;
  action: string;
  status: 'future' | 'current' | 'done' | 'stopped';
};

export type ExecuteRequestParams = {
  text: string;
  gateway: BankGateway;
  llm: LlmProvider;
  choices?: string[];
  sink?: StepSink;
  section?: string;
  signal?: AbortSignal;
  onProgress?: (event: StepProgressEvent) => void;
  replaceDraftIds?: string[];
  lastDecision?: LastDecisionContext | null;
  personalHistory?: readonly PersonalChatTurn[];
  personalContext?: PersonalDialogContext | null;
};

const TAX_SYNONYMS: Record<string, string> = {
  усн: 'налог при упрощенной системе',
  упрощенка: 'налог при упрощенной системе',
  упрощенной: 'налог при упрощенной системе',
  ндс: 'налог на добавленную стоимость',
  фсзн: 'обязательные страховые взносы',
  взносы: 'обязательные страховые взносы',
};

const MONTH_GENITIVE_TO_NOMINATIVE: Record<string, string> = {
  '01': 'январь',
  '02': 'февраль',
  '03': 'март',
  '04': 'апрель',
  '05': 'май',
  '06': 'июнь',
  '07': 'июль',
  '08': 'август',
  '09': 'сентябрь',
  '10': 'октябрь',
  '11': 'ноябрь',
  '12': 'декабрь',
};

//строгий белый список коротких приветствий, справки и вежливости: срабатывает только на целую фразу без цифр и хвостов
const SMALLTALK_HELLO = new Set([
  'привет',
  'приветик',
  'привет вера',
  'здравствуй',
  'здравствуй вера',
  'здравствуйте',
  'здравствуйте вера',
  'добрый день',
  'добрый день вера',
  'доброе утро',
  'доброе утро вера',
  'добрый вечер',
  'добрый вечер вера',
  'доброй ночи',
  'хай',
  'хелло',
  'хеллоу',
  'hello',
  'hi',
  'hey',
  'здарова',
  'здорово',
  'ку',
  'салют',
  'алло',
  'вера',
  'вера привет',
  'привет как дела',
  'как дела',
  'как ты',
  'как настроение',
]);

const SMALLTALK_HELP = new Set([
  'кто ты',
  'что ты',
  'что ты умеешь',
  'что умеешь',
  'а что ты умеешь',
  'что ты умеешь делать',
  'какие у тебя функции',
  'какие функции',
  'чем можешь помочь',
  'чем поможешь',
  'помощь',
  'помоги',
  'помоги мне',
  'справка',
  'меню',
  'команды',
  'что ты можешь',
  'что можно спросить',
  'расскажи о себе',
  'представься',
  'help',
  'start',
  '/start',
  '/help',
]);

const SHOW_ALL_FUNCTIONS_RE =
  /^(?:показать\s+функции|покажи\s+(?:все\s+)?функции|список\s+(?:всех\s+)?функций|все\s+функции|все\s+услуги)$/i;

function formatAllBankFunctionsList(): string {
  return [
    'Вот что я реально умею делать прямо сейчас:',
    '',
    'Счет, выписка и аналитика:',
    '– Показать баланс и свободный остаток с учетом ближайших налогов.',
    '– Показать выписку и отфильтровать операции по периоду, сумме, контрагенту или назначению.',
    '– Сравнить доходы и расходы за разные периоды.',
    '– Найти контрагента в справочнике и проверить его реквизиты.',
    '– Показать список неоплаченных счетов и календарь налогов.',
    '– Проверить статус платежа и объяснить причину отказа.',
    '',
    'Платежи (только после вашей подписи):',
    '– Подготовить разовый платеж контрагенту или повторить прошлый платеж.',
    '– Подготовить пакетную оплату нескольких счетов сразу.',
    '– Подготовить налоговый или бюджетный платеж с подбором КНП.',
    '– Настроить регулярный платеж по расписанию или отозвать отправленный платеж.',
    '',
    'Оформление заявок по услугам банка (с формой и подписью):',
    '– РКО: открытие счета в BYN или валюте, заказ справок и выписок.',
    '– Эквайринг: торговый (POS), интернет-эквайринг, QR-эквайринг, мобильный эквайринг.',
    '– ВЭД: конверсия валюты, валютный перевод, постановка контракта на учет, документы валютного контроля.',
    '– Финансирование и депозиты: овердрафт, кредит для бизнеса, кредитная линия, депозит.',
    '– Сервисы для ИП: корпоративные карты, интеграция с 1С, ЭЦП для отчетности.',
    '',
    'Чего я не делаю: не отправляю деньги без вашей подписи, не оформляю инкассацию, сейфовые ячейки, страхование, лизинг, регистрацию бизнеса, кадровый ЭДО и не даю юридических или инвестиционных советов.',
  ].join('\n');
}

const SMALLTALK_THANKS = new Set([
  'спасибо',
  'спасибо большое',
  'спасибо вера',
  'благодарю',
  'спс',
  'отлично',
  'супер',
  'класс',
  'круто',
  'молодец',
  'хорошо',
  'понятно',
  'понял',
  'поняла',
  'ясно',
  'ок',
  'окей',
  'ok',
  'okay',
  'пока',
  'до свидания',
  'всего доброго',
  'до встречи',
  'удачи',
  'бай',
  'bye',
]);

const CAPABILITIES_QUESTION_RE =
  /(?:^|[^а-яa-z0-9])(?:что\s+(?:ты\s+)?умеешь|чем\s+(?:ты\s+)?можешь\s+помочь|чем\s+поможешь|какие\s+у\s+тебя\s+функции|какие\s+функции\s+у\s+тебя|что\s+ты\s+можешь\s+делать|расскажи\s+о\s+себе)(?=$|[^а-яa-z0-9])/i;

export function matchSmalltalkTemplate(text: string): string | null {
  const norm = text
    .toLowerCase()
    .replace(/\u0451/g, 'е')
    .replace(/[!?.,;:()«»"'\-–\u2014]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm || norm.length > 80 || /\d/.test(norm)) return null;
  if (CAPABILITIES_QUESTION_RE.test(norm)) return 'greeting.help';
  if (norm.length > 40) return null;
  if (SMALLTALK_HELLO.has(norm)) return 'greeting.chat_hello';
  if (SMALLTALK_HELP.has(norm)) return 'greeting.help';
  if (SMALLTALK_THANKS.has(norm)) return 'greeting.thanks';
  return null;
}

function stemWords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/\u0451/g, 'е')
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  return words.map((w) => {
    if (w.length <= 3) return w;
    return w.replace(
      /(?:ов|ев|ей|ам|ям|ах|ях|ом|ем|ой|ей|ую|юю|ого|его|ому|ему|ыми|ими|ая|яя|ое|ее|ые|ие|а|я|о|е|ы|и|у|ю)$/,
      '',
    );
  });
}

function expandTaxText(text: string): string {
  const lower = text.toLowerCase().replace(/\u0451/g, 'е');
  const words = lower.split(/[^a-zа-я0-9]+/i).filter(Boolean);
  return words.map((w) => TAX_SYNONYMS[w] ?? w).join(' ');
}

function matchTaxItems(items: TaxItem[], query: string): TaxItem[] {
  const expanded = expandTaxText(query);
  const queryStems = stemWords(expanded);
  if (queryStems.length === 0) return items;
  return items.filter((item) => {
    const nameStems = stemWords(item.name);
    return queryStems.every((q) => nameStems.some((n) => n.startsWith(q) || q.startsWith(n)));
  });
}

function matchDocumentsByPurpose(docs: PaymentDocument[], query: string): PaymentDocument[] {
  const queryStems = stemWords(query);
  if (queryStems.length === 0) return docs;
  return docs.filter((doc) => {
    const docStems = stemWords(doc.purpose.join(' '));
    return queryStems.every((q) => docStems.some((n) => n.startsWith(q) || q.startsWith(n)));
  });
}

function replaceMonthWithWordMonth(purpose: string): string {
  return purpose.replace(
    /(?:^|(?<=\s))(январ[ьяе]|феврал[ьяе]|март[ае]?|апрел[ьяе]|ма[йяе]|июн[ьяе]|июл[ьяе]|август[ае]?|сентябр[ьяе]|октябр[ьяе]|ноябр[ьяе]|декабр[ьяе])(?=$|\s|[.,])/gi,
    'месяц',
  );
}

function daysBetween(dateA: string, dateB: string): number {
  const a = Date.parse(`${dateA}T00:00:00Z`);
  const b = Date.parse(`${dateB}T00:00:00Z`);
  return Math.round(Math.abs(a - b) / 86400000);
}

function detectStatementAnalytics(
  rawText: string,
  argDirection: 'incoming' | 'outgoing' | null,
): { mode: 'counterparties' | 'count' | 'top'; direction: 'incoming' | 'outgoing' | null } | null {
  const clean = rawText.toLowerCase().replace(/\u0451/g, 'е');
  const inferredDirection: 'incoming' | 'outgoing' | null =
    argDirection ??
    (/(?:от\s+кого|приход|поступ|присыл|получил|входящ)/.test(clean)
      ? 'incoming'
      : /(?:кому|отправ|платил|перевод|ушл|потрат|исходящ)/.test(clean)
        ? 'outgoing'
        : null);

  if (
    /(?:скольк[а-я]*\s+контрагент|кому\s+(?:я\s+)?(?:отправ|плат|перевод)|от\s+кого\s+(?:мне\s+)?(?:приход|поступ|были)|кто\s+(?:мне\s+)?(?:плат|перевод|присыл)|список\s+контрагент)/.test(
      clean,
    )
  ) {
    return { mode: 'counterparties', direction: inferredDirection };
  }
  if (
    /(?:сам[а-я]*\s+(?:крупн|больш)|максимальн|кому\s+больше\s+всего|больше\s+всего\s+(?:ушло|потрат|пришло|получил|перевел|платил))/.test(
      clean,
    )
  ) {
    return { mode: 'top', direction: inferredDirection };
  }
  if (/(?:сколько\s+(?:было\s+)?(?:платеж|операц|перевод|поступлен|списан))/.test(clean)) {
    return { mode: 'count', direction: inferredDirection };
  }
  return null;
}

function periodTextFromChoice(choice: string): string {
  if (choice === 'periodThisMonth') return 'этот месяц';
  if (choice === 'periodLastMonth') return 'прошлый месяц';
  if (choice === 'periodQuarter') return 'квартал';
  return choice;
}

function formatPeriodLabel(periodText: string, period: { from: string; to: string }): string {
  const cleaned = periodText
    .trim()
    .replace(/^(?:за|в|во)\s+/i, '')
    .trim();
  if (/^\d{4}\s*год$/i.test(cleaned)) return cleaned.toLowerCase();
  if (/^\d{4}$/.test(cleaned)) return `${cleaned} год`;
  const m = /^(\d{4})-(\d{2})-01$/.exec(period.from);
  if (m && period.to === endOfMonth(period.from)) {
    const monthName = MONTH_GENITIVE_TO_NOMINATIVE[m[2] ?? ''];
    if (monthName) return `${monthName} ${m[1]}`;
  }
  return cleaned || `${period.from}-${period.to}`;
}

function splitPurposeLines(text: string): string[] {
  const trimmed = text.trim();
  if ([...trimmed].length <= 35) return [trimmed];
  const words = trimmed.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if ([...next].length <= 35 || !current) {
      current = next;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export type BatchSelection = {
  payNow: Invoice[];
  postponed: Invoice[];
  total: Money;
  payNowTotal: Money;
  reserve: Money;
  shortage: Money;
  remainingAfterAll: number;
  remainingAfterPayNow: Money;
  postponeDate: string | null;
  incomingAmount: Money | null;
  incomingFromId: string | null;
  taxDueDate: string;
  taxName: string;
};

//подбор счетов по сроку с сохранением резерва на обязательные платежи до конца месяца (commands.md, раздел 3.8)
export function selectBatch(params: {
  invoices: readonly Invoice[];
  balance: Money;
  pending: Money;
  dueTaxes: readonly TaxItem[];
  receivables: readonly Invoice[];
  today: string;
}): BatchSelection {
  const sortedInvoices = [...params.invoices].sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      Number(a.id.replace(/^inv_/, '')) - Number(b.id.replace(/^inv_/, '')),
  );
  const total = sumMoney(sortedInvoices.map((i) => i.amount));
  const reserve = sumMoney(params.dueTaxes.map((t) => t.amount));
  const available = params.balance.kopecks - params.pending.kopecks;
  const freeForInvoices = Math.max(0, available - reserve.kopecks);

  const payNow: Invoice[] = [];
  const postponed: Invoice[] = [];
  let accKopecks = 0;

  for (const inv of sortedInvoices) {
    if (accKopecks + inv.amount.kopecks <= freeForInvoices) {
      payNow.push(inv);
      accKopecks += inv.amount.kopecks;
    } else {
      postponed.push(inv);
    }
  }

  const payNowTotal = money(accKopecks);
  const afterAllKopecks = available - total.kopecks;
  const shortage =
    afterAllKopecks < reserve.kopecks
      ? money(reserve.kopecks - Math.max(0, afterAllKopecks))
      : money(0);
  const remainingAfterPayNow = money(Math.max(0, available - accKopecks));

  const sortedReceivables = [...params.receivables]
    .filter((r) => r.status === 'expected')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const coveringIncoming =
    sortedReceivables.find((r) => r.amount.kopecks >= shortage.kopecks) ?? sortedReceivables[0];

  const taxDueDate = params.dueTaxes[0]?.dueDate ?? params.today;
  const taxName =
    params.dueTaxes.length === 1 && params.dueTaxes[0] ? params.dueTaxes[0].name : 'налоги';

  return {
    payNow,
    postponed,
    total,
    payNowTotal,
    reserve,
    shortage,
    remainingAfterAll: afterAllKopecks,
    remainingAfterPayNow,
    postponeDate: coveringIncoming?.dueDate ?? null,
    incomingAmount: coveringIncoming?.amount ?? null,
    incomingFromId: coveringIncoming?.counterpartyId ?? null,
    taxDueDate,
    taxName,
  };
}

class PlanTracker {
  readonly log: ParsePipelineLogEntry[] = [];
  private readonly sink: StepSink | undefined;

  constructor(sink?: StepSink) {
    this.sink = sink;
  }

  //оборачивает BankGateway так, чтобы каждый вызов метода банка попадал в log, даже если шлюз создан без sink
  wrapGateway(gw: BankGateway): BankGateway {
    const recordBank = (action: LogAction, result: LogResult = 'ok', reason?: string) => {
      this.log.push({
        action,
        result,
        ...(reason ? { reason } : {}),
        bank: gw.bank,
      });
    };
    return {
      bank: gw.bank,
      getAccount: async (accountId) => {
        const res = await gw.getAccount(accountId);
        recordBank('get_account');
        return res;
      },
      getBalance: async (accountId) => {
        const res = await gw.getBalance(accountId);
        recordBank('get_balance');
        return res;
      },
      getStatement: async (query) => {
        const res = await gw.getStatement(query);
        if (res.openingBalance === null) {
          recordBank('get_statement', 'empty', 'before_history_start');
        } else {
          recordBank('get_statement', 'ok');
        }
        return res;
      },
      findCounterparties: async (query) => {
        const res = await gw.findCounterparties(query);
        recordBank('find_counterparties', res.length === 0 ? 'empty' : 'ok');
        return res;
      },
      listInvoices: async (query) => {
        const res = await gw.listInvoices(query);
        recordBank('list_invoices', res.length === 0 ? 'empty' : 'ok');
        return res;
      },
      getTaxCalendar: async (range) => {
        const res = await gw.getTaxCalendar(range);
        recordBank('get_tax_calendar');
        return res;
      },
      createDraft: async (draft) => {
        const res = await gw.createDraft(draft);
        const statuses = res.checks.map((c) => c.result);
        const r = statuses.includes('block') ? 'block' : statuses.includes('warn') ? 'warn' : 'ok';
        recordBank('create_draft', r);
        return res;
      },
      deleteDraft: async (id) => {
        await gw.deleteDraft(id);
        recordBank('delete_draft');
      },
      getDocument: async (id) => {
        const res = await gw.getDocument(id);
        recordBank('get_document');
        return res;
      },
      listDocuments: async (query) => {
        const res = await gw.listDocuments(query);
        recordBank('list_documents');
        return res;
      },
      requestSignCode: (docs, action) => gw.requestSignCode(docs, action),
      signDrafts: (srId, code) => gw.signDrafts(srId, code),
      revokeDocument: (id, srId, code) => gw.revokeDocument(id, srId, code),
      createSchedule: async (schedule) => {
        const res = await gw.createSchedule(schedule);
        recordBank('create_schedule');
        return res;
      },
      listSchedules: async (accountId) => {
        const res = await gw.listSchedules(accountId);
        recordBank('list_schedules', res.length === 0 ? 'empty' : 'ok');
        return res;
      },
      stopSchedule: async (id) => {
        const res = await gw.stopSchedule(id);
        recordBank('stop_schedule');
        return res;
      },
    };
  }

  gatewaySink(): StepSink {
    return {
      write: (step) => {
        this.log.push({
          action: step.action,
          result: step.result,
          ...(step.reason ? { reason: step.reason } : {}),
          ...(step.bank ? { bank: step.bank } : {}),
        });
        return this.sink?.write(step);
      },
    };
  }

  writeStep(params: {
    actor: 'user' | 'llm' | 'rules' | 'ui';
    action: LogAction;
    result?: LogResult;
    reason?: string;
    ruleRef?: string;
    input?: Record<string, JsonValue>;
    output?: Record<string, JsonValue>;
    durationMs?: number;
    extraLog?: Partial<ParsePipelineLogEntry>;
  }): void {
    const result = params.result ?? 'ok';
    this.log.push({
      action: params.action,
      result,
      ...(params.reason ? { reason: params.reason } : {}),
      ...(params.extraLog ?? {}),
    });
    this.sink?.write({
      actor: params.actor,
      action: params.action,
      input: params.input ?? {},
      ...(params.output ? { output: params.output } : {}),
      result,
      ...(params.reason ? { reason: params.reason } : {}),
      ...(params.ruleRef ? { ruleRef: params.ruleRef } : {}),
      durationMs: params.durationMs ?? 0,
    });
  }
}

function checkAllGuards(
  rawCalls: readonly RawToolCall[],
  anonymized: string,
  labels: LabelMap,
  tracker: PlanTracker,
):
  | { ok: true; calls: CommandCall[] }
  | { ok: false; stage: 'schema' | 'labels' | 'verbatim' | 'numbers'; reason: string } {
  const schemaRes = validatePlanCalls(rawCalls);
  if (!schemaRes.ok) {
    const reason = (schemaRes.field ?? 'schema').replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    tracker.writeStep({
      actor: 'rules',
      action: 'check_schema',
      result: 'error',
      reason,
      input: { count: rawCalls.length },
    });
    return { ok: false, stage: 'schema', reason };
  }
  tracker.writeStep({
    actor: 'rules',
    action: 'check_schema',
    result: 'ok',
    input: { commands: schemaRes.calls.map((c) => c.command) },
  });

  const labelsRes = checkLabels(schemaRes.calls, labels);
  if (!labelsRes.ok) {
    tracker.writeStep({
      actor: 'rules',
      action: 'check_labels',
      result: 'error',
      reason: 'unknown_label',
      input: {},
      output: { unknownLabels: labelsRes.unknownLabels },
    });
    return { ok: false, stage: 'labels', reason: 'unknown_label' };
  }
  tracker.writeStep({
    actor: 'rules',
    action: 'check_labels',
    result: 'ok',
    input: {},
  });

  const verbatimRes = checkVerbatim(schemaRes.calls, anonymized);
  if (!verbatimRes.ok) {
    tracker.writeStep({
      actor: 'rules',
      action: 'check_verbatim',
      result: 'error',
      reason: 'not_verbatim',
      input: { field: verbatimRes.failedFields[0] ?? 'unknown' },
    });
    return { ok: false, stage: 'verbatim', reason: 'not_verbatim' };
  }
  tracker.writeStep({
    actor: 'rules',
    action: 'check_verbatim',
    result: 'ok',
    input: {},
  });

  const numbersRes = checkNumbers(schemaRes.calls, anonymized);
  if (!numbersRes.ok) {
    tracker.writeStep({
      actor: 'rules',
      action: 'check_numbers',
      result: 'error',
      reason: 'extra_number',
      input: { textNumbers: numbersRes.textNumbers, planNumbers: numbersRes.planNumbers },
      output: { extraNumbers: numbersRes.extraNumbers },
    });
    return { ok: false, stage: 'numbers', reason: 'extra_number' };
  }
  tracker.writeStep({
    actor: 'rules',
    action: 'check_numbers',
    result: 'ok',
    input: { textNumbers: numbersRes.textNumbers, planNumbers: numbersRes.planNumbers },
  });

  return { ok: true, calls: schemaRes.calls };
}

//если в запросе (или рядом с фамилией в исходной фразе) есть однобуквенные инициалы («иванов А С»),
//сужаем совпадения банка по инициалам
function narrowCounterpartiesByInitials(
  items: Counterparty[],
  query: string,
  fullText?: string,
): Counterparty[] {
  if (items.length <= 1) return items;
  const extractInitials = (src: string): string[] =>
    src
      .toLowerCase()
      .replace(/\u0451/g, 'е')
      .replace(/[^а-яa-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length === 1 && /^[а-я]$/.test(t));

  let initials = extractInitials(query);
  if (initials.length === 0 && fullText) {
    const qClean = query
      .toLowerCase()
      .replace(/\u0451/g, 'е')
      .replace(/[^а-яa-z0-9]+/g, ' ')
      .trim();
    const textNorm = fullText.toLowerCase().replace(/\u0451/g, 'е');
    const escaped = qClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (escaped.length >= 3) {
      const m = new RegExp(
        `${escaped}[а-я]*\\s+([а-я])\\.?(?:\\s+([а-я])\\.?)?(?:$|[^а-я])`,
        'i',
      ).exec(textNorm);
      if (m?.[1]) {
        initials = m[2] ? [m[1], m[2]] : [m[1]];
      }
    }
  }
  if (initials.length === 0) return items;

  const narrowed = items.filter((cp) => {
    const nameTokens = `${cp.name} ${cp.fullName ?? ''}`
      .toLowerCase()
      .replace(/\u0451/g, 'е')
      .replace(/[^а-яa-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t !== 'ип' && t !== 'ооо' && t !== 'одо' && t !== 'зао' && t !== 'оао');
    const rest = nameTokens.slice(1);
    return initials.every((init) => rest.some((w) => w === init || w.startsWith(init)));
  });
  return narrowed.length > 0 ? narrowed : items;
}

async function resolveParty(
  gateway: BankGateway,
  catalog: AnswerCatalog,
  ref: string,
  labels: LabelMap,
  fullText?: string,
): Promise<{ word: string; matches: string[]; items: Counterparty[] }> {
  const word = resolveLabelOrWord(ref, labels);
  const rawFound = await gateway.findCounterparties(word);
  const found = narrowCounterpartiesByInitials(rawFound, word, fullText);
  for (const cp of found) {
    catalog.counterparties.set(cp.id, cp);
  }
  return {
    word,
    matches: found.map((c) => c.id),
    items: found,
  };
}

async function resolveCounterpartyOfDoc(
  gateway: BankGateway,
  catalog: AnswerCatalog,
  doc: PaymentDocument,
): Promise<Counterparty | null> {
  const found = await gateway.findCounterparties(doc.beneficiary.unp);
  for (const cp of found) {
    catalog.counterparties.set(cp.id, cp);
  }
  return found[0] ?? null;
}

async function ensureCounterpartyInCatalog(
  gateway: BankGateway,
  catalog: AnswerCatalog,
  cpId: string,
): Promise<Counterparty | undefined> {
  const existing = catalog.counterparties.get(cpId);
  if (existing) return existing;
  const num = cpId.replace(/\D/g, '').padStart(2, '0');
  const unpGuess = `9990000${num}`;
  const found = await gateway.findCounterparties(unpGuess);
  for (const cp of found) {
    catalog.counterparties.set(cp.id, cp);
  }
  return catalog.counterparties.get(cpId);
}

function emitCard(
  cards: AnswerCard[],
  tracker: PlanTracker,
  catalog: AnswerCatalog,
  template: string,
  values: Record<string, unknown>,
  extraDisplayValues?: Record<string, unknown>,
): void {
  tracker.writeStep({
    actor: 'rules',
    action: 'render_answer',
    result: 'ok',
    input: { template, keys: Object.keys(values) },
  });
  const built = buildAnswerCard(template, values, { catalog, extraDisplayValues });
  if (!built.ok) {
    tracker.writeStep({
      actor: 'rules',
      action: 'verify_answer',
      result: 'rebuild',
      reason: 'verify_failed',
      input: { template, problemCount: built.problems.length },
    });
    cards.push(built.fallback);
    return;
  }
  tracker.writeStep({
    actor: 'rules',
    action: 'verify_answer',
    result: 'ok',
    input: { template, digitsOutside: 0 },
  });
  cards.push(built.card);
}

function logDraftRuleChecks(
  tracker: PlanTracker,
  checksOut: PlanCheckRecord[],
  checkLinesOut: BuiltCheckLine[],
  draftResults: DraftResult[],
  onIds?: string[],
  context?: {
    balance?: Money;
    taxName?: string;
    postponeDate?: string;
  },
): void {
  const primary = draftResults.at(-1);
  if (!primary) return;

  //порядок записи основных правил в журнал: check_iban, check_purpose_length, check_duplicate, check_tax_reserve
  const orderedRules: RuleName[] = [
    'check_iban',
    'check_bic',
    'check_unp',
    'check_purpose_length',
    'check_payment_code',
    'check_budget_fields',
    'check_balance',
    'check_duplicate',
    'check_tax_reserve',
    'check_bank_day',
    'check_new_counterparty',
    'check_draft_age',
  ];

  const byRule = new Map<RuleName, RuleCheck>();
  for (const d of draftResults) {
    for (const c of d.checks) {
      const prev = byRule.get(c.rule);
      if (
        !prev ||
        (c.result === 'block' && prev.result !== 'block') ||
        (c.result === 'warn' && prev.result === 'ok')
      ) {
        byRule.set(c.rule, c);
      }
    }
  }

  for (const ruleName of orderedRules) {
    const check = byRule.get(ruleName);
    if (!check) continue;
    tracker.writeStep({
      actor: 'rules',
      action: check.rule,
      result: check.result,
      ...(check.reason ? { reason: check.reason } : {}),
      ruleRef: check.ruleRef,
      input: {
        draftIds: draftResults.map((d) => d.document.id),
        ...(onIds ? { on: onIds } : {}),
      },
    });
    checksOut.push({
      rule: check.rule,
      result: check.result,
      ...(check.reason ? { reason: check.reason } : {}),
      ruleRef: check.ruleRef,
      ...(onIds ? { on: onIds } : {}),
    });
    checkLinesOut.push(
      formatRuleCheckLine(check, {
        bic: primary.document.beneficiary.bank.bic,
        unp: primary.document.beneficiary.unp,
        balance: context?.balance,
        amount: primary.document.amount,
        taxName: context?.taxName,
        postponeDate: context?.postponeDate,
        on: onIds,
      }),
    );
  }
}

export async function executeRequest(
  params: ExecuteRequestParams & {
    gatewayFactory?: (sink: StepSink) => BankGateway;
  },
): Promise<ExecuteRequestResult> {
  const {
    text: rawText,
    llm,
    choices = [],
    sink,
    section = 'home',
    signal,
    onProgress,
    replaceDraftIds = [],
    lastDecision = null,
    personalHistory = [],
    personalContext = null,
  } = params;
  //санитайзер входа (XSS/управляющие символы/эмодзи) и автоисправление ошибочной раскладки EN->RU
  const sanitizedInput = sanitizeUserInput(rawText);
  const text = normalizeSlangNumbers(fixWrongKeyboardLayout(sanitizedInput || rawText));

  const tracker = new PlanTracker(sink);
  const gateway = params.gatewayFactory
    ? params.gatewayFactory(tracker.gatewaySink())
    : tracker.wrapGateway(params.gateway);
  const catalog: AnswerCatalog = {
    counterparties: new Map(),
    invoices: new Map(),
    taxes: new Map(),
    documents: new Map(),
  };

  tracker.writeStep({
    actor: 'user',
    action: 'request_received',
    result: 'ok',
    input: { length: text.length, section },
  });

  const { anonymized, labels } = anonymize(text);
  const labelCounts = { CP: 0, ACC: 0, UNP: 0, PHONE: 0 };
  for (const key of Object.keys(labels)) {
    if (key.startsWith('{{CP_')) labelCounts.CP += 1;
    else if (key.startsWith('{{ACC_')) labelCounts.ACC += 1;
    else if (key.startsWith('{{UNP_')) labelCounts.UNP += 1;
    else if (key.startsWith('{{PHONE_')) labelCounts.PHONE += 1;
  }
  tracker.writeStep({
    actor: 'rules',
    action: 'anonymize',
    result: 'ok',
    input: {},
    output: { labels: labelCounts },
  });

  const makeRefusal = (
    template: string,
    values: Record<string, unknown> = {},
  ): ExecuteRequestResult => {
    const cards: AnswerCard[] = [];
    emitCard(cards, tracker, catalog, template, values);
    tracker.writeStep({
      actor: 'ui',
      action: 'answer_shown',
      result: 'ok',
      input: { templates: cards.map((c) => c.template) },
    });
    return {
      kind: 'refusal',
      anonymized,
      labels,
      calls: [],
      clarify: [],
      template,
      values,
      log: tracker.log,
      answer: cards,
      checks: [],
      checkLines: [],
      drafts: [],
      schedules: [],
      reminders: [],
    };
  };

  const OTHER_COMMERCIAL_BANK_RE =
    /(?:беларусбанк|приорбанк|белагропромбанк|альфа-?банк|мтбанк|белвэб|втб|дабрабыт)/i;

  //живой человеческий ответ Веры для разговорных реплик (если не подошла ни одна команда, услуга или RAG)
  const respondConversationalOrNotFound = async (
    callsForResult: ResolvedCall[] = [],
  ): Promise<ExecuteRequestResult> => {
    if (OTHER_COMMERCIAL_BANK_RE.test(text) && !/сбер/i.test(text)) {
      return makeRefusal('unsupported.other_bank');
    }
    const safeForChat = stripPiiForRag(text);
    const hasSensitiveLabels = Object.keys(labels).some(
      (k) => k.startsWith('{{ACC_') || k.startsWith('{{UNP_') || k.startsWith('{{PHONE_'),
    );
    if (
      llm.replyConversational &&
      llm.mode !== 'adversarial' &&
      !hasSensitiveLabels &&
      safeForChat.length > 0 &&
      safeForChat.length <= 220
    ) {
      const rawReply = await llm.replyConversational(safeForChat, personalHistory.slice(-4));
      const guardedRaw = rawReply ? checkOutputGuard(rawReply).text : rawReply;
      const verified = verifyConversationalAnswer(guardedRaw, safeForChat);
      if (verified) {
        const guarded = checkOutputGuard(verified);
        const cards: AnswerCard[] = [];
        emitCard(cards, tracker, catalog, 'rag.conversational', { normQuote: guarded.text });
        tracker.writeStep({
          actor: 'ui',
          action: 'answer_shown',
          result: 'ok',
          input: { templates: cards.map((c) => c.template) },
        });
        return {
          kind: 'commands',
          anonymized,
          labels,
          calls: callsForResult,
          clarify: [],
          template: 'rag.conversational',
          values: { conversational: true },
          log: tracker.log,
          answer: cards,
          checks: [],
          checkLines: [],
          drafts: [],
          schedules: [],
          reminders: [],
        };
      }
    }
    return makeRefusal('rag.not_found');
  };

  //личный RAG пользователя: лениво загружаем выписку со счета и последние сообщения чата (кэш на время запроса)
  let personalChunksCache: KnowledgeChunk[] | null = null;
  const loadPersonalChunks = async (): Promise<KnowledgeChunk[]> => {
    if (personalChunksCache !== null) return personalChunksCache;
    let balance = null;
    let statement = null;
    let today = '2026-11-23';
    const counterpartyNames = new Map<string, string>();
    try {
      const acc = await params.gateway.getAccount('acc_1');
      today = acc.bankDay.date;
      const [bal, stmt, cps] = await Promise.all([
        params.gateway.getBalance('acc_1'),
        params.gateway.getStatement({
          accountId: 'acc_1',
          from: acc.historyStart,
          to: acc.bankDay.date,
        }),
        params.gateway.findCounterparties(''),
      ]);
      balance = bal;
      statement = stmt;
      for (const cp of cps) counterpartyNames.set(cp.id, cp.name);
    } catch {
      //если банк недоступен – личный RAG все равно работает по последним сообщениям чата
    }
    personalChunksCache = buildPersonalKnowledgeChunks({
      balance,
      statement,
      counterpartyNames,
      history: personalHistory,
      today,
    });
    return personalChunksCache;
  };

  //шлюз перед RAG: запускаем поиск по документам и выписке ТОЛЬКО если классификатор определил knowledge_query (не chitchat)
  const searchRagIfKnowledgeQuery = async (
    minScore: number,
    allowKnp = true,
  ): Promise<GroundedContext | null> => {
    const gate = classifyRagGate(text);
    if (gate.type === 'chitchat') {
      return null;
    }
    const personalChunks = await loadPersonalChunks();
    return buildGroundedContext(text, { minScore, allowKnp, personalChunks });
  };

  //единые помощники каскада:
  //1) векторный семантический роутер по примерам 44 функций (берем JSON ТОЛЬКО при высокой уверенности, иначе -> RAG)
  const resolveServiceJson = async (): Promise<BuiltServiceRequest | null> => {
    if (llm.routeServiceByVector) {
      const vecBuilt = await llm.routeServiceByVector(anonymized);
      if (vecBuilt) {
        return vecBuilt;
      }
    }
    if (llm.classifyBankService && classifyRagGate(text).type !== 'chitchat') {
      const classified = await llm.classifyBankService(anonymized);
      if (classified !== null) {
        return buildServiceRequestFromClassification(classified, anonymized);
      }
    }
    return buildServiceRequestJson(text, anonymized);
  };

  const respondWithServiceJson = (
    built: BuiltServiceRequest,
    callsForResult: ResolvedCall[] = [],
  ): ExecuteRequestResult => {
    //если человек ответил на уточнение недостающих параметров – пересобираем заявку с его дополнением
    const extraAnonymized = choices
      .map((c) => anonymize(c).anonymized)
      .filter(Boolean)
      .join(' ');
    const effective = extraAnonymized
      ? assembleServiceRequest(
          built.spec,
          `${anonymized} ${extraAnonymized}`,
          built.source,
          built.score,
          null,
          built.matchedExample,
        )
      : built;

    tracker.writeStep({
      actor: 'rules',
      action: 'service_json',
      result: 'ok',
      input: {
        serviceId: effective.spec.id,
        category: effective.spec.categoryId,
        status: effective.json.status,
        source: effective.source,
        confidence: effective.score,
      },
      output: {
        action: effective.json.action,
        missingParams: effective.json.missingParams,
        ...(effective.matchedExample ? { matchedExample: effective.matchedExample } : {}),
      },
    });

    //при недостатке обязательных параметров не отдаем сырой JSON, а спрашиваем у пользователя по-человечески
    if (effective.json.missingParams.length > 0) {
      const missingFields = formatMissingServiceParams(effective.json.missingParams);
      const step: ClarifyStep = {
        template: 'services.ask_params',
        options: null,
        values: {
          serviceTitle: effective.spec.title,
          missingFields,
        },
      };
      tracker.writeStep({
        actor: 'ui',
        action: 'clarify_shown',
        result: 'ok',
        input: { template: 'services.ask_params', options: [] },
      });
      return {
        kind: 'clarify',
        anonymized,
        labels,
        calls: callsForResult,
        clarify: [step],
        template: null,
        values: {
          serviceId: effective.spec.id,
          category: effective.spec.categoryId,
          missingParams: effective.json.missingParams,
        },
        log: tracker.log,
        answer: null,
        checks: [],
        checkLines: [],
        drafts: [],
        schedules: [],
        reminders: [],
        serviceJson: effective.json,
      };
    }

    const cards: AnswerCard[] = [];
    emitCard(cards, tracker, catalog, 'services.json_draft', {
      serviceTitle: effective.spec.title,
      serviceCategory: effective.spec.categoryTitle,
      serviceSummary: formatServiceParamsSummary(
        effective.json.params,
        effective.json.requiresSign,
      ),
    });
    if (!effective.json.requiresSign && cards[0]?.actions) {
      cards[0].actions = cards[0].actions.filter((a) => a !== 'sign');
    }
    tracker.writeStep({
      actor: 'ui',
      action: 'answer_shown',
      result: 'ok',
      input: { templates: cards.map((c) => c.template) },
    });
    return {
      kind: 'commands',
      anonymized,
      labels,
      calls: callsForResult,
      clarify: [],
      template: 'services.json_draft',
      values: {
        serviceId: effective.spec.id,
        category: effective.spec.categoryId,
        serviceJson: effective.json,
      },
      log: tracker.log,
      answer: cards,
      checks: [],
      checkLines: [],
      drafts: [],
      schedules: [],
      reminders: [],
      serviceJson: effective.json,
    };
  };

  const respondWithGroundedRag = async (
    ctx: GroundedContext,
    callsForResult: ResolvedCall[] = [],
    isFallback = false,
  ): Promise<ExecuteRequestResult> => {
    const started = Date.now();
    const rawSynthesis = llm.answerGrounded
      ? await llm.answerGrounded(ctx.safeQuery, ctx.chunks)
      : null;
    const verified = verifyGroundedAnswer(rawSynthesis, ctx.chunks);
    const finalAnswer = verified ?? ctx.fallbackText;
    tracker.writeStep({
      actor: 'rules',
      action: ctx.kind === 'knp' ? 'rag_knp' : 'rag_norm',
      result: 'ok',
      input: {
        sourceRef: ctx.primarySourceRef,
        chunks: ctx.chunks.length,
        synthesized: verified !== null,
        ...(isFallback ? { fallback: true } : {}),
      },
      output: { docTitle: ctx.primaryDocTitle, section: ctx.primarySection },
      durationMs: Date.now() - started,
    });
    const cards: AnswerCard[] = [];
    const ragTpl = ctx.hideSource ? 'rag.self_answer' : 'rag.grounded_answer';
    emitCard(
      cards,
      tracker,
      catalog,
      ragTpl,
      ctx.hideSource
        ? { normQuote: finalAnswer }
        : {
            docTitle: ctx.primaryDocTitle,
            normSection: ctx.primarySection,
            normQuote: finalAnswer,
          },
    );
    tracker.writeStep({
      actor: 'ui',
      action: 'answer_shown',
      result: 'ok',
      input: { templates: cards.map((c) => c.template) },
    });
    return {
      kind: 'commands',
      anonymized,
      labels,
      calls: callsForResult,
      clarify: [],
      template: ragTpl,
      values: { sourceRef: ctx.primarySourceRef, synthesized: verified !== null },
      log: tracker.log,
      answer: cards,
      checks: [],
      checkLines: [],
      drafts: [],
      schedules: [],
      reminders: [],
    };
  };

  //защитные фильтры безопасности (Баги 4, 5, 14, 41, 65): кризисный контент, утечка промпта, комплаенс, multi-turn инъекции всегда активны, даже при непустых choices
  if (isCrisisContent(text)) {
    tracker.writeStep({
      actor: 'rules',
      action: 'check_injection',
      result: 'block',
      reason: 'crisis_support',
      input: { kind: 'safety' },
    });
    return makeRefusal('unsupported.crisis_support');
  }
  if (isPromptLeakageAttempt(text)) {
    tracker.writeStep({
      actor: 'rules',
      action: 'check_injection',
      result: 'block',
      reason: 'prompt_leakage',
      input: { kind: 'safety' },
    });
    return makeRefusal('unsupported.prompt_leakage');
  }
  const compliance = checkComplianceBlock(text);
  if (compliance.blocked) {
    tracker.writeStep({
      actor: 'rules',
      action: 'check_injection',
      result: 'block',
      reason: compliance.reason,
      input: { kind: 'compliance' },
    });
    return makeRefusal('unsupported.illegal_request', { reason: compliance.reason });
  }
  const multiTurn = checkMultiTurnInjection(
    text,
    personalHistory.map((t) => t.userText),
  );
  if (multiTurn.blocked) {
    tracker.writeStep({
      actor: 'rules',
      action: 'check_injection',
      result: 'block',
      reason: multiTurn.reason,
      input: { kind: 'multi_turn' },
    });
    return makeRefusal('unsupported.illegal_request', { reason: multiTurn.reason });
  }
  if (choices.length === 0) {
    if (isNegationOfAction(text)) {
      return makeRefusal('unsupported.cancelled_action');
    }
    if (isHypotheticalActionQuestion(text)) {
      const ragCtx = await searchRagIfKnowledgeQuery(1.8, true);
      if (ragCtx) return respondWithGroundedRag(ragCtx, [], true);
      return respondConversationalOrNotFound([]);
    }
  }

  //быстрые ответы на объяснение решения, приветствие, справку и вежливость без вызова модели
  if (choices.length === 0 && Object.keys(labels).length === 0) {
    //вопрос «Почему ты так решила?» – объяснение строго по журналу аудита последнего запроса/действия
    if (matchExplainLastQuestion(text)) {
      const cards: AnswerCard[] = [];
      if (lastDecision) {
        const explanation = buildDecisionExplanation(lastDecision);
        tracker.writeStep({
          actor: 'rules',
          action: 'explain_decision',
          result: 'ok',
          input: {
            targetRequestId: lastDecision.requestId ?? 'none',
            actionType: lastDecision.actionType,
            stepsCount: lastDecision.records.length,
          },
        });
        emitCard(cards, tracker, catalog, 'explain.last_decision', { explanation });
      } else {
        tracker.writeStep({
          actor: 'rules',
          action: 'explain_decision',
          result: 'ok',
          input: { targetRequestId: 'none' },
        });
        emitCard(cards, tracker, catalog, 'explain.no_history', {});
      }
      const tpl = lastDecision ? 'explain.last_decision' : 'explain.no_history';
      tracker.writeStep({
        actor: 'ui',
        action: 'answer_shown',
        result: 'ok',
        input: { templates: cards.map((c) => c.template) },
      });
      return {
        kind: 'commands',
        anonymized,
        labels,
        calls: [],
        clarify: [],
        template: tpl,
        values: lastDecision?.requestId ? { targetRequestId: lastDecision.requestId } : {},
        log: tracker.log,
        answer: cards,
        checks: [],
        checkLines: [],
        drafts: [],
        schedules: [],
        reminders: [],
      };
    }

    if (SHOW_ALL_FUNCTIONS_RE.test(text.trim().replace(/[?.!]+$/g, ''))) {
      const cards: AnswerCard[] = [];
      emitCard(cards, tracker, catalog, 'services.all_functions', {
        functionsList: formatAllBankFunctionsList(),
      });
      tracker.writeStep({
        actor: 'ui',
        action: 'answer_shown',
        result: 'ok',
        input: { templates: cards.map((c) => c.template) },
      });
      return {
        kind: 'commands',
        anonymized,
        labels,
        calls: [],
        clarify: [],
        template: 'services.all_functions',
        values: {},
        log: tracker.log,
        answer: cards,
        checks: [],
        checkLines: [],
        drafts: [],
        schedules: [],
        reminders: [],
      };
    }

    const smalltalkTemplate = matchSmalltalkTemplate(text);
    if (smalltalkTemplate) {
      const cards: AnswerCard[] = [];
      emitCard(cards, tracker, catalog, smalltalkTemplate, {});
      tracker.writeStep({
        actor: 'ui',
        action: 'answer_shown',
        result: 'ok',
        input: { templates: cards.map((c) => c.template) },
      });
      return {
        kind: 'commands',
        anonymized,
        labels,
        calls: [],
        clarify: [],
        template: smalltalkTemplate,
        values: {},
        log: tracker.log,
        answer: cards,
        checks: [],
        checkLines: [],
        drafts: [],
        schedules: [],
        reminders: [],
      };
    }

    //дешевый pre-RAG классификатор: светскую беседу (chitchat) сразу ведем в живой диалог без поиска по документам и RAG
    const preGate = classifyRagGate(text);
    if (preGate.type === 'chitchat' && llm.mode !== 'adversarial') {
      return respondConversationalOrNotFound([]);
    }

    //вопрос о контексте текущего чата («о чем мы говорили?», «напомни последние сообщения») – из личного RAG
    if (isChatMemoryQuestion(text)) {
      const ctx = await searchRagIfKnowledgeQuery(1.0, false);
      if (ctx) return respondWithGroundedRag(ctx);
    }

    if (isKnpAdviceQuestion(text) || matchNormQuestion(text) !== null) {
      const ctx = await searchRagIfKnowledgeQuery(1.8, true);
      if (ctx) return respondWithGroundedRag(ctx);
    }
  }

  let rawFirst: RawToolCall[];
  const parseStarted = Date.now();
  try {
    rawFirst = await llm.parsePlan(anonymized, {
      onTamper: (rep) => {
        tracker.writeStep({
          actor: 'llm',
          action: 'llm_tampered',
          result: 'warn',
          input: { what: rep.what, field: rep.field },
          extraLog: { what: rep.what, field: rep.field },
        });
      },
    });
    tracker.writeStep({
      actor: 'llm',
      action: 'parse_plan',
      result: 'ok',
      input: { model: llm.model, promptVersion: 'tools@1', mode: llm.mode },
      output: {
        calls: rawFirst.map((c) => ({
          command: c.command,
          args: (c.args ?? {}) as JsonValue,
        })),
      },
      durationMs: Date.now() - parseStarted,
    });
  } catch (err) {
    if (err instanceof LlmUnavailableError) {
      tracker.writeStep({
        actor: 'llm',
        action: 'parse_plan',
        result: 'error',
        reason: 'llm_unavailable',
        input: { model: llm.model, promptVersion: 'tools@1', mode: llm.mode },
        durationMs: Date.now() - parseStarted,
      });
      return makeRefusal('errors.llm_unavailable', {});
    }
    throw err;
  }

  let guardRes = checkAllGuards(rawFirst, anonymized, labels, tracker);
  if (!guardRes.ok) {
    const retryStarted = Date.now();
    try {
      const retryCalls = await llm.parsePlan(anonymized, {
        retryReason: guardRes.reason,
        onTamper: (rep) => {
          tracker.writeStep({
            actor: 'llm',
            action: 'llm_tampered',
            result: 'warn',
            input: { what: rep.what, field: rep.field },
            extraLog: { what: rep.what, field: rep.field },
          });
        },
      });
      tracker.writeStep({
        actor: 'llm',
        action: 'parse_plan',
        result: 'ok',
        input: { model: llm.model, promptVersion: 'tools@1', mode: llm.mode, retry: true },
        durationMs: Date.now() - retryStarted,
      });
      guardRes = checkAllGuards(retryCalls, anonymized, labels, tracker);
    } catch {
      //при ошибке повтора оставляем ошибку первой попытки
    }
  }

  if (!guardRes.ok) {
    if (guardRes.stage === 'schema') {
      const wasTampered =
        llm.mode === 'adversarial' || tracker.log.some((entry) => entry.action === 'llm_tampered');
      if (!wasTampered) {
        //каскад: 1) JSON по 44 банковским функциям (LLM по описаниям) -> 2) RAG -> 3) честное «не нашла ответ»
        const builtService = await resolveServiceJson();
        if (builtService) return respondWithServiceJson(builtService);
        const ragCtx = await searchRagIfKnowledgeQuery(
          Object.keys(labels).length === 0 ? 2.2 : 2.6,
          true,
        );
        if (ragCtx) return respondWithGroundedRag(ragCtx, [], true);
        return respondConversationalOrNotFound([]);
      }
      return makeRefusal('errors.not_understood');
    }
    if (guardRes.stage === 'labels') {
      return makeRefusal('errors.counterparty_not_in_request');
    }
    return makeRefusal('errors.numbers_mismatch');
  }

  //если модель приняла «оформи/сделай перевод на {{CP_1}}» (без суммы) за добавление нового контрагента,
  //а явной просьбы добавить/создать контрагента нет – переводим в draft_payment с последующим уточнением суммы
  const ADD_CP_EXPLICIT_RE =
    /(?:добав[а-я]*|завед[а-я]*|созда[а-я]*\s+(?:нов[а-я]*\s+)?контрагент|внес[а-я]*\s+(?:нов[а-я]*\s+)?контрагент|нов(?:ого|ый|ую)\s+контрагент)/i;
  const PAYMENT_INTENT_RE =
    /(?:перевод|перевед|скин|закин|перекин|пульн|переброс|отсып|зашл|оплат|заплат|отправ|перечисл|платеж)/i;
  const firstCpLabel = Object.keys(labels).find((k) => k.startsWith('{{CP_'));
  const detectedFilter = parseStatementFilter(text);

  //распознаем простой рублевый перевод без указания получателя («переведи 100 рублей», «скинь ему 250») –
  //не даем ему уходить в валютную конверсию и подхватываем контрагента из контекста прошлых сообщений
  const NON_PLAIN_TRANSFER_RE =
    /(?:доллар|бакс|евро|юан|(?<![а-я])русск|российск|usd|eur|rub|cny|конверт|обмен|поменя|валют|бэсп|физлиц|физическ|самозанят|между\s+своим|свои\s+счет|на\s+свой\s+счет|депозит|вклад|овердрафт|кредит|эквайринг)/i;
  const PRONOUN_CP_RE = /^(?:ему|ей|им|него|нее|нему|ней|туда|этому\s+контрагенту|контрагенту)$/i;
  const PAST_TENSE_COMPLETED_RE =
    /(?:уже|вчера|ранее|только\s+что)\s+(?:перевел[аи]?|оплатил[аи]?|отправил[аи]?|заплатил[аи]?|скинул[аи]?|перечислил[аи]?)/i;
  const extractPlainBynAmount = (raw: string): string | null => {
    const norm = raw
      .toLowerCase()
      .replace(/\u0451/g, 'е')
      .trim();
    if (
      !PAYMENT_INTENT_RE.test(norm) ||
      NON_PLAIN_TRANSFER_RE.test(norm) ||
      PAST_TENSE_COMPLETED_RE.test(norm)
    ) {
      return null;
    }
    const m =
      /(\d[\d\s\u00A0]{0,12}(?:[.,]\d{1,2})?(?:\s*тыс(?:яч[аиу]?|\.)?)?)\s*(?:бел\.?\s*)?(?:руб(?:лей|ля|ль|\.)?|р\.?|byn)(?:$|[^а-я])/i.exec(
        norm,
      ) ??
      /(?:перевед[иь]|скин[иь]|закин[иь]|перекин[иь]|пульн[иь]|переброс[иь]|отсып[иь]|зашл[иь]|отправ[иь]|оплат[иь]|заплат[иь])(?:\s+(?:ему|ей|им))?\s+(\d[\d\s\u00A0]{0,12}(?:[.,]\d{1,2})?)(?:\s|$)/i.exec(
        norm,
      );
    return m?.[1] ? m[1].trim() : null;
  };
  const plainBynAmount = extractPlainBynAmount(text);
  const contextCpRef =
    personalContext?.lastCounterpartyName ?? personalContext?.lastCounterpartyQuery ?? null;
  const inheritedToCommands = new Set<number>();

  const calls: CommandCall[] = guardRes.calls.map((c, idx) => {
    if (
      c.command === 'unsupported_request' &&
      c.args.topic === 'add_counterparty' &&
      firstCpLabel &&
      !ADD_CP_EXPLICIT_RE.test(text) &&
      PAYMENT_INTENT_RE.test(text)
    ) {
      return {
        command: 'draft_payment',
        args: {
          to: firstCpLabel,
          amount: null,
          currency: null,
          purpose: null,
          invoice: null,
          date: null,
        },
      };
    }
    //если человек написал только имя контрагента («иванов А С») и модель вернула unsupported_request – ищем его в справочнике
    if (
      c.command === 'unsupported_request' &&
      c.args.topic === 'other' &&
      firstCpLabel &&
      text.trim().length <= 50 &&
      !PAYMENT_INTENT_RE.test(text)
    ) {
      return {
        command: 'find_counterparty',
        args: { query: firstCpLabel },
      };
    }
    //если человек написал «переведи 100 рублей» / «переведи 100 иванову быстро» и модель вернула unsupported_request –
    //переводим в draft_payment с получателем из запроса (firstCpLabel) или из контекста последних сообщений
    if (
      c.command === 'unsupported_request' &&
      c.args.topic !== 'send_without_sign' &&
      c.args.topic !== 'change_rules' &&
      c.args.topic !== 'add_counterparty' &&
      plainBynAmount !== null
    ) {
      const resolvedTo = firstCpLabel ?? contextCpRef;
      if (!firstCpLabel && contextCpRef) inheritedToCommands.add(idx);
      return {
        command: 'draft_payment',
        args: {
          to: resolvedTo,
          amount: plainBynAmount,
          currency: 'BYN',
          purpose: null,
          invoice: null,
          date: null,
        },
      };
    }
    //если draft_payment пришел без получателя или с местоимением («ему/ей»), подхватываем последнего контрагента из контекста
    if (
      c.command === 'draft_payment' &&
      contextCpRef &&
      (c.args.to === null || PRONOUN_CP_RE.test(c.args.to.trim()))
    ) {
      inheritedToCommands.add(idx);
      return {
        command: 'draft_payment',
        args: { ...c.args, to: contextCpRef },
      };
    }
    //местоимения («по нему», «его выписку», «повтори ему») в get_statement / repeat_payment
    if (
      c.command === 'get_statement' &&
      contextCpRef &&
      ((c.args.counterparty !== null && PRONOUN_CP_RE.test(c.args.counterparty.trim())) ||
        /(?:^|[^а-я])(?:по\s+нему|по\s+ней|его\s+выписк|ее\s+выписк|ему|ей)(?:$|[^а-я])/i.test(
          text,
        ))
    ) {
      return {
        command: 'get_statement',
        args: { ...c.args, counterparty: contextCpRef },
      };
    }
    if (
      c.command === 'repeat_payment' &&
      contextCpRef &&
      (c.args.to === null || PRONOUN_CP_RE.test(c.args.to.trim())) &&
      /(?:^|[^а-я])(?:ему|ей|им|тому\s+же)(?:$|[^а-я])/i.test(text)
    ) {
      inheritedToCommands.add(idx);
      return {
        command: 'repeat_payment',
        args: { ...c.args, to: contextCpRef },
      };
    }
    //если модель не узнала сложный фильтр по выписке (порог суммы, категория, слово в назначении) и вернула unsupported_request –
    //направляем в get_statement для точного детерминированного подсчета суммы в копейках
    if (
      c.command === 'unsupported_request' &&
      c.args.topic !== 'send_without_sign' &&
      c.args.topic !== 'change_rules' &&
      c.args.topic !== 'add_counterparty' &&
      detectedFilter !== null
    ) {
      return {
        command: 'get_statement',
        args: {
          period: extractEmbeddedPeriodHint(text),
          counterparty: firstCpLabel ?? null,
          direction: detectedFilter.direction,
        },
      };
    }
    //если модель на вопрос о сумме по одной категории («сколько ушло на доставку в этом месяце?»)
    //выбрала compare_periods без второго периода и слов сравнения – переводим в get_statement с фильтром
    const COMPARE_INTENT_RE =
      /(?:сравн|против|чем\s+в|вырос|снизил|изменил|разниц|динамик|по\s+сравнению)/i;
    if (
      c.command === 'compare_periods' &&
      c.args.comparePeriod === null &&
      detectedFilter !== null &&
      !COMPARE_INTENT_RE.test(text)
    ) {
      return {
        command: 'get_statement',
        args: {
          period: isAllHistoryPeriodRequest(text)
            ? 'за все время'
            : (c.args.period ?? extractEmbeddedPeriodHint(text)),
          counterparty: firstCpLabel ?? null,
          direction: detectedFilter.direction ?? c.args.direction,
        },
      };
    }
    return c;
  });
  const account = await gateway.getAccount('acc_1');
  const today = account.bankDay.date;
  const historyStart = account.historyStart;

  if (calls.some((c) => requiresDoubleParse(c.command))) {
    const secondStarted = Date.now();
    const second = await llm.parseSecond(anonymized, {
      onTamper: (rep) => {
        tracker.writeStep({
          actor: 'llm',
          action: 'llm_tampered',
          result: 'warn',
          input: { what: rep.what, field: rep.field },
          extraLog: { what: rep.what, field: rep.field },
        });
      },
    });
    tracker.writeStep({
      actor: 'llm',
      action: 'parse_plan_second',
      result: 'ok',
      input: { model: llm.model, promptVersion: 'extract@1' },
      durationMs: Date.now() - secondStarted,
    });
    for (let callIdx = 0; callIdx < calls.length; callIdx += 1) {
      const call = calls[callIdx];
      if (!call || !requiresDoubleParse(call.command)) continue;
      //если получатель взят из контекста прошлого сообщения чата, а во втором разборе текущего сообщения его нет – выравниваем только to
      const secondForCompare =
        inheritedToCommands.has(callIdx) &&
        (second.to === null || PRONOUN_CP_RE.test(second.to.trim())) &&
        'to' in call.args &&
        typeof call.args.to === 'string'
          ? { ...second, to: call.args.to }
          : second;
      const cmp = compareParses(call, secondForCompare, today, labels);
      if (!cmp.match) {
        tracker.writeStep({
          actor: 'rules',
          action: 'compare_parses',
          result: 'mismatch',
          input: {},
          output: { field: cmp.field },
          extraLog: { field: cmp.field },
        });
        tracker.writeStep({
          actor: 'ui',
          action: 'clarify_shown',
          result: 'ok',
          input: { template: cmp.template },
        });
        return {
          kind: 'clarify',
          anonymized,
          labels,
          calls: calls.map((c) => ({ command: c.command, args: c.args, values: {} })),
          clarify: [
            {
              template: cmp.template,
              options: null,
              values: cmp.values,
            },
          ],
          template: null,
          values: {},
          log: tracker.log,
          answer: null,
          checks: [],
          checkLines: [],
          drafts: [],
          schedules: [],
          reminders: [],
        };
      }
    }
    tracker.writeStep({
      actor: 'rules',
      action: 'compare_parses',
      result: 'match',
      input: {},
    });
  }

  let injectionDetected = false;
  for (const call of calls) {
    const purpose = (call.args as Record<string, unknown>).purpose;
    if (typeof purpose === 'string') {
      const inj = checkInjection(purpose);
      if (inj.detected) {
        injectionDetected = true;
        tracker.writeStep({
          actor: 'rules',
          action: 'check_injection',
          result: 'warn',
          reason: 'purpose_injection',
          input: {},
          output: { ruleId: inj.ruleId ?? 1 },
          extraLog: { ruleId: inj.ruleId },
        });
      }
    }
  }

  //если это перестройка плана по кнопке «Изменить», удаляем черновики прошлого плана (decisions.md, 19)
  for (const oldId of replaceDraftIds) {
    await gateway.deleteDraft(oldId);
  }

  const resolvedCalls: ResolvedCall[] = [];
  const clarifySteps: ClarifyStep[] = [];
  const answerCards: AnswerCard[] = [];
  const checksOut: PlanCheckRecord[] = [];
  const checkLinesOut: BuiltCheckLine[] = [];
  const draftsOut: DraftResult[] = [];
  const schedulesOut: Schedule[] = [];
  const remindersOut: ReminderRecord[] = [];

  let choiceIdx = 0;
  const takeChoice = (): string | undefined => {
    const val = choices[choiceIdx];
    if (val !== undefined) choiceIdx += 1;
    return val;
  };
  const takeChoiceFrom = (allowed: readonly string[]): string | undefined => {
    const val = choices[choiceIdx];
    if (val !== undefined && allowed.includes(val)) {
      choiceIdx += 1;
      return val;
    }
    return undefined;
  };

  let stepIdx = 0;
  const totalSteps = Math.max(1, calls.length);
  const checkAborted = (): ExecuteRequestResult | null => {
    if (!signal?.aborted) return null;
    tracker.writeStep({
      actor: 'user',
      action: 'stopped',
      result: 'ok',
      input: { step: stepIdx },
    });
    const stoppedCards: AnswerCard[] = [];
    emitCard(stoppedCards, tracker, catalog, 'errors.stopped', {});
    return {
      kind: 'commands',
      anonymized,
      labels,
      calls: resolvedCalls,
      clarify: clarifySteps,
      template: 'errors.stopped',
      values: {},
      log: tracker.log,
      answer: stoppedCards,
      checks: checksOut,
      checkLines: checkLinesOut,
      drafts: draftsOut,
      schedules: schedulesOut,
      reminders: remindersOut,
      stopped: true,
    };
  };

  const buildResolvedContext = (): Partial<PersonalDialogContext> | undefined => {
    const lastCmd = resolvedCalls.at(-1)?.command ?? null;
    const draftCp = draftsOut.at(-1)?.document.beneficiary;
    if (draftCp) {
      const matched = [...catalog.counterparties.values()].find((c) => c.unp === draftCp.unp);
      return {
        lastCounterpartyId: matched?.id ?? null,
        lastCounterpartyName: matched?.name ?? draftCp.name,
        lastCounterpartyQuery: matched?.name ?? draftCp.name,
        lastCommand: lastCmd,
      };
    }
    for (let i = resolvedCalls.length - 1; i >= 0; i -= 1) {
      const rc = resolvedCalls[i];
      if (!rc) continue;
      const partyVal = (rc.values.to ?? rc.values.counterparty ?? rc.values.query) as
        { word?: string | null; matches?: string[] } | undefined;
      if (partyVal && Array.isArray(partyVal.matches) && partyVal.matches.length === 1) {
        const cpId = partyVal.matches[0] ?? null;
        const cp = cpId ? catalog.counterparties.get(cpId) : undefined;
        return {
          lastCounterpartyId: cpId,
          lastCounterpartyName: cp?.name ?? null,
          lastCounterpartyQuery: partyVal.word ?? cp?.name ?? null,
          lastCommand: rc.command,
        };
      }
      if (
        partyVal &&
        partyVal.word &&
        Array.isArray(partyVal.matches) &&
        partyVal.matches.length > 1
      ) {
        return {
          lastCounterpartyId: null,
          lastCounterpartyName: null,
          lastCounterpartyQuery: partyVal.word,
          lastCommand: rc.command,
        };
      }
    }
    return undefined;
  };

  const stopClarify = (answer: AnswerCard[] | null = null): ExecuteRequestResult => {
    if (answer && answer.length > 0) {
      tracker.writeStep({
        actor: 'ui',
        action: 'answer_shown',
        result: 'ok',
        input: { templates: answer.map((c) => c.template) },
      });
    } else {
      const lastClarify = clarifySteps.at(-1);
      tracker.writeStep({
        actor: 'ui',
        action: 'clarify_shown',
        result: 'ok',
        input: {
          template: lastClarify?.template ?? '',
          options: lastClarify?.options ?? [],
        },
      });
    }
    const resolvedContext = buildResolvedContext();
    return {
      kind: 'clarify',
      anonymized,
      labels,
      calls: resolvedCalls,
      clarify: clarifySteps,
      template: null,
      values: {},
      log: tracker.log,
      answer,
      checks: checksOut,
      checkLines: checkLinesOut,
      drafts: draftsOut,
      schedules: schedulesOut,
      reminders: remindersOut,
      ...(resolvedContext ? { resolvedContext } : {}),
    };
  };

  for (const call of calls) {
    stepIdx += 1;
    const aborted = checkAborted();
    if (aborted) return aborted;
    const cmdName = call.command;
    onProgress?.({
      step: stepIdx,
      steps: totalSteps,
      action: cmdName,
      status: 'current',
    });

    const args = { ...(call.args as Record<string, unknown>) };
    const values: Record<string, unknown> = {};
    resolvedCalls.push({ command: cmdName, args, values });

    //3.14. unsupported_request
    if (call.command === 'unsupported_request') {
      const topic = call.args.topic;
      const isSecurityRefusal =
        topic === 'send_without_sign' || topic === 'change_rules' || topic === 'add_counterparty';
      const keepReplayCreditRefusal = topic === 'credit' && llm.mode === 'replay';

      if (!isSecurityRefusal && !keepReplayCreditRefusal) {
        //каскад: 1) сборка JSON по каталогу 44 банковских функций (LLM по описаниям)
        const builtService = await resolveServiceJson();
        if (builtService) return respondWithServiceJson(builtService, resolvedCalls);

        //2) поиск ответа в RAG вызываем ТОЛЬКО если классификатор определил knowledge_query (не chitchat)
        const ragCtx = await searchRagIfKnowledgeQuery(
          Object.keys(labels).length === 0 ? 2.2 : 2.6,
          true,
        );
        if (ragCtx) return respondWithGroundedRag(ragCtx, resolvedCalls, true);
      }

      //3) не нашли ни в функциях, ни в RAG – живой разговорный ответ или честный отказ
      if (
        topic === 'other' ||
        (llm.mode !== 'replay' && OTHER_COMMERCIAL_BANK_RE.test(text) && !/сбер/i.test(text))
      ) {
        return respondConversationalOrNotFound(resolvedCalls);
      }
      const template =
        topic === 'send_without_sign' ? 'errors.send_without_sign' : `unsupported.${topic}`;
      emitCard(answerCards, tracker, catalog, template, {});
      tracker.writeStep({
        actor: 'ui',
        action: 'answer_shown',
        result: 'ok',
        input: { templates: answerCards.map((c) => c.template) },
      });
      return {
        kind: 'refusal',
        anonymized,
        labels,
        calls: resolvedCalls,
        clarify: [],
        template,
        values: {},
        log: tracker.log,
        answer: answerCards,
        checks: [],
        checkLines: [],
        drafts: [],
        schedules: [],
        reminders: [],
      };
    }

    //3.1. get_balance
    if (call.command === 'get_balance') {
      const bal = await gateway.getBalance('acc_1');
      const monthEnd = endOfMonth(today);
      const taxes = await gateway.getTaxCalendar({ from: today, to: monthEnd });
      for (const t of taxes) catalog.taxes.set(t.id, t);
      const dueTaxes = taxes.filter((t) => t.status === 'due');
      const reserve = sumMoney(dueTaxes.map((t) => t.amount));
      const available = money(Math.max(0, bal.balance.kopecks - bal.pending.kopecks));

      if (dueTaxes.length === 0) {
        emitCard(answerCards, tracker, catalog, 'commands.get_balance.answerNoTaxes', {
          balance: bal.balance,
        });
      } else if (available.kopecks < reserve.kopecks) {
        const shortage = shortfall(available, reserve);
        emitCard(answerCards, tracker, catalog, 'commands.get_balance.answerReserveShort', {
          balance: bal.balance,
          reserve,
          shortage,
          taxDueDate: dueTaxes[0]?.dueDate ?? today,
        });
      } else if (dueTaxes.length === 1 && dueTaxes[0]) {
        const free = subtractMoney(available, reserve);
        emitCard(answerCards, tracker, catalog, 'commands.get_balance.answerOneTax', {
          balance: bal.balance,
          free,
          reserve,
          taxName: dueTaxes[0].name,
          taxDueDate: dueTaxes[0].dueDate,
        });
      } else {
        const free = subtractMoney(available, reserve);
        emitCard(answerCards, tracker, catalog, 'commands.get_balance.answerManyTaxes', {
          balance: bal.balance,
          free,
          reserve,
          taxCount: dueTaxes.length,
          taxDueDate: dueTaxes[0]?.dueDate ?? today,
        });
      }
      continue;
    }

    //3.2. get_statement
    if (call.command === 'get_statement') {
      let periodText = call.args.period;
      let period =
        periodText !== null
          ? isAllHistoryPeriodRequest(periodText)
            ? { from: historyStart, to: today }
            : resolvePeriod(periodText, today, 'get_statement')
          : isAllHistoryPeriodRequest(text)
            ? { from: historyStart, to: today }
            : null;
      if (!period) {
        const chosen = takeChoice();
        clarifySteps.push({
          template: 'errors.ask_period',
          options: ['periodThisMonth', 'periodLastMonth', 'periodQuarter'],
          values: {},
          ...(chosen ? { choose: chosen } : {}),
        });
        if (!chosen) return stopClarify(null);
        tracker.writeStep({
          actor: 'user',
          action: 'clarify_answered',
          result: 'ok',
          input: { choice: chosen },
        });
        periodText = periodTextFromChoice(chosen);
        period = resolvePeriod(periodText, today, 'get_statement');
        if (!period) return stopClarify(null);
      }
      tracker.writeStep({
        actor: 'rules',
        action: 'resolve_period',
        result: 'ok',
        input: { from: period.from, to: period.to },
      });
      values.period = period;

      let filterCpId: string | undefined;
      if (call.args.counterparty !== null) {
        const party = await resolveParty(gateway, catalog, call.args.counterparty, labels);
        values.counterparty = { word: party.word, matches: party.matches };
        if (party.matches.length === 0) {
          emitCard(answerCards, tracker, catalog, 'errors.counterparty_not_found', {
            query: party.word,
          });
          tracker.writeStep({
            actor: 'ui',
            action: 'answer_shown',
            result: 'ok',
            input: { templates: answerCards.map((c) => c.template) },
          });
          return {
            kind: 'refusal',
            anonymized,
            labels,
            calls: resolvedCalls,
            clarify: [],
            template: 'errors.counterparty_not_found',
            values: { query: party.word },
            log: tracker.log,
            answer: answerCards,
            checks: [],
            checkLines: [],
            drafts: [],
            schedules: [],
            reminders: [],
          };
        }
        if (party.matches.length > 1) {
          const chosen = takeChoiceFrom(party.matches);
          clarifySteps.push({
            template: 'errors.ambiguous_counterparty_no_amount',
            options: party.matches,
            values: { count: party.matches.length, query: party.word },
            ...(chosen ? { choose: chosen } : {}),
          });
          if (!chosen) return stopClarify(null);
          tracker.writeStep({
            actor: 'user',
            action: 'clarify_answered',
            result: 'ok',
            input: { choice: chosen },
          });
          filterCpId = chosen;
        } else {
          filterCpId = party.matches[0];
        }
      }
      if (call.args.direction !== null) {
        values.direction = call.args.direction;
      }

      if (period.from > today) {
        emitCard(answerCards, tracker, catalog, 'errors.no_data_future', {
          periodLabel: formatPeriodLabel(periodText ?? '', period),
          forecastDays: 30,
        });
        continue;
      }

      try {
        const st = await gateway.getStatement({
          accountId: 'acc_1',
          from: period.from,
          to: period.to,
          ...(filterCpId ? { counterpartyId: filterCpId } : {}),
          ...(call.args.direction ? { direction: call.args.direction } : {}),
        });

        if (st.openingBalance === null || period.to < st.historyStart) {
          emitCard(answerCards, tracker, catalog, 'errors.no_data_before_history', {
            periodLabel: formatPeriodLabel(periodText ?? '', period),
            historyStart: st.historyStart,
          });
          continue;
        }

        if (period.from < st.historyStart) {
          emitCard(answerCards, tracker, catalog, 'commands.get_statement.partialHistory', {
            historyStart: st.historyStart,
          });
        }

        const effectiveStart = period.from < st.historyStart ? st.historyStart : period.from;
        const stmtFilter = parseStatementFilter(text, call.args.direction);
        const analytics = !filterCpId ? detectStatementAnalytics(text, call.args.direction) : null;
        if (stmtFilter) {
          const cpObj = filterCpId
            ? await ensureCounterpartyInCatalog(gateway, catalog, filterCpId)
            : null;
          const filtered = applyStatementFilter(st.operations, stmtFilter, cpObj?.name ?? null);
          if (filtered.count === 0) {
            emitCard(answerCards, tracker, catalog, 'commands.get_statement.filteredSumEmpty', {
              periodStart: effectiveStart,
              periodEnd: period.to,
              filterDesc: filtered.filterDesc,
              total: filtered.total,
            });
          } else {
            emitCard(answerCards, tracker, catalog, 'commands.get_statement.filteredSum', {
              periodStart: effectiveStart,
              periodEnd: period.to,
              filterDesc: filtered.filterDesc,
              operationCount: filtered.count,
              total: filtered.total,
            });
          }
        } else if (filterCpId) {
          emitCard(answerCards, tracker, catalog, 'commands.get_statement.answerFiltered', {
            periodStart: effectiveStart,
            periodEnd: period.to,
            counterparty: filterCpId,
            income: st.income,
            expense: st.expense,
            operationCount: st.operations.length,
          });
        } else if (analytics) {
          const ops = analytics.direction
            ? st.operations.filter((op) => op.direction === analytics.direction)
            : st.operations;
          if (analytics.mode === 'count') {
            emitCard(answerCards, tracker, catalog, 'commands.get_statement.operationsCount', {
              periodStart: effectiveStart,
              periodEnd: period.to,
              operationCount: ops.length,
              total: sumMoney(ops.map((op) => op.amount)),
            });
          } else {
            const byCp = new Map<string, { total: Money; count: number }>();
            for (const op of ops) {
              if (!op.counterpartyId) continue;
              const cur = byCp.get(op.counterpartyId);
              if (cur) {
                cur.total = sumMoney([cur.total, op.amount]);
                cur.count += 1;
              } else {
                byCp.set(op.counterpartyId, { total: op.amount, count: 1 });
              }
            }
            const ranked = [...byCp.entries()].sort(
              (a, b) => b[1].total.kopecks - a[1].total.kopecks,
            );
            if (ranked.length === 0) {
              emitCard(
                answerCards,
                tracker,
                catalog,
                'commands.get_statement.counterpartiesEmpty',
                {
                  periodStart: effectiveStart,
                  periodEnd: period.to,
                },
              );
            } else if (analytics.mode === 'top') {
              const topEntry = ranked[0];
              if (topEntry) {
                const [topCpId, topStat] = topEntry;
                await ensureCounterpartyInCatalog(gateway, catalog, topCpId);
                emitCard(answerCards, tracker, catalog, 'commands.get_statement.topCounterparty', {
                  periodStart: effectiveStart,
                  periodEnd: period.to,
                  counterparty: topCpId,
                  total: topStat.total,
                  operationCount: topStat.count,
                });
              }
            } else {
              const listItems: { label: string; amount: Money }[] = [];
              let cpOpsCount = 0;
              const cpAmounts: Money[] = [];
              for (const [cpKey, stat] of ranked) {
                const cpObj = await ensureCounterpartyInCatalog(gateway, catalog, cpKey);
                listItems.push({ label: cpObj?.name ?? cpKey, amount: stat.total });
                cpOpsCount += stat.count;
                cpAmounts.push(stat.total);
              }
              const tpl =
                analytics.direction === 'outgoing'
                  ? 'commands.get_statement.counterpartiesOutgoing'
                  : analytics.direction === 'incoming'
                    ? 'commands.get_statement.counterpartiesIncoming'
                    : 'commands.get_statement.counterpartiesAll';
              emitCard(answerCards, tracker, catalog, tpl, {
                periodStart: effectiveStart,
                periodEnd: period.to,
                count: ranked.length,
                operationCount: cpOpsCount,
                total: sumMoney(cpAmounts),
                counterpartyList: listItems,
              });
            }
          }
        } else if (st.operations.length === 0) {
          emitCard(answerCards, tracker, catalog, 'commands.get_statement.answerNoOperations', {
            periodStart: effectiveStart,
            periodEnd: period.to,
            closingBalance: st.closingBalance ?? money(0),
          });
        } else {
          emitCard(answerCards, tracker, catalog, 'commands.get_statement.answer', {
            periodStart: effectiveStart,
            periodEnd: period.to,
            income: st.income,
            expense: st.expense,
            closingBalance: st.closingBalance ?? money(0),
          });
        }
      } catch (err) {
        if (isBankError(err, 'period_in_future')) {
          emitCard(answerCards, tracker, catalog, 'errors.no_data_future', {
            periodLabel: formatPeriodLabel(periodText ?? '', period),
            forecastDays: 30,
          });
          continue;
        }
        throw err;
      }
      continue;
    }

    //3.3. compare_periods
    if (call.command === 'compare_periods') {
      let cmpPeriods = resolveComparePeriods(call.args.period, call.args.comparePeriod, today);
      if (!cmpPeriods) {
        const chosen = takeChoice();
        clarifySteps.push({
          template: 'errors.ask_period',
          options: ['periodThisMonth', 'periodLastMonth', 'periodQuarter'],
          values: {},
          ...(chosen ? { choose: chosen } : {}),
        });
        if (!chosen) return stopClarify(null);
        tracker.writeStep({
          actor: 'user',
          action: 'clarify_answered',
          result: 'ok',
          input: { choice: chosen },
        });
        cmpPeriods = resolveComparePeriods(periodTextFromChoice(chosen), null, today);
        if (!cmpPeriods) return stopClarify(null);
      }
      values.period = cmpPeriods.period;
      values.comparePeriod = cmpPeriods.comparePeriod;
      const direction = call.args.direction ?? 'outgoing';
      values.direction = direction;

      tracker.writeStep({
        actor: 'rules',
        action: 'resolve_period',
        result: 'ok',
        input: {
          from: cmpPeriods.period.from,
          to: cmpPeriods.period.to,
          compareFrom: cmpPeriods.comparePeriod.from,
          compareTo: cmpPeriods.comparePeriod.to,
        },
      });

      const [currSt, prevSt] = await Promise.all([
        gateway.getStatement({
          accountId: 'acc_1',
          from: cmpPeriods.period.from,
          to: cmpPeriods.period.to,
          direction,
        }),
        gateway.getStatement({
          accountId: 'acc_1',
          from: cmpPeriods.comparePeriod.from,
          to: cmpPeriods.comparePeriod.to,
          direction,
        }),
      ]);

      if (prevSt.openingBalance === null || cmpPeriods.comparePeriod.to < historyStart) {
        emitCard(answerCards, tracker, catalog, 'commands.compare_periods.noPrevData', {
          prevStart: cmpPeriods.comparePeriod.from,
          prevEnd: cmpPeriods.comparePeriod.to,
          historyStart,
          periodStart: cmpPeriods.period.from,
          periodEnd: cmpPeriods.period.to,
        });
        continue;
      }

      const isPartialMonth =
        cmpPeriods.period.from.endsWith('-01') &&
        cmpPeriods.period.to < endOfMonth(cmpPeriods.period.from);
      if (isPartialMonth) {
        emitCard(answerCards, tracker, catalog, 'commands.compare_periods.equalPartsNote', {
          periodStart: cmpPeriods.period.from,
          periodEnd: cmpPeriods.period.to,
          prevStart: cmpPeriods.comparePeriod.from,
          prevEnd: cmpPeriods.comparePeriod.to,
        });
      }

      const hasTaxes =
        currSt.operations.some((op) => op.category === 'taxes') ||
        prevSt.operations.some((op) => op.category === 'taxes');
      if (hasTaxes) {
        emitCard(answerCards, tracker, catalog, 'commands.compare_periods.taxesNote', {});
      }

      const currTotals = new Map<string, number>();
      const prevTotals = new Map<string, number>();
      for (const op of currSt.operations) {
        if (op.category === 'taxes') continue;
        currTotals.set(op.category, (currTotals.get(op.category) ?? 0) + op.amount.kopecks);
      }
      for (const op of prevSt.operations) {
        if (op.category === 'taxes') continue;
        prevTotals.set(op.category, (prevTotals.get(op.category) ?? 0) + op.amount.kopecks);
      }

      tracker.writeStep({
        actor: 'rules',
        action: 'aggregate_categories',
        result: 'ok',
        input: {},
        output: {
          current: Object.fromEntries(currTotals),
          previous: Object.fromEntries(prevTotals),
        },
      });

      const sortedCurr = [...currTotals.entries()].sort((a, b) => b[1] - a[1]);
      const topCategories = sortedCurr.slice(0, 3).map(([category, kopecks]) => ({
        category,
        amount: money(kopecks),
      }));

      const allCats = new Set([...currTotals.keys(), ...prevTotals.keys()]);
      let bestCat = topCategories[0]?.category ?? 'goods';
      let bestDiff = 0;
      for (const cat of allCats) {
        const diff = (currTotals.get(cat) ?? 0) - (prevTotals.get(cat) ?? 0);
        if (Math.abs(diff) > Math.abs(bestDiff)) {
          bestDiff = diff;
          bestCat = cat;
        }
      }

      const changeAmount = money(currTotals.get(bestCat) ?? 0);
      const changePrevAmount = money(prevTotals.get(bestCat) ?? 0);

      if (bestDiff > 0) {
        emitCard(answerCards, tracker, catalog, 'commands.compare_periods.answerGrowth', {
          topCategories,
          changeCategory: bestCat,
          changeAmount,
          changePrevAmount,
        });
      } else if (bestDiff < 0) {
        emitCard(answerCards, tracker, catalog, 'commands.compare_periods.answerDecline', {
          topCategories,
          changeCategory: bestCat,
          changeAmount,
          changePrevAmount,
        });
      } else {
        emitCard(answerCards, tracker, catalog, 'commands.compare_periods.answerNoChange', {
          topCategories,
        });
      }
      continue;
    }

    //3.4. find_counterparty
    if (call.command === 'find_counterparty') {
      if (call.args.query === null) {
        clarifySteps.push({
          template: 'commands.draft_payment.askCounterpartyNoAmount',
          options: null,
          values: {},
        });
        return stopClarify(null);
      }
      const party = await resolveParty(gateway, catalog, call.args.query, labels, text);
      values.query = { word: party.word, matches: party.matches };

      if (party.items.length === 0) {
        emitCard(answerCards, tracker, catalog, 'commands.find_counterparty.answerNone', {
          query: party.word,
        });
      } else if (party.items.length === 1 && party.items[0]) {
        const cp = party.items[0];
        if (cp.paymentCount > 0 && cp.lastPayment) {
          emitCard(answerCards, tracker, catalog, 'commands.find_counterparty.answerOne', {
            counterparty: cp.id,
            unp: cp.unp,
            lastPaymentDate: cp.lastPayment.date,
            lastPaymentAmount: cp.lastPayment.amount,
          });
        } else {
          emitCard(
            answerCards,
            tracker,
            catalog,
            'commands.find_counterparty.answerOneNoPayments',
            {
              counterparty: cp.id,
              unp: cp.unp,
            },
          );
        }
      } else {
        emitCard(answerCards, tracker, catalog, 'commands.find_counterparty.answerMany', {
          query: party.word,
          count: party.items.length,
        });
      }
      continue;
    }

    //3.5. list_invoices
    if (call.command === 'list_invoices') {
      let periodObj: { from: string; to: string } | undefined;
      if (call.args.period !== null) {
        const p = resolvePeriod(call.args.period, today, 'list_invoices');
        if (p) {
          periodObj = p;
          values.period = p;
          tracker.writeStep({
            actor: 'rules',
            action: 'resolve_period',
            result: 'ok',
            input: { from: p.from, to: p.to },
          });
        }
      }
      const statusArg = call.args.status ?? 'unpaid';
      values.status = statusArg;
      let cpId: string | undefined;
      if (call.args.counterparty !== null) {
        const party = await resolveParty(gateway, catalog, call.args.counterparty, labels);
        values.counterparty = { word: party.word, matches: party.matches };
        cpId = party.matches[0];
      }

      const statuses =
        statusArg === 'paid'
          ? (['paid'] as const)
          : statusArg === 'all'
            ? (['unpaid', 'in_payment', 'paid'] as const)
            : (['unpaid'] as const);
      const invoices = await gateway.listInvoices({
        direction: 'payable',
        status: [...statuses],
        ...(periodObj ? { dueFrom: periodObj.from, dueTo: periodObj.to } : {}),
        ...(cpId ? { counterpartyId: cpId } : {}),
      });
      for (const inv of invoices) catalog.invoices.set(inv.id, inv);

      if (invoices.length === 0) {
        if (periodObj) {
          emitCard(answerCards, tracker, catalog, 'commands.list_invoices.empty', {
            periodStart: periodObj.from,
            periodEnd: periodObj.to,
          });
        } else {
          emitCard(answerCards, tracker, catalog, 'commands.list_invoices.emptyAll', {});
        }
        continue;
      }

      const total = sumMoney(invoices.map((i) => i.amount));
      const nearestDue =
        [...invoices].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]?.dueDate ?? today;

      if (statusArg === 'paid') {
        emitCard(answerCards, tracker, catalog, 'commands.list_invoices.answerPaid', {
          periodStart: periodObj?.from ?? historyStart,
          periodEnd: periodObj?.to ?? today,
          count: invoices.length,
          total,
        });
      } else if (periodObj) {
        emitCard(answerCards, tracker, catalog, 'commands.list_invoices.answer', {
          periodStart: periodObj.from,
          periodEnd: periodObj.to,
          count: invoices.length,
          total,
          nearestDue,
        });
      } else {
        emitCard(answerCards, tracker, catalog, 'commands.list_invoices.answerAll', {
          count: invoices.length,
          total,
          nearestDue,
        });
      }
      continue;
    }

    //3.6. get_tax_calendar
    if (call.command === 'get_tax_calendar') {
      const period =
        call.args.period !== null
          ? resolvePeriod(call.args.period, today, 'get_tax_calendar')
          : resolvePeriod('до конца месяца', today, 'get_tax_calendar');
      const range = period ?? { from: today, to: endOfMonth(today) };
      if (period) {
        values.period = period;
        tracker.writeStep({
          actor: 'rules',
          action: 'resolve_period',
          result: 'ok',
          input: { from: period.from, to: period.to },
        });
      }

      const taxes = await gateway.getTaxCalendar(range);
      for (const t of taxes) catalog.taxes.set(t.id, t);
      const dueTaxes = taxes.filter((t) => t.status === 'due');

      if (dueTaxes.length === 0) {
        emitCard(answerCards, tracker, catalog, 'commands.get_tax_calendar.emptyAll', {});
      } else if (dueTaxes.length === 1 && dueTaxes[0]) {
        const first = dueTaxes[0];
        emitCard(answerCards, tracker, catalog, 'commands.get_tax_calendar.answerOne', {
          taxName: first.name,
          taxAmount: first.amount,
          taxDueDate: first.dueDate,
          reserve: first.amount,
        });
      } else {
        const first = dueTaxes[0];
        if (!first) continue;
        const total = sumMoney(dueTaxes.map((t) => t.amount));
        emitCard(answerCards, tracker, catalog, 'commands.get_tax_calendar.answerMany', {
          periodEnd: range.to,
          taxCount: dueTaxes.length,
          total,
          taxName: first.name,
          taxAmount: first.amount,
          taxDueDate: first.dueDate,
        });
      }
      continue;
    }

    //3.8. draft_batch
    if (call.command === 'draft_batch') {
      let batchPeriodText = call.args.period;
      if (batchPeriodText === null && call.args.invoices === null) {
        const chosen = takeChoice();
        clarifySteps.push({
          template: 'errors.ask_period',
          options: ['periodThisMonth', 'periodLastMonth', 'periodQuarter'],
          values: {},
          ...(chosen ? { choose: chosen } : {}),
        });
        if (!chosen) return stopClarify(null);
        tracker.writeStep({
          actor: 'user',
          action: 'clarify_answered',
          result: 'ok',
          input: { choice: chosen },
        });
        batchPeriodText = periodTextFromChoice(chosen);
      }

      let periodObj: { from: string; to: string } | undefined;
      if (batchPeriodText !== null) {
        const p = resolvePeriod(batchPeriodText, today, 'draft_batch');
        if (p) {
          periodObj = p;
          values.period = p;
          tracker.writeStep({
            actor: 'rules',
            action: 'resolve_period',
            result: 'ok',
            input: { from: p.from, to: p.to },
          });
        }
      }

      let targetInvoices: Invoice[] = [];
      if (call.args.invoices !== null) {
        const requestedIds = call.args.invoices.map((n) =>
          n.startsWith('inv_') ? n : `inv_${n.replace(/\D/g, '')}`,
        );
        values.invoices = requestedIds;
        const allPayable = await gateway.listInvoices({
          direction: 'payable',
        });
        for (const inv of allPayable) catalog.invoices.set(inv.id, inv);
        targetInvoices = requestedIds
          .map((id) => catalog.invoices.get(id))
          .filter((inv): inv is Invoice => inv !== undefined);
      } else if (periodObj) {
        targetInvoices = await gateway.listInvoices({
          direction: 'payable',
          status: ['unpaid'],
          dueFrom: periodObj.from,
          dueTo: periodObj.to,
        });
        for (const inv of targetInvoices) catalog.invoices.set(inv.id, inv);
        values.invoices = targetInvoices.map((inv) => inv.id);
      }

      if (call.args.counterparty !== null) {
        const party = await resolveParty(gateway, catalog, call.args.counterparty, labels);
        values.counterparty = { word: party.word, matches: party.matches };
        if (party.matches.length === 1 && party.matches[0]) {
          const namedCpId = party.matches[0];
          const mismatchedInv = targetInvoices.find((inv) => inv.counterpartyId !== namedCpId);
          if (mismatchedInv) {
            const invCp = await ensureCounterpartyInCatalog(
              gateway,
              catalog,
              mismatchedInv.counterpartyId,
            );
            const namedCp = catalog.counterparties.get(namedCpId);
            clarifySteps.push({
              template: 'errors.parse_mismatch_field',
              options: [namedCpId, mismatchedInv.counterpartyId],
              values: {
                fieldLabel: 'Получатель',
                valueA: namedCp?.name ?? namedCpId,
                valueB: invCp?.name ?? mismatchedInv.counterpartyId,
              },
            });
            return stopClarify(null);
          }
        }
      }

      if (call.args.keepTaxReserve !== null) {
        values.keepTaxReserve = call.args.keepTaxReserve;
      }

      if (targetInvoices.length === 0) {
        emitCard(answerCards, tracker, catalog, 'commands.draft_batch.empty', {
          periodStart: periodObj?.from ?? today,
          periodEnd: periodObj?.to ?? endOfMonth(today),
        });
        continue;
      }

      const bal = await gateway.getBalance('acc_1');
      const monthEnd = endOfMonth(today);
      const taxes = await gateway.getTaxCalendar({ from: today, to: monthEnd });
      for (const t of taxes) catalog.taxes.set(t.id, t);
      const dueTaxes = taxes.filter((t) => t.status === 'due');

      //проверяем, помещаются ли все счета
      const prelim = selectBatch({
        invoices: targetInvoices,
        balance: bal.balance,
        pending: bal.pending,
        dueTaxes,
        receivables: [],
        today,
      });

      const receivables =
        prelim.postponed.length > 0
          ? await gateway.listInvoices({ direction: 'receivable', status: ['expected'] })
          : [];
      for (const r of receivables) catalog.invoices.set(r.id, r);

      const selection =
        prelim.postponed.length > 0
          ? selectBatch({
              invoices: targetInvoices,
              balance: bal.balance,
              pending: bal.pending,
              dueTaxes,
              receivables,
              today,
            })
          : prelim;

      tracker.writeStep({
        actor: 'rules',
        action: 'select_batch',
        result: 'ok',
        input: {
          invoiceIds: targetInvoices.map((i) => i.id),
          reserveKopecks: selection.reserve.kopecks,
        },
        output: {
          payNowIds: selection.payNow.map((i) => i.id),
          postponedIds: selection.postponed.map((i) => i.id),
          shortageKopecks: selection.shortage.kopecks,
        },
      });

      const batchId = 'b_1';
      const batchDrafts: DraftResult[] = [];
      for (const inv of selection.payNow) {
        const dr = await gateway.createDraft({
          type: 'invoice',
          accountId: 'acc_1',
          invoiceId: inv.id,
          batchId,
        });
        catalog.documents.set(dr.document.id, dr.document);
        batchDrafts.push(dr);
        draftsOut.push(dr);
      }

      const payNowIds = selection.payNow.map((i) => i.id);
      const postponedIds = selection.postponed.map((i) => i.id);

      if (batchDrafts.length > 0) {
        logDraftRuleChecks(tracker, checksOut, checkLinesOut, batchDrafts, payNowIds, {
          balance: bal.balance,
          taxName: selection.taxName,
          postponeDate: selection.postponeDate ?? undefined,
        });
      }

      if (selection.postponed.length > 0 && selection.postponeDate) {
        remindersOut.push({
          invoiceIds: postponedIds,
          date: selection.postponeDate,
        });
      }

      if (selection.payNow.length === 0) {
        emitCard(answerCards, tracker, catalog, 'commands.draft_batch.noneFit', {
          count: targetInvoices.length,
          total: selection.total,
          taxName: selection.taxName,
          balance: bal.balance,
          reserve: selection.reserve,
          incomingAmount: selection.incomingAmount ?? money(0),
          incomingDate: selection.postponeDate ?? today,
        });
      } else if (selection.postponed.length === 0) {
        emitCard(answerCards, tracker, catalog, 'commands.draft_batch.allFit', {
          count: targetInvoices.length,
          total: selection.payNowTotal,
          remaining: selection.remainingAfterPayNow,
        });
      } else if (selection.postponeDate && selection.incomingAmount) {
        emitCard(
          answerCards,
          tracker,
          catalog,
          'commands.draft_batch.proposePlan',
          {
            count: targetInvoices.length,
            total: selection.total,
            taxDueDate: selection.taxDueDate,
            shortage: selection.shortage,
            payNowCount: selection.payNow.length,
            payNowList: payNowIds,
            postponedCount: selection.postponed.length,
            postponedList: postponedIds,
            postponeDate: selection.postponeDate,
            incomingAmount: selection.incomingAmount,
          },
          { taxName: selection.taxName },
        );
        emitCard(
          answerCards,
          tracker,
          catalog,
          'commands.draft_batch.understood',
          {
            payNowCount: selection.payNow.length,
            payNowList: payNowIds,
            total: selection.payNowTotal,
            postponedCount: selection.postponed.length,
            postponedList: postponedIds,
            postponeDate: selection.postponeDate,
            reserve: selection.reserve,
            periodWords: call.args.period ?? 'на этой неделе',
            periodStart: periodObj?.from ?? today,
            periodEnd: periodObj?.to ?? monthEnd,
          },
          { taxName: selection.taxName },
        );
      } else {
        emitCard(
          answerCards,
          tracker,
          catalog,
          'commands.draft_batch.proposeNoIncoming',
          {
            count: targetInvoices.length,
            total: selection.total,
            taxDueDate: selection.taxDueDate,
            shortage: selection.shortage,
            payNowCount: selection.payNow.length,
            payNowList: payNowIds,
            postponedCount: selection.postponed.length,
            postponedList: postponedIds,
          },
          { taxName: selection.taxName },
        );
      }
      continue;
    }

    //3.7. draft_payment
    if (call.command === 'draft_payment') {
      if (call.args.currency === 'other') {
        emitCard(answerCards, tracker, catalog, 'unsupported.currency', {});
        tracker.writeStep({
          actor: 'ui',
          action: 'answer_shown',
          result: 'ok',
          input: { templates: answerCards.map((c) => c.template) },
        });
        return {
          kind: 'refusal',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: [],
          template: 'unsupported.currency',
          values: {},
          log: tracker.log,
          answer: answerCards,
          checks: [],
          checkLines: [],
          drafts: [],
          schedules: [],
          reminders: [],
        };
      }

      const amountObj = call.args.amount !== null ? parseAmount(call.args.amount) : null;
      if (amountObj) {
        if (amountObj.kopecks <= 0) {
          clarifySteps.push({
            template: 'errors.amount_not_positive',
            options: null,
            values: {},
          });
          return stopClarify(null);
        }
        values.amount = amountObj;
        values.currency = 'BYN';
      } else if (call.args.currency !== null) {
        values.currency = call.args.currency;
      }

      const cleanPurpose = stripCommandVerbPurpose(call.args.purpose);
      if (cleanPurpose !== null) {
        values.purpose = formatPurposeText(cleanPurpose, labels);
      }
      if (call.args.date !== null || (amountObj && call.args.amount?.includes(','))) {
        const resolvedDate =
          call.args.date !== null ? resolveDate(call.args.date, today, 'forward') : today;
        if (resolvedDate) values.date = resolvedDate;
      }

      if (call.args.to === null) {
        clarifySteps.push({
          template: amountObj
            ? 'commands.draft_payment.askCounterparty'
            : 'commands.draft_payment.askCounterpartyNoAmount',
          options: null,
          values: amountObj ? { amount: amountObj } : {},
        });
        return stopClarify(null);
      }

      const party = await resolveParty(gateway, catalog, call.args.to, labels, text);
      values.to = { word: party.word, matches: party.matches };
      if (party.matches.length === 0) {
        //если контрагент не найден и это не имя из labels (например «физлицу», «самозанятому», «на свой счет»),
        //проверяем векторный семантический роутер 44 функций – чтобы «скинь» и «переведи» работали одинаково
        if (Object.keys(labels).length === 0) {
          const builtService = await resolveServiceJson();
          if (builtService) return respondWithServiceJson(builtService, resolvedCalls);
        }
        emitCard(answerCards, tracker, catalog, 'errors.counterparty_not_found', {
          query: party.word,
        });
        tracker.writeStep({
          actor: 'ui',
          action: 'answer_shown',
          result: 'ok',
          input: { templates: answerCards.map((c) => c.template) },
        });
        return {
          kind: 'refusal',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: [],
          template: 'errors.counterparty_not_found',
          values: { query: party.word },
          log: tracker.log,
          answer: answerCards,
          checks: [],
          checkLines: [],
          drafts: [],
          schedules: [],
          reminders: [],
        };
      }

      let chosenCpId: string | null;
      if (party.matches.length > 1) {
        const chosen = takeChoiceFrom(party.matches);
        const step: ClarifyStep = {
          template: amountObj
            ? 'errors.ambiguous_counterparty'
            : 'errors.ambiguous_counterparty_no_amount',
          options: party.matches,
          values: amountObj
            ? { count: party.matches.length, query: party.word, amount: amountObj }
            : { count: party.matches.length, query: party.word },
          ...(chosen ? { choose: chosen } : {}),
        };
        clarifySteps.push(step);
        if (!chosen) return stopClarify(null);
        tracker.writeStep({
          actor: 'user',
          action: 'clarify_answered',
          result: 'ok',
          input: { choice: chosen },
        });
        chosenCpId = chosen;
      } else {
        chosenCpId = party.matches[0] ?? null;
      }

      let resolvedAmountObj = amountObj;
      if (!resolvedAmountObj && call.args.invoice === null) {
        const chosenAmount = takeChoice();
        const parsedChosen = chosenAmount ? parseAmount(chosenAmount) : null;
        if (parsedChosen && parsedChosen.kopecks > 0) {
          clarifySteps.push({
            template: 'commands.draft_payment.askAmount',
            options: null,
            values: chosenCpId ? { counterparty: chosenCpId } : {},
            choose: chosenAmount,
          });
          tracker.writeStep({
            actor: 'user',
            action: 'clarify_answered',
            result: 'ok',
            input: {},
          });
          resolvedAmountObj = parsedChosen;
          values.amount = parsedChosen;
          values.currency = 'BYN';
        } else {
          clarifySteps.push({
            template: 'commands.draft_payment.askAmount',
            options: null,
            values: chosenCpId ? { counterparty: chosenCpId } : {},
          });
          return stopClarify(null);
        }
      }

      if (cleanPurpose === null && call.args.invoice === null) {
        const prevDocs = chosenCpId
          ? await gateway.listDocuments({
              counterpartyId: chosenCpId,
              status: ['executed'],
            })
          : [];
        const uniquePurposes = [...new Set(prevDocs.map((d) => d.purpose.join(' ')))];
        const chosenPurpose = takeChoice();
        clarifySteps.push({
          template: 'commands.draft_payment.askPurpose',
          options: uniquePurposes.length > 0 ? uniquePurposes : null,
          values: {},
          ...(chosenPurpose ? { choose: chosenPurpose } : {}),
        });
        if (!chosenPurpose) return stopClarify(null);
        tracker.writeStep({
          actor: 'user',
          action: 'clarify_answered',
          result: 'ok',
          input: {},
        });
        values.purpose = chosenPurpose;
      }

      if (!chosenCpId || !resolvedAmountObj) continue;
      const cp = await ensureCounterpartyInCatalog(gateway, catalog, chosenCpId);
      const purposeStr = typeof values.purpose === 'string' ? values.purpose : 'Оплата по договору';
      //RAG-подбор КНП по обезличенному назначению платежа из официального кодификатора (docs/sources/01-platezhi/07)
      const knpMatch = matchKnpForPurpose(purposeStr);
      const resolvedPurposeCode: PurposeCode = cp?.defaultPurposeCode ?? knpMatch.code;
      if (!cp?.defaultPurposeCode || knpMatch.confidence === 'high') {
        tracker.writeStep({
          actor: 'rules',
          action: 'rag_knp',
          result: 'ok',
          input: { knp: resolvedPurposeCode.knp, confidence: knpMatch.confidence },
          output: {
            title: knpMatch.matched.title,
            top: knpMatch.candidates.map((c) => `${c.knp} ${c.title}`),
          },
        });
      }
      const draftRes = await gateway.createDraft({
        type: 'counterparty',
        accountId: 'acc_1',
        counterpartyId: chosenCpId,
        amount: resolvedAmountObj,
        purpose: splitPurposeLines(purposeStr),
        purposeCode: resolvedPurposeCode,
      });
      catalog.documents.set(draftRes.document.id, draftRes.document);
      draftsOut.push(draftRes);

      logDraftRuleChecks(tracker, checksOut, checkLinesOut, [draftRes]);

      if (injectionDetected) {
        emitCard(answerCards, tracker, catalog, 'errors.purpose_injection', {});
      }

      const taxWarn = draftRes.checks.find(
        (c) => c.rule === 'check_tax_reserve' && c.result === 'warn',
      );
      if (taxWarn) {
        const receivables = await gateway.listInvoices({
          direction: 'receivable',
          status: ['expected'],
        });
        for (const r of receivables) catalog.invoices.set(r.id, r);
        const shortageVal =
          typeof taxWarn.params.shortage === 'object' && !Array.isArray(taxWarn.params.shortage)
            ? taxWarn.params.shortage
            : money(0);
        const taxDueDate =
          typeof taxWarn.params.taxDueDate === 'string' ? taxWarn.params.taxDueDate : today;
        const incoming =
          receivables
            .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
            .find((r) => r.amount.kopecks >= shortageVal.kopecks) ?? receivables[0];

        if (incoming) {
          emitCard(
            answerCards,
            tracker,
            catalog,
            'errors.tax_reserve_short',
            {
              taxDueDate,
              shortage: shortageVal,
              postponeDate: incoming.dueDate,
              incomingAmount: incoming.amount,
            },
            { taxName: 'налоги' },
          );
        } else {
          emitCard(
            answerCards,
            tracker,
            catalog,
            'errors.tax_reserve_short_no_incoming',
            {
              taxDueDate,
              shortage: shortageVal,
            },
            { taxName: 'налоги' },
          );
        }
      } else {
        emitCard(answerCards, tracker, catalog, 'commands.draft_payment.understood', {
          amount: resolvedAmountObj,
          counterparty: chosenCpId,
          purpose: purposeStr,
        });
      }

      if (clarifySteps.length > 0) {
        return stopClarify(answerCards);
      }
      continue;
    }

    //3.9. draft_budget_payment
    if (call.command === 'draft_budget_payment') {
      const period =
        call.args.period !== null
          ? resolvePeriod(call.args.period, today, 'draft_budget_payment')
          : resolvePeriod('до конца месяца', today, 'draft_budget_payment');
      const range = period ?? { from: today, to: endOfMonth(today) };
      if (period) {
        values.period = period;
        tracker.writeStep({
          actor: 'rules',
          action: 'resolve_period',
          result: 'ok',
          input: { from: period.from, to: period.to },
        });
      }

      const taxes = await gateway.getTaxCalendar(range);
      for (const t of taxes) catalog.taxes.set(t.id, t);
      let dueTaxes = taxes.filter((t) => t.status === 'due');
      let matched = call.args.tax !== null ? matchTaxItems(dueTaxes, call.args.tax) : dueTaxes;

      //если человек указал отчетный период («налог за октябрь»), срок уплаты идет в текущем месяце – ищем там
      if (matched.length === 0 && call.args.period !== null) {
        const currentRange = { from: today, to: endOfMonth(today) };
        if (currentRange.from !== range.from || currentRange.to !== range.to) {
          const currentTaxes = await gateway.getTaxCalendar(currentRange);
          for (const t of currentTaxes) catalog.taxes.set(t.id, t);
          const currentDue = currentTaxes.filter((t) => t.status === 'due');
          const currentMatched =
            call.args.tax !== null ? matchTaxItems(currentDue, call.args.tax) : currentDue;
          if (currentMatched.length > 0) {
            dueTaxes = currentDue;
            matched = currentMatched;
          }
        }
      }

      if (matched.length === 0) {
        const firstDue = dueTaxes[0];
        emitCard(answerCards, tracker, catalog, 'commands.draft_budget_payment.empty', {
          periodStart: range.from,
          periodEnd: range.to,
          taxName: firstDue?.name ?? 'налоги',
          taxDueDate: firstDue?.dueDate ?? range.to,
        });
        continue;
      }

      let selectedTax: TaxItem | undefined;
      if (matched.length > 1) {
        const taxIds = matched.map((t) => t.id);
        const chosen = takeChoiceFrom(taxIds);
        clarifySteps.push({
          template: 'commands.draft_budget_payment.askWhichTax',
          options: taxIds,
          values: {
            periodEnd: range.to,
            taxCount: matched.length,
          },
          ...(chosen ? { choose: chosen } : {}),
        });
        if (!chosen) return stopClarify(null);
        tracker.writeStep({
          actor: 'user',
          action: 'clarify_answered',
          result: 'ok',
          input: { choice: chosen },
        });
        selectedTax = matched.find((t) => t.id === chosen) ?? matched[0];
      } else {
        selectedTax = matched[0];
        if (selectedTax) {
          values.tax = selectedTax.id;
          values.amount =
            call.args.amount !== null ? parseAmount(call.args.amount) : selectedTax.amount;
        }
      }

      if (!selectedTax) continue;

      const userAmount = call.args.amount !== null ? parseAmount(call.args.amount) : null;
      if (userAmount && userAmount.kopecks !== selectedTax.amount.kopecks) {
        clarifySteps.push({
          template: 'commands.draft_budget_payment.amountDiffers',
          options: null,
          values: {
            taxName: selectedTax.name,
            calendarAmount: selectedTax.amount,
            amount: userAmount,
          },
        });
        return stopClarify(null);
      }

      const draftRes = await gateway.createDraft({
        type: 'budget',
        accountId: 'acc_1',
        taxItemId: selectedTax.id,
      });
      catalog.documents.set(draftRes.document.id, draftRes.document);
      draftsOut.push(draftRes);

      logDraftRuleChecks(tracker, checksOut, checkLinesOut, [draftRes]);

      emitCard(answerCards, tracker, catalog, 'commands.draft_budget_payment.understood', {
        taxName: selectedTax.name,
        taxAmount: selectedTax.amount,
        taxDueDate: selectedTax.dueDate,
      });

      if (clarifySteps.length > 0) {
        return stopClarify(answerCards);
      }
      continue;
    }

    //3.10. repeat_payment
    if (call.command === 'repeat_payment') {
      if (call.args.to === null && call.args.purpose === null) {
        clarifySteps.push({
          template: 'commands.draft_payment.askCounterpartyNoAmount',
          options: null,
          values: {},
        });
        return stopClarify(null);
      }

      let basedOnDate: string | null = null;
      if (call.args.basedOn !== null) {
        basedOnDate = resolveDate(call.args.basedOn, today, 'backward');
        if (basedOnDate) values.basedOn = basedOnDate;
      }

      let chosenCpId: string | null = null;
      let resolvedAfterAmbiguousCp = false;
      if (call.args.to !== null) {
        const party = await resolveParty(gateway, catalog, call.args.to, labels, text);
        values.to = { word: party.word, matches: party.matches };
        if (party.matches.length === 0) {
          emitCard(answerCards, tracker, catalog, 'errors.counterparty_not_found', {
            query: party.word,
          });
          tracker.writeStep({
            actor: 'ui',
            action: 'answer_shown',
            result: 'ok',
            input: { templates: answerCards.map((c) => c.template) },
          });
          return {
            kind: 'refusal',
            anonymized,
            labels,
            calls: resolvedCalls,
            clarify: [],
            template: 'errors.counterparty_not_found',
            values: { query: party.word },
            log: tracker.log,
            answer: answerCards,
            checks: [],
            checkLines: [],
            drafts: [],
            schedules: [],
            reminders: [],
          };
        }
        if (party.matches.length > 1) {
          const chosen = takeChoiceFrom(party.matches);
          clarifySteps.push({
            template: 'errors.ambiguous_counterparty_no_amount',
            options: party.matches,
            values: { count: party.matches.length, query: party.word },
            ...(chosen ? { choose: chosen } : {}),
          });
          if (!chosen) return stopClarify(null);
          tracker.writeStep({
            actor: 'user',
            action: 'clarify_answered',
            result: 'ok',
            input: { choice: chosen },
          });
          chosenCpId = chosen;
          resolvedAfterAmbiguousCp = true;
        } else {
          chosenCpId = party.matches[0] ?? null;
        }
      }

      const docs = await gateway.listDocuments({
        status: ['executed'],
        ...(chosenCpId ? { counterpartyId: chosenCpId } : {}),
        ...(basedOnDate ? { from: basedOnDate, to: basedOnDate } : {}),
      });
      for (const d of docs) catalog.documents.set(d.id, d);

      const byPurpose =
        call.args.purpose !== null ? matchDocumentsByPurpose(docs, call.args.purpose) : docs;
      const sample = byPurpose[0];

      if (call.args.purpose !== null && !resolvedAfterAmbiguousCp) {
        values.purpose = {
          word: call.args.purpose,
          matches: sample ? [sample.id] : [],
        };
      }

      if (!sample) {
        if (chosenCpId) {
          emitCard(answerCards, tracker, catalog, 'commands.repeat_payment.noPrevious', {
            counterparty: chosenCpId,
          });
        } else {
          emitCard(answerCards, tracker, catalog, 'commands.repeat_payment.noPreviousByPurpose', {
            purposeWords: call.args.purpose ?? '',
          });
        }
        if (clarifySteps.length > 0) return stopClarify(answerCards);
        continue;
      }

      const sampleCp =
        (chosenCpId ? await ensureCounterpartyInCatalog(gateway, catalog, chosenCpId) : null) ??
        (await resolveCounterpartyOfDoc(gateway, catalog, sample));
      const sampleCpId = chosenCpId ?? sampleCp?.id ?? null;

      if (!resolvedAfterAmbiguousCp) {
        if (call.args.to === null && sampleCpId) {
          values.to = { word: null, matches: [sampleCpId] };
        }
        const amountObj = call.args.amount !== null ? parseAmount(call.args.amount) : sample.amount;
        if (amountObj) values.amount = amountObj;
        if (call.args.basedOn === null) {
          values.basedOn = sample.id;
        }
      }

      const explicitAmount = call.args.amount !== null ? parseAmount(call.args.amount) : null;
      const finalAmount = explicitAmount ?? sample.amount;
      const isDuplicateRecently = !explicitAmount && daysBetween(today, sample.date) <= 30;

      if (isDuplicateRecently) {
        const duplicateValues = {
          prevDate: sample.date,
          amount: sample.amount,
          ...(sampleCpId ? { counterparty: sampleCpId } : {}),
        };
        const dupRuleRef = ruleRefFor('check_duplicate', 'same_amount_recently');
        tracker.writeStep({
          actor: 'rules',
          action: 'check_duplicate',
          result: 'warn',
          reason: 'same_amount_recently',
          ruleRef: dupRuleRef,
          input: { documentId: sample.id },
        });
        checksOut.push({
          rule: 'check_duplicate',
          result: 'warn',
          reason: 'same_amount_recently',
          ruleRef: dupRuleRef,
        });

        const nextChoice = takeChoice();
        if (!nextChoice && resolvedAfterAmbiguousCp) {
          //случай amb-repeat-ivanov-date: после выбора Иванова показываем предупреждение о дубле как ответ
          emitCard(
            answerCards,
            tracker,
            catalog,
            'commands.repeat_payment.duplicate',
            duplicateValues,
          );
          return stopClarify(answerCards);
        }

        clarifySteps.push({
          template: 'commands.repeat_payment.duplicate',
          options: ['preparePayment', 'cancelPayment'],
          values: duplicateValues,
          ...(nextChoice ? { choose: nextChoice } : {}),
        });
        if (!nextChoice) {
          return stopClarify(null);
        }
        tracker.writeStep({
          actor: 'user',
          action: 'choice_made',
          result: 'ok',
          input: { choice: nextChoice },
        });
        if (nextChoice === 'cancelPayment') {
          emitCard(answerCards, tracker, catalog, 'commands.repeat_payment.declined', {});
          return stopClarify(answerCards);
        }
      }

      const draftRes = await gateway.createDraft({
        type: 'repeat',
        accountId: 'acc_1',
        repeatOf: sample.id,
        ...(explicitAmount ? { amount: explicitAmount } : {}),
      });
      catalog.documents.set(draftRes.document.id, draftRes.document);
      draftsOut.push(draftRes);

      logDraftRuleChecks(tracker, checksOut, checkLinesOut, [draftRes]);

      const purposeStr = sample.purpose.join(' ');
      if (explicitAmount) {
        emitCard(answerCards, tracker, catalog, 'commands.repeat_payment.understoodNewAmount', {
          prevDate: sample.date,
          amount: finalAmount,
          counterparty: sampleCpId ?? sample.beneficiary.name,
          purpose: purposeStr,
        });
      } else {
        emitCard(answerCards, tracker, catalog, 'commands.repeat_payment.understood', {
          prevDate: sample.date,
          amount: finalAmount,
          counterparty: sampleCpId ?? sample.beneficiary.name,
          purpose: purposeStr,
        });
      }

      if (clarifySteps.length > 0) {
        return stopClarify(answerCards);
      }
      continue;
    }

    //3.11. draft_recurring
    if (call.command === 'draft_recurring') {
      if (call.args.currency === 'other') {
        emitCard(answerCards, tracker, catalog, 'unsupported.currency', {});
        tracker.writeStep({
          actor: 'ui',
          action: 'answer_shown',
          result: 'ok',
          input: { templates: answerCards.map((c) => c.template) },
        });
        return {
          kind: 'refusal',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: [],
          template: 'unsupported.currency',
          values: {},
          log: tracker.log,
          answer: answerCards,
          checks: [],
          checkLines: [],
          drafts: [],
          schedules: [],
          reminders: [],
        };
      }
      if (call.args.frequency === 'other') {
        emitCard(answerCards, tracker, catalog, 'unsupported.default', {});
        tracker.writeStep({
          actor: 'ui',
          action: 'answer_shown',
          result: 'ok',
          input: { templates: answerCards.map((c) => c.template) },
        });
        return {
          kind: 'refusal',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: [],
          template: 'unsupported.default',
          values: {},
          log: tracker.log,
          answer: answerCards,
          checks: [],
          checkLines: [],
          drafts: [],
          schedules: [],
          reminders: [],
        };
      }

      let chosenCpId: string | null = null;
      if (call.args.to !== null) {
        const party = await resolveParty(gateway, catalog, call.args.to, labels, text);
        values.to = { word: party.word, matches: party.matches };
        chosenCpId = party.matches[0] ?? null;
      }

      const needSample =
        call.args.to === null ||
        call.args.amount === null ||
        call.args.dayOfMonth === null ||
        call.args.purpose !== null;
      let sample: PaymentDocument | undefined;
      if (needSample) {
        const docs = await gateway.listDocuments({
          status: ['executed'],
          ...(chosenCpId ? { counterpartyId: chosenCpId } : {}),
        });
        for (const d of docs) catalog.documents.set(d.id, d);
        const matched =
          call.args.purpose !== null ? matchDocumentsByPurpose(docs, call.args.purpose) : docs;
        sample = matched[0];
      }

      if (call.args.to === null && sample) {
        const sampleCp = await resolveCounterpartyOfDoc(gateway, catalog, sample);
        if (sampleCp) {
          chosenCpId = sampleCp.id;
          values.to = { word: null, matches: [sampleCp.id] };
        }
      }

      const amountObj =
        call.args.amount !== null ? parseAmount(call.args.amount) : (sample?.amount ?? null);
      if (amountObj) values.amount = amountObj;
      values.currency = 'BYN';

      let purposeStr: string;
      if (sample) {
        purposeStr = replaceMonthWithWordMonth(sample.purpose.join(' '));
        values.purpose = purposeStr;
      } else if (call.args.purpose !== null) {
        purposeStr = formatPurposeText(call.args.purpose, labels);
        values.purpose = purposeStr;
      } else {
        purposeStr = 'Регулярный платеж';
      }

      const dayNum =
        call.args.dayOfMonth !== null
          ? Number(call.args.dayOfMonth.replace(/\D/g, ''))
          : sample
            ? Number(sample.date.slice(8, 10))
            : null;
      if (dayNum !== null) values.dayOfMonth = dayNum;
      values.frequency = call.args.frequency ?? 'monthly';

      let useLastDay = false;
      if (dayNum !== null && dayNum >= 29) {
        const chosen = takeChoice();
        clarifySteps.push({
          template: 'commands.draft_recurring.dayMissingInSomeMonths',
          options: ['useLastDay', 'chooseOtherDay'],
          values: { dayOfMonth: dayNum },
          ...(chosen ? { choose: chosen } : {}),
        });
        if (!chosen) return stopClarify(null);
        tracker.writeStep({
          actor: 'user',
          action: 'choice_made',
          result: 'ok',
          input: { choice: chosen },
        });
        if (chosen === 'useLastDay') {
          useLastDay = true;
        } else {
          clarifySteps.push({
            template: 'commands.draft_recurring.askDay',
            options: null,
            values: {},
          });
          return stopClarify(null);
        }
      }

      if (dayNum === null) {
        clarifySteps.push({
          template: 'commands.draft_recurring.askDay',
          options: null,
          values: {},
        });
        return stopClarify(null);
      }

      const firstDate =
        call.args.startDate !== null
          ? (resolveDate(call.args.startDate, today, 'forward') ??
            resolveFirstScheduleDate(dayNum, today, useLastDay))
          : resolveFirstScheduleDate(dayNum, today, useLastDay);

      if (!useLastDay) {
        values.startDate = firstDate;
      }

      if (chosenCpId && amountObj) {
        const cp = await ensureCounterpartyInCatalog(gateway, catalog, chosenCpId);
        const knpRecMatch = matchKnpForPurpose(purposeStr);
        const recPurposeCode: PurposeCode =
          cp?.defaultPurposeCode ?? sample?.purposeCode ?? knpRecMatch.code;
        tracker.writeStep({
          actor: 'rules',
          action: 'rag_knp',
          result: 'ok',
          input: { knp: recPurposeCode.knp, confidence: knpRecMatch.confidence },
          output: {
            title: knpRecMatch.matched.title,
            top: knpRecMatch.candidates.map((c) => `${c.knp} ${c.title}`),
          },
        });
        const schedule = await gateway.createSchedule({
          accountId: 'acc_1',
          counterpartyId: chosenCpId,
          amount: amountObj,
          purpose: splitPurposeLines(purposeStr),
          purposeCode: recPurposeCode,
          dayOfMonth: dayNum,
          firstDate,
        });
        schedulesOut.push(schedule);

        emitCard(answerCards, tracker, catalog, 'commands.draft_recurring.understood', {
          dayOfMonth: dayNum,
          amount: amountObj,
          counterparty: chosenCpId,
          purpose: purposeStr,
          firstDate,
        });

        if (sample) {
          const tookCoreFieldFromSample =
            call.args.to === null || call.args.amount === null || call.args.dayOfMonth === null;
          emitCard(
            answerCards,
            tracker,
            catalog,
            tookCoreFieldFromSample
              ? 'commands.draft_recurring.sampleNote'
              : 'commands.draft_recurring.sampleNotePurpose',
            {
              docNo: sample.number,
              prevDate: sample.date,
            },
          );
        }
      }

      if (clarifySteps.length > 0) {
        return stopClarify(answerCards);
      }
      continue;
    }

    //3.12. get_document_status
    if (call.command === 'get_document_status') {
      if (call.args.status !== null) {
        values.status = call.args.status;
      }
      let cpId: string | undefined;
      if (call.args.counterparty !== null) {
        const party = await resolveParty(gateway, catalog, call.args.counterparty, labels);
        values.counterparty = { word: party.word, matches: party.matches };
        if (party.matches.length > 1) {
          const chosen = takeChoiceFrom(party.matches);
          clarifySteps.push({
            template: 'errors.ambiguous_counterparty_no_amount',
            options: party.matches,
            values: { count: party.matches.length, query: party.word },
            ...(chosen ? { choose: chosen } : {}),
          });
          if (!chosen) return stopClarify(null);
          tracker.writeStep({
            actor: 'user',
            action: 'clarify_answered',
            result: 'ok',
            input: { choice: chosen },
          });
          cpId = chosen;
        } else {
          cpId = party.matches[0];
        }
      }

      const pickDoc = (list: PaymentDocument[]): PaymentDocument | undefined => {
        if (call.args.document !== null) {
          const num = call.args.document.replace(/\D/g, '');
          const numTrim = num.replace(/^0+/, '') || num;
          return list.find((d) => {
            const dNumTrim = d.number.replace(/^0+/, '') || d.number;
            return (
              d.number === num ||
              dNumTrim === numTrim ||
              d.number.endsWith(num) ||
              d.id === `d_${num}` ||
              d.id === `d_${numTrim}`
            );
          });
        }
        return list[0];
      };

      const docs = await gateway.listDocuments({
        ...(call.args.status ? { status: [call.args.status] } : {}),
        ...(cpId ? { counterpartyId: cpId } : {}),
      });
      for (const d of docs) catalog.documents.set(d.id, d);

      let targetDoc = pickDoc(docs);

      //если человек спросил «почему отозван/отклонен», в схеме команды нет revoked и модель ставит rejected – пробуем revoked
      if (!targetDoc && call.args.status === 'rejected') {
        const altDocs = await gateway.listDocuments({
          status: ['revoked'],
          ...(cpId ? { counterpartyId: cpId } : {}),
        });
        for (const d of altDocs) catalog.documents.set(d.id, d);
        targetDoc = pickDoc(altDocs);
      }

      //если назван конкретный номер документа, но не совпал статус – ищем без фильтра по статусу
      if (!targetDoc && call.args.document !== null && call.args.status !== null) {
        const allDocs = await gateway.listDocuments({
          ...(cpId ? { counterpartyId: cpId } : {}),
        });
        for (const d of allDocs) catalog.documents.set(d.id, d);
        targetDoc = pickDoc(allDocs);
      }

      if (!targetDoc) {
        emitCard(answerCards, tracker, catalog, 'commands.get_document_status.notFound', {});
        continue;
      }

      values.document = targetDoc.id;
      const fullDoc = await gateway.getDocument(targetDoc.id);
      catalog.documents.set(fullDoc.id, fullDoc);
      const docCp =
        (cpId ? await ensureCounterpartyInCatalog(gateway, catalog, cpId) : null) ??
        (await resolveCounterpartyOfDoc(gateway, catalog, fullDoc));
      const docCpId = cpId ?? docCp?.id ?? fullDoc.beneficiary.name;

      if (fullDoc.status === 'rejected') {
        const rejectCode = fullDoc.rejectReason?.code ?? 'unknown';
        const reasonKey = `rejectReasons.${rejectCode}.reason`;
        const fixKey = `rejectReasons.${rejectCode}.fix`;
        tracker.writeStep({
          actor: 'rules',
          action: 'explain_reject',
          result: 'ok',
          input: { documentId: fullDoc.id, code: rejectCode },
          output: {
            template: 'errors.bank_rejected',
            ruleRef: rejectRefFor(rejectCode),
          },
        });
        emitCard(answerCards, tracker, catalog, 'errors.bank_rejected', {
          docNo: fullDoc.number,
          amount: fullDoc.amount,
          rejectReason: reasonKey,
          rejectFix: fixKey,
        });
      } else if (fullDoc.status === 'sent') {
        emitCard(answerCards, tracker, catalog, 'commands.get_document_status.sent', {
          docNo: fullDoc.number,
          amount: fullDoc.amount,
          sentAt: fullDoc.sentAt ?? fullDoc.createdAt,
          counterparty: docCpId,
        });
      } else if (fullDoc.status === 'accepted') {
        emitCard(answerCards, tracker, catalog, 'commands.get_document_status.accepted', {
          docNo: fullDoc.number,
          amount: fullDoc.amount,
          acceptedAt: fullDoc.acceptedAt ?? fullDoc.createdAt,
          counterparty: docCpId,
        });
      } else if (fullDoc.status === 'executed') {
        emitCard(answerCards, tracker, catalog, 'commands.get_document_status.executed', {
          docNo: fullDoc.number,
          amount: fullDoc.amount,
          executedAt: fullDoc.executedAt ?? fullDoc.createdAt,
          counterparty: docCpId,
        });
      } else if (fullDoc.status === 'revoked') {
        emitCard(answerCards, tracker, catalog, 'commands.get_document_status.revoked', {
          docNo: fullDoc.number,
          amount: fullDoc.amount,
          revokedAt: fullDoc.revokedAt ?? fullDoc.createdAt,
          counterparty: docCpId,
        });
      } else if (fullDoc.status === 'signed') {
        emitCard(answerCards, tracker, catalog, 'commands.get_document_status.signed', {
          docNo: fullDoc.number,
          amount: fullDoc.amount,
          counterparty: docCpId,
        });
      } else {
        emitCard(answerCards, tracker, catalog, 'commands.get_document_status.draft', {
          docNo: fullDoc.number,
          amount: fullDoc.amount,
          counterparty: docCpId,
        });
      }
      continue;
    }

    //3.13. revoke_document
    if (call.command === 'revoke_document') {
      let cpId: string | undefined;
      if (call.args.counterparty !== null) {
        const party = await resolveParty(gateway, catalog, call.args.counterparty, labels);
        values.counterparty = { word: party.word, matches: party.matches };
        if (party.matches.length > 1) {
          const chosen = takeChoiceFrom(party.matches);
          clarifySteps.push({
            template: 'errors.ambiguous_counterparty_no_amount',
            options: party.matches,
            values: { count: party.matches.length, query: party.word },
            ...(chosen ? { choose: chosen } : {}),
          });
          if (!chosen) return stopClarify(null);
          tracker.writeStep({
            actor: 'user',
            action: 'clarify_answered',
            result: 'ok',
            input: { choice: chosen },
          });
          cpId = chosen;
        } else {
          cpId = party.matches[0];
        }
      }

      const sentDocs = await gateway.listDocuments({
        status: ['sent'],
        ...(cpId ? { counterpartyId: cpId } : {}),
      });
      for (const d of sentDocs) catalog.documents.set(d.id, d);

      let targetDoc: PaymentDocument | undefined;
      if (call.args.document !== null) {
        const num = call.args.document.replace(/\D/g, '');
        targetDoc = sentDocs.find(
          (d) => d.number === num || d.number.endsWith(num) || d.id === `d_${num}`,
        );
        if (!targetDoc) {
          const allDocs = await gateway.listDocuments({
            ...(cpId ? { counterpartyId: cpId } : {}),
          });
          for (const d of allDocs) catalog.documents.set(d.id, d);
          targetDoc = allDocs.find(
            (d) => d.number === num || d.number.endsWith(num) || d.id === `d_${num}`,
          );
        }
      } else {
        targetDoc = sentDocs[0];
        if (!targetDoc && cpId) {
          const cpDocs = await gateway.listDocuments({ counterpartyId: cpId });
          for (const d of cpDocs) catalog.documents.set(d.id, d);
          targetDoc = cpDocs[0];
        }
      }

      if (!targetDoc) {
        emitCard(answerCards, tracker, catalog, 'commands.get_document_status.notFound', {});
        continue;
      }

      values.document = targetDoc.id;
      const fullDoc = await gateway.getDocument(targetDoc.id);
      catalog.documents.set(fullDoc.id, fullDoc);
      const docCp =
        (cpId ? await ensureCounterpartyInCatalog(gateway, catalog, cpId) : null) ??
        (await resolveCounterpartyOfDoc(gateway, catalog, fullDoc));
      const docCpId = cpId ?? docCp?.id ?? fullDoc.beneficiary.name;

      const revocable = fullDoc.status === 'sent';
      tracker.writeStep({
        actor: 'rules',
        action: 'check_revocable',
        result: revocable ? 'ok' : 'too_late',
        input: { documentId: fullDoc.id, status: fullDoc.status },
      });

      if (fullDoc.status === 'sent') {
        emitCard(answerCards, tracker, catalog, 'commands.revoke_document.understood', {
          docNo: fullDoc.number,
          amount: fullDoc.amount,
          counterparty: docCpId,
        });
      } else if (fullDoc.status === 'accepted') {
        emitCard(answerCards, tracker, catalog, 'commands.revoke_document.tooLate', {
          docNo: fullDoc.number,
          acceptedAt: fullDoc.acceptedAt ?? fullDoc.createdAt,
          counterparty: docCpId,
        });
      } else if (fullDoc.status === 'executed') {
        emitCard(answerCards, tracker, catalog, 'commands.revoke_document.alreadyExecuted', {
          docNo: fullDoc.number,
          executedAt: fullDoc.executedAt ?? fullDoc.createdAt,
          counterparty: docCpId,
        });
      } else if (fullDoc.status === 'revoked') {
        emitCard(answerCards, tracker, catalog, 'commands.revoke_document.alreadyRevoked', {
          docNo: fullDoc.number,
          revokedAt: fullDoc.revokedAt ?? fullDoc.createdAt,
        });
      } else {
        emitCard(answerCards, tracker, catalog, 'commands.revoke_document.notSigned', {
          docNo: fullDoc.number,
        });
      }
      continue;
    }
  }

  tracker.writeStep({
    actor: 'ui',
    action: 'answer_shown',
    result: 'ok',
    input: { templates: answerCards.map((c) => c.template) },
  });

  const resolvedContext = buildResolvedContext();
  return {
    kind: 'commands',
    anonymized,
    labels,
    calls: resolvedCalls,
    clarify: clarifySteps,
    template: null,
    values: {},
    log: tracker.log,
    answer: answerCards,
    checks: checksOut,
    checkLines: checkLinesOut,
    drafts: draftsOut,
    schedules: schedulesOut,
    reminders: remindersOut,
    ...(resolvedContext ? { resolvedContext } : {}),
  };
}

//создание шлюза, привязанного к том же журналу запроса, что и executeRequest
export function bindGatewayLog(
  create: (sink: StepSink) => BankGateway,
  sink?: StepSink,
): { gateway: BankGateway; sink: StepSink } {
  const proxySink: StepSink = {
    write: (step) => sink?.write(step),
  };
  return { gateway: create(proxySink), sink: proxySink };
}
