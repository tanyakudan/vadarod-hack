//данные сида по contracts/bank-api.md, раздел 12, и AGENTS.md, раздел 7.
//Все люди, компании и счета вымышленные (AGENTS.md, правило 10), контрольные цифры IBAN сходятся.
//paymentCount и lastPayment у контрагентов здесь не хранятся, банк считает их из исполненных документов
import {
  draftHashPayload,
  canonicalJson,
  money,
  type BankInfo,
  type Counterparty,
  type DocumentStatus,
  type DocumentType,
  type Invoice,
  type Operation,
  type Party,
  type PaymentDocument,
  type PurposeCode,
  type StatusHistoryEntry,
  type TaxItem,
} from '@vera/domain';
import { createHash } from 'node:crypto';
import { amountInWords } from './words.ts';

export const SEED_DATE = '2026-11-23';
export const SEED_TIME = '14:05:03';
//главный сценарий идет в понедельник, 23.11.2026, в 14,05 по Минску (contracts/bank-api.md, раздел 12)
export const SEED_NOW = '2026-11-23T14:05:03+03:00';
//остаток на 23.11.2026 в 14,05 равен 3 950,00 BYN (раздел 12.4)
export const SEED_BALANCE_KOPECKS = 395000;
//код подтверждения для панели демо, раздел 10 (В-19)
export const DEMO_SIGN_CODE = '482913';
//история сида заканчивается на № 000213, новые документы нумеруются с 000214 (раздел 12.2)
export const INITIAL_NEXT_DOC_NUMBER = 214;

export const DEMO_BANK_INFO: BankInfo = {
  bic: 'DEMOBY2X',
  name: 'Демобанк',
  demo: true,
};

//источник, СПР 2.02-2-2018, поле 70, в строке назначения до 35 знаков
const PURPOSE_LINE_LIMIT = 35;

export function splitPurpose(text: string): string[] {
  return (
    text.match(new RegExp(`.{1,${PURPOSE_LINE_LIMIT}}(\\s|$)`, 'g'))?.map((s) => s.trim()) ?? [text]
  );
}

//синхронный SHA-256 от того же канонического JSON, что и draftHash из @vera/domain,
//нужен при создании сида в транзакции SQLite, дает байт в байт тот же хеш
export function syncDraftHash(doc: Parameters<typeof draftHashPayload>[0]): string {
  return createHash('sha256')
    .update(canonicalJson(draftHashPayload(doc)), 'utf8')
    .digest('hex');
}

const code = (knp: string): PurposeCode => ({ paymentKind: 'OTHR', sign: '1', knp });

export const SEED_ACCOUNT_BASE = {
  id: 'acc_1',
  iban: 'BY88DEMO30130000000000000001',
  currency: 'BYN' as const,
  owner: {
    status: 'ip' as const,
    name: 'ИП Котова А. В.',
    fullName: 'Котова Анна Викторовна',
    unp: '999000001',
  },
  bank: DEMO_BANK_INFO,
  historyStart: '2026-09-01',
};

export const PAYER_PARTY: Party = {
  status: SEED_ACCOUNT_BASE.owner.status,
  name: SEED_ACCOUNT_BASE.owner.name,
  fullName: SEED_ACCOUNT_BASE.owner.fullName,
  unp: SEED_ACCOUNT_BASE.owner.unp,
  iban: SEED_ACCOUNT_BASE.iban,
  bank: DEMO_BANK_INFO,
};

export type StoredCounterpartySeed = Omit<Counterparty, 'paymentCount' | 'lastPayment'>;

//справочник контрагентов, раздел 12. paymentCount и lastPayment считаются динамически
export const SEED_COUNTERPARTIES: StoredCounterpartySeed[] = [
  {
    id: 'cp_17',
    status: 'legal',
    name: 'ООО «Ромашка»',
    fullName: null,
    unp: '999000017',
    iban: 'BY44DEMO30130000000000000017',
    bank: DEMO_BANK_INFO,
    defaultPurposeCode: code('11401'),
  },
  {
    id: 'cp_21',
    status: 'legal',
    name: 'ООО «Вектор»',
    fullName: null,
    unp: '999000021',
    iban: 'BY33DEMO30130000000000000021',
    bank: DEMO_BANK_INFO,
    defaultPurposeCode: code('12301'),
  },
  {
    id: 'cp_23',
    status: 'legal',
    name: 'ООО «Север»',
    fullName: null,
    unp: '999000023',
    iban: 'BY76DEMO30130000000000000023',
    bank: DEMO_BANK_INFO,
    defaultPurposeCode: code('12601'),
  },
  {
    id: 'cp_31',
    status: 'ip',
    name: 'ИП Иванов А. С.',
    fullName: 'Иванов Алексей Сергеевич',
    unp: '999000031',
    iban: 'BY54DEMO30130000000000000031',
    bank: DEMO_BANK_INFO,
    defaultPurposeCode: code('20103'),
  },
  {
    id: 'cp_32',
    status: 'ip',
    name: 'ИП Иванова Е. Н.',
    fullName: 'Иванова Елена Николаевна',
    unp: '999000032',
    iban: 'BY27DEMO30130000000000000032',
    bank: DEMO_BANK_INFO,
    defaultPurposeCode: code('20103'),
  },
  {
    id: 'cp_41',
    status: 'legal',
    name: 'ООО «Альфа-Сервис»',
    fullName: null,
    unp: '999000041',
    iban: 'BY75DEMO30130000000000000041',
    bank: DEMO_BANK_INFO,
    defaultPurposeCode: null,
  },
  {
    id: 'cp_43',
    status: 'legal',
    name: 'ООО «Бета»',
    fullName: null,
    unp: '999000043',
    iban: 'BY21DEMO30130000000000000043',
    bank: DEMO_BANK_INFO,
    defaultPurposeCode: null,
  },
  {
    id: 'cp_51',
    status: 'ip',
    name: 'ИП Лис Д. А.',
    fullName: 'Лис Дмитрий Андреевич',
    unp: '999000051',
    iban: 'BY96DEMO30130000000000000051',
    bank: DEMO_BANK_INFO,
    defaultPurposeCode: code('21801'),
  },
];

//бенефициар платежей в бюджет, главное управление по г. Минску, вымышленные реквизиты (В-17)
export const BUDGET_BENEFICIARY: TaxItem['budget']['beneficiary'] = {
  status: 'legal',
  name: 'Главное управление по г. Минску (демо)',
  unp: '999000090',
  iban: 'BY13DEMO30130000000000000090',
  bank: DEMO_BANK_INFO,
};

export const BUDGET_PARTY: Party = {
  status: BUDGET_BENEFICIARY.status,
  name: BUDGET_BENEFICIARY.name,
  fullName: null,
  unp: BUDGET_BENEFICIARY.unp,
  iban: BUDGET_BENEFICIARY.iban,
  bank: BUDGET_BENEFICIARY.bank,
};

const SUPPLIER_KNP: Readonly<Record<number, string>> = {
  17: '11401',
  21: '12301',
  23: '12601',
};

function payableInvoice(
  num: number,
  cpNum: number,
  kopecks: number,
  dueDate: string,
  paidDocId: string | null = null,
): Invoice {
  return {
    id: `inv_${num}`,
    number: String(num),
    direction: 'payable',
    counterpartyId: `cp_${cpNum}`,
    amount: money(kopecks),
    dueDate,
    status: paidDocId ? 'paid' : 'unpaid',
    purpose: `Оплата по счету № ${num}`,
    purposeCode: code(SUPPLIER_KNP[cpNum] ?? '12601'),
    documentIds: paidDocId ? [paidDocId] : [],
  };
}

function receivedInvoice(num: number, kopecks: number, dueDate: string): Invoice {
  return {
    id: `inv_${num}`,
    number: String(num),
    direction: 'receivable',
    counterpartyId: 'cp_43',
    amount: money(kopecks),
    dueDate,
    status: 'received',
    purpose: null,
    purposeCode: null,
    documentIds: [],
  };
}

//счета к оплате и ожидаемые поступления, раздел 12.1
export const SEED_INVOICES: Invoice[] = [
  payableInvoice(3, 17, 112000, '2026-09-15', 'd_198'),
  payableInvoice(11, 23, 49700, '2026-09-30', 'd_201'),
  payableInvoice(8, 17, 135000, '2026-10-12', 'd_203'),
  payableInvoice(10, 21, 80000, '2026-10-16', 'd_204'),
  payableInvoice(19, 23, 41000, '2026-11-05', 'd_210'),
  payableInvoice(12, 17, 148000, '2026-11-09', 'd_211'),
  payableInvoice(17, 17, 124000, '2026-11-26'),
  payableInvoice(21, 21, 60000, '2026-11-27'),
  payableInvoice(23, 23, 32000, '2026-11-30'),
  receivedInvoice(4, 95000, '2026-09-15'),
  receivedInvoice(7, 95000, '2026-10-15'),
  receivedInvoice(9, 115000, '2026-11-15'),
  {
    id: 'inv_101',
    number: null,
    direction: 'receivable',
    counterpartyId: 'cp_41',
    amount: money(240000),
    dueDate: '2026-11-28',
    status: 'expected',
    purpose: null,
    purposeCode: null,
    documentIds: [],
  },
];

function buildTaxItem(
  num: number,
  title: string,
  kopecks: number,
  dueDate: string,
  paidDocId: string | null = null,
): TaxItem {
  const period = num < 11 ? 'сентябрь' : 'октябрь';
  const ruDue = dueDate.split('-').reverse().join('.');
  return {
    id: `tax_${num}`,
    name: `${title} за ${period}`,
    amount: money(kopecks),
    dueDate,
    status: paidDocId ? 'paid' : 'due',
    paidDate: paidDocId ? dueDate : null,
    documentId: paidDocId,
    budget: {
      beneficiary: BUDGET_BENEFICIARY,
      budgetPaymentCode: null,
      operationTypeCode: null,
      purposeCode: { paymentKind: null, sign: '1', knp: '90101' },
      purpose: `${title} за ${period} 2026, срок уплаты ${ruDue}`,
    },
  };
}

const USN_NAME = 'Налог при упрощенной системе';
const VAT_NAME = 'Налог на добавленную стоимость';

//налоговый календарь, раздел 2 (TaxItem) и раздел 12, сентябрьские уплачены 22.10, октябрьские к уплате 23.11
export const SEED_TAXES: TaxItem[] = [
  buildTaxItem(9, USN_NAME, 96000, '2026-10-22', 'd_206'),
  buildTaxItem(10, VAT_NAME, 64000, '2026-10-22', 'd_207'),
  buildTaxItem(11, USN_NAME, 119000, '2026-11-23', null),
  buildTaxItem(12, VAT_NAME, 80000, '2026-11-23', null),
];

type DocRow = {
  num: number;
  date: string;
  target: string;
  kopecks: number;
  purpose: string;
  status: 'executed' | 'revoked';
  invoiceId?: string;
  taxItemId?: string;
};

const DOC_ROWS: DocRow[] = [
  {
    num: 197,
    date: '2026-09-08',
    target: 'cp_31',
    kopecks: 24000,
    purpose: 'Оплата за доставку',
    status: 'executed',
  },
  {
    num: 198,
    date: '2026-09-11',
    target: 'cp_17',
    kopecks: 112000,
    purpose: 'Оплата по счету № 3',
    status: 'executed',
    invoiceId: 'inv_3',
  },
  {
    num: 199,
    date: '2026-09-20',
    target: 'cp_51',
    kopecks: 65000,
    purpose: 'Аренда офиса за сентябрь',
    status: 'executed',
  },
  {
    num: 200,
    date: '2026-09-22',
    target: 'cp_31',
    kopecks: 26000,
    purpose: 'Оплата за доставку',
    status: 'executed',
  },
  {
    num: 201,
    date: '2026-09-25',
    target: 'cp_23',
    kopecks: 49700,
    purpose: 'Оплата по счету № 11',
    status: 'executed',
    invoiceId: 'inv_11',
  },
  {
    num: 202,
    date: '2026-10-03',
    target: 'cp_32',
    kopecks: 18000,
    purpose: 'Оплата за доставку',
    status: 'executed',
  },
  {
    num: 203,
    date: '2026-10-07',
    target: 'cp_17',
    kopecks: 135000,
    purpose: 'Оплата по счету № 8',
    status: 'executed',
    invoiceId: 'inv_8',
  },
  {
    num: 204,
    date: '2026-10-14',
    target: 'cp_21',
    kopecks: 80000,
    purpose: 'Оплата по счету № 10',
    status: 'executed',
    invoiceId: 'inv_10',
  },
  {
    num: 205,
    date: '2026-10-20',
    target: 'cp_51',
    kopecks: 65000,
    purpose: 'Аренда офиса за октябрь',
    status: 'executed',
  },
  {
    num: 206,
    date: '2026-10-22',
    target: 'budget',
    kopecks: 96000,
    purpose: 'Налог при упрощенной системе за сентябрь 2026, срок уплаты 22.10.2026',
    status: 'executed',
    taxItemId: 'tax_9',
  },
  {
    num: 207,
    date: '2026-10-22',
    target: 'budget',
    kopecks: 64000,
    purpose: 'Налог на добавленную стоимость за сентябрь 2026, срок уплаты 22.10.2026',
    status: 'executed',
    taxItemId: 'tax_10',
  },
  {
    num: 208,
    date: '2026-10-27',
    target: 'cp_31',
    kopecks: 30000,
    purpose: 'Оплата за доставку',
    status: 'executed',
  },
  {
    num: 209,
    date: '2026-11-03',
    target: 'cp_21',
    kopecks: 60000,
    purpose: 'Оплата по счету № 18',
    status: 'revoked',
  },
  {
    num: 210,
    date: '2026-11-03',
    target: 'cp_23',
    kopecks: 41000,
    purpose: 'Оплата по счету № 19',
    status: 'executed',
    invoiceId: 'inv_19',
  },
  {
    num: 211,
    date: '2026-11-06',
    target: 'cp_17',
    kopecks: 148000,
    purpose: 'Оплата по счету № 12',
    status: 'executed',
    invoiceId: 'inv_12',
  },
  {
    num: 212,
    date: '2026-11-12',
    target: 'cp_31',
    kopecks: 28000,
    purpose: 'Оплата за доставку',
    status: 'executed',
  },
  {
    num: 213,
    date: '2026-11-20',
    target: 'cp_51',
    kopecks: 65000,
    purpose: 'Аренда офиса за ноябрь',
    status: 'executed',
  },
];

function buildHistoryForSeedDoc(
  date: string,
  status: 'executed' | 'revoked',
): {
  history: StatusHistoryEntry[];
  createdAt: string;
  signedAt: string;
  sentAt: string;
  acceptedAt: string | null;
  executedAt: string | null;
  revokedAt: string | null;
} {
  const createdAt = `${date}T10:00:00+03:00`;
  const signedAt = `${date}T10:01:00+03:00`;
  const sentAt = `${date}T10:01:00+03:00`;
  if (status === 'revoked') {
    const revokedAt = `${date}T10:05:00+03:00`;
    return {
      createdAt,
      signedAt,
      sentAt,
      acceptedAt: null,
      executedAt: null,
      revokedAt,
      history: [
        { from: null, to: 'draft', at: createdAt },
        { from: 'draft', to: 'signed', at: signedAt },
        { from: 'signed', to: 'sent', at: sentAt },
        { from: 'sent', to: 'revoked', at: revokedAt },
      ],
    };
  }
  const acceptedAt = `${date}T10:15:00+03:00`;
  const executedAt = `${date}T10:30:00+03:00`;
  return {
    createdAt,
    signedAt,
    sentAt,
    acceptedAt,
    executedAt,
    revokedAt: null,
    history: [
      { from: null, to: 'draft', at: createdAt },
      { from: 'draft', to: 'signed', at: signedAt },
      { from: 'signed', to: 'sent', at: sentAt },
      { from: 'sent', to: 'accepted', at: acceptedAt },
      { from: 'accepted', to: 'executed', at: executedAt },
    ],
  };
}

function buildSeedDocument(row: DocRow): PaymentDocument & { statusHistory: StatusHistoryEntry[] } {
  const number = String(row.num).padStart(6, '0');
  const isBudget = row.target === 'budget';
  const cp = isBudget ? null : SEED_COUNTERPARTIES.find((c) => c.id === row.target);
  const beneficiary: Party = isBudget
    ? BUDGET_PARTY
    : {
        status: cp?.status ?? 'legal',
        name: cp?.name ?? '',
        fullName: cp?.fullName ?? null,
        unp: cp?.unp ?? '999000000',
        iban: cp?.iban ?? 'BY88DEMO30130000000000000001',
        bank: cp?.bank ?? DEMO_BANK_INFO,
      };
  const type: DocumentType = isBudget ? 'budget' : row.invoiceId ? 'invoice' : 'counterparty';
  const purposeCode: PurposeCode | null = isBudget
    ? { paymentKind: null, sign: '1', knp: '90101' }
    : (cp?.defaultPurposeCode ?? null);
  const purpose = isBudget ? splitPurpose(row.purpose) : [row.purpose];
  const amount = money(row.kopecks);
  const stamps = buildHistoryForSeedDoc(row.date, row.status);
  const baseDoc = {
    id: `d_${row.num}`,
    number,
    date: row.date,
    title: 'Платежное поручение',
    type,
    status: row.status as DocumentStatus,
    invoiceId: row.invoiceId ?? null,
    taxItemId: row.taxItemId ?? null,
    repeatOf: null,
    scheduleId: null,
    batchId: null,
    urgency: 'non_urgent' as const,
    amount,
    amountInWords: amountInWords(amount),
    payer: PAYER_PARTY,
    beneficiary,
    purpose,
    purposeCode,
    priority: null,
    charges: null,
    valueDate: null,
    budget: isBudget ? { budgetPaymentCode: null, operationTypeCode: null } : null,
    bankReference: `BR${number}`,
    createdAt: stamps.createdAt,
    signedAt: stamps.signedAt,
    sentAt: stamps.sentAt,
    acceptedAt: stamps.acceptedAt,
    executedAt: stamps.executedAt,
    rejectedAt: null,
    revokedAt: stamps.revokedAt,
    rejectReason: null,
    statusHistory: stamps.history,
  };
  return { ...baseDoc, hash: syncDraftHash(baseDoc) };
}

//документы истории № 000197-000213, раздел 12.2
export const SEED_DOCUMENTS: (PaymentDocument & { statusHistory: StatusHistoryEntry[] })[] =
  DOC_ROWS.map(buildSeedDocument);

type OpRow = [string, number, number | null, string, string, number | null];

const OP_ROWS: OpRow[] = [
  ['09-01', 200000, null, 'Взнос собственных средств', 'income', null],
  ['09-08', -24000, 31, 'Оплата за доставку', 'delivery', 197],
  ['09-10', -3500, null, 'Обслуживание счета за сентябрь', 'bank', null],
  ['09-11', -112000, 17, 'Оплата по счету № 3', 'goods', 198],
  ['09-15', 95000, 43, 'Оплата по счету № 4', 'income', null],
  ['09-18', -4220, null, 'Связь и интернет через ЕРИП', 'comms', null],
  ['09-20', -65000, 51, 'Аренда офиса за сентябрь', 'rent', 199],
  ['09-21', 320000, 41, 'Оплата по договору № 14', 'income', null],
  ['09-22', -26000, 31, 'Оплата за доставку', 'delivery', 200],
  ['09-25', -49700, 23, 'Оплата по счету № 11', 'goods', 201],
  ['10-03', -18000, 32, 'Оплата за доставку', 'delivery', 202],
  ['10-07', -135000, 17, 'Оплата по счету № 8', 'goods', 203],
  ['10-10', -3500, null, 'Обслуживание счета за октябрь', 'bank', null],
  ['10-14', -80000, 21, 'Оплата по счету № 10', 'goods', 204],
  ['10-15', 95000, 43, 'Оплата по счету № 7', 'income', null],
  ['10-18', -4290, null, 'Связь и интернет через ЕРИП', 'comms', null],
  ['10-20', -65000, 51, 'Аренда офиса за октябрь', 'rent', 205],
  ['10-21', 320000, 41, 'Оплата по договору № 14', 'income', null],
  ['10-22', -96000, null, 'Налог при упрощенной системе за сентябрь 2026', 'taxes', 206],
  ['10-22', -64000, null, 'Налог на добавленную стоимость за сентябрь 2026', 'taxes', 207],
  ['10-27', -30000, 31, 'Оплата за доставку', 'delivery', 208],
  ['11-03', -41000, 23, 'Оплата по счету № 19', 'goods', 210],
  ['11-06', -148000, 17, 'Оплата по счету № 12', 'goods', 211],
  ['11-10', -3500, null, 'Обслуживание счета за ноябрь', 'bank', null],
  ['11-12', -28000, 31, 'Оплата за доставку', 'delivery', 212],
  ['11-15', 115000, 43, 'Оплата по счету № 9', 'income', null],
  ['11-18', -4290, null, 'Связь и интернет через ЕРИП', 'comms', null],
  ['11-20', -65000, 51, 'Аренда офиса за ноябрь', 'rent', 213],
  ['11-21', 320000, 41, 'Оплата по договору № 14', 'income', null],
];

//операции выписки op_1-op_29, раздел 12.3
export const SEED_OPERATIONS: Operation[] = OP_ROWS.map(
  ([day, signed, cp, purpose, category, doc], index) => ({
    id: `op_${index + 1}`,
    date: `2026-${day}`,
    direction: signed > 0 ? 'incoming' : 'outgoing',
    amount: money(Math.abs(signed)),
    counterpartyId: cp === null ? null : `cp_${cp}`,
    purpose,
    category,
    documentId: doc === null ? null : `d_${doc}`,
  }),
);
