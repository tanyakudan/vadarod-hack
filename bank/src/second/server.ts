//Второй банк по contracts/second-bank-api.md: те же данные SQLite и те же функции правил,
//но нарочно другой формат ответов, коды ошибок числами и списки по страницам
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import {
  BankUnavailableError,
  ValidationFailedError,
  formatDateRu,
  isBankError,
  parseDateRu,
  sumMoney,
  type BankErrorCode,
  type Counterparty,
  type DocumentStatus,
  type Invoice,
  type Money,
  type PaymentDocument,
  type PaymentDraft,
  type PurposeCode,
  type RejectCode,
  type RuleCheck,
  type Schedule,
  type TaxItem,
} from '@vera/domain';
import type { StepInput } from '@vera/log';
import { BankContext, type BankContextOptions } from '../sandboxes.ts';
import { SEED_ACCOUNT_BASE } from '../seed/data.ts';
import type { BankStore } from '../store.ts';

const SECOND_HEADERS = {
  requestId: 'x-trace',
  idempotencyKey: 'request-key',
  sandboxId: 'x-sandbox-id',
} as const;

const sumStr = (m: Money): string =>
  `${Math.trunc(m.kopecks / 100)}.${String(m.kopecks % 100).padStart(2, '0')}`;

const dateStr = (iso: string): string => formatDateRu(iso);
const timeStr = (ts: string): string => `${dateStr(ts.slice(0, 10))} ${ts.slice(11, 19)}`;
const numId = (id: string): number => Number(id.replace(/^[a-z]+_/, ''));

function parseRuDateRequired(val: unknown): string {
  if (typeof val !== 'string') throw new ValidationFailedError();
  const iso = parseDateRu(val);
  if (!iso) throw new ValidationFailedError();
  return iso;
}

function parseRuDateOptional(val: unknown): string | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  return parseRuDateRequired(val);
}

function parseSumString(val: unknown): Money {
  if (typeof val !== 'string' || !/^\d+\.\d{2}$/.test(val)) {
    throw new ValidationFailedError();
  }
  const [rub = '0', kop = '00'] = val.split('.');
  return { kopecks: Number(rub) * 100 + Number(kop), currency: 'BYN' };
}

const code3 = (c: PurposeCode | null) => ({
  pay_kind: c?.paymentKind ?? null,
  pay_sign: c?.sign ?? null,
  knp: c?.knp ?? null,
});

const partyType = (status: 'ip' | 'legal'): 'IP' | 'UL' => (status === 'ip' ? 'IP' : 'UL');

//раздел 6, коды ошибок Второго банка
const ERR_NO: Partial<Record<BankErrorCode, number>> = {
  validation_failed: 1001,
  period_in_future: 1002,
  idempotency_conflict: 1003,
  sandbox_required: 1004,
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

//раздел 2.8, статусы документа
const STATE: Record<DocumentStatus, string> = {
  draft: 'NEW',
  signed: 'SIGNED',
  sent: 'IN_BANK',
  accepted: 'ACCEPTED',
  executed: 'DONE',
  rejected: 'DECLINED',
  revoked: 'RECALLED',
};

const STATUS_FROM_STATE = Object.fromEntries(
  Object.entries(STATE).map(([k, v]) => [v, k]),
) as Record<string, DocumentStatus>;

//раздел 2.7, правила и уровни
const RULE_CODE: Record<RuleCheck['rule'], string> = {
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

const BILL_STATUS = Object.fromEntries(
  Object.entries(BILL_STATE).map(([k, v]) => [v, k]),
) as Record<string, Invoice['status']>;

//раздел 5, номера причин отказа
const DECLINE_NO: Record<RejectCode, number> = {
  account_closed: 11,
  insufficient_funds: 12,
  format_invalid: 13,
  security_check_failed: 14,
  expired: 15,
  payer_unp_mismatch: 16,
  unpaid_obligations: 17,
  aml_info_missing: 18,
  budget_code_unknown: 19,
  technical_failure: 20,
  unknown: 99,
};

//раздел 2.8, пути к полю поручения в формате СПР
const FIELD_TO_SECOND: Record<string, string> = {
  'beneficiary.iban': 'f59.acc',
  'beneficiary.unp': 'f59.inn',
  'beneficiary.name': 'f59.name',
  'beneficiary.fullName': 'f59.fio',
  'beneficiary.bank.bic': 'f57d.bic',
  'payer.iban': 'f50k.acc',
  'payer.unp': 'f50k.unp',
  'payer.bank.bic': 'f52d.bic',
  amount: 'f32b.sum',
  purpose: 'f70',
  'budget.operationTypeCode': 'f26t',
  'budget.budgetPaymentCode': 'f77b.kpb',
};

function toSecondVars(params: RuleCheck['params']): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === 'maxLines') out.lines = String(value);
    else if (key === 'maxLineLength') out.line_len = String(value);
    else if (key === 'duplicateDays') out.days = String(value);
    else if (key === 'shortage' && typeof value === 'object' && !Array.isArray(value))
      out.shortage = sumStr(value);
    else if (key === 'taxItemIds' && Array.isArray(value))
      out.tax_items = value.map(numId).join(',');
    else if (key === 'taxDueDate' && typeof value === 'string') out.tax_due = dateStr(value);
    else if (key === 'nextBankDay' && typeof value === 'string') out.next_bank_day = dateStr(value);
  }
  return out;
}

const mapPartnerOut = (c: Counterparty) => ({
  partner_id: numId(c.id),
  type: partyType(c.status),
  name: c.name,
  fio: c.fullName,
  unp: c.unp,
  iban: c.iban,
  bic: c.bank.bic,
  bank_name: c.bank.name,
  ...code3(c.defaultPurposeCode),
  pay_count: c.paymentCount,
  last_pay_date: c.lastPayment ? dateStr(c.lastPayment.date) : null,
  last_pay_amount: c.lastPayment ? sumStr(c.lastPayment.amount) : null,
  last_pay_doc: c.lastPayment ? numId(c.lastPayment.documentId) : null,
});

const mapBillOut = (i: Invoice) => ({
  bill_id: numId(i.id),
  bill_no: i.number,
  kind: i.direction === 'payable' ? 'TO_PAY' : 'TO_RECEIVE',
  partner_id: numId(i.counterpartyId),
  sum: sumStr(i.amount),
  ccy: '933',
  pay_till: dateStr(i.dueDate),
  state: BILL_STATE[i.status],
  details: i.purpose,
  ...code3(i.purposeCode),
  doc_ids: i.documentIds.map(numId),
});

const mapBudgetItemOut = (t: TaxItem) => ({
  item_id: numId(t.id),
  title: t.name,
  sum: sumStr(t.amount),
  ccy: '933',
  pay_till: dateStr(t.dueDate),
  state: t.status === 'due' ? 'TO_PAY' : 'PAID',
  paid_on: t.paidDate ? dateStr(t.paidDate) : null,
  doc_id: t.documentId ? numId(t.documentId) : null,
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

const KIND_OUT = {
  counterparty: 'PARTNER',
  invoice: 'BILL',
  budget: 'BUDGET',
  repeat: 'COPY',
} as const;

const URGENCY_OUT = { non_urgent: 'N', urgent: 'U', instant: 'I' } as const;

const mapPaymentOut = (d: PaymentDocument) => ({
  doc_id: numId(d.id),
  doc_no: d.number,
  doc_date: dateStr(d.date),
  doc_title: d.title,
  state: STATE[d.status],
  kind: KIND_OUT[d.type],
  bill_id: d.invoiceId ? numId(d.invoiceId) : null,
  item_id: d.taxItemId ? numId(d.taxItemId) : null,
  copy_of: d.repeatOf ? numId(d.repeatOf) : null,
  standing_id: d.scheduleId ? numId(d.scheduleId) : null,
  group: d.batchId,
  urgency: URGENCY_OUT[d.urgency],
  f20: d.bankReference,
  f21: d.number,
  f32b: { ccy: '933', sum: sumStr(d.amount) },
  sum_words: d.amountInWords,
  f50k: {
    acc: d.payer.iban,
    status: partyType(d.payer.status),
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
  f32a_date: d.valueDate ? dateStr(d.valueDate) : null,
  f26t: d.budget?.operationTypeCode ?? null,
  f77b: d.budget
    ? { uno: d.payer.unp, kpb: d.budget.budgetPaymentCode, unb: d.beneficiary.unp, unn: null }
    : null,
  checksum: d.hash,
  decline: d.rejectReason
    ? {
        no: DECLINE_NO[d.rejectReason.code] ?? 99,
        field: d.rejectReason.field ? (FIELD_TO_SECOND[d.rejectReason.field] ?? null) : null,
      }
    : null,
  log: (d.statusHistory ?? [{ to: d.status, at: d.createdAt }]).map((h) => ({
    state: STATE[h.to],
    at: timeStr(h.at),
  })),
});

const mapStandingOut = (s: Schedule) => ({
  standing_id: numId(s.id),
  state: s.status === 'active' ? 'ON' : 'OFF',
  iban_from: SEED_ACCOUNT_BASE.iban,
  partner_id: numId(s.counterpartyId),
  sum: sumStr(s.amount),
  ccy: '933',
  details: s.purpose.join('\n'),
  ...code3(s.purposeCode),
  day: s.dayOfMonth,
  next: dateStr(s.nextDate),
  created: timeStr(s.createdAt),
});

export type SecondBankOptions = (BankContext | BankContextOptions) & {
  pageSize?: number;
};

export function buildSecondBank(
  options: BankContext | BankContextOptions = {},
  extra: { pageSize?: number } = {},
): FastifyInstance & { readonly context: BankContext; readonly store: BankStore } {
  const ctx = options instanceof BankContext ? options : new BankContext(options);
  const maxPageSize = extra.pageSize ?? 50;
  const app = Fastify({ logger: false });

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = typeof body === 'string' ? body.trim() : '';
    if (text === '') {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(text));
    } catch {
      done(new ValidationFailedError());
    }
  });

  app.get('/health', async () => ({ status: 'ok', service: 'second-bank' }));

  const paginate = <T>(
    rows: T[],
    q: Record<string, unknown>,
    extraFields: Record<string, unknown> = {},
  ) => {
    const reqSize = typeof q.size === 'string' ? Number(q.size) : maxPageSize;
    const size = Math.max(
      1,
      Math.min(Number.isFinite(reqSize) ? reqSize : maxPageSize, maxPageSize),
    );
    const reqPage = typeof q.page === 'string' ? Number(q.page) : 1;
    const page = Math.max(1, Number.isFinite(reqPage) ? reqPage : 1);
    const pages = Math.max(1, Math.ceil(rows.length / size));
    return {
      ...extraFields,
      rows: rows.slice((page - 1) * size, page * size),
      page,
      pages,
    };
  };

  const resolveAccountId = (ibanVal: unknown): string =>
    ibanVal === SEED_ACCOUNT_BASE.iban ? SEED_ACCOUNT_BASE.id : 'acc_unknown';

  const runSecondStep = <T>(
    req: FastifyRequest,
    reply: FastifyReply,
    action: StepInput['action'],
    input: StepInput['input'],
    idempotent: boolean,
    fn: (
      store: BankStore,
      requestId: string,
      sandboxId: string | undefined,
    ) => {
      body: T;
      output?: StepInput['output'];
      result?: StepInput['result'];
      reason?: string;
    },
  ) => {
    const started = Date.now();
    const sandboxId = ctx.resolveSandboxId(req.headers[SECOND_HEADERS.sandboxId]);
    const requestId = ctx.resolveRequestId(req.headers[SECOND_HEADERS.requestId]);
    const store = ctx.getStore(sandboxId);

    if (store.unavailableNext > 0) {
      store.unavailableNext -= 1;
      throw new BankUnavailableError();
    }
    if (store.isUnavailable()) {
      throw new BankUnavailableError();
    }
    store.tickAutoTransitions();

    const rawKey = req.headers[SECOND_HEADERS.idempotencyKey];
    const idemKey = idempotent && typeof rawKey === 'string' && rawKey.length > 0 ? rawKey : null;
    const scopeKey = idemKey ? `second:${req.method}:${req.url.split('?')[0]}:${idemKey}` : null;

    if (scopeKey) {
      const cached = store.checkIdempotency(scopeKey, req.body);
      if (cached) {
        return reply.code(cached.statusCode).send(cached.body);
      }
    }

    try {
      const res = fn(store, requestId, sandboxId);
      if (scopeKey) {
        store.saveIdempotency(scopeKey, req.body, 200, res.body);
      }
      ctx.logStep(requestId, sandboxId, {
        actor: 'bank',
        bank: 'second',
        action,
        input,
        ...(res.output ? { output: res.output } : {}),
        result: res.result ?? 'ok',
        ...(res.reason ? { reason: res.reason } : {}),
        durationMs: Date.now() - started,
      });
      return reply.code(200).send(res.body);
    } catch (error) {
      const code = isBankError(error) ? error.code : 'internal';
      const resultMap: Partial<Record<string, StepInput['result']>> = {
        wrong_code: 'wrong_code',
        hash_mismatch: 'hash_mismatch',
        revoke_too_late: 'too_late',
        rule_blocked: 'block',
      };
      ctx.logStep(requestId, sandboxId, {
        actor: 'bank',
        bank: 'second',
        action,
        input,
        result: resultMap[code] ?? 'error',
        reason: code,
        durationMs: Date.now() - started,
      });
      throw error;
    }
  };

  app.get('/v2/accounts', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    const accountId = resolveAccountId(q.iban);
    return runSecondStep(req, reply, 'get_account', { accountId }, false, (store) => {
      const a = store.getAccount(accountId);
      return {
        body: {
          iban: a.iban,
          ccy: '933',
          owner_type: partyType(a.owner.status),
          owner_name: a.owner.name,
          owner_fio: a.owner.fullName,
          owner_unp: a.owner.unp,
          bic: a.bank.bic,
          bank_name: a.bank.name,
          opened: dateStr(a.historyStart),
          op_day: dateStr(a.bankDay.date),
          op_day_end: a.bankDay.end,
          op_day_open: a.bankDay.isOpen,
          op_day_next: dateStr(a.bankDay.next),
        },
        output: { accountId: a.id, historyStart: a.historyStart },
      };
    });
  });

  app.get('/v2/balances', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    const accountId = resolveAccountId(q.iban);
    return runSecondStep(req, reply, 'get_balance', { accountId }, false, (store) => {
      const b = store.getBalance(accountId);
      return {
        body: {
          iban: SEED_ACCOUNT_BASE.iban,
          amount: sumStr(b.balance),
          hold: sumStr(b.pending),
          ccy: '933',
          date: timeStr(b.asOf),
        },
        output: {
          balanceKopecks: b.balance.kopecks,
          pendingKopecks: b.pending.kopecks,
        },
      };
    });
  });

  app.get('/v2/statement', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    const accountId = resolveAccountId(q.iban);
    return runSecondStep<unknown>(req, reply, 'get_statement', { accountId }, false, (store) => {
      const from = parseRuDateRequired(q.date_from);
      const to = parseRuDateRequired(q.date_to);
      const counterpartyId =
        typeof q.partner_id === 'string' && q.partner_id.length > 0
          ? `cp_${q.partner_id}`
          : undefined;
      const direction =
        q.dc === 'D' ? ('outgoing' as const) : q.dc === 'C' ? ('incoming' as const) : undefined;
      const s = store.getStatement({ accountId, from, to, counterpartyId, direction });
      //период целиком раньше открытия счета – код 2201 (contracts/second-bank-api.md, раздел 2.3)
      if (s.openingBalance === null || s.closingBalance === null) {
        return {
          body: { err: { no: 2201, text: 'period before account opened' } },
          output: {
            operations: 0,
            incomeKopecks: 0,
            expenseKopecks: 0,
            historyStart: s.historyStart,
          },
          result: 'empty',
          reason: 'before_history_start',
        };
      }
      const rows = s.operations.map((o) => ({
        op_id: numId(o.id),
        op_date: dateStr(o.date),
        dc: o.direction === 'outgoing' ? 'D' : 'C',
        amount: sumStr(o.amount),
        partner_id: o.counterpartyId ? numId(o.counterpartyId) : null,
        details: o.purpose,
        category: o.category,
        doc_id: o.documentId ? numId(o.documentId) : null,
      }));
      return {
        body: paginate(rows, q, {
          iban: SEED_ACCOUNT_BASE.iban,
          date_from: dateStr(s.from),
          date_to: dateStr(s.to),
          opened: dateStr(s.historyStart),
          saldo_in: sumStr(s.openingBalance),
          saldo_out: sumStr(s.closingBalance),
          turnover_dt: sumStr(s.expense),
          turnover_ct: sumStr(s.income),
          ccy: '933',
        }),
        output: {
          operations: s.operations.length,
          incomeKopecks: s.income.kopecks,
          expenseKopecks: s.expense.kopecks,
          historyStart: s.historyStart,
        },
      };
    });
  });

  app.get('/v2/partners', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    const search = typeof q.search === 'string' ? q.search : '';
    return runSecondStep(
      req,
      reply,
      'find_counterparties',
      { queryLength: search.length },
      false,
      (store) => {
        const items = store.findCounterparties(search);
        return {
          body: paginate(items.map(mapPartnerOut), q),
          output: { count: items.length, counterpartyIds: items.map((c) => c.id) },
          result: items.length === 0 ? 'empty' : 'ok',
        };
      },
    );
  });

  app.get('/v2/bills', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    return runSecondStep(req, reply, 'list_invoices', {}, false, (store) => {
      const direction = q.kind === 'TO_RECEIVE' ? 'receivable' : 'payable';
      const states =
        typeof q.state === 'string' && q.state.length > 0
          ? q.state.split(',').map((s) => {
              const mapped = BILL_STATUS[s];
              if (!mapped) throw new ValidationFailedError();
              return mapped;
            })
          : undefined;
      const dueFrom = parseRuDateOptional(q.pay_till_from);
      const dueTo = parseRuDateOptional(q.pay_till_to);
      const counterpartyId =
        typeof q.partner_id === 'string' && q.partner_id.length > 0
          ? `cp_${q.partner_id}`
          : undefined;
      const items = store.listInvoices({
        direction,
        status: states,
        dueFrom,
        dueTo,
        counterpartyId,
      });
      return {
        body: paginate(items.map(mapBillOut), q),
        output: {
          invoiceIds: items.map((i) => i.id),
          totalKopecks: sumMoney(items.map((i) => i.amount)).kopecks,
        },
        result: items.length === 0 ? 'empty' : 'ok',
      };
    });
  });

  app.get('/v2/budget-calendar', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    return runSecondStep(req, reply, 'get_tax_calendar', {}, false, (store) => {
      const from = parseRuDateRequired(q.from);
      const to = parseRuDateRequired(q.to);
      const items = store.getTaxCalendar({ from, to });
      return {
        body: paginate(items.map(mapBudgetItemOut), q),
        output: {
          taxItemIds: items.map((t) => t.id),
          totalKopecks: sumMoney(items.map((t) => t.amount)).kopecks,
        },
      };
    });
  });

  app.post('/v2/payments', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    return runSecondStep(req, reply, 'create_draft', {}, true, (store, requestId, sandboxId) => {
      const accountId = resolveAccountId(b.iban_from);
      const common = {
        accountId,
        ...(typeof b.group === 'string' ? { batchId: b.group } : {}),
        ...(typeof b.standing_id === 'number' ? { scheduleId: `sch_${b.standing_id}` } : {}),
        ...(typeof b.sum === 'string' ? { amount: parseSumString(b.sum) } : {}),
        ...(typeof b.details === 'string' ? { purpose: b.details.split('\n') } : {}),
      };
      let draft: PaymentDraft;
      if (b.kind === 'BILL') {
        draft = { ...common, type: 'invoice', invoiceId: `inv_${String(b.bill_id)}` };
      } else if (b.kind === 'BUDGET') {
        draft = { ...common, type: 'budget', taxItemId: `tax_${String(b.item_id)}` };
      } else if (b.kind === 'COPY') {
        draft = { ...common, type: 'repeat', repeatOf: `d_${String(b.copy_of)}` };
      } else if (b.kind === 'PARTNER') {
        if (!common.amount || !common.purpose || common.purpose.length === 0) {
          throw new ValidationFailedError();
        }
        const hasCode = typeof b.knp === 'string' && typeof b.pay_sign === 'string';
        draft = {
          ...common,
          type: 'counterparty',
          counterpartyId: `cp_${String(b.partner_id)}`,
          amount: common.amount,
          purpose: common.purpose,
          ...(hasCode
            ? {
                purposeCode: {
                  paymentKind: typeof b.pay_kind === 'string' ? b.pay_kind : null,
                  sign: b.pay_sign === '0' ? '0' : '1',
                  knp: String(b.knp),
                },
              }
            : {}),
        };
      } else {
        throw new ValidationFailedError();
      }

      const r = store.createDraft(draft);
      for (const check of r.checks) {
        ctx.logStep(requestId, sandboxId, {
          actor: 'rules',
          action: check.rule,
          input: { documentId: r.document.id },
          result: check.result,
          ...(check.reason ? { reason: check.reason } : {}),
          ruleRef: check.ruleRef,
          durationMs: 0,
        });
      }
      return {
        body: {
          doc_id: numId(r.document.id),
          doc_no: r.document.number,
          doc_date: dateStr(r.document.date),
          state: STATE[r.document.status],
          checksum: r.hash,
          can_sign: r.signable,
          validation: r.checks.map((c) => ({
            rule: RULE_CODE[c.rule],
            level: LEVEL[c.result],
            code: c.reason === null ? null : c.reason.toUpperCase(),
            vars: toSecondVars(c.params),
          })),
        },
        output: {
          documentId: r.document.id,
          hash: r.hash,
          signable: r.signable,
        },
      };
    });
  });

  app.delete('/v2/payments/:docId', async (req, reply) => {
    const { docId } = req.params as { docId: string };
    const id = `d_${docId}`;
    return runSecondStep(req, reply, 'delete_draft', { documentId: id }, false, (store) => {
      store.deleteDraft(id);
      return { body: { deleted: true } };
    });
  });

  app.get('/v2/payments/:docId', async (req, reply) => {
    const { docId } = req.params as { docId: string };
    const id = `d_${docId}`;
    return runSecondStep(req, reply, 'get_document', { documentId: id }, false, (store) => {
      const doc = store.getDocument(id, true);
      return {
        body: mapPaymentOut(doc),
        output: { status: doc.status, rejectCode: doc.rejectReason?.code ?? null },
      };
    });
  });

  app.get('/v2/payments', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    return runSecondStep(req, reply, 'list_documents', {}, false, (store) => {
      const statuses =
        typeof q.state === 'string' && q.state.length > 0
          ? q.state.split(',').map((s) => {
              const st = STATUS_FROM_STATE[s];
              if (!st) throw new ValidationFailedError();
              return st;
            })
          : undefined;
      const counterpartyId =
        typeof q.partner_id === 'string' && q.partner_id.length > 0
          ? `cp_${q.partner_id}`
          : undefined;
      const number = typeof q.doc_no === 'string' && q.doc_no.length > 0 ? q.doc_no : undefined;
      const from = parseRuDateOptional(q.date_from);
      const to = parseRuDateOptional(q.date_to);
      const scheduleId =
        typeof q.standing_id === 'string' && q.standing_id.length > 0
          ? `sch_${q.standing_id}`
          : undefined;
      //Второй банк отдает log и в списке, адаптер его срежет сам (раздел 2.9)
      const docs = store.listDocuments(
        { status: statuses, counterpartyId, number, from, to, scheduleId, limit: 1000 },
        true,
      );
      return {
        body: paginate(docs.map(mapPaymentOut), q),
        output: { documentIds: docs.map((d) => d.id) },
      };
    });
  });

  app.post('/v2/otp', async (req, reply) => {
    const b = (req.body ?? {}) as { op?: string; docs?: { doc_id: number; checksum: string }[] };
    return runSecondStep(req, reply, 'code_sent', {}, true, (store) => {
      if ((b.op !== 'SIGN' && b.op !== 'RECALL') || !Array.isArray(b.docs) || b.docs.length === 0) {
        throw new ValidationFailedError();
      }
      const action = b.op === 'SIGN' ? 'sign' : 'revoke';
      const items = b.docs.map((d) => ({ id: `d_${d.doc_id}`, hash: d.checksum }));
      const sr = store.requestSignCode(action, items);
      return {
        body: {
          otp_id: numId(sr.id),
          op: b.op,
          len: sr.codeLength,
          tries: sr.attemptsLeft,
          valid_till: timeStr(sr.expiresAt),
          total: sumStr(sr.total),
          ccy: '933',
        },
        output: {
          signRequestId: sr.id,
          channel: sr.channel,
          attemptsLeft: sr.attemptsLeft,
        },
      };
    });
  });

  app.post('/v2/otp/:otpId', async (req, reply) => {
    const { otpId } = req.params as { otpId: string };
    const signRequestId = `sr_${otpId}`;
    const b = (req.body ?? {}) as { otp?: unknown };
    return runSecondStep(req, reply, 'sign_verified', { signRequestId }, true, (store) => {
      if (typeof b.otp !== 'string' || !/^\d+$/.test(b.otp)) {
        throw new ValidationFailedError();
      }
      const r = store.confirm(signRequestId, b.otp);
      return {
        body: {
          done: true,
          docs: r.documents.map((d) => ({
            doc_id: numId(d.id),
            state: STATE[d.status],
            checksum: d.hash,
          })),
        },
        output: {
          documents: r.documents.map((d) => ({ id: d.id, status: d.status })),
        },
      };
    });
  });

  app.post('/v2/standing', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    return runSecondStep(req, reply, 'create_schedule', {}, true, (store) => {
      const accountId = resolveAccountId(b.iban_from);
      const amount = parseSumString(b.sum);
      const firstDate = parseRuDateRequired(b.start);
      const dayOfMonth = Number(b.day);
      if (
        !Number.isInteger(dayOfMonth) ||
        dayOfMonth < 1 ||
        dayOfMonth > 31 ||
        typeof b.details !== 'string' ||
        typeof b.knp !== 'string' ||
        (b.pay_sign !== '0' && b.pay_sign !== '1')
      ) {
        throw new ValidationFailedError();
      }
      const s = store.createSchedule({
        accountId,
        counterpartyId: `cp_${String(b.partner_id)}`,
        amount,
        purpose: b.details.split('\n'),
        purposeCode: {
          paymentKind: typeof b.pay_kind === 'string' ? b.pay_kind : null,
          sign: b.pay_sign,
          knp: b.knp,
        },
        dayOfMonth,
        firstDate,
      });
      return {
        body: {
          standing_id: numId(s.id),
          state: 'ON',
          next: dateStr(s.nextDate),
        },
        output: { scheduleId: s.id, dayOfMonth: s.dayOfMonth },
      };
    });
  });

  app.get('/v2/standing', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    const accountId = resolveAccountId(q.iban);
    return runSecondStep(req, reply, 'list_schedules', { accountId }, false, (store) => {
      const items = store.listSchedules(accountId);
      return {
        body: paginate(items.map(mapStandingOut), q),
        output: {
          scheduleIds: items.map((s) => s.id),
          statuses: items.map((s) => s.status),
        },
        result: items.length === 0 ? 'empty' : 'ok',
      };
    });
  });

  app.post('/v2/standing/:standingId/off', async (req, reply) => {
    const { standingId } = req.params as { standingId: string };
    const id = `sch_${standingId}`;
    return runSecondStep(req, reply, 'stop_schedule', { scheduleId: id }, false, (store) => {
      const s = store.stopSchedule(id);
      return {
        body: {
          standing_id: numId(s.id),
          state: 'OFF',
          next: dateStr(s.nextDate),
        },
        output: { scheduleId: s.id, status: s.status },
      };
    });
  });

  //ошибки Второго банка возвращаются с HTTP 200 и полем err, а сбой самого банка – HTTP 503
  app.setErrorHandler((error, _req, reply) => {
    if (isBankError(error)) {
      if (error.code === 'bank_unavailable') {
        return reply.code(503).send();
      }
      const no = ERR_NO[error.code] ?? 9999;
      const tries =
        typeof error.details.attemptsLeft === 'number' ? { tries: error.details.attemptsLeft } : {};
      return reply.code(200).send({ err: { no, text: error.code, ...tries } });
    }
    return reply.code(503).send();
  });

  return Object.assign(app, {
    context: ctx,
    get store() {
      return ctx.store;
    },
  });
}
