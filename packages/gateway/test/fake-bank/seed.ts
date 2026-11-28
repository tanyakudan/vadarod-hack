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

function legal(id: number, name: string, iban: string, knp: string | null): Counterparty {
  return {
    id: `cp_${id}`,
    status: 'legal',
    name,
    fullName: null,
    unp: `9990000${id}`,
    iban,
    bank: DEMO_BANK,
    defaultPurposeCode: knp === null ? null : code(knp),
    paymentCount: 0,
    lastPayment: null,
  };
}

export const COUNTERPARTIES: Counterparty[] = [
  legal(17, 'ООО «Ромашка»', 'BY44DEMO30130000000000000017', '11401'),
  legal(21, 'ООО «Вектор»', 'BY33DEMO30130000000000000021', '12301'),
  legal(23, 'ООО «Север»', 'BY76DEMO30130000000000000023', '12601'),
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
    lastPayment: { date: '2026-11-12', amount: byn(28000), documentId: 'd_188' },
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
    lastPayment: { date: '2026-10-03', amount: byn(18000), documentId: 'd_171' },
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
    paymentCount: 0,
    lastPayment: null,
  },
];

function payable(n: number, kopecks: number, dueDate: string, knp: string): Invoice {
  return {
    id: `inv_${n}`,
    number: String(n),
    direction: 'payable',
    counterpartyId: `cp_${n}`,
    amount: byn(kopecks),
    dueDate,
    status: 'unpaid',
    purpose: `Оплата по счету № ${n}`,
    purposeCode: code(knp),
    documentIds: [],
  };
}

export const INVOICES: Invoice[] = [
  payable(17, 124000, '2026-11-26', '11401'),
  payable(21, 60000, '2026-11-27', '12301'),
  payable(23, 32000, '2026-11-30', '12601'),
  //номера нашего счета для ООО «Альфа-Сервис» в сиде нет (bank-api.md, раздел 4.5)
  {
    id: 'inv_a1',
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

function tax(id: number, name: string, kopecks: number): TaxItem {
  return {
    id: `tax_${id}`,
    name,
    amount: byn(kopecks),
    dueDate: TODAY,
    status: 'due',
    paidDate: null,
    documentId: null,
    budget: {
      beneficiary: budgetRecipient,
      budgetPaymentCode: null,
      operationTypeCode: null,
      purposeCode: { paymentKind: null, sign: '1', knp: '90101' },
      purpose: `${name} 2026, срок уплаты 23.11.2026`,
    },
  };
}

export const TAXES: TaxItem[] = [
  tax(11, 'Налог при упрощенной системе за октябрь', 119000),
  tax(12, 'Налог на добавленную стоимость за октябрь', 80000),
];

export const OPERATIONS: Operation[] = [
  {
    id: 'op_150',
    date: '2026-09-05',
    direction: 'incoming',
    amount: byn(50000),
    counterpartyId: 'cp_43',
    purpose: 'Оплата по договору',
    category: 'income',
    documentId: null,
  },
  {
    id: 'op_203',
    date: '2026-10-03',
    direction: 'outgoing',
    amount: byn(18000),
    counterpartyId: 'cp_32',
    purpose: 'Оплата за доставку',
    category: 'delivery',
    documentId: 'd_171',
  },
  {
    id: 'op_240',
    date: '2026-11-12',
    direction: 'outgoing',
    amount: byn(28000),
    counterpartyId: 'cp_31',
    purpose: 'Оплата за доставку',
    category: 'delivery',
    documentId: 'd_188',
  },
];
