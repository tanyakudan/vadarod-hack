//тестовый Второй банк: те же данные FakeBank, но в формате contracts/second-bank-api.md.
//Перевод сюда написан отдельно от адаптера и по таблицам контракта: если адаптер ошибется,
//контрактный тест это увидит, а не повторит ту же ошибку с обеих сторон
import {
  formatDateRu,
  type BankError,
  type BankErrorCode,
  type Counterparty,
  type DocumentStatus,
  type Invoice,
  type Money,
  type PaymentDocument,
  type PurposeCode,
  type RuleCheck,
  type Schedule,
  type TaxItem,
} from '@vera/domain';
import type { FakeBank } from './core.ts';
import { ACCOUNT } from './seed.ts';
import { startServer, type Route } from './http-server.ts';

const sum = (m: Money) =>
  `${Math.trunc(m.kopecks / 100)}.${String(m.kopecks % 100).padStart(2, '0')}`;
const date = (iso: string) => formatDateRu(iso);
const time = (ts: string) => `${date(ts.slice(0, 10))} ${ts.slice(11, 19)}`;
const num = (id: string) => Number(id.replace(/^[a-z]+_/, ''));
const fromDate = (text: string | null) =>
  text === null ? undefined : text.split('.').reverse().join('-');
const code3 = (c: PurposeCode | null) => ({
  pay_kind: c?.paymentKind ?? null,
  pay_sign: c?.sign ?? null,
  knp: c?.knp ?? null,
});
const type = (status: 'ip' | 'legal') => (status === 'ip' ? 'IP' : 'UL');

//раздел 6, коды ошибок
const ERR_NO: Partial<Record<BankErrorCode, number>> = {
  validation_failed: 1001,
  period_in_future: 1002,
  idempotency_conflict: 1003,
  not_found: 2001,
  not_draft: 3101,
  hash_mismatch: 3103,
  revoke_too_late: 3104,
  already_executed: 3105,
  already_revoked: 3106,
  not_sent: 3107,
  rule_blocked: 3201,
  wrong_code: 4101,
  code_expired: 4102,
  attempts_exceeded: 4103,
  bank_unavailable: 5001,
};
//раздел 2.8, статусы
const STATE: Record<DocumentStatus, string> = {
  draft: 'NEW',
  signed: 'SIGNED',
  sent: 'IN_BANK',
  accepted: 'ACCEPTED',
  executed: 'DONE',
  rejected: 'DECLINED',
  revoked: 'RECALLED',
};
const STATUS = Object.fromEntries(Object.entries(STATE).map(([k, v]) => [v, k])) as Record<
  string,
  DocumentStatus
>;
//раздел 2.7, правила и итоги
const RULE: Record<RuleCheck['rule'], string> = {
  check_iban: 'IBAN',
  check_bic: 'BIC',
  check_unp: 'UNP',
  check_purpose_length: 'DETAILS_LEN',
  check_payment_code: 'KNP',
  check_budget_fields: 'BUDGET',
  check_balance: 'FUNDS',
  check_duplicate: 'DUPLICATE',
  check_tax_reserve: 'TAX_RESERVE',
  check_bank_day: 'BANK_DAY',
  check_new_counterparty: 'NEW_PARTNER',
  check_draft_age: 'AGE',
};
const LEVEL = { ok: 'INFO', warn: 'WARN', block: 'ERROR' } as const;
const BILL_STATE = {
  unpaid: 'OPEN',
  in_payment: 'IN_PAYMENT',
  paid: 'PAID',
  expected: 'EXPECTED',
  received: 'RECEIVED',
} as const;
const BILL_STATUS = Object.fromEntries(Object.entries(BILL_STATE).map(([k, v]) => [v, k]));

function vars(params: RuleCheck['params']): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === 'maxLines') out.lines = String(value);
    else if (key === 'maxLineLength') out.line_len = String(value);
    else if (key === 'duplicateDays') out.days = String(value);
    else if (key === 'shortage' && typeof value === 'object' && !Array.isArray(value))
      out.shortage = sum(value);
    else if (key === 'taxItemIds' && Array.isArray(value)) out.tax_items = value.map(num).join(',');
    else if (key === 'taxDueDate' && typeof value === 'string') out.tax_due = date(value);
  }
  return out;
}

const partner = (c: Counterparty) => ({
  partner_id: num(c.id),
  type: type(c.status),
  name: c.name,
  fio: c.fullName,
  unp: c.unp,
  iban: c.iban,
  bic: c.bank.bic,
  bank_name: c.bank.name,
  ...code3(c.defaultPurposeCode),
  pay_count: c.paymentCount,
  last_pay_date: c.lastPayment ? date(c.lastPayment.date) : null,
  last_pay_amount: c.lastPayment ? sum(c.lastPayment.amount) : null,
  last_pay_doc: c.lastPayment ? num(c.lastPayment.documentId) : null,
});

const bill = (i: Invoice) => ({
  bill_id: num(i.id),
  bill_no: i.number,
  kind: i.direction === 'payable' ? 'TO_PAY' : 'TO_RECEIVE',
  partner_id: num(i.counterpartyId),
  sum: sum(i.amount),
  ccy: '933',
  pay_till: date(i.dueDate),
  state: BILL_STATE[i.status],
  details: i.purpose,
  ...code3(i.purposeCode),
  doc_ids: i.documentIds.map(num),
});

const budgetItem = (t: TaxItem) => ({
  item_id: num(t.id),
  title: t.name,
  sum: sum(t.amount),
  ccy: '933',
  pay_till: date(t.dueDate),
  state: t.status === 'due' ? 'TO_PAY' : 'PAID',
  paid_on: t.paidDate ? date(t.paidDate) : null,
  doc_id: t.documentId ? num(t.documentId) : null,
  recipient_name: t.budget.beneficiary.name,
  recipient_unp: t.budget.beneficiary.unp,
  recipient_iban: t.budget.beneficiary.iban,
  recipient_bic: t.budget.beneficiary.bank.bic,
  recipient_bank_name: t.budget.beneficiary.bank.name,
  kpb: t.budget.budgetPaymentCode,
  op_type: t.budget.operationTypeCode,
  ...code3(t.budget.purposeCode),
  details: t.budget.purpose,
});

const KIND = {
  counterparty: 'PARTNER',
  invoice: 'BILL',
  budget: 'BUDGET',
  repeat: 'COPY',
} as const;
const URGENCY = { non_urgent: 'N', urgent: 'U', instant: 'I' } as const;

const payment = (d: PaymentDocument) => ({
  doc_id: num(d.id),
  doc_no: d.number,
  doc_date: date(d.date),
  doc_title: d.title,
  state: STATE[d.status],
  kind: KIND[d.type],
  bill_id: d.invoiceId ? num(d.invoiceId) : null,
  item_id: d.taxItemId ? num(d.taxItemId) : null,
  copy_of: d.repeatOf ? num(d.repeatOf) : null,
  standing_id: d.scheduleId ? num(d.scheduleId) : null,
  group: d.batchId,
  urgency: URGENCY[d.urgency],
  f20: d.bankReference,
  f21: d.number,
  f32b: { ccy: '933', sum: sum(d.amount) },
  sum_words: d.amountInWords,
  f50k: {
    acc: d.payer.iban,
    status: type(d.payer.status),
    unp: d.payer.unp,
    name: d.payer.name,
    fio: d.payer.fullName,
  },
  f52d: { bic: d.payer.bank.bic, name: d.payer.bank.name },
  f57d: { bic: d.beneficiary.bank.bic, name: d.beneficiary.bank.name },
  f59: {
    acc: d.beneficiary.iban,
    inn: d.beneficiary.unp,
    name: d.beneficiary.name,
    fio: d.beneficiary.fullName,
  },
  f70: d.purpose,
  ...code3(d.purposeCode),
  queue: d.priority,
  f71a: d.charges,
  f32a_date: d.valueDate ? date(d.valueDate) : null,
  f26t: d.budget?.operationTypeCode ?? null,
  f77b: d.budget
    ? { uno: d.payer.unp, kpb: d.budget.budgetPaymentCode, unb: d.beneficiary.unp, unn: null }
    : null,
  checksum: d.hash,
  decline: null,
  log: (d.statusHistory ?? [{ to: d.status, at: d.createdAt }]).map((h) => ({
    state: STATE[h.to],
    at: time(h.at),
  })),
});

const standing = (s: Schedule) => ({
  standing_id: num(s.id),
  state: s.status === 'active' ? 'ON' : 'OFF',
  iban_from: ACCOUNT.iban,
  partner_id: num(s.counterpartyId),
  sum: sum(s.amount),
  ccy: '933',
  details: s.purpose.join('\n'),
  ...code3(s.purposeCode),
  day: s.dayOfMonth,
  next: date(s.nextDate),
  created: time(s.createdAt),
});

type Ctx = Parameters<Route['handle']>[0];

function accountId(ctx: Ctx, field = 'iban') {
  return ctx.query.get(field) === ACCOUNT.iban ||
    (ctx.body as Record<string, unknown> | undefined)?.[field] === ACCOUNT.iban
    ? ACCOUNT.id
    : 'acc_unknown';
}

export function startSecondBank(
  bank: FakeBank,
  options: { pageSize?: number; demoMode?: boolean } = {},
) {
  const maxSize = options.pageSize ?? 50;
  const ok = (body: unknown) => ({ status: 200, body });
  const page = <T>(rows: T[], ctx: Ctx, extra: Record<string, unknown> = {}) => {
    const size = Math.min(Number(ctx.query.get('size') ?? maxSize), maxSize);
    const n = Number(ctx.query.get('page') ?? 1);
    const pages = Math.max(1, Math.ceil(rows.length / size));
    return ok({ ...extra, rows: rows.slice((n - 1) * size, n * size), page: n, pages });
  };
  const body = (ctx: Ctx) => (ctx.body ?? {}) as Record<string, unknown>;
  const routes: Route[] = [
    {
      method: 'GET',
      path: /^\/v2\/accounts$/,
      handle: (ctx) => {
        const a = bank.getAccount(accountId(ctx));
        return ok({
          iban: a.iban,
          ccy: '933',
          owner_type: 'IP',
          owner_name: a.owner.name,
          owner_fio: a.owner.fullName,
          owner_unp: a.owner.unp,
          bic: a.bank.bic,
          bank_name: a.bank.name,
          opened: date(a.historyStart),
          op_day: date(a.bankDay.date),
          op_day_end: a.bankDay.end,
          op_day_open: a.bankDay.isOpen,
          op_day_next: date(a.bankDay.next),
        });
      },
    },
    {
      method: 'GET',
      path: /^\/v2\/balances$/,
      handle: (ctx) => {
        const b = bank.getBalance(accountId(ctx));
        return ok({
          iban: ACCOUNT.iban,
          amount: sum(b.balance),
          hold: sum(b.pending),
          ccy: '933',
          date: time(b.asOf),
        });
      },
    },
    {
      method: 'GET',
      path: /^\/v2\/statement$/,
      handle: (ctx) => {
        const s = bank.getStatement({
          accountId: accountId(ctx),
          from: fromDate(ctx.query.get('date_from')) ?? '',
          to: fromDate(ctx.query.get('date_to')) ?? '',
        });
        //период раньше открытия счета – ошибка 2201, а не пустой список (раздел 2.3)
        if (s.openingBalance === null || s.closingBalance === null)
          return ok({ err: { no: 2201, text: 'period before account opened' } });
        const rows = s.operations.map((o) => ({
          op_id: num(o.id),
          op_date: date(o.date),
          dc: o.direction === 'outgoing' ? 'D' : 'C',
          amount: sum(o.amount),
          partner_id: o.counterpartyId ? num(o.counterpartyId) : null,
          details: o.purpose,
          category: o.category,
          doc_id: o.documentId ? num(o.documentId) : null,
        }));
        return page(rows, ctx, {
          iban: ACCOUNT.iban,
          date_from: date(s.from),
          date_to: date(s.to),
          opened: date(s.historyStart),
          saldo_in: sum(s.openingBalance),
          saldo_out: sum(s.closingBalance),
          turnover_dt: sum(s.expense),
          turnover_ct: sum(s.income),
          ccy: '933',
        });
      },
    },
    {
      method: 'GET',
      path: /^\/v2\/partners$/,
      handle: (ctx) =>
        page(bank.findCounterparties(ctx.query.get('search') ?? '').map(partner), ctx),
    },
    {
      method: 'GET',
      path: /^\/v2\/bills$/,
      handle: (ctx) => {
        const states = ctx.query
          .get('state')
          ?.split(',')
          .map((s) => BILL_STATUS[s]);
        const invoices = bank.listInvoices({
          direction: ctx.query.get('kind') === 'TO_RECEIVE' ? 'receivable' : 'payable',
          status: states as Invoice['status'][] | undefined,
          dueFrom: fromDate(ctx.query.get('pay_till_from')),
          dueTo: fromDate(ctx.query.get('pay_till_to')),
        });
        return page(invoices.map(bill), ctx);
      },
    },
    {
      method: 'GET',
      path: /^\/v2\/budget-calendar$/,
      handle: (ctx) =>
        page(
          bank
            .getTaxCalendar({
              from: fromDate(ctx.query.get('from')) ?? '',
              to: fromDate(ctx.query.get('to')) ?? '',
            })
            .map(budgetItem),
          ctx,
        ),
    },
    {
      method: 'POST',
      path: /^\/v2\/payments$/,
      handle: async (ctx) => {
        const b = body(ctx);
        const common = {
          accountId: accountId(ctx, 'iban_from'),
          ...(typeof b.group === 'string' ? { batchId: b.group } : {}),
        };
        const amount =
          typeof b.sum === 'string'
            ? {
                amount: {
                  kopecks: Math.round(Number(b.sum.replace('.', ''))),
                  currency: 'BYN' as const,
                },
              }
            : {};
        const purpose = typeof b.details === 'string' ? { purpose: b.details.split('\n') } : {};
        const draft =
          b.kind === 'BILL'
            ? {
                ...common,
                ...amount,
                ...purpose,
                type: 'invoice' as const,
                invoiceId: `inv_${String(b.bill_id)}`,
              }
            : b.kind === 'BUDGET'
              ? {
                  ...common,
                  ...amount,
                  ...purpose,
                  type: 'budget' as const,
                  taxItemId: `tax_${String(b.item_id)}`,
                }
              : b.kind === 'COPY'
                ? {
                    ...common,
                    ...amount,
                    ...purpose,
                    type: 'repeat' as const,
                    repeatOf: `d_${String(b.copy_of)}`,
                  }
                : {
                    ...common,
                    type: 'counterparty' as const,
                    counterpartyId: `cp_${String(b.partner_id)}`,
                    amount: amount.amount ?? { kopecks: 0, currency: 'BYN' as const },
                    purpose: purpose.purpose ?? [],
                  };
        const r = await bank.createDraft(draft);
        return ok({
          doc_id: num(r.document.id),
          doc_no: r.document.number,
          doc_date: date(r.document.date),
          state: STATE[r.document.status],
          checksum: r.hash,
          can_sign: r.signable,
          validation: r.checks.map((c) => ({
            rule: RULE[c.rule],
            level: LEVEL[c.result],
            code: c.reason === null ? null : c.reason.toUpperCase(),
            vars: vars(c.params),
          })),
        });
      },
    },
    {
      method: 'DELETE',
      path: /^\/v2\/payments\/(\d+)$/,
      handle: (ctx) => {
        bank.deleteDraft(`d_${ctx.params[0]}`);
        return ok({ deleted: true });
      },
    },
    {
      method: 'GET',
      path: /^\/v2\/payments\/(\d+)$/,
      handle: (ctx) => ok(payment(bank.getDocument(`d_${ctx.params[0]}`))),
    },
    {
      method: 'GET',
      path: /^\/v2\/payments$/,
      handle: (ctx) => {
        const states = ctx.query
          .get('state')
          ?.split(',')
          .map((s) => STATUS[s] ?? 'draft');
        const partnerId = ctx.query.get('partner_id');
        //история нужна и в списке: Второй банк отдает документ целиком, адаптер ее срежет
        const docs = bank
          .listDocuments({
            status: states,
            counterpartyId: partnerId ? `cp_${partnerId}` : undefined,
            limit: 1000,
          })
          .map((d) => bank.getDocument(d.id));
        return page(docs.map(payment), ctx);
      },
    },
    {
      method: 'POST',
      path: /^\/v2\/otp$/,
      handle: (ctx) => {
        const b = body(ctx) as { op: string; docs: { doc_id: number; checksum: string }[] };
        const sr = bank.requestSignCode(
          b.op === 'SIGN' ? 'sign' : 'revoke',
          b.docs.map((d) => ({ id: `d_${d.doc_id}`, hash: d.checksum })),
        );
        return ok({
          otp_id: num(sr.id),
          op: b.op,
          len: sr.codeLength,
          tries: sr.attemptsLeft,
          valid_till: time(sr.expiresAt),
          total: sum(sr.total),
          ccy: '933',
        });
      },
    },
    {
      method: 'POST',
      path: /^\/v2\/otp\/(\d+)$/,
      handle: (ctx) => {
        const r = bank.confirm(`sr_${ctx.params[0]}`, String(body(ctx).otp));
        return ok({
          done: true,
          docs: r.documents.map((d) => ({
            doc_id: num(d.id),
            state: STATE[d.status],
            checksum: d.hash,
          })),
        });
      },
    },
    {
      method: 'POST',
      path: /^\/v2\/standing$/,
      handle: (ctx) => {
        const b = body(ctx);
        const s = bank.createSchedule({
          accountId: accountId(ctx, 'iban_from'),
          counterpartyId: `cp_${String(b.partner_id)}`,
          amount: { kopecks: Number(String(b.sum).replace('.', '')), currency: 'BYN' },
          purpose: String(b.details).split('\n'),
          purposeCode: {
            paymentKind: b.pay_kind as string | null,
            sign: b.pay_sign as '0' | '1',
            knp: String(b.knp),
          },
          dayOfMonth: Number(b.day),
          firstDate: fromDate(String(b.start)) ?? '',
        });
        return ok({ standing_id: num(s.id), state: 'ON', next: date(s.nextDate) });
      },
    },
    {
      method: 'GET',
      path: /^\/v2\/standing$/,
      handle: (ctx) => page(bank.listSchedules(accountId(ctx)).map(standing), ctx),
    },
    {
      method: 'POST',
      path: /^\/v2\/standing\/(\d+)\/off$/,
      handle: (ctx) => {
        const s = bank.stopSchedule(`sch_${ctx.params[0]}`);
        return ok({ standing_id: num(s.id), state: 'OFF', next: date(s.nextDate) });
      },
    },
  ];
  return startServer({
    bank,
    routes,
    idempotencyHeader: 'Request-Key',
    //сбой самого банка – HTTP 503 с пустым телом (раздел 1, «Ошибки»)
    unavailable: () => ({ status: 503 }),
    error: (error: BankError) => {
      const no = ERR_NO[error.code] ?? 9999;
      const tries =
        typeof error.details.attemptsLeft === 'number' ? { tries: error.details.attemptsLeft } : {};
      return { status: 200, body: { err: { no, text: error.code, ...tries } } };
    },
    //в демо-режиме без песочницы – ошибка 1004 (раздел 6)
    ...(options.demoMode
      ? {
          requireSandbox: () => ({
            status: 200,
            body: { err: { no: 1004, text: 'sandbox required' } },
          }),
        }
      : {}),
  });
}
