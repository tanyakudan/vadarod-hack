//данные сида для тестов шлюза, contracts/bank-api.md, раздел 12, и AGENTS.md, раздел 7.
//Настоящий сид строит банк в С17, а здесь ровно то, что нужно контрактным тестам. Все вымышленное
import type { Account, Counterparty, Invoice, Operation, TaxItem } from '@vera/domain';

export const TODAY = '2026-11-23';
//главный сценарий идет в 14:05 по Минску, до окончания банковского дня (bank-api.md, раздел 5.1)
export const NOW = '2026-11-23T14:05:03+03:00';
//остаток 3 950,00 BYN на 23.11.2026
export const BALANCE_KOPECKS = 395000;
//код для демо из bank-api.md, раздел 10
export const DEMO_CODE = '482913';

export const DEMO_BANK = { bic: 'DEMOBY2X', name: 'Демобанк', demo: true };
const byn = (kopecks: number) => ({ kopecks, currency: 'BYN' as const });
const code = (knp: string) => ({ paymentKind: 'OTHR', sign: '1' as const, knp });

export const ACCOUNT: Account = {
  id: 'acc_1',
  iban: 'BY88DEMO30130000000000000001',
  currency: 'BYN',
  owner: {
    status: 'ip',
    name: 'ИП Котова А. В.',
    fullName: 'Котова Анна Викторовна',
    unp: '999000001',
  },
  bank: DEMO_BANK,
  historyStart: '2026-09-01',
  bankDay: { date: TODAY, end: '16:00', isOpen: true, next: '2026-11-24' },
};

type Last = { count: number; date: string; kopecks: number; doc: string } | null;

function legal(
  id: number,
  name: string,
  iban: string,
  knp: string | null,
  last: Last = null,
): Counterparty {
  return {
    id: `cp_${id}`,
    status: 'legal',
    name,
    fullName: null,
    unp: `9990000${id}`,
    iban,
    bank: DEMO_BANK,
    defaultPurposeCode: knp === null ? null : code(knp),
    paymentCount: last?.count ?? 0,
    lastPayment: last && { date: last.date, amount: byn(last.kopecks), documentId: last.doc },
  };
}

//paymentCount и lastPayment – из истории документов, bank-api.md, раздел 12.2: только исполненные
export const COUNTERPARTIES: Counterparty[] = [
  legal(17, 'ООО «Ромашка»', 'BY44DEMO30130000000000000017', '11401', {
    count: 3,
    date: '2026-11-06',
    kopecks: 148000,
    doc: 'd_211',
  }),
  legal(21, 'ООО «Вектор»', 'BY33DEMO30130000000000000021', '12301', {
    count: 1,
    date: '2026-10-14',
    kopecks: 80000,
    doc: 'd_204',
  }),
  legal(23, 'ООО «Север»', 'BY76DEMO30130000000000000023', '12601', {
    count: 2,
    date: '2026-11-03',
    kopecks: 41000,
    doc: 'd_210',
  }),
  {
    id: 'cp_31',
    status: 'ip',
    name: 'ИП Иванов А. С.',
    fullName: 'Иванов Алексей Сергеевич',
    unp: '999000031',
    iban: 'BY54DEMO30130000000000000031',
    bank: DEMO_BANK,
    defaultPurposeCode: code('20103'),
    paymentCount: 4,
    lastPayment: { date: '2026-11-12', amount: byn(28000), documentId: 'd_212' },
  },
  {
    id: 'cp_32',
    status: 'ip',
    name: 'ИП Иванова Е. Н.',
    fullName: 'Иванова Елена Николаевна',
    unp: '999000032',
    iban: 'BY27DEMO30130000000000000032',
    bank: DEMO_BANK,
    defaultPurposeCode: code('20103'),
    paymentCount: 1,
    lastPayment: { date: '2026-10-03', amount: byn(18000), documentId: 'd_202' },
  },
  legal(41, 'ООО «Альфа-Сервис»', 'BY75DEMO30130000000000000041', null),
  legal(43, 'ООО «Бета»', 'BY21DEMO30130000000000000043', null),
  {
    id: 'cp_51',
    status: 'ip',
    name: 'ИП Лис Д. А.',
    fullName: 'Лис Дмитрий Андреевич',
    unp: '999000051',
    iban: 'BY96DEMO30130000000000000051',
    bank: DEMO_BANK,
    defaultPurposeCode: code('21801'),
    paymentCount: 3,
    lastPayment: { date: '2026-11-20', amount: byn(65000), documentId: 'd_213' },
  },
];

//код назначения счета – код поставщика, bank-api.md, раздел 12
const SUPPLIER_KNP: Record<number, string> = { 17: '11401', 21: '12301', 23: '12601' };

function payable(
  n: number,
  cp: number,
  kopecks: number,
  dueDate: string,
  doc: string | null = null,
): Invoice {
  return {
    id: `inv_${n}`,
    number: String(n),
    direction: 'payable',
    counterpartyId: `cp_${cp}`,
    amount: byn(kopecks),
    dueDate,
    status: doc ? 'paid' : 'unpaid',
    purpose: `Оплата по счету № ${n}`,
    purposeCode: code(SUPPLIER_KNP[cp] ?? ''),
    documentIds: doc ? [doc] : [],
  };
}

//наши счета ООО «Бета» уже оплачены: срок – день поступления, деньги пришли не нашим документом
function received(n: number, kopecks: number, dueDate: string): Invoice {
  return {
    id: `inv_${n}`,
    number: String(n),
    direction: 'receivable',
    counterpartyId: 'cp_43',
    amount: byn(kopecks),
    dueDate,
    status: 'received',
    purpose: null,
    purposeCode: null,
    documentIds: [],
  };
}

//счета, bank-api.md, раздел 12.1. Ожидаемая оплата без нашего счета – inv_101 (раздел 4.5)
export const INVOICES: Invoice[] = [
  payable(3, 17, 112000, '2026-09-15', 'd_198'),
  payable(11, 23, 49700, '2026-09-30', 'd_201'),
  payable(8, 17, 135000, '2026-10-12', 'd_203'),
  payable(10, 21, 80000, '2026-10-16', 'd_204'),
  payable(19, 23, 41000, '2026-11-05', 'd_210'),
  payable(12, 17, 148000, '2026-11-09', 'd_211'),
  payable(17, 17, 124000, '2026-11-26'),
  payable(21, 21, 60000, '2026-11-27'),
  payable(23, 23, 32000, '2026-11-30'),
  received(4, 95000, '2026-09-15'),
  received(7, 95000, '2026-10-15'),
  received(9, 115000, '2026-11-15'),
  //номера нашего счета для ООО «Альфа-Сервис» в сиде нет (bank-api.md, раздел 4.5)
  {
    id: 'inv_101',
    number: null,
    direction: 'receivable',
    counterpartyId: 'cp_41',
    amount: byn(240000),
    dueDate: '2026-11-28',
    status: 'expected',
    purpose: null,
    purposeCode: null,
    documentIds: [],
  },
];

const budgetRecipient = {
  status: 'legal' as const,
  name: 'Главное управление по г. Минску (демо)',
  unp: '999000090',
  iban: 'BY13DEMO30130000000000000090',
  bank: DEMO_BANK,
};

function tax(
  id: number,
  name: string,
  kopecks: number,
  dueDate = TODAY,
  doc: string | null = null,
): TaxItem {
  const period = id < 11 ? 'сентябрь' : 'октябрь';
  return {
    id: `tax_${id}`,
    name: `${name} за ${period}`,
    amount: byn(kopecks),
    dueDate,
    status: doc ? 'paid' : 'due',
    paidDate: doc ? dueDate : null,
    documentId: doc,
    budget: {
      beneficiary: budgetRecipient,
      budgetPaymentCode: null,
      operationTypeCode: null,
      purposeCode: { paymentKind: null, sign: '1', knp: '90101' },
      purpose: `${name} за ${period} 2026, срок уплаты ${dueDate.split('-').reverse().join('.')}`,
    },
  };
}

//налоги за сентябрь уплачены 22.10.2026, за октябрь – до 23.11 (bank-api.md, раздел 2, TaxItem)
const USN = 'Налог при упрощенной системе';
const VAT = 'Налог на добавленную стоимость';
export const TAXES: TaxItem[] = [
  tax(9, USN, 96000, '2026-10-22', 'd_206'),
  tax(10, VAT, 64000, '2026-10-22', 'd_207'),
  tax(11, USN, 119000),
  tax(12, VAT, 80000),
];

//операции, bank-api.md, раздел 12.3: дата, + приход или − расход в копейках, контрагент,
//назначение, категория, документ
type Row = [string, number, number | null, string, string, number | null];
const ROWS: Row[] = [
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

export const OPERATIONS: Operation[] = ROWS.map(([day, signed, cp, purpose, category, doc], i) => ({
  id: `op_${i + 1}`,
  date: `2026-${day}`,
  direction: signed > 0 ? 'incoming' : 'outgoing',
  amount: byn(Math.abs(signed)),
  counterpartyId: cp === null ? null : `cp_${cp}`,
  purpose,
  category,
  documentId: doc === null ? null : `d_${doc}`,
}));
