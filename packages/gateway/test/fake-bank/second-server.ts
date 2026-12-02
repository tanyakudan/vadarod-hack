//тестовый Второй банк в памяти, те же данные FakeBank, но строго в формате API v1 (Хакатон.rar)
import {
  NotFoundError,
  ValidationFailedError,
  formatDateRu,
  type BankError,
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
import type { FakeBank } from './core.ts';
import { ACCOUNT } from './seed.ts';
import { startServer, type Route } from './http-server.ts';

const DEMO_CLIENT_ID = 2000000001;
const sum = (m: Money) =>
  `${Math.trunc(m.kopecks / 100)}.${String(m.kopecks % 100).padStart(2, '0')}`;
const date = (iso: string) => formatDateRu(iso);
const time = (ts: string) => `${date(ts.slice(0, 10))} ${ts.slice(11, 19)}`;
const num = (id: string) => Number(id.replace(/^[a-z]+_/, ''));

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

const HTTP_STATUS: Partial<Record<BankErrorCode, number>> = {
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
    else if (key === 'nextBankDay' && typeof value === 'string') out.next_bank_day = date(value);
  }
  return out;
}

function parseCp(raw: unknown): string {
  if (typeof raw === 'string') {
    const m = /^CP-0*(\d+)$/i.exec(raw);
    if (m?.[1]) return `cp_${Number(m[1])}`;
    if (/^\d+$/.test(raw)) return `cp_${Number(raw)}`;
    if (/^cp_\d+$/.test(raw)) return raw;
  }
  throw new ValidationFailedError();
}

function parseMoney(raw: string): Money {
  const [r = '0', k = '00'] = raw.split('.');
  return { kopecks: Number(r) * 100 + Number(k), currency: 'BYN' };
}

const mapCp = (c: Counterparty) => ({
  counterparty_id: `CP-${String(num(c.id)).padStart(3, '0')}`,
  name: c.name,
  unp: c.unp,
  account: c.iban,
  bank: c.bank.name,
  bic: c.bank.bic,
  meta: {
    type: c.status === 'ip' ? 'IP' : 'UL',
    fullName: c.fullName,
    paymentKind: c.defaultPurposeCode?.paymentKind ?? null,
    sign: c.defaultPurposeCode?.sign ?? null,
    knp: c.defaultPurposeCode?.knp ?? null,
    paymentCount: c.paymentCount,
    lastPaymentDate: c.lastPayment ? date(c.lastPayment.date) : null,
    lastPaymentAmount: c.lastPayment ? sum(c.lastPayment.amount) : null,
    lastPaymentDocId: c.lastPayment ? num(c.lastPayment.documentId) : null,
  },
});

const mapDoc = (d: PaymentDocument, includeHistory: boolean) => {
  const st = STATUS_META[d.status];
  const attributes = [
    { enumName: 'PAYMENT_TYPE', value: '1' },
    { enumName: 'PAYMENT_URGENCY', value: d.priority ?? '21' },
    { enumName: 'CHARGES_TYPE', value: d.charges ?? '1' },
    { enumName: 'COMMON_COLUMNS_DOC_DATE', value: date(d.date) },
    { enumName: 'COMMON_COLUMNS_DOC_NUMBER', value: d.number },
    { enumName: 'COMMON_COLUMNS_CUSTOMER_UNP', value: d.payer.unp },
    { enumName: 'COMMON_COLUMNS_CUSTOMER_ACCOUNT', value: d.payer.iban },
    { enumName: 'COMMON_COLUMNS_CUSTOMER_CURRENCY_CODE', value: '933' },
    { enumName: 'COMMON_COLUMNS_AMOUNT', value: sum(d.amount) },
    { enumName: 'PAYMENT_PURPOSE', value: d.purpose.join('\n') },
    { enumName: 'COMMON_COLUMNS_CONTRAGENT', value: d.beneficiary.name },
    { enumName: 'COMMON_COLUMNS_CONTRAGENT_IDENTIFICATION_NUMBER', value: d.beneficiary.unp },
    { enumName: 'COMMON_COLUMNS_CONTRAGENT_ACCOUNT', value: d.beneficiary.iban },
    { enumName: 'CONTRAGENT_BANK_NAME', value: d.beneficiary.bank.name },
    { enumName: 'COMMON_COLUMNS_CONTRAGENT_BANK_BIC', value: d.beneficiary.bank.bic },
    { enumName: 'COMMON_COLUMNS_CONTRAGENT_BANK_COUNTRY_CODE', value: '112' },
    ...(d.bankReference
      ? [{ enumName: 'COMMON_COLUMNS_DOC_REFERENCE', value: d.bankReference }]
      : []),
    ...(d.sentAt ? [{ enumName: 'COMMON_COLUMNS_DATE_RECEIVED', value: time(d.sentAt) }] : []),
    ...(d.executedAt
      ? [{ enumName: 'COMMON_COLUMNS_DATE_EXECUTION', value: time(d.executedAt) }]
      : []),
  ];
  return {
    id: num(d.id),
    docType: 'PAYDOCBY',
    attributes,
    status: {
      id: st.id,
      name: st.name,
      businessDescription: d.rejectReason ? d.rejectReason.code : null,
      iconName: st.iconName,
      statusColor: st.statusColor,
    },
    customerCreatorId: 30700001,
    postClientCreatorId: 1100000001,
    serviceType: 'INTERNET_CLIENT',
    isFavorite: false,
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
      valueDate: d.valueDate ? date(d.valueDate) : null,
      budget: d.budget,
      invoiceId: d.invoiceId ? num(d.invoiceId) : null,
      taxItemId: d.taxItemId ? num(d.taxItemId) : null,
      repeatOf: d.repeatOf ? num(d.repeatOf) : null,
      scheduleId: d.scheduleId ? num(d.scheduleId) : null,
      batchId: d.batchId,
      hash: d.hash,
      createdAt: time(d.createdAt),
      signedAt: d.signedAt ? time(d.signedAt) : null,
      sentAt: d.sentAt ? time(d.sentAt) : null,
      acceptedAt: d.acceptedAt ? time(d.acceptedAt) : null,
      executedAt: d.executedAt ? time(d.executedAt) : null,
      rejectedAt: d.rejectedAt ? time(d.rejectedAt) : null,
      revokedAt: d.revokedAt ? time(d.revokedAt) : null,
      decline: d.rejectReason
        ? {
            no: REJECT_NO[d.rejectReason.code] ?? 99,
            code: d.rejectReason.code,
            field: null,
            rawField: d.rejectReason.field,
          }
        : null,
      statusHistory: includeHistory
        ? (d.statusHistory ?? []).map((h) => ({
            from: h.from,
            to: h.to,
            at: time(h.at),
          }))
        : undefined,
    },
  };
};

const mapInv = (inv: Invoice) => ({
  id: num(inv.id),
  number: inv.number,
  direction: inv.direction,
  counterpartyId: `CP-${String(num(inv.counterpartyId)).padStart(3, '0')}`,
  amount: sum(inv.amount),
  currencyCode: '933',
  dueDate: inv.dueDate,
  status: inv.status,
  purpose: inv.purpose,
  purposeCode: inv.purposeCode,
  documentIds: inv.documentIds.map(num),
});

const mapTax = (t: TaxItem) => ({
  id: num(t.id),
  name: t.name,
  amount: sum(t.amount),
  currencyCode: '933',
  dueDate: t.dueDate,
  status: t.status,
  paidDate: t.paidDate,
  documentId: t.documentId ? num(t.documentId) : null,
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
});

const mapSch = (s: Schedule) => ({
  id: num(s.id),
  status: s.status,
  accountNumber: ACCOUNT.iban,
  counterpartyId: `CP-${String(num(s.counterpartyId)).padStart(3, '0')}`,
  amount: sum(s.amount),
  currencyCode: '933',
  purpose: s.purpose,
  purposeCode: s.purposeCode,
  dayOfMonth: s.dayOfMonth,
  nextDate: s.nextDate,
  createdAt: time(s.createdAt),
});

export function startSecondBank(
  bank: FakeBank,
  options: { demoMode?: boolean; pageSize?: number } = {},
) {
  const maxPageSize = options.pageSize ?? 50;
  let nextShell = 900000;

  const slice = <T>(rows: T[], query: URLSearchParams) => {
    const reqLimit = Number(query.get('limit') ?? maxPageSize);
    const limit = Math.max(
      1,
      Math.min(Number.isFinite(reqLimit) ? reqLimit : maxPageSize, maxPageSize),
    );
    const offset = Math.max(0, Number(query.get('offset') ?? 0));
    return rows.slice(offset, offset + limit);
  };

  const routes: Route[] = [
    {
      method: 'GET',
      path: /^\/api\/v1\/clients\/(\d+)$/,
      handle: ({ params }) => {
        if (Number(params[0]) !== DEMO_CLIENT_ID) throw new NotFoundError();
        const a = bank.getAccount(ACCOUNT.id);
        return {
          status: 200,
          body: {
            id: DEMO_CLIENT_ID,
            name: a.owner.name,
            branch: { id: 1, bic: a.bank.bic, nameBic: a.bank.name },
            unp: a.owner.unp,
            type: { id: 2, nameShort: 'ИП', description: 'Индивидуальный предприниматель' },
            contacts: { chiefName: a.owner.fullName ?? a.owner.name, chiefPhone: '375290000001' },
            accounts: [a.iban],
            meta: { historyStart: a.historyStart, bankDay: a.bankDay },
          },
        };
      },
    },
    {
      method: 'GET',
      path: /^\/api\/v1\/accounts\/([^/]+)\/balance$/,
      handle: ({ params }) => {
        if (params[0] !== ACCOUNT.iban) throw new NotFoundError();
        const b = bank.getBalance(ACCOUNT.id);
        return {
          status: 200,
          body: {
            accountNumber: ACCOUNT.iban,
            clientId: DEMO_CLIENT_ID,
            currency: { code: '933', alphaCode: 'BYN' },
            balance: sum(b.balance),
            pending: sum(b.pending),
            asOf: b.asOf,
          },
        };
      },
    },
    {
      method: 'GET',
      path: /^\/api\/v1\/accounts\/([^/]+)\/statement$/,
      handle: ({ params, query }) => {
        if (params[0] !== ACCOUNT.iban) throw new NotFoundError();
        const s = bank.getStatement({
          accountId: ACCOUNT.id,
          from: query.get('dateFrom') ?? '',
          to: query.get('dateTo') ?? '',
          counterpartyId: query.get('counterpartyId')
            ? parseCp(query.get('counterpartyId'))
            : undefined,
          direction: (query.get('direction') as 'outgoing' | 'incoming' | null) ?? undefined,
        });
        if (s.openingBalance === null || s.closingBalance === null) {
          return {
            status: 200,
            body: {
              accountNumber: ACCOUNT.iban,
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
          };
        }
        const allOps = s.operations.map((o) => ({
          id: num(o.id),
          date: o.date,
          direction: o.direction,
          amount: sum(o.amount),
          counterpartyId: o.counterpartyId
            ? `CP-${String(num(o.counterpartyId)).padStart(3, '0')}`
            : null,
          purpose: o.purpose,
          category: o.category,
          documentId: o.documentId ? num(o.documentId) : null,
        }));
        return {
          status: 200,
          body: {
            accountNumber: ACCOUNT.iban,
            dateFrom: s.from,
            dateTo: s.to,
            historyStart: s.historyStart,
            beforeHistoryStart: false,
            currencyCode: '933',
            openingBalance: sum(s.openingBalance),
            closingBalance: sum(s.closingBalance),
            income: sum(s.income),
            expense: sum(s.expense),
            operations: slice(allOps, query),
            totalCount: allOps.length,
          },
        };
      },
    },
    {
      method: 'GET',
      path: /^\/api\/v1\/clients\/(\d+)\/counterparties$/,
      handle: ({ query }) => {
        const q = query.get('unp') ?? query.get('name') ?? '';
        return { status: 200, body: bank.findCounterparties(q).map(mapCp) };
      },
    },
    {
      method: 'GET',
      path: /^\/api\/v1\/clients\/(\d+)\/invoices$/,
      handle: ({ query }) => {
        const statusParam = query.get('status');
        const items = bank.listInvoices({
          direction: query.get('direction') === 'receivable' ? 'receivable' : 'payable',
          status: statusParam ? (statusParam.split(',') as Invoice['status'][]) : undefined,
          dueFrom: query.get('dueFrom') ?? undefined,
          dueTo: query.get('dueTo') ?? undefined,
          counterpartyId: query.get('counterpartyId')
            ? parseCp(query.get('counterpartyId'))
            : undefined,
        });
        return { status: 200, body: slice(items, query).map(mapInv) };
      },
    },
    {
      method: 'GET',
      path: /^\/api\/v1\/clients\/(\d+)\/tax-calendar$/,
      handle: ({ query }) => {
        const items = bank.getTaxCalendar({
          from: query.get('dateFrom') ?? '',
          to: query.get('dateTo') ?? '',
        });
        return { status: 200, body: slice(items, query).map(mapTax) };
      },
    },
    {
      method: 'POST',
      path: /^\/api\/v1\/clients\/(\d+)\/documents$/,
      handle: () => {
        nextShell += 1;
        return { status: 201, body: { id: nextShell } };
      },
    },
    {
      method: 'PATCH',
      path: /^\/api\/v1\/clients\/(\d+)\/documents\/(\d+)$/,
      handle: async ({ body }) => {
        const b = (body ?? {}) as {
          attributes: { enumName: string; value: string | null }[];
          draftMeta?: Record<string, unknown>;
        };
        const get = (k: string) => b.attributes.find((a) => a.enumName === k)?.value ?? null;
        const meta = b.draftMeta ?? {};
        const amountStr = get('COMMON_COLUMNS_AMOUNT');
        const purposeStr = get('PAYMENT_PURPOSE');
        const common = {
          accountId: ACCOUNT.id,
          ...(amountStr ? { amount: parseMoney(amountStr) } : {}),
          ...(purposeStr ? { purpose: purposeStr.split('\n') } : {}),
          ...(typeof meta.scheduleId === 'number' ? { scheduleId: `sch_${meta.scheduleId}` } : {}),
          ...(typeof meta.batchId === 'string' ? { batchId: meta.batchId } : {}),
        };
        let draft: PaymentDraft;
        if (meta.type === 'invoice') {
          draft = { ...common, type: 'invoice', invoiceId: `inv_${String(meta.invoiceId)}` };
        } else if (meta.type === 'budget') {
          draft = { ...common, type: 'budget', taxItemId: `tax_${String(meta.taxItemId)}` };
        } else if (meta.type === 'repeat') {
          draft = { ...common, type: 'repeat', repeatOf: `d_${String(meta.repeatOf)}` };
        } else {
          if (!amountStr || !purposeStr) throw new ValidationFailedError();
          const pc = meta.purposeCode as
            { paymentKind: string | null; sign: '0' | '1'; knp: string } | undefined;
          draft = {
            ...common,
            type: 'counterparty',
            counterpartyId: parseCp(meta.counterpartyId),
            amount: parseMoney(amountStr),
            purpose: purposeStr.split('\n'),
            ...(pc ? { purposeCode: pc } : {}),
          };
        }
        const res = await bank.createDraft(draft);
        return {
          status: 200,
          body: {
            ...mapDoc(res.document, false),
            checksum: res.hash,
            canSign: res.signable,
            validation: res.checks.map((c) => ({
              rule: RULE[c.rule],
              level: LEVEL[c.result],
              code: c.reason ? c.reason.toUpperCase() : null,
              vars: vars(c.params),
            })),
          },
        };
      },
    },
    {
      method: 'GET',
      path: /^\/api\/v1\/clients\/(\d+)\/documents\/(\d+)$/,
      handle: ({ params }) => ({
        status: 200,
        body: mapDoc(bank.getDocument(`d_${params[1]}`), true),
      }),
    },
    {
      method: 'DELETE',
      path: /^\/api\/v1\/clients\/(\d+)\/documents\/(\d+)$/,
      handle: ({ params }) => {
        bank.deleteDraft(`d_${params[1]}`);
        return { status: 200, body: { deleted: true } };
      },
    },
    {
      method: 'GET',
      path: /^\/api\/v1\/clients\/(\d+)\/documents$/,
      handle: ({ query }) => {
        const statusId = query.get('statusId');
        const statuses = statusId
          ? statusId
              .split(',')
              .map((s) => STATUS_FROM_ID[Number(s)])
              .filter((s): s is DocumentStatus => s !== undefined)
          : undefined;
        const items = bank.listDocuments({
          counterpartyId: query.get('counterpartyId')
            ? parseCp(query.get('counterpartyId'))
            : undefined,
          status: statuses,
          number: query.get('docNumber') ?? undefined,
          from: query.get('dateFrom') ?? undefined,
          to: query.get('dateTo') ?? undefined,
          scheduleId: query.get('scheduleId') ? `sch_${query.get('scheduleId')}` : undefined,
          limit: 1000,
        });
        return { status: 200, body: slice(items, query).map((d) => mapDoc(d, false)) };
      },
    },
    {
      method: 'POST',
      path: /^\/api\/v1\/clients\/(\d+)\/otp$/,
      handle: ({ body }) => {
        const b = body as {
          action: 'sign' | 'revoke';
          documents: { documentId: number; checksum: string }[];
        };
        const sr = bank.requestSignCode(
          b.action,
          b.documents.map((d) => ({ id: `d_${d.documentId}`, hash: d.checksum })),
        );
        return {
          status: 200,
          body: {
            otpId: num(sr.id),
            action: sr.action,
            documentIds: sr.documentIds.map(num),
            codeLength: sr.codeLength,
            attemptsLeft: sr.attemptsLeft,
            expiresAt: time(sr.expiresAt),
            total: sum(sr.total),
            currencyCode: '933',
          },
        };
      },
    },
    {
      method: 'POST',
      path: /^\/api\/v1\/clients\/(\d+)\/documents\/(\d+)\/sign$/,
      handle: ({ params, body }) => {
        const b = body as { signRequestId: number; signature: string };
        const res = bank.confirm(`sr_${b.signRequestId}`, b.signature);
        if (res.action !== 'sign') throw new ValidationFailedError();
        const docs = res.documents.map((d) => mapDoc(bank.getDocument(d.id), false));
        const primary = docs.find((d) => d.id === Number(params[1])) ?? docs[0];
        return {
          status: 200,
          body: {
            ...primary,
            signedDocuments: res.documents.map((d) => ({
              id: num(d.id),
              statusId: STATUS_META[d.status].id,
              checksum: d.hash,
            })),
          },
        };
      },
    },
    {
      method: 'POST',
      path: /^\/api\/v1\/clients\/(\d+)\/documents\/(\d+)\/revoke$/,
      handle: ({ body }) => {
        const b = body as { signRequestId: number; signature: string };
        const res = bank.confirm(`sr_${b.signRequestId}`, b.signature);
        if (res.action !== 'revoke') throw new ValidationFailedError();
        const doc = res.documents[0];
        if (!doc) throw new ValidationFailedError();
        return {
          status: 200,
          body: {
            id: num(doc.id),
            statusId: STATUS_META[doc.status].id,
            checksum: doc.hash,
          },
        };
      },
    },
    {
      method: 'POST',
      path: /^\/api\/v1\/clients\/(\d+)\/schedules$/,
      handle: ({ body }) => {
        const b = body as {
          counterpartyId: string;
          amount: string;
          purpose: string[];
          purposeCode: Schedule['purposeCode'];
          dayOfMonth: number;
          firstDate: string;
        };
        const s = bank.createSchedule({
          accountId: ACCOUNT.id,
          counterpartyId: parseCp(b.counterpartyId),
          amount: parseMoney(b.amount),
          purpose: b.purpose,
          purposeCode: b.purposeCode,
          dayOfMonth: b.dayOfMonth,
          firstDate: b.firstDate,
        });
        return { status: 201, body: mapSch(s) };
      },
    },
    {
      method: 'GET',
      path: /^\/api\/v1\/clients\/(\d+)\/schedules$/,
      handle: ({ query }) => ({
        status: 200,
        body: slice(bank.listSchedules(ACCOUNT.id), query).map(mapSch),
      }),
    },
    {
      method: 'POST',
      path: /^\/api\/v1\/clients\/(\d+)\/schedules\/(\d+)\/stop$/,
      handle: ({ params }) => ({
        status: 200,
        body: mapSch(bank.stopSchedule(`sch_${params[1]}`)),
      }),
    },
  ];

  const formatError = (error: BankError) => {
    if (error.code === 'bank_unavailable') return { status: 503 };
    const status = HTTP_STATUS[error.code] ?? 500;
    return {
      status,
      body: {
        timestamp: new Date().toISOString(),
        status,
        error: {
          code: error.code.toUpperCase(),
          message: error.code,
          details: error.details,
        },
      },
    };
  };

  return startServer({
    routes,
    bank,
    idempotencyHeader: 'X-Idempotency-Key',
    unavailable: () => ({ status: 503 }),
    error: formatError,
    requireSandbox: options.demoMode
      ? () => ({
          status: 400,
          body: { error: { code: 'SANDBOX_REQUIRED', message: 'sandbox_required' } },
        })
      : undefined,
  });
}
