import { describe, expect, test } from 'vitest';
import {
  AccountSchema,
  CounterpartySchema,
  InvoiceSchema,
  PaymentDocumentSchema,
  PaymentDraftSchema,
  RuleCheckSchema,
  TaxItemSchema,
  type PaymentDocument,
} from './schemas.ts';
import { draftHash, shortHash } from './draft-hash.ts';

//примеры взяты из contracts/bank-api.md, раздел 2 и 3, схема должна принять ровно их
const demoBank = { bic: 'DEMOBY2X', name: 'Демобанк', demo: true };

const account = {
  id: 'acc_1',
  iban: 'BY88DEMO30130000000000000001',
  currency: 'BYN',
  owner: {
    status: 'ip',
    name: 'ИП Котова А. В.',
    fullName: 'Котова Анна Викторовна',
    unp: '999000001',
  },
  bank: demoBank,
  historyStart: '2026-09-01',
  bankDay: { date: '2026-11-23', end: '16:00', isOpen: true, next: '2026-11-24' },
};

const document: PaymentDocument = {
  id: 'd_21',
  number: '000215',
  date: '2026-11-23',
  title: 'Платежное поручение',
  type: 'invoice',
  status: 'draft',
  invoiceId: 'inv_21',
  taxItemId: null,
  repeatOf: null,
  scheduleId: null,
  batchId: 'b_1',
  urgency: 'non_urgent',
  amount: { kopecks: 60000, currency: 'BYN' },
  amountInWords: 'Шестьсот рублей 00 копеек',
  payer: {
    status: 'ip',
    name: 'ИП Котова А. В.',
    fullName: 'Котова Анна Викторовна',
    unp: '999000001',
    iban: 'BY88DEMO30130000000000000001',
    bank: demoBank,
  },
  beneficiary: {
    status: 'legal',
    name: 'ООО «Вектор»',
    fullName: null,
    unp: '999000021',
    iban: 'BY33DEMO30130000000000000021',
    bank: demoBank,
  },
  purpose: ['Оплата по счету № 21'],
  purposeCode: { paymentKind: 'OTHR', sign: '1', knp: '12301' },
  priority: null,
  charges: null,
  valueDate: null,
  budget: null,
  bankReference: null,
  createdAt: '2026-11-23T14:05:40+03:00',
  signedAt: null,
  sentAt: null,
  acceptedAt: null,
  executedAt: null,
  rejectedAt: null,
  revokedAt: null,
  rejectReason: null,
  hash: '5d41c2f0a8e94b17c3d6e2a90f7b18c4e6a3d9b2f1c07e5a48b3d6c9e2f1a07b',
};

describe('схемы принимают примеры из контракта', () => {
  test('Account с банковским днем', () => {
    expect(AccountSchema.parse(account)).toEqual(account);
  });

  test('Counterparty', () => {
    const ivanov = {
      id: 'cp_31',
      status: 'ip',
      name: 'ИП Иванов А. С.',
      fullName: 'Иванов Алексей Сергеевич',
      unp: '999000031',
      iban: 'BY54DEMO30130000000000000031',
      bank: demoBank,
      defaultPurposeCode: { paymentKind: 'OTHR', sign: '1', knp: '20103' },
      paymentCount: 4,
      lastPayment: {
        date: '2026-11-12',
        amount: { kopecks: 28000, currency: 'BYN' },
        documentId: 'd_188',
      },
    };
    expect(CounterpartySchema.parse(ivanov)).toEqual(ivanov);
  });

  test('Invoice: статус зависит от направления', () => {
    const base = {
      id: 'inv_101',
      number: null,
      counterpartyId: 'cp_41',
      amount: { kopecks: 240000, currency: 'BYN' },
      dueDate: '2026-11-28',
      purpose: null,
      purposeCode: null,
      documentIds: [],
    };
    expect(
      InvoiceSchema.safeParse({ ...base, direction: 'receivable', status: 'expected' }).success,
    ).toBe(true);
    expect(
      InvoiceSchema.safeParse({ ...base, direction: 'payable', status: 'expected' }).success,
    ).toBe(false);
  });

  test('TaxItem с пустыми кодами бюджета (В-14, В-15)', () => {
    const tax = {
      id: 'tax_11',
      name: 'Налог при упрощенной системе за октябрь',
      amount: { kopecks: 119000, currency: 'BYN' },
      dueDate: '2026-11-23',
      status: 'due',
      paidDate: null,
      documentId: null,
      budget: {
        beneficiary: {
          status: 'legal',
          name: 'Главное управление по г. Минску (демо)',
          unp: '999000090',
          iban: 'BY13DEMO30130000000000000090',
          bank: demoBank,
        },
        budgetPaymentCode: null,
        operationTypeCode: null,
        purposeCode: { paymentKind: null, sign: '1', knp: '90101' },
        purpose: 'Налог при упрощенной системе за октябрь 2026, срок уплаты 23.11.2026',
      },
    };
    expect(TaxItemSchema.parse(tax)).toEqual(tax);
  });

  test('RuleCheck с суммой в params', () => {
    const check = {
      rule: 'check_tax_reserve',
      result: 'warn',
      reason: 'after_payment_below_tax',
      ruleRef: 'docs/sources/03-nalogi/03',
      params: {
        shortage: { kopecks: 20000, currency: 'BYN' },
        taxItemIds: ['tax_11', 'tax_12'],
        taxDueDate: '2026-11-23',
      },
    };
    expect(RuleCheckSchema.parse(check)).toEqual(check);
  });

  test('PaymentDocument', () => {
    expect(PaymentDocumentSchema.parse(document)).toEqual(document);
  });
});

describe('схемы не пропускают опасное', () => {
  test('сумма с дробными копейками или минусом', () => {
    const bad = { ...document, amount: { kopecks: 600.5, currency: 'BYN' } };
    expect(PaymentDocumentSchema.safeParse(bad).success).toBe(false);
    const negative = { ...document, amount: { kopecks: -1, currency: 'BYN' } };
    expect(PaymentDocumentSchema.safeParse(negative).success).toBe(false);
  });

  test('счет с неверными контрольными цифрами', () => {
    const bad = { ...account, iban: 'BY88DEMO30130000000000000002' };
    expect(AccountSchema.safeParse(bad).success).toBe(false);
  });

  test('платеж контрагенту без суммы и назначения', () => {
    const draft = { accountId: 'acc_1', type: 'counterparty', counterpartyId: 'cp_31' };
    expect(PaymentDraftSchema.safeParse(draft).success).toBe(false);
    const invoice = { accountId: 'acc_1', type: 'invoice', invoiceId: 'inv_17', batchId: 'b_1' };
    expect(PaymentDraftSchema.safeParse(invoice).success).toBe(true);
  });
});

describe('хеш черновика', () => {
  test('не зависит от статуса и отметок банка', async () => {
    const signed = { ...document, status: 'sent' as const, sentAt: '2026-11-23T14:06:12+03:00' };
    expect(await draftHash(signed)).toBe(await draftHash(document));
  });

  test('меняется от суммы, получателя и назначения', async () => {
    const base = await draftHash(document);
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    const amount = { ...document, amount: { kopecks: 60001, currency: 'BYN' as const } };
    const beneficiary = {
      ...document,
      beneficiary: { ...document.beneficiary, iban: 'BY44DEMO30130000000000000017' },
    };
    const purpose = { ...document, purpose: ['Оплата по счету № 23'] };
    for (const changed of [amount, beneficiary, purpose]) {
      expect(await draftHash(changed)).not.toBe(base);
    }
  });

  test('на экране первые 8 знаков', () => {
    expect(shortHash(document.hash)).toBe('5d41c2f0');
  });
});
