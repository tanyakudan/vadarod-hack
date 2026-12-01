//маппинг ответов API v1 (Хакатон.rar) в доменные типы @vera/domain
import type { z } from 'zod';
import {
  InternalError,
  type Account,
  type Balance,
  type BankInfo,
  type Counterparty,
  type DocumentStatus,
  type Invoice,
  type Operation,
  type PaymentDocument,
  type Schedule,
  type Statement,
  type TaxItem,
} from '@vera/domain';
import {
  STATUS_ID_TO_DOMAIN,
  fromCounterpartyId,
  fromDecline,
  fromSecondDate,
  fromSecondSum,
  fromSecondTime,
  withPrefix,
} from './convert.ts';
import type {
  VadarodBalance,
  VadarodClient,
  VadarodCounterparty,
  VadarodDocument,
  VadarodInvoice,
  VadarodSchedule,
  VadarodStatement,
  VadarodTaxItem,
} from './schemas.ts';

const DEMO_BIC = 'DEMOBY2X';

const bankRef = (bic: string, name: string): BankInfo => ({
  bic,
  name,
  demo: bic === DEMO_BIC,
});

export function checked<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new InternalError({ details: { reason: 'second_bad_payload' } });
  }
  return parsed.data;
}

export function mapClientToAccount(
  raw: z.infer<typeof VadarodClient>,
  accountId: string,
  expectedIban: string,
): Account {
  const iban = raw.accounts.includes(expectedIban)
    ? expectedIban
    : (raw.accounts[0] ?? expectedIban);
  const isIp = raw.type.nameShort === 'ИП' || raw.type.id === 2;
  const fallbackDay = {
    date: '2026-11-23',
    end: '16:00',
    isOpen: true,
    next: '2026-11-24',
  };
  return {
    id: accountId,
    iban,
    currency: 'BYN',
    owner: {
      name: raw.name,
      fullName: isIp ? (raw.contacts?.chiefName ?? raw.name) : null,
      unp: raw.unp,
      status: isIp ? 'ip' : 'legal',
    },
    bank: bankRef(raw.branch.bic, raw.branch.nameBic),
    historyStart: raw.meta?.historyStart ?? '2026-09-01',
    bankDay: raw.meta?.bankDay ?? fallbackDay,
  };
}

export function mapBalance(raw: z.infer<typeof VadarodBalance>, accountId: string): Balance {
  return {
    accountId,
    balance: fromSecondSum(raw.balance, raw.currency.code),
    pending: raw.pending
      ? fromSecondSum(raw.pending, raw.currency.code)
      : { kopecks: 0, currency: 'BYN' },
    asOf: raw.asOf ?? new Date().toISOString(),
  };
}

export function mapCounterparty(raw: z.infer<typeof VadarodCounterparty>): Counterparty {
  const m = raw.meta;
  const isIp = m ? m.type === 'IP' : raw.name.startsWith('ИП ');
  return {
    id: fromCounterpartyId(raw.counterparty_id),
    name: raw.name,
    fullName: m ? m.fullName : isIp ? raw.name : null,
    unp: raw.unp,
    status: isIp ? 'ip' : 'legal',
    iban: raw.account,
    bank: bankRef(raw.bic, raw.bank),
    defaultPurposeCode:
      m && m.sign && m.knp ? { paymentKind: m.paymentKind, sign: m.sign, knp: m.knp } : null,
    paymentCount: m?.paymentCount ?? 0,
    lastPayment:
      m && m.lastPaymentDate && m.lastPaymentAmount && m.lastPaymentDocId !== null
        ? {
            date: fromSecondDate(m.lastPaymentDate),
            amount: fromSecondSum(m.lastPaymentAmount),
            documentId: withPrefix('d_', m.lastPaymentDocId),
          }
        : null,
  };
}

export function mapStatement(
  pages: z.infer<typeof VadarodStatement>[],
  accountId: string,
): Statement {
  const first = pages[0];
  if (!first) throw new InternalError({ details: { reason: 'second_empty_statement' } });
  if (first.beforeHistoryStart || first.openingBalance === null || first.closingBalance === null) {
    return {
      accountId,
      from: first.dateFrom,
      to: first.dateTo,
      historyStart: first.historyStart,
      openingBalance: null,
      closingBalance: null,
      income: { kopecks: 0, currency: 'BYN' },
      expense: { kopecks: 0, currency: 'BYN' },
      operations: [],
    };
  }
  const operations: Operation[] = pages.flatMap((p) =>
    p.operations.map((o) => ({
      id: withPrefix('op_', o.id),
      date: fromSecondDate(o.date),
      direction: o.direction,
      amount: fromSecondSum(o.amount, p.currencyCode),
      counterpartyId: o.counterpartyId ? fromCounterpartyId(o.counterpartyId) : null,
      purpose: o.purpose,
      category: o.category,
      documentId: o.documentId === null ? null : withPrefix('d_', o.documentId),
    })),
  );
  return {
    accountId,
    from: fromSecondDate(first.dateFrom),
    to: fromSecondDate(first.dateTo),
    historyStart: fromSecondDate(first.historyStart),
    openingBalance: fromSecondSum(first.openingBalance, first.currencyCode),
    closingBalance: fromSecondSum(first.closingBalance, first.currencyCode),
    income: fromSecondSum(first.income, first.currencyCode),
    expense: fromSecondSum(first.expense, first.currencyCode),
    operations,
  };
}

export function mapInvoice(raw: z.infer<typeof VadarodInvoice>): Invoice {
  const base = {
    id: withPrefix('inv_', raw.id),
    number: raw.number,
    counterpartyId: fromCounterpartyId(raw.counterpartyId),
    amount: fromSecondSum(raw.amount, raw.currencyCode),
    dueDate: fromSecondDate(raw.dueDate),
    purpose: raw.purpose,
    purposeCode: raw.purposeCode,
    documentIds: raw.documentIds.map((id) => withPrefix('d_', id)),
  };
  if (raw.direction === 'receivable') {
    if (raw.status !== 'expected' && raw.status !== 'received') {
      throw new InternalError({ details: { reason: 'second_bad_invoice_status' } });
    }
    return { ...base, direction: 'receivable', status: raw.status };
  }
  if (raw.status !== 'unpaid' && raw.status !== 'in_payment' && raw.status !== 'paid') {
    throw new InternalError({ details: { reason: 'second_bad_invoice_status' } });
  }
  return { ...base, direction: 'payable', status: raw.status };
}

export function mapTaxItem(raw: z.infer<typeof VadarodTaxItem>): TaxItem {
  return {
    id: withPrefix('tax_', raw.id),
    name: raw.name,
    amount: fromSecondSum(raw.amount, raw.currencyCode),
    dueDate: fromSecondDate(raw.dueDate),
    status: raw.status,
    paidDate: raw.paidDate === null ? null : fromSecondDate(raw.paidDate),
    documentId: raw.documentId === null ? null : withPrefix('d_', raw.documentId),
    budget: {
      beneficiary: {
        name: raw.beneficiary.name,
        unp: raw.beneficiary.unp,
        status: 'legal',
        iban: raw.beneficiary.account,
        bank: bankRef(raw.beneficiary.bic, raw.beneficiary.bankName),
      },
      budgetPaymentCode: raw.budgetPaymentCode,
      operationTypeCode: raw.operationTypeCode,
      purposeCode: raw.purposeCode,
      purpose: raw.purpose,
    },
  };
}

function getAttr(attrs: readonly { enumName: string; value: string | null }[], name: string) {
  return attrs.find((a) => a.enumName === name)?.value ?? null;
}

function statusTime(
  history: readonly { from: DocumentStatus | null; to: DocumentStatus; at: string }[],
  target: DocumentStatus,
): string | null {
  const found = history.find((h) => h.to === target);
  return found ? found.at : null;
}

export function mapDocument(raw: z.infer<typeof VadarodDocument>): PaymentDocument {
  const status = STATUS_ID_TO_DOMAIN[raw.status.id];
  if (!status) throw new InternalError({ details: { reason: 'second_unknown_status' } });

  const attrs = raw.attributes;
  const ccy = getAttr(attrs, 'COMMON_COLUMNS_CUSTOMER_CURRENCY_CODE') ?? '933';
  const amountRaw = getAttr(attrs, 'COMMON_COLUMNS_AMOUNT') ?? '0.00';
  const docDateRaw = getAttr(attrs, 'COMMON_COLUMNS_DOC_DATE') ?? '23.11.2026';
  const docNumber = getAttr(attrs, 'COMMON_COLUMNS_DOC_NUMBER') ?? String(raw.id);
  const purposeRaw = getAttr(attrs, 'PAYMENT_PURPOSE') ?? '';
  const payerIban = getAttr(attrs, 'COMMON_COLUMNS_CUSTOMER_ACCOUNT') ?? '';
  const payerUnp = getAttr(attrs, 'COMMON_COLUMNS_CUSTOMER_UNP') ?? '';
  const benName = getAttr(attrs, 'COMMON_COLUMNS_CONTRAGENT') ?? '';
  const benUnp = getAttr(attrs, 'COMMON_COLUMNS_CONTRAGENT_IDENTIFICATION_NUMBER') ?? '';
  const benIban = getAttr(attrs, 'COMMON_COLUMNS_CONTRAGENT_ACCOUNT') ?? '';
  const benBankName = getAttr(attrs, 'CONTRAGENT_BANK_NAME') ?? '';
  const benBankBic = getAttr(attrs, 'COMMON_COLUMNS_CONTRAGENT_BANK_BIC') ?? '';
  const bankReference = getAttr(attrs, 'COMMON_COLUMNS_DOC_REFERENCE');
  const receivedRaw = getAttr(attrs, 'COMMON_COLUMNS_DATE_RECEIVED');
  const executedRaw = getAttr(attrs, 'COMMON_COLUMNS_DATE_EXECUTION');

  const m = raw.meta;
  const history = (m?.statusHistory ?? []).map((h) => ({
    from: h.from,
    to: h.to,
    at: fromSecondTime(h.at),
  }));

  const benStatus: 'ip' | 'legal' = m
    ? m.beneficiaryStatus
    : benName.startsWith('ИП ')
      ? 'ip'
      : 'legal';

  const doc: PaymentDocument = {
    id: withPrefix('d_', raw.id),
    number: docNumber,
    date: fromSecondDate(docDateRaw),
    title: m?.title ?? 'Платежное поручение',
    type: m?.type ?? 'counterparty',
    status,
    bankReference,
    amount: fromSecondSum(amountRaw, ccy),
    amountInWords: m?.amountInWords ?? '',
    payer: {
      name: m?.payerName ?? '',
      fullName: m?.payerFullName ?? null,
      unp: payerUnp,
      status: m?.payerStatus ?? 'ip',
      iban: payerIban,
      bank: bankRef(m?.payerBankBic ?? benBankBic, m?.payerBankName ?? benBankName),
    },
    beneficiary: {
      name: benName,
      fullName: m?.beneficiaryFullName ?? null,
      unp: benUnp,
      status: benStatus,
      iban: benIban,
      bank: bankRef(benBankBic, benBankName),
    },
    purpose: purposeRaw ? purposeRaw.split('\n') : [],
    purposeCode: m?.purposeCode ?? null,
    urgency: m?.urgency ?? 'non_urgent',
    priority: m?.priority ?? null,
    charges: (m?.charges as PaymentDocument['charges']) ?? null,
    valueDate: m?.valueDate ? fromSecondDate(m.valueDate) : null,
    budget: m?.budget ?? null,
    invoiceId: m?.invoiceId != null ? withPrefix('inv_', m.invoiceId) : null,
    taxItemId: m?.taxItemId != null ? withPrefix('tax_', m.taxItemId) : null,
    repeatOf: m?.repeatOf != null ? withPrefix('d_', m.repeatOf) : null,
    scheduleId: m?.scheduleId != null ? withPrefix('sch_', m.scheduleId) : null,
    batchId: m?.batchId ?? null,
    hash: raw.checksum ?? m?.hash ?? '',
    createdAt: m?.createdAt
      ? fromSecondTime(m.createdAt)
      : (statusTime(history, 'draft') ?? `${fromSecondDate(docDateRaw)}T00:00:00+03:00`),
    signedAt: m?.signedAt ? fromSecondTime(m.signedAt) : statusTime(history, 'signed'),
    sentAt: m?.sentAt
      ? fromSecondTime(m.sentAt)
      : receivedRaw
        ? fromSecondTime(receivedRaw)
        : statusTime(history, 'sent'),
    acceptedAt: m?.acceptedAt ? fromSecondTime(m.acceptedAt) : statusTime(history, 'accepted'),
    executedAt: m?.executedAt
      ? fromSecondTime(m.executedAt)
      : executedRaw
        ? fromSecondTime(executedRaw)
        : statusTime(history, 'executed'),
    rejectedAt: m?.rejectedAt ? fromSecondTime(m.rejectedAt) : statusTime(history, 'rejected'),
    revokedAt: m?.revokedAt ? fromSecondTime(m.revokedAt) : statusTime(history, 'revoked'),
    rejectReason: m?.decline ? fromDecline(m.decline) : null,
    ...(m?.statusHistory !== undefined ? { statusHistory: history } : {}),
  };
  return doc;
}

export function mapSchedule(raw: z.infer<typeof VadarodSchedule>, accountId: string): Schedule {
  return {
    id: withPrefix('sch_', raw.id),
    status: raw.status,
    accountId,
    counterpartyId: fromCounterpartyId(raw.counterpartyId),
    amount: fromSecondSum(raw.amount, raw.currencyCode),
    purpose: raw.purpose,
    purposeCode: raw.purposeCode,
    dayOfMonth: raw.dayOfMonth,
    nextDate: fromSecondDate(raw.nextDate),
    createdAt: fromSecondTime(raw.createdAt),
  };
}
