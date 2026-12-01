//уточнение для интерфейса: текст вопроса и подписи вариантов по шаблонам templates.json.
//План отдает варианты идентификаторами (cp_31, tax_11, periodThisMonth), а человек должен видеть
//«ИП Иванов А. С., УНП 999000031, 4 платежа» (docs/product/flows.md, «Два Иванова»). Подписи собирает код
//из данных банка, модель здесь не участвует
import { endOfMonth, type Counterparty } from '@vera/domain';
import type { BankGateway } from '@vera/gateway';
import uiJson from '../../../web/src/copy/ui.json' with { type: 'json' };
import type { ClarifyStep } from '../clarify/index.ts';
import { buildAnswerCard, render, toPlainText, type Values } from './index.ts';

export type ClarifyOptionView = {
  id: string;
  title: string;
  details: string | null;
};

export type ClarifyView = {
  template: string;
  kind: string;
  text: string;
  actions: string[];
  options: ClarifyOptionView[];
};

const BUTTONS = uiJson.buttons as Record<string, { label: string }>;

function renderOrNull(path: string, values: Values): string | null {
  const res = render(path, values);
  return res.ok ? toPlainText(res.segments) : null;
}

function counterpartyOption(cp: Counterparty): ClarifyOptionView {
  const title = renderOrNull('options.counterparty.title', { counterparty: cp.name }) ?? cp.name;
  const details = cp.lastPayment
    ? renderOrNull('options.counterparty.details', {
        unp: cp.unp,
        paymentCount: cp.paymentCount,
        lastPaymentDate: cp.lastPayment.date,
      })
    : renderOrNull('options.counterparty.detailsNoPayments', { unp: cp.unp });
  return { id: cp.id, title, details };
}

//варианты одного вопроса однородны, поэтому банк спрашиваем один раз на вопрос, а не на вариант
async function loadCounterparties(
  gateway: BankGateway,
  step: ClarifyStep,
): Promise<Map<string, Counterparty>> {
  const query = typeof step.values.query === 'string' ? step.values.query : null;
  if (!query) return new Map();
  const found = await gateway.findCounterparties(query);
  return new Map(found.map((cp) => [cp.id, cp]));
}

async function optionViews(
  gateway: BankGateway,
  step: ClarifyStep,
  today: string,
): Promise<ClarifyOptionView[]> {
  const ids = step.options ?? [];
  const cps = ids.some((id) => id.startsWith('cp_'))
    ? await loadCounterparties(gateway, step)
    : new Map<string, Counterparty>();
  const taxes = ids.some((id) => id.startsWith('tax_'))
    ? await gateway.getTaxCalendar({ from: `${today.slice(0, 4)}-01-01`, to: endOfMonth(today) })
    : [];

  const views: ClarifyOptionView[] = [];
  for (const id of ids) {
    const cp = cps.get(id);
    if (cp) {
      views.push(counterpartyOption(cp));
      continue;
    }
    const tax = taxes.find((t) => t.id === id);
    if (tax) {
      views.push({
        id,
        title: renderOrNull('options.tax.title', { taxName: tax.name }) ?? tax.name,
        details: renderOrNull('options.tax.details', {
          taxAmount: tax.amount,
          taxDueDate: tax.dueDate,
        }),
      });
      continue;
    }
    if (id.startsWith('d_')) {
      const doc = await gateway.getDocument(id);
      views.push({
        id,
        title: renderOrNull('options.document.title', { docNo: doc.number }) ?? doc.number,
        details: doc.sentAt
          ? renderOrNull('options.document.details', { amount: doc.amount, sentAt: doc.sentAt })
          : null,
      });
      continue;
    }
    const button = BUTTONS[id];
    if (button) {
      views.push({ id, title: button.label, details: null });
      continue;
    }
    //остальное – предложенное назначение платежа, его текст и есть подпись
    views.push({
      id,
      title: renderOrNull('options.purpose.title', { purpose: id }) ?? id,
      details: null,
    });
  }
  return views;
}

//план кладет в вопрос получателя идентификатором (counterparty: cp_51), а каталога с именами у сервера нет.
//Имя берем из последнего документа этому получателю, иначе в вопросе окажется «cp_51»
async function withNames(gateway: BankGateway, values: Record<string, unknown>) {
  const out: Record<string, unknown> = { ...values };
  for (const [key, value] of Object.entries(values)) {
    if (typeof value !== 'string' || !/^cp_\d+$/.test(value)) continue;
    const [doc] = await gateway.listDocuments({ counterpartyId: value, limit: 1 });
    if (doc) out[key] = doc.beneficiary.name;
  }
  return out;
}

export async function presentClarify(
  gateway: BankGateway,
  step: ClarifyStep,
  today: string,
): Promise<ClarifyView> {
  const built = buildAnswerCard(step.template, await withNames(gateway, step.values));
  const card = built.ok ? built.card : built.fallback;
  return {
    template: card.template,
    kind: card.kind,
    text: card.text,
    actions: card.actions,
    options: await optionViews(gateway, step, today),
  };
}
