//Второй банк по спецификации API v1 из архива организаторов (Хакатон.rar),
//реализует все 7 эндпоинтов /api/v1/... (клиенты, балансы, контрагенты, документы EAV PAYDOCBY,
//создание POST -> заполнение PATCH -> подписание /sign) и хранит тестовых клиентов 2000000020-2000000034.
//Для клиента 2000000001 (ИП Котова) работает поверх общей базы SQLite BankStore и правил bank/src/rules/
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import {
  BankUnavailableError,
  NotFoundError,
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
  type RejectCode,
  type RuleCheck,
  type Schedule,
  type TaxItem,
} from '@vera/domain';
import type { StepInput } from '@vera/log';
import { BankContext, type BankContextOptions } from '../sandboxes.ts';
import { SEED_ACCOUNT_BASE } from '../seed/data.ts';
import type { BankStore } from '../store.ts';
import { VADAROD_FIXTURES } from './vadarod-fixtures.ts';

export const DEMO_CLIENT_ID = 2000000001;
const DEMO_CREATOR_ID = 30700001;
const DEMO_POST_CREATOR_ID = 1100000001;

const API_HEADERS = {
  requestId: 'x-request-id',
  idempotencyKey: 'x-idempotency-key',
  sandboxId: 'x-sandbox-id',
} as const;

const sumStr = (m: Money): string =>
  `${Math.trunc(m.kopecks / 100)}.${String(m.kopecks % 100).padStart(2, '0')}`;

const dateStr = (iso: string): string => formatDateRu(iso);
const timeStr = (ts: string): string => `${dateStr(ts.slice(0, 10))} ${ts.slice(11, 19)}`;
const numId = (id: string): number => Number(id.replace(/^[a-z]+_/, ''));

function parseIsoOrRuDateRequired(val: unknown): string {
  if (typeof val !== 'string') throw new ValidationFailedError();
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  const iso = parseDateRu(val);
  if (!iso) throw new ValidationFailedError();
  return iso;
}

function parseIsoOrRuDateOptional(val: unknown): string | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  return parseIsoOrRuDateRequired(val);
}

function parseSumString(val: unknown): Money {
  if (typeof val !== 'string' || !/^\d+\.\d{2}$/.test(val)) {
    throw new ValidationFailedError();
  }
  const [rub = '0', kop = '00'] = val.split('.');
  return { kopecks: Number(rub) * 100 + Number(kop), currency: 'BYN' };
}

function parseClientId(raw: string): number {
  if (!/^\d+$/.test(raw)) throw new ValidationFailedError();
  return Number(raw);
}

//статусы документов по API Документы / Заполнение / Подписание из архива организаторов
const STATUS_META: Record<
  DocumentStatus,
  { id: number; name: string; iconName: string; statusColor: string }
> = {
  draft: { id: 17010, name: 'Готов к подписанию', iconName: 'InProgress', statusColor: '#F5A623' },
  signed: { id: 17015, name: 'Подписан', iconName: 'InProgress', statusColor: '#2B7DE9' },
  sent: { id: 17020, name: 'Принят банком', iconName: 'InProgress', statusColor: '#2B7DE9' },
  accepted: {
    id: 17025,
    name: 'Принят к исполнению',
    iconName: 'InProgress',
    statusColor: '#2B7DE9',
  },
  executed: { id: 17041, name: 'Исполнен', iconName: 'Success', statusColor: '#21A19A' },
  rejected: { id: 17050, name: 'Отклонен', iconName: 'Error', statusColor: '#D9383A' },
  revoked: { id: 17060, name: 'Отозван', iconName: 'Warning', statusColor: '#8C8C8C' },
};

const STATUS_FROM_ID: Record<number, DocumentStatus> = {
  17001: 'draft',
  17010: 'draft',
  17015: 'signed',
  17020: 'sent',
  17025: 'accepted',
  17041: 'executed',
  17050: 'rejected',
  17060: 'revoked',
};

const HTTP_STATUS_FOR_ERROR: Partial<Record<BankErrorCode, number>> = {
  validation_failed: 400,
  period_in_future: 400,
  sandbox_required: 400,
  not_found: 404,
  idempotency_conflict: 409,
  not_draft: 409,
  hash_mismatch: 409,
  revoke_too_late: 409,
  already_executed: 409,
  already_revoked: 409,
  not_sent: 409,
  rule_blocked: 422,
  wrong_code: 422,
  code_expired: 422,
  attempts_exceeded: 422,
  bank_unavailable: 503,
};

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

const LEVEL_MAP: Record<RuleCheck['result'], 'INFO' | 'WARN' | 'ERROR'> = {
  ok: 'INFO',
  warn: 'WARN',
  block: 'ERROR',
};

const REJECT_NO: Record<RejectCode, number> = {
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

const FIELD_TO_ATTR: Record<string, string> = {
  'beneficiary.iban': 'COMMON_COLUMNS_CONTRAGENT_ACCOUNT',
  'beneficiary.unp': 'COMMON_COLUMNS_CONTRAGENT_IDENTIFICATION_NUMBER',
  'beneficiary.name': 'COMMON_COLUMNS_CONTRAGENT',
  'beneficiary.fullName': 'COMMON_COLUMNS_CONTRAGENT',
  'beneficiary.bank.bic': 'COMMON_COLUMNS_CONTRAGENT_BANK_BIC',
  'payer.iban': 'COMMON_COLUMNS_CUSTOMER_ACCOUNT',
  'payer.unp': 'COMMON_COLUMNS_CUSTOMER_UNP',
  amount: 'COMMON_COLUMNS_AMOUNT',
  purpose: 'PAYMENT_PURPOSE',
};

function mapRuleVars(params: RuleCheck['params']): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === 'maxLines' && typeof value === 'number') out.lines = String(value);
    else if (key === 'maxLineLength' && typeof value === 'number') out.line_len = String(value);
    else if (key === 'duplicateDays' && typeof value === 'number') out.days = String(value);
    else if (key === 'shortage' && typeof value === 'object' && !Array.isArray(value)) {
      out.shortage = sumStr(value);
    } else if (key === 'taxItemIds' && Array.isArray(value)) {
      out.tax_items = value.map(numId).join(',');
    } else if (key === 'taxDueDate' && typeof value === 'string') {
      out.tax_due = dateStr(value);
    } else if (key === 'nextBankDay' && typeof value === 'string') {
      out.next_bank_day = dateStr(value);
    }
  }
  return out;
}

function mapValidationOut(c: RuleCheck) {
  return {
    rule: RULE_CODE[c.rule],
    level: LEVEL_MAP[c.result],
    code: c.reason ? c.reason.toUpperCase() : null,
    vars: mapRuleVars(c.params),
  };
}

function mapCounterpartyOut(c: Counterparty) {
  return {
    counterparty_id: `CP-${String(numId(c.id)).padStart(3, '0')}`,
    name: c.name,
    unp: c.unp,
    account: c.iban,
    bank: c.bank.name,
    bic: c.bank.bic,
    //расширение метаданных для полного контракта BankGateway (внешние клиенты их игнорируют)
    meta: {
      type: c.status === 'ip' ? 'IP' : 'UL',
      fullName: c.fullName,
      paymentKind: c.defaultPurposeCode?.paymentKind ?? null,
      sign: c.defaultPurposeCode?.sign ?? null,
      knp: c.defaultPurposeCode?.knp ?? null,
      paymentCount: c.paymentCount,
      lastPaymentDate: c.lastPayment ? dateStr(c.lastPayment.date) : null,
      lastPaymentAmount: c.lastPayment ? sumStr(c.lastPayment.amount) : null,
      lastPaymentDocId: c.lastPayment ? numId(c.lastPayment.documentId) : null,
    },
  };
}

type DocAttr = { enumName: string; value: string | null };

//каноническое представление документа PAYDOCBY в формате EAV из API Документы.docx
function mapDocumentOut(d: PaymentDocument, includeHistory: boolean) {
  const statusInfo = STATUS_META[d.status];
  const attributes: DocAttr[] = [
    { enumName: 'PAYMENT_TYPE', value: '1' },
    { enumName: 'PAYMENT_URGENCY', value: d.priority ?? '21' },
    { enumName: 'CHARGES_TYPE', value: d.charges ?? '1' },
    { enumName: 'COMMON_COLUMNS_DOC_DATE', value: dateStr(d.date) },
    { enumName: 'COMMON_COLUMNS_DOC_NUMBER', value: d.number },
    { enumName: 'COMMON_COLUMNS_CUSTOMER_UNP', value: d.payer.unp },
    { enumName: 'COMMON_COLUMNS_CUSTOMER_ACCOUNT', value: d.payer.iban },
    { enumName: 'COMMON_COLUMNS_CUSTOMER_CURRENCY_CODE', value: '933' },
    { enumName: 'COMMON_COLUMNS_AMOUNT', value: sumStr(d.amount) },
    { enumName: 'PAYMENT_PURPOSE', value: d.purpose.join('\n') },
    { enumName: 'COMMON_COLUMNS_CONTRAGENT', value: d.beneficiary.name },
    {
      enumName: 'COMMON_COLUMNS_CONTRAGENT_IDENTIFICATION_NUMBER',
      value: d.beneficiary.unp,
    },
    { enumName: 'COMMON_COLUMNS_CONTRAGENT_ACCOUNT', value: d.beneficiary.iban },
    { enumName: 'CONTRAGENT_BANK_NAME', value: d.beneficiary.bank.name },
    { enumName: 'COMMON_COLUMNS_CONTRAGENT_BANK_BIC', value: d.beneficiary.bank.bic },
    { enumName: 'COMMON_COLUMNS_CONTRAGENT_BANK_COUNTRY_CODE', value: '112' },
  ];
  if (d.bankReference) {
    attributes.push({ enumName: 'COMMON_COLUMNS_DOC_REFERENCE', value: d.bankReference });
  }
  if (d.sentAt) {
    attributes.push({ enumName: 'COMMON_COLUMNS_DATE_RECEIVED', value: timeStr(d.sentAt) });
  }
  if (d.executedAt) {
    attributes.push({ enumName: 'COMMON_COLUMNS_DATE_EXECUTION', value: timeStr(d.executedAt) });
  }
  return {
    id: numId(d.id),
    docType: 'PAYDOCBY',
    attributes,
    status: {
      id: statusInfo.id,
      name: statusInfo.name,
      businessDescription: d.rejectReason ? d.rejectReason.code : null,
      iconName: statusInfo.iconName,
      statusColor: statusInfo.statusColor,
    },
    customerCreatorId: DEMO_CREATOR_ID,
    postClientCreatorId: DEMO_POST_CREATOR_ID,
    serviceType: 'INTERNET_CLIENT',
    isFavorite: false,
    //расширение для полного контракта BankGateway (поля СПР, ссылки и история статусов)
    meta: {
      title: d.title,
      type: d.type,
      amountInWords: d.amountInWords,
      payerName: d.payer.name,
      payerFullName: d.payer.fullName,
      payerStatus: d.payer.status,
      payerBankBic: d.payer.bank.bic,
      payerBankName: d.payer.bank.name,
      beneficiaryFullName: d.beneficiary.fullName,
      beneficiaryStatus: d.beneficiary.status,
      purposeCode: d.purposeCode,
      urgency: d.urgency,
      priority: d.priority,
      charges: d.charges,
      valueDate: d.valueDate ? dateStr(d.valueDate) : null,
      budget: d.budget,
      invoiceId: d.invoiceId ? numId(d.invoiceId) : null,
      taxItemId: d.taxItemId ? numId(d.taxItemId) : null,
      repeatOf: d.repeatOf ? numId(d.repeatOf) : null,
      scheduleId: d.scheduleId ? numId(d.scheduleId) : null,
      batchId: d.batchId,
      hash: d.hash,
      createdAt: timeStr(d.createdAt),
      signedAt: d.signedAt ? timeStr(d.signedAt) : null,
      sentAt: d.sentAt ? timeStr(d.sentAt) : null,
      acceptedAt: d.acceptedAt ? timeStr(d.acceptedAt) : null,
      executedAt: d.executedAt ? timeStr(d.executedAt) : null,
      rejectedAt: d.rejectedAt ? timeStr(d.rejectedAt) : null,
      revokedAt: d.revokedAt ? timeStr(d.revokedAt) : null,
      decline: d.rejectReason
        ? {
            no: REJECT_NO[d.rejectReason.code] ?? 99,
            code: d.rejectReason.code,
            field: d.rejectReason.field ? (FIELD_TO_ATTR[d.rejectReason.field] ?? null) : null,
            rawField: d.rejectReason.field,
          }
        : null,
      statusHistory: includeHistory
        ? (d.statusHistory ?? []).map((h) => ({
            from: h.from,
            to: h.to,
            at: timeStr(h.at),
          }))
        : undefined,
    },
  };
}

function mapInvoiceOut(inv: Invoice) {
  return {
    id: numId(inv.id),
    number: inv.number,
    direction: inv.direction,
    counterpartyId: `CP-${String(numId(inv.counterpartyId)).padStart(3, '0')}`,
    amount: sumStr(inv.amount),
    currencyCode: '933',
    dueDate: inv.dueDate,
    status: inv.status,
    purpose: inv.purpose,
    purposeCode: inv.purposeCode,
    documentIds: inv.documentIds.map(numId),
  };
}

function mapTaxOut(t: TaxItem) {
  return {
    id: numId(t.id),
    name: t.name,
    amount: sumStr(t.amount),
    currencyCode: '933',
    dueDate: t.dueDate,
    status: t.status,
    paidDate: t.paidDate,
    documentId: t.documentId ? numId(t.documentId) : null,
    beneficiary: {
      name: t.budget.beneficiary.name,
      unp: t.budget.beneficiary.unp,
      account: t.budget.beneficiary.iban,
      bic: t.budget.beneficiary.bank.bic,
      bankName: t.budget.beneficiary.bank.name,
    },
    budgetPaymentCode: t.budget.budgetPaymentCode,
    operationTypeCode: t.budget.operationTypeCode,
    purposeCode: t.budget.purposeCode,
    purpose: t.budget.purpose,
  };
}

function mapScheduleOut(s: Schedule) {
  return {
    id: numId(s.id),
    status: s.status,
    accountNumber: SEED_ACCOUNT_BASE.iban,
    counterpartyId: `CP-${String(numId(s.counterpartyId)).padStart(3, '0')}`,
    amount: sumStr(s.amount),
    currencyCode: '933',
    purpose: s.purpose,
    purposeCode: s.purposeCode,
    dayOfMonth: s.dayOfMonth,
    nextDate: s.nextDate,
    createdAt: timeStr(s.createdAt),
  };
}

type FixtureDoc = {
  id: number;
  docType: string;
  attributes: DocAttr[];
  status: {
    id: number;
    name: string;
    businessDescription: string | null;
    iconName: string;
    statusColor: string;
  };
  customerCreatorId: number;
  postClientCreatorId: number | null;
  serviceType: string;
  isFavorite: boolean;
};

function sliceLimitOffset<T>(rows: readonly T[], q: Record<string, unknown>, maxPageSize: number) {
  const reqLimit = typeof q.limit === 'string' ? Number(q.limit) : maxPageSize;
  const limit = Math.max(
    1,
    Math.min(Number.isFinite(reqLimit) ? reqLimit : maxPageSize, maxPageSize),
  );
  const reqOffset = typeof q.offset === 'string' ? Number(q.offset) : 0;
  const offset = Math.max(0, Number.isFinite(reqOffset) ? reqOffset : 0);
  return rows.slice(offset, offset + limit);
}

function attrVal(attrs: readonly DocAttr[], name: string): string | null {
  return attrs.find((a) => a.enumName === name)?.value ?? null;
}

function parseCounterpartyNum(raw: unknown): string {
  if (typeof raw === 'number' && Number.isInteger(raw)) return `cp_${raw}`;
  if (typeof raw === 'string') {
    const m = /^CP-0*(\d+)$/i.exec(raw);
    if (m?.[1]) return `cp_${Number(m[1])}`;
    if (/^\d+$/.test(raw)) return `cp_${Number(raw)}`;
    if (/^cp_\d+$/.test(raw)) return raw;
  }
  throw new ValidationFailedError();
}

export type SecondBankOptions = BankContextOptions & {
  pageSize?: number;
};

export function buildSecondBank(
  options: BankContext | BankContextOptions = {},
  extra: { pageSize?: number } = {},
): FastifyInstance & { readonly context: BankContext; readonly store: BankStore } {
  const ctx = options instanceof BankContext ? options : new BankContext(options);
  const maxPageSize = extra.pageSize ?? 50;
  const app = Fastify({ logger: false });

  //временные слоты черновиков для двухшагового цикла POST -> PATCH у клиента 2000000001
  const pendingShells = new Map<string, Map<number, { docId: string | null }>>();
  let nextShellId = 900000;

  //созданные в памяти документы для тестовых клиентов из архива организаторов (2000000020-2000000034)
  const fixtureDocsByClient = new Map<number, FixtureDoc[]>();
  let nextFixtureDocId = 20095200;

  const getFixtureDocs = (clientId: number): FixtureDoc[] => {
    let list = fixtureDocsByClient.get(clientId);
    if (!list) {
      const seed =
        (VADAROD_FIXTURES.documentsByClient as unknown as Record<string, readonly FixtureDoc[]>)[
          String(clientId)
        ] ?? [];
      list = seed.map((d) => ({
        ...d,
        attributes: d.attributes.map((a) => ({ ...a })),
        status: { ...d.status },
      }));
      fixtureDocsByClient.set(clientId, list);
    }
    return list;
  };

  const shellsFor = (sandboxId: string | undefined) => {
    const key = sandboxId ?? 'default';
    let map = pendingShells.get(key);
    if (!map) {
      map = new Map();
      pendingShells.set(key, map);
    }
    return map;
  };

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

  app.get('/health', async () => ({ status: 'ok', service: 'second-bank', api: 'vadarod-v1' }));

  const runStep = (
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
      body: unknown;
      statusCode?: number;
      headers?: Record<string, string>;
      output?: StepInput['output'];
      result?: StepInput['result'];
      reason?: string;
    },
  ) => {
    const started = Date.now();
    const sandboxId = ctx.resolveSandboxId(req.headers[API_HEADERS.sandboxId]);
    const requestId = ctx.resolveRequestId(req.headers[API_HEADERS.requestId]);
    const store = ctx.getStore(sandboxId);

    if (store.unavailableNext > 0) {
      store.unavailableNext -= 1;
      throw new BankUnavailableError();
    }
    if (store.isUnavailable()) {
      throw new BankUnavailableError();
    }
    store.tickAutoTransitions();

    const rawKey = req.headers[API_HEADERS.idempotencyKey];
    const idemKey = idempotent && typeof rawKey === 'string' && rawKey.length > 0 ? rawKey : null;
    const scopeKey = idemKey ? `v1:${req.method}:${req.url.split('?')[0]}:${idemKey}` : null;

    if (scopeKey) {
      const cached = store.checkIdempotency(scopeKey, req.body);
      if (cached) {
        return reply.code(cached.statusCode).send(cached.body);
      }
    }

    try {
      const res = fn(store, requestId, sandboxId);
      const statusCode = res.statusCode ?? 200;
      if (scopeKey) {
        store.saveIdempotency(scopeKey, req.body, statusCode, res.body);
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
      if (res.headers) {
        for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
      }
      return reply.code(statusCode).send(res.body);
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

  //1. GET /api/v1/clients/,id (API Клиенты.docx)
  app.get('/api/v1/clients/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const clientId = parseClientId(id);
    return runStep(req, reply, 'get_account', { accountId: 'acc_1' }, false, (store) => {
      if (clientId === DEMO_CLIENT_ID) {
        const a = store.getAccount(SEED_ACCOUNT_BASE.id);
        return {
          body: {
            id: DEMO_CLIENT_ID,
            name: a.owner.name,
            branch: { id: 1, bic: a.bank.bic, nameBic: a.bank.name },
            unp: a.owner.unp,
            type: {
              id: a.owner.status === 'ip' ? 2 : 1,
              nameShort: a.owner.status === 'ip' ? 'ИП' : 'ЮЛ',
              description:
                a.owner.status === 'ip' ? 'Индивидуальный предприниматель' : 'Юридическое лицо',
            },
            lawAddress: {
              address: 'Минская ул. 1\n',
              country: 'БЕЛАРУСЬ',
              region: 'Минская',
              zip: '220000',
            },
            contacts: { chiefName: a.owner.fullName ?? a.owner.name, chiefPhone: '375290000001' },
            accounts: [a.iban],
            meta: {
              historyStart: a.historyStart,
              bankDay: a.bankDay,
            },
          },
          output: { accountId: a.id, historyStart: a.historyStart },
        };
      }
      const fixture = VADAROD_FIXTURES.clients.find((c) => c.id === clientId);
      if (!fixture) throw new NotFoundError({ details: { resource: 'client' } });
      return { body: fixture };
    });
  });

  //2. GET /api/v1/accounts/,accountNumber/balance (API Баланс.docx)
  app.get('/api/v1/accounts/:accountNumber/balance', async (req, reply) => {
    const { accountNumber } = req.params as { accountNumber: string };
    return runStep(req, reply, 'get_balance', { accountId: 'acc_1' }, false, (store) => {
      if (accountNumber === SEED_ACCOUNT_BASE.iban) {
        const b = store.getBalance(SEED_ACCOUNT_BASE.id);
        return {
          body: {
            accountNumber,
            clientId: DEMO_CLIENT_ID,
            currency: { code: '933', alphaCode: 'BYN' },
            balance: sumStr(b.balance),
            pending: sumStr(b.pending),
            asOf: b.asOf,
          },
          output: {
            balanceKopecks: b.balance.kopecks,
            pendingKopecks: b.pending.kopecks,
          },
        };
      }
      const fixtureBal = VADAROD_FIXTURES.balances.find((b) => b.accountNumber === accountNumber);
      if (!fixtureBal) throw new NotFoundError({ details: { resource: 'account' } });
      return {
        body: {
          accountNumber: fixtureBal.accountNumber,
          clientId: fixtureBal.clientId,
          currency: { code: '933', alphaCode: 'BYN' },
          balance: fixtureBal.balance,
        },
      };
    });
  });

  //3. GET /api/v1/clients/,id/counterparties (API Контрагенты.docx)
  app.get('/api/v1/clients/:id/counterparties', async (req, reply) => {
    const { id } = req.params as { id: string };
    const clientId = parseClientId(id);
    const q = req.query as Record<string, unknown>;
    const name = typeof q.name === 'string' ? q.name : '';
    const unp = typeof q.unp === 'string' ? q.unp : '';
    const queryStr = unp || name;
    return runStep(
      req,
      reply,
      'find_counterparties',
      { queryLength: queryStr.length },
      false,
      (store) => {
        if (clientId === DEMO_CLIENT_ID) {
          const items = store.findCounterparties(queryStr);
          const filtered = unp ? items.filter((c) => c.unp === unp) : items;
          return {
            body: filtered.map(mapCounterpartyOut),
            output: { count: filtered.length, counterpartyIds: filtered.map((c) => c.id) },
            result: filtered.length === 0 ? 'empty' : 'ok',
          };
        }
        const fixture = VADAROD_FIXTURES.clients.find((c) => c.id === clientId);
        if (!fixture) throw new NotFoundError({ details: { resource: 'client' } });
        const allowed = new Set(
          (VADAROD_FIXTURES.clientCounterpartyIds as Record<string, readonly string[]>)[
            String(clientId)
          ] ?? [],
        );
        let items = VADAROD_FIXTURES.counterparties.filter((c) => allowed.has(c.counterparty_id));
        if (unp) items = items.filter((c) => c.unp === unp);
        if (name) {
          const needle = name.toLowerCase();
          items = items.filter((c) => c.name.toLowerCase().includes(needle));
        }
        return { body: items };
      },
    );
  });

  //4. GET /api/v1/clients/,id/documents (API Документы.docx)
  app.get('/api/v1/clients/:id/documents', async (req, reply) => {
    const { id } = req.params as { id: string };
    const clientId = parseClientId(id);
    const q = req.query as Record<string, unknown>;
    return runStep(req, reply, 'list_documents', {}, false, (store) => {
      if (clientId === DEMO_CLIENT_ID) {
        const statusParam = typeof q.statusId === 'string' ? q.statusId : undefined;
        const statuses = statusParam
          ? statusParam
              .split(',')
              .filter(Boolean)
              .map((s) => {
                const mapped = STATUS_FROM_ID[Number(s)];
                if (!mapped) throw new ValidationFailedError();
                return mapped;
              })
          : undefined;
        const from = parseIsoOrRuDateOptional(q.dateFrom);
        const to = parseIsoOrRuDateOptional(q.dateTo);
        const counterpartyId =
          typeof q.counterpartyId === 'string' && q.counterpartyId.length > 0
            ? parseCounterpartyNum(q.counterpartyId)
            : undefined;
        const scheduleId =
          typeof q.scheduleId === 'string' && q.scheduleId.length > 0
            ? `sch_${q.scheduleId}`
            : undefined;
        const number = typeof q.docNumber === 'string' ? q.docNumber : undefined;
        const items = store.listDocuments({
          counterpartyId,
          status: statuses,
          number,
          from,
          to,
          scheduleId,
          limit: 1000,
        });
        const page = sliceLimitOffset(items, q, maxPageSize);
        return {
          body: page.map((d) => mapDocumentOut(d, false)),
          output: { documentIds: page.map((d) => d.id) },
          result: page.length === 0 ? 'empty' : 'ok',
        };
      }
      const fixture = VADAROD_FIXTURES.clients.find((c) => c.id === clientId);
      if (!fixture) throw new NotFoundError({ details: { resource: 'client' } });
      let docs = getFixtureDocs(clientId);
      if (typeof q.docType === 'string' && q.docType.length > 0) {
        docs = docs.filter((d) => d.docType === q.docType);
      }
      if (typeof q.statusId === 'string' && q.statusId.length > 0) {
        const sid = Number(q.statusId);
        docs = docs.filter((d) => d.status.id === sid);
      }
      if (typeof q.isFavorite === 'string') {
        const fav = q.isFavorite === 'true';
        docs = docs.filter((d) => d.isFavorite === fav);
      }
      const from = parseIsoOrRuDateOptional(q.dateFrom);
      const to = parseIsoOrRuDateOptional(q.dateTo);
      if (from || to) {
        docs = docs.filter((d) => {
          const rawDate = attrVal(d.attributes, 'COMMON_COLUMNS_DOC_DATE');
          const iso = rawDate ? parseDateRu(rawDate) : null;
          if (!iso) return false;
          if (from && iso < from) return false;
          if (to && iso > to) return false;
          return true;
        });
      }
      return { body: sliceLimitOffset(docs, q, maxPageSize) };
    });
  });

  //чтение одного документа по id
  app.get('/api/v1/clients/:id/documents/:documentId', async (req, reply) => {
    const { id, documentId } = req.params as { id: string; documentId: string };
    const clientId = parseClientId(id);
    const docNum = parseClientId(documentId);
    return runStep(req, reply, 'get_document', { documentId: `d_${docNum}` }, false, (store) => {
      if (clientId === DEMO_CLIENT_ID) {
        const d = store.getDocument(`d_${docNum}`);
        return {
          body: mapDocumentOut(d, true),
          output: { documentId: d.id, status: d.status },
        };
      }
      const docs = getFixtureDocs(clientId);
      const found = docs.find((d) => d.id === docNum);
      if (!found) throw new NotFoundError({ details: { resource: 'document' } });
      return { body: found };
    });
  });

  //5. POST /api/v1/clients/,id/documents (API Создание документа.docx)
  app.post('/api/v1/clients/:id/documents', async (req, reply) => {
    const { id } = req.params as { id: string };
    const clientId = parseClientId(id);
    const b = (req.body ?? {}) as Record<string, unknown>;
    return runStep(req, reply, 'create_draft', {}, true, (_store, _reqId, sandboxId) => {
      if (b.docType !== 'PAYDOCBY') throw new ValidationFailedError();
      if (b.serviceType !== 'MOBILE_CLIENT' && b.serviceType !== 'INTERNET_CLIENT') {
        throw new ValidationFailedError();
      }
      if (typeof b.customerCreatorId !== 'number') throw new ValidationFailedError();

      if (clientId === DEMO_CLIENT_ID) {
        nextShellId += 1;
        const shellId = nextShellId;
        shellsFor(sandboxId).set(shellId, { docId: null });
        return {
          statusCode: 201,
          headers: { location: `/api/v1/clients/${clientId}/documents/${shellId}` },
          body: { id: shellId },
        };
      }

      const fixture = VADAROD_FIXTURES.clients.find((c) => c.id === clientId);
      if (!fixture) throw new NotFoundError({ details: { resource: 'client' } });
      nextFixtureDocId += 1;
      const newDoc: FixtureDoc = {
        id: nextFixtureDocId,
        docType: 'PAYDOCBY',
        attributes: [],
        status: {
          id: 17001,
          name: 'Черновик',
          businessDescription: 'Не заполнены обязательные реквизиты',
          iconName: 'InProgress',
          statusColor: '#8C8C8C',
        },
        customerCreatorId: b.customerCreatorId,
        postClientCreatorId: null,
        serviceType: b.serviceType,
        isFavorite: false,
      };
      getFixtureDocs(clientId).unshift(newDoc);
      return {
        statusCode: 201,
        headers: { location: `/api/v1/clients/${clientId}/documents/${newDoc.id}` },
        body: { id: newDoc.id },
      };
    });
  });

  //6. PATCH /api/v1/clients/,id/documents/,documentId (API Заполнение документа.docx)
  app.patch('/api/v1/clients/:id/documents/:documentId', async (req, reply) => {
    const { id, documentId } = req.params as { id: string; documentId: string };
    const clientId = parseClientId(id);
    const docNum = parseClientId(documentId);
    const b = (req.body ?? {}) as Record<string, unknown>;
    return runStep(req, reply, 'create_draft', {}, false, (store, _reqId, sandboxId) => {
      if (!Array.isArray(b.attributes)) throw new ValidationFailedError();
      const attrs = b.attributes as DocAttr[];

      if (clientId === DEMO_CLIENT_ID) {
        const shells = shellsFor(sandboxId);
        const shell = shells.get(docNum);
        const meta = (b.draftMeta ?? {}) as Record<string, unknown>;
        const rawAmount = attrVal(attrs, 'COMMON_COLUMNS_AMOUNT');
        const amount = rawAmount ? parseSumString(rawAmount) : undefined;
        const rawPurpose = attrVal(attrs, 'PAYMENT_PURPOSE');
        const purpose = rawPurpose ? rawPurpose.split('\n') : undefined;
        const scheduleId =
          typeof meta.scheduleId === 'number' ? `sch_${meta.scheduleId}` : undefined;
        const batchId = typeof meta.batchId === 'string' ? meta.batchId : undefined;
        const common = {
          accountId: SEED_ACCOUNT_BASE.id,
          ...(amount ? { amount } : {}),
          ...(purpose ? { purpose } : {}),
          ...(scheduleId ? { scheduleId } : {}),
          ...(batchId ? { batchId } : {}),
        };

        let draft: PaymentDraft;
        if (meta.type === 'invoice' && typeof meta.invoiceId === 'number') {
          draft = { ...common, type: 'invoice', invoiceId: `inv_${meta.invoiceId}` };
        } else if (meta.type === 'budget' && typeof meta.taxItemId === 'number') {
          draft = { ...common, type: 'budget', taxItemId: `tax_${meta.taxItemId}` };
        } else if (meta.type === 'repeat' && typeof meta.repeatOf === 'number') {
          draft = { ...common, type: 'repeat', repeatOf: `d_${meta.repeatOf}` };
        } else if (meta.type === 'counterparty' && meta.counterpartyId !== undefined) {
          if (!amount || !purpose) throw new ValidationFailedError();
          const pc = meta.purposeCode as
            { paymentKind: string | null; sign: '0' | '1'; knp: string } | undefined;
          draft = {
            ...common,
            type: 'counterparty',
            counterpartyId: parseCounterpartyNum(meta.counterpartyId),
            amount,
            purpose,
            ...(pc ? { purposeCode: pc } : {}),
          };
        } else {
          //внешний вызов без draftMeta, ищем контрагента по УНП или имени из EAV-атрибутов
          const cpUnp = attrVal(attrs, 'COMMON_COLUMNS_CONTRAGENT_IDENTIFICATION_NUMBER');
          const cpName = attrVal(attrs, 'COMMON_COLUMNS_CONTRAGENT');
          const found = store.findCounterparties(cpUnp ?? cpName ?? '')[0];
          if (!found || !amount || !purpose) throw new ValidationFailedError();
          draft = { ...common, type: 'counterparty', counterpartyId: found.id, amount, purpose };
        }

        const result = store.createDraft(draft);
        if (shell) shell.docId = result.document.id;
        return {
          body: {
            ...mapDocumentOut(result.document, false),
            checksum: result.hash,
            canSign: result.signable,
            validation: result.checks.map(mapValidationOut),
          },
          output: {
            documentId: result.document.id,
            amountKopecks: result.document.amount.kopecks,
            signable: result.signable,
          },
        };
      }

      const docs = getFixtureDocs(clientId);
      const doc = docs.find((d) => d.id === docNum);
      if (!doc) throw new NotFoundError({ details: { resource: 'document' } });
      if (doc.status.id !== 17001 && doc.status.id !== 17010) {
        return {
          statusCode: 409,
          body: {
            timestamp: new Date().toISOString(),
            status: 409,
            error: 'Conflict',
            message: `Редактирование запрещено: документ id=${doc.id} находится в статусе '${doc.status.name}' (${doc.status.id})`,
            path: `/api/v1/clients/${clientId}/documents/${doc.id}`,
            code: 'not_draft',
          },
        };
      }
      if (typeof b.isFavorite === 'boolean') doc.isFavorite = b.isFavorite;
      for (const attr of attrs) {
        const idx = doc.attributes.findIndex((a) => a.enumName === attr.enumName);
        if (idx >= 0) doc.attributes[idx] = { enumName: attr.enumName, value: attr.value };
        else doc.attributes.push({ enumName: attr.enumName, value: attr.value });
      }
      doc.status = {
        id: 17010,
        name: 'Готов к подписанию',
        businessDescription: null,
        iconName: 'InProgress',
        statusColor: '#F5A623',
      };
      return { body: doc };
    });
  });

  //удаление черновика
  app.delete('/api/v1/clients/:id/documents/:documentId', async (req, reply) => {
    const { id, documentId } = req.params as { id: string; documentId: string };
    const clientId = parseClientId(id);
    const docNum = parseClientId(documentId);
    return runStep(req, reply, 'delete_draft', { documentId: `d_${docNum}` }, false, (store) => {
      if (clientId !== DEMO_CLIENT_ID) {
        throw new NotFoundError({ details: { resource: 'document' } });
      }
      store.deleteDraft(`d_${docNum}`);
      return { body: { deleted: true } };
    });
  });

  //запрос OTP-кода для подписи/отзыва с привязкой к хешам черновиков
  app.post('/api/v1/clients/:id/otp', async (req, reply) => {
    const { id } = req.params as { id: string };
    parseClientId(id);
    const b = (req.body ?? {}) as Record<string, unknown>;
    return runStep(req, reply, 'code_sent', {}, true, (store) => {
      const action = b.action === 'sign' ? 'sign' : b.action === 'revoke' ? 'revoke' : null;
      if (!action || !Array.isArray(b.documents)) throw new ValidationFailedError();
      const docs = b.documents.map((item) => {
        const rec = item as Record<string, unknown>;
        if (typeof rec.documentId !== 'number' || typeof rec.checksum !== 'string') {
          throw new ValidationFailedError();
        }
        return { id: `d_${rec.documentId}`, hash: rec.checksum };
      });
      const sr = store.requestSignCode(action, docs);
      return {
        body: {
          otpId: numId(sr.id),
          action: sr.action,
          documentIds: sr.documentIds.map(numId),
          codeLength: sr.codeLength,
          attemptsLeft: sr.attemptsLeft,
          expiresAt: timeStr(sr.expiresAt),
          total: sumStr(sr.total),
          currencyCode: '933',
        },
        output: {
          signRequestId: sr.id,
          documentIds: sr.documentIds,
          totalKopecks: sr.total.kopecks,
        },
      };
    });
  });

  //7. POST /api/v1/clients/,id/documents/,documentId/sign (API Подписание и отправка.docx)
  app.post('/api/v1/clients/:id/documents/:documentId/sign', async (req, reply) => {
    const { id, documentId } = req.params as { id: string; documentId: string };
    const clientId = parseClientId(id);
    const docNum = parseClientId(documentId);
    const b = (req.body ?? {}) as Record<string, unknown>;
    return runStep(req, reply, 'sign_verified', {}, true, (store) => {
      if (typeof b.signerId !== 'number') throw new ValidationFailedError();
      if (b.signType !== 'OTP_SMS' && b.signType !== 'GOS_ECP') throw new ValidationFailedError();
      if (typeof b.signature !== 'string' || b.signature.length === 0) {
        throw new ValidationFailedError();
      }

      if (clientId === DEMO_CLIENT_ID) {
        if (typeof b.signRequestId !== 'number') throw new ValidationFailedError();
        const res = store.confirm(`sr_${b.signRequestId}`, b.signature);
        if (res.action !== 'sign') throw new ValidationFailedError();
        const docs = res.documents.map((d) => mapDocumentOut(store.getDocument(d.id), false));
        const primary = docs.find((d) => d.id === docNum) ?? docs[0];
        return {
          body: {
            ...primary,
            signedDocuments: res.documents.map((d) => ({
              id: numId(d.id),
              statusId: STATUS_META[d.status].id,
              checksum: d.hash,
            })),
          },
          output: { documentIds: res.documents.map((d) => d.id) },
        };
      }

      const docs = getFixtureDocs(clientId);
      const doc = docs.find((d) => d.id === docNum);
      if (!doc) throw new NotFoundError({ details: { resource: 'document' } });
      if (doc.status.id !== 17010 && doc.status.id !== 17001) {
        return {
          statusCode: 409,
          body: {
            timestamp: new Date().toISOString(),
            status: 409,
            error: 'Conflict',
            message: `Документ id=${doc.id} находится в некорректном для подписания статусе '${doc.status.name}'`,
            path: `/api/v1/clients/${clientId}/documents/${doc.id}/sign`,
            code: 'not_draft',
          },
        };
      }
      const now = timeStr(new Date().toISOString());
      doc.attributes.push({ enumName: 'COMMON_COLUMNS_DATE_RECEIVED', value: now });
      doc.status = {
        id: 17020,
        name: 'Принят банком',
        businessDescription: null,
        iconName: 'InProgress',
        statusColor: '#2B7DE9',
      };
      return { body: doc };
    });
  });

  //отзыв документа с подтверждением OTP
  app.post('/api/v1/clients/:id/documents/:documentId/revoke', async (req, reply) => {
    const { id, documentId } = req.params as { id: string; documentId: string };
    parseClientId(id);
    const docNum = parseClientId(documentId);
    const b = (req.body ?? {}) as Record<string, unknown>;
    return runStep(req, reply, 'revoke_document', { documentId: `d_${docNum}` }, true, (store) => {
      if (typeof b.signRequestId !== 'number' || typeof b.signature !== 'string') {
        throw new ValidationFailedError();
      }
      const res = store.confirm(`sr_${b.signRequestId}`, b.signature);
      if (res.action !== 'revoke') throw new ValidationFailedError();
      const doc = res.documents[0];
      if (!doc) throw new ValidationFailedError();
      return {
        body: {
          id: numId(doc.id),
          statusId: STATUS_META[doc.status].id,
          checksum: doc.hash,
        },
        output: { documentId: doc.id, status: doc.status },
      };
    });
  });

  //расширение API v1 для выписки, счетов к оплате, налогового календаря и расписаний
  app.get('/api/v1/accounts/:accountNumber/statement', async (req, reply) => {
    const { accountNumber } = req.params as { accountNumber: string };
    const q = req.query as Record<string, unknown>;
    return runStep(req, reply, 'get_statement', { accountId: 'acc_1' }, false, (store) => {
      if (accountNumber !== SEED_ACCOUNT_BASE.iban) {
        throw new NotFoundError({ details: { resource: 'account' } });
      }
      const from = parseIsoOrRuDateRequired(q.dateFrom);
      const to = parseIsoOrRuDateRequired(q.dateTo);
      const counterpartyId =
        typeof q.counterpartyId === 'string' && q.counterpartyId.length > 0
          ? parseCounterpartyNum(q.counterpartyId)
          : undefined;
      const direction =
        q.direction === 'outgoing' || q.direction === 'incoming' ? q.direction : undefined;
      const s = store.getStatement({
        accountId: SEED_ACCOUNT_BASE.id,
        from,
        to,
        counterpartyId,
        direction,
      });
      if (s.openingBalance === null || s.closingBalance === null) {
        return {
          body: {
            accountNumber,
            dateFrom: s.from,
            dateTo: s.to,
            historyStart: s.historyStart,
            beforeHistoryStart: true,
            currencyCode: '933',
            openingBalance: null,
            closingBalance: null,
            income: '0.00',
            expense: '0.00',
            operations: [],
            totalCount: 0,
          },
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
      const allOps = s.operations.map((o) => ({
        id: numId(o.id),
        date: o.date,
        direction: o.direction,
        amount: sumStr(o.amount),
        counterpartyId: o.counterpartyId
          ? `CP-${String(numId(o.counterpartyId)).padStart(3, '0')}`
          : null,
        purpose: o.purpose,
        category: o.category,
        documentId: o.documentId ? numId(o.documentId) : null,
      }));
      const page = sliceLimitOffset(allOps, q, maxPageSize);
      return {
        body: {
          accountNumber,
          dateFrom: s.from,
          dateTo: s.to,
          historyStart: s.historyStart,
          beforeHistoryStart: false,
          currencyCode: '933',
          openingBalance: sumStr(s.openingBalance),
          closingBalance: sumStr(s.closingBalance),
          income: sumStr(s.income),
          expense: sumStr(s.expense),
          operations: page,
          totalCount: allOps.length,
        },
        output: {
          operations: s.operations.length,
          incomeKopecks: s.income.kopecks,
          expenseKopecks: s.expense.kopecks,
          historyStart: s.historyStart,
        },
      };
    });
  });

  app.get('/api/v1/clients/:id/invoices', async (req, reply) => {
    const { id } = req.params as { id: string };
    const clientId = parseClientId(id);
    const q = req.query as Record<string, unknown>;
    return runStep(req, reply, 'list_invoices', {}, false, (store) => {
      if (clientId !== DEMO_CLIENT_ID) return { body: [] };
      const direction = q.direction === 'receivable' ? 'receivable' : 'payable';
      const status =
        typeof q.status === 'string' && q.status.length > 0
          ? (q.status.split(',').filter(Boolean) as Invoice['status'][])
          : undefined;
      const dueFrom = parseIsoOrRuDateOptional(q.dueFrom);
      const dueTo = parseIsoOrRuDateOptional(q.dueTo);
      const counterpartyId =
        typeof q.counterpartyId === 'string' && q.counterpartyId.length > 0
          ? parseCounterpartyNum(q.counterpartyId)
          : undefined;
      const items = store.listInvoices({ direction, status, dueFrom, dueTo, counterpartyId });
      const page = sliceLimitOffset(items, q, maxPageSize);
      return {
        body: page.map(mapInvoiceOut),
        output: {
          invoiceIds: page.map((i) => i.id),
          totalKopecks: sumMoney(page.map((i) => i.amount)).kopecks,
        },
        result: page.length === 0 ? 'empty' : 'ok',
      };
    });
  });

  app.get('/api/v1/clients/:id/tax-calendar', async (req, reply) => {
    const { id } = req.params as { id: string };
    const clientId = parseClientId(id);
    const q = req.query as Record<string, unknown>;
    return runStep(req, reply, 'get_tax_calendar', {}, false, (store) => {
      if (clientId !== DEMO_CLIENT_ID) return { body: [] };
      const from = parseIsoOrRuDateRequired(q.dateFrom);
      const to = parseIsoOrRuDateRequired(q.dateTo);
      const items = store.getTaxCalendar({ from, to });
      const page = sliceLimitOffset(items, q, maxPageSize);
      return {
        body: page.map(mapTaxOut),
        output: {
          taxItemIds: page.map((t) => t.id),
          totalKopecks: sumMoney(page.map((t) => t.amount)).kopecks,
        },
        result: page.length === 0 ? 'empty' : 'ok',
      };
    });
  });

  app.get('/api/v1/clients/:id/schedules', async (req, reply) => {
    const { id } = req.params as { id: string };
    const clientId = parseClientId(id);
    const q = req.query as Record<string, unknown>;
    return runStep(req, reply, 'list_schedules', { accountId: 'acc_1' }, false, (store) => {
      if (clientId !== DEMO_CLIENT_ID) return { body: [] };
      const items = store.listSchedules(SEED_ACCOUNT_BASE.id);
      const page = sliceLimitOffset(items, q, maxPageSize);
      return {
        body: page.map(mapScheduleOut),
        output: {
          scheduleIds: page.map((s) => s.id),
          statuses: page.map((s) => s.status),
        },
        result: page.length === 0 ? 'empty' : 'ok',
      };
    });
  });

  app.post('/api/v1/clients/:id/schedules', async (req, reply) => {
    const { id } = req.params as { id: string };
    parseClientId(id);
    const b = (req.body ?? {}) as Record<string, unknown>;
    return runStep(req, reply, 'create_schedule', {}, true, (store) => {
      if (b.accountNumber !== SEED_ACCOUNT_BASE.iban) {
        throw new NotFoundError({ details: { resource: 'account' } });
      }
      const amount = parseSumString(b.amount);
      const firstDate = parseIsoOrRuDateRequired(b.firstDate);
      const dayOfMonth = Number(b.dayOfMonth);
      const pc = b.purposeCode as
        { paymentKind: string | null; sign: '0' | '1'; knp: string } | undefined;
      if (
        !Number.isInteger(dayOfMonth) ||
        dayOfMonth < 1 ||
        dayOfMonth > 31 ||
        !Array.isArray(b.purpose) ||
        !pc ||
        typeof pc.knp !== 'string' ||
        (pc.sign !== '0' && pc.sign !== '1')
      ) {
        throw new ValidationFailedError();
      }
      const s = store.createSchedule({
        accountId: SEED_ACCOUNT_BASE.id,
        counterpartyId: parseCounterpartyNum(b.counterpartyId),
        amount,
        purpose: b.purpose.map(String),
        purposeCode: {
          paymentKind: typeof pc.paymentKind === 'string' ? pc.paymentKind : null,
          sign: pc.sign,
          knp: pc.knp,
        },
        dayOfMonth,
        firstDate,
      });
      return {
        statusCode: 201,
        body: mapScheduleOut(s),
        output: { scheduleId: s.id, dayOfMonth: s.dayOfMonth },
      };
    });
  });

  app.post('/api/v1/clients/:id/schedules/:scheduleId/stop', async (req, reply) => {
    const { id, scheduleId } = req.params as { id: string; scheduleId: string };
    parseClientId(id);
    const schId = `sch_${parseClientId(scheduleId)}`;
    return runStep(req, reply, 'stop_schedule', { scheduleId: schId }, false, (store) => {
      const s = store.stopSchedule(schId);
      return {
        body: mapScheduleOut(s),
        output: { scheduleId: s.id, status: s.status },
      };
    });
  });

  //формат ошибок строго по спецификации API v1 (HTTP-статусы 400/404/409/422/503)
  app.setErrorHandler((error, req, reply) => {
    const requestId =
      typeof req.headers[API_HEADERS.requestId] === 'string'
        ? req.headers[API_HEADERS.requestId]
        : 'unknown';
    if (isBankError(error)) {
      if (error.code === 'bank_unavailable') {
        return reply.code(503).send();
      }
      const status = HTTP_STATUS_FOR_ERROR[error.code] ?? 500;
      return reply.code(status).send({
        timestamp: new Date().toISOString(),
        status,
        requestId,
        path: req.url.split('?')[0],
        error: {
          code: error.code.toUpperCase(),
          message: error.code,
          details: error.details,
        },
      });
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
