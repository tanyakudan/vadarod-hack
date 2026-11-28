//контрактные тесты, contracts/bank-api.md, раздел 11: обе реализации BankGateway проходят один набор.
//Банков еще нет (С17), поэтому тесты идут против тестового банка с данными сида из раздела 12
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  HashMismatchError,
  NotFoundError,
  PeriodInFutureError,
  RevokeTooLateError,
  WrongCodeError,
  sumMoney,
} from '@vera/domain';
import { HttpBankGateway, MockBankGateway, type BankGateway } from '../src/index.ts';
import { FakeBank } from './fake-bank/core.ts';
import { startDemoBank } from './fake-bank/demo-server.ts';
import { startSecondBank } from './fake-bank/second-server.ts';
import { ACCOUNT, DEMO_CODE } from './fake-bank/seed.ts';
import type { FakeServer } from './fake-bank/http-server.ts';

type Setup = { fake: FakeBank; gateway: BankGateway; server: FakeServer };

//у Второго банка страница в тестах по два элемента: так адаптер обязан дочитать все страницы
const IMPLEMENTATIONS: [string, (fake: FakeBank) => Promise<Omit<Setup, 'fake'>>][] = [
  [
    'MockBankGateway, Демобанк',
    async (fake) => {
      const server = await startDemoBank(fake);
      return { server, gateway: new MockBankGateway({ baseUrl: server.url }) };
    },
  ],
  [
    'HttpBankGateway, Второй банк',
    async (fake) => {
      const server = await startSecondBank(fake, { pageSize: 2 });
      return {
        server,
        gateway: new HttpBankGateway({ baseUrl: server.url, accounts: { acc_1: ACCOUNT.iban } }),
      };
    },
  ],
];

describe.each(IMPLEMENTATIONS)('%s', (_name, start) => {
  let s: Setup;
  beforeEach(async () => {
    const fake = new FakeBank();
    s = { fake, ...(await start(fake)) };
  });
  afterEach(() => s.server.close());

  const batch = async (gateway: BankGateway) => {
    const results = [];
    for (const invoiceId of ['inv_17', 'inv_21', 'inv_23']) {
      results.push(
        await gateway.createDraft({
          accountId: 'acc_1',
          type: 'invoice',
          invoiceId,
          batchId: 'b_1',
        }),
      );
    }
    return results;
  };

  test('счет ИП Котовой с началом истории и банковским днем', async () => {
    const account = await s.gateway.getAccount('acc_1');
    expect(account).toMatchObject({
      id: 'acc_1',
      iban: ACCOUNT.iban,
      historyStart: '2026-09-01',
      owner: { unp: '999000001' },
    });
    expect(account.bankDay).toEqual({
      date: '2026-11-23',
      end: '16:00',
      isOpen: true,
      next: '2026-11-24',
    });
  });

  test('остаток из сида – 3 950,00 BYN на 23.11.2026, pending – 0', async () => {
    const balance = await s.gateway.getBalance('acc_1');
    expect(balance.balance).toEqual({ kopecks: 395000, currency: 'BYN' });
    expect(balance.pending).toEqual({ kopecks: 0, currency: 'BYN' });
    expect(balance.asOf.startsWith('2026-11-23')).toBe(true);
  });

  test('три неоплаченных счета с 23.11 по 30.11 на 2 160,00 BYN и ожидаемая оплата 2 400,00 BYN 28.11', async () => {
    const invoices = await s.gateway.listInvoices({
      direction: 'payable',
      status: ['unpaid'],
      dueFrom: '2026-11-23',
      dueTo: '2026-11-30',
    });
    expect(invoices.map((i) => i.id)).toEqual(['inv_17', 'inv_21', 'inv_23']);
    expect(sumMoney(invoices.map((i) => i.amount)).kopecks).toBe(216000);
    const expected = await s.gateway.listInvoices({
      direction: 'receivable',
      status: ['expected'],
    });
    expect(expected).toHaveLength(1);
    expect(expected[0]).toMatchObject({
      id: 'inv_101',
      amount: { kopecks: 240000 },
      dueDate: '2026-11-28',
      counterpartyId: 'cp_41',
    });
  });

  test('два обязательных платежа до 30.11 на 1 990,00 BYN: 1 190,00 и 800,00, оба до 23.11', async () => {
    const taxes = await s.gateway.getTaxCalendar({ from: '2026-11-23', to: '2026-11-30' });
    expect(taxes.map((t) => [t.id, t.amount.kopecks, t.dueDate])).toEqual([
      ['tax_11', 119000, '2026-11-23'],
      ['tax_12', 80000, '2026-11-23'],
    ]);
    expect(sumMoney(taxes.map((t) => t.amount)).kopecks).toBe(199000);
    expect(taxes[0]?.budget).toMatchObject({
      budgetPaymentCode: null,
      purposeCode: { knp: '90101' },
    });
  });

  test('календарь по сроку, при равном сроке по числу в id; налоги за сентябрь уплачены', async () => {
    const taxes = await s.gateway.getTaxCalendar({ from: '2026-10-01', to: '2026-11-30' });
    expect(taxes.map((t) => [t.id, t.status, t.documentId])).toEqual([
      ['tax_9', 'paid', 'd_206'],
      ['tax_10', 'paid', 'd_207'],
      ['tax_11', 'due', null],
      ['tax_12', 'due', null],
    ]);
  });

  test('«Иванову» – два контрагента, по УНП – один, «Андрею» – никого', async () => {
    const ivanovs = await s.gateway.findCounterparties('Иванову');
    expect(ivanovs.map((c) => c.id)).toEqual(['cp_31', 'cp_32']);
    expect(ivanovs[0]).toMatchObject({
      paymentCount: 4,
      lastPayment: { documentId: 'd_212', amount: { kopecks: 28000 } },
    });
    expect((await s.gateway.findCounterparties('999000031')).map((c) => c.id)).toEqual(['cp_31']);
    expect(await s.gateway.findCounterparties('Андрею')).toEqual([]);
  });

  test('черновики inv_17, inv_21, inv_23 одним планом: у третьего check_tax_reserve – warn, не хватит 200,00 BYN', async () => {
    const [first, second, third] = await batch(s.gateway);
    const reserve = (r: typeof first) => r?.checks.find((c) => c.rule === 'check_tax_reserve');
    expect(reserve(first)?.result).toBe('ok');
    expect(reserve(second)?.result).toBe('ok');
    expect(reserve(third)).toMatchObject({
      result: 'warn',
      reason: 'after_payment_below_tax',
      ruleRef: 'docs/sources/03-nalogi/03',
      params: {
        shortage: { kopecks: 20000, currency: 'BYN' },
        taxItemIds: ['tax_11', 'tax_12'],
        taxDueDate: '2026-11-23',
      },
    });
    expect(third?.signable).toBe(true);
    expect(third?.document).toMatchObject({
      status: 'draft',
      invoiceId: 'inv_23',
      batchId: 'b_1',
      amount: { kopecks: 32000 },
    });
    expect(third?.hash).toBe(third?.document.hash);
  });

  test('подпись с неверным хешем не проходит, с верным кодом и хешем документ уходит в sent', async () => {
    const [d17, d21] = await batch(s.gateway);
    if (!d17 || !d21) throw new Error('drafts missing');
    await expect(
      s.gateway.requestSignCode([{ id: d17.document.id, hash: 'f'.repeat(64) }], 'sign'),
    ).rejects.toBeInstanceOf(HashMismatchError);
    const sr = await s.gateway.requestSignCode(
      [d17, d21].map((d) => ({ id: d.document.id, hash: d.hash })),
      'sign',
    );
    expect(sr).toMatchObject({
      action: 'sign',
      total: { kopecks: 184000 },
      channel: 'sms',
      codeLength: 6,
      attemptsLeft: 3,
    });
    const wrong = s.gateway.signDrafts(sr.id, '000000');
    await expect(wrong).rejects.toBeInstanceOf(WrongCodeError);
    await expect(wrong).rejects.toMatchObject({ attemptsLeft: 2 });
    const signed = await s.gateway.signDrafts(sr.id, DEMO_CODE);
    expect(signed.documents.map((d) => d.status)).toEqual(['sent', 'sent']);
    const doc = await s.gateway.getDocument(d17.document.id);
    expect(doc.statusHistory?.map((h) => h.to)).toEqual(['draft', 'signed', 'sent']);
    expect((await s.gateway.getBalance('acc_1')).pending.kopecks).toBe(184000);
  });

  test('отзыв из sent проходит, из accepted – revoke_too_late', async () => {
    const [d17, d21] = await batch(s.gateway);
    if (!d17 || !d21) throw new Error('drafts missing');
    const sr = await s.gateway.requestSignCode(
      [d17, d21].map((d) => ({ id: d.document.id, hash: d.hash })),
      'sign',
    );
    await s.gateway.signDrafts(sr.id, DEMO_CODE);

    const revoke = await s.gateway.requestSignCode(
      [{ id: d17.document.id, hash: d17.hash }],
      'revoke',
    );
    const revoked = await s.gateway.revokeDocument(d17.document.id, revoke.id, DEMO_CODE);
    expect(revoked.documents).toEqual([{ id: d17.document.id, status: 'revoked', hash: d17.hash }]);

    s.fake.accept(d21.document.id);
    await expect(
      s.gateway.requestSignCode([{ id: d21.document.id, hash: d21.hash }], 'revoke'),
    ).rejects.toBeInstanceOf(RevokeTooLateError);
  });

  test('банк принял документ, пока человек вводил код отзыва, – revoke_too_late', async () => {
    const [d17] = await batch(s.gateway);
    if (!d17) throw new Error('draft missing');
    const sr = await s.gateway.requestSignCode([{ id: d17.document.id, hash: d17.hash }], 'sign');
    await s.gateway.signDrafts(sr.id, DEMO_CODE);
    const revoke = await s.gateway.requestSignCode(
      [{ id: d17.document.id, hash: d17.hash }],
      'revoke',
    );
    s.fake.accept(d17.document.id);
    await expect(
      s.gateway.revokeDocument(d17.document.id, revoke.id, DEMO_CODE),
    ).rejects.toBeInstanceOf(RevokeTooLateError);
  });

  test('выписка за 2019 год пустая, история начинается с 01.09.2026', async () => {
    const statement = await s.gateway.getStatement({
      accountId: 'acc_1',
      from: '2019-01-01',
      to: '2019-12-31',
    });
    expect(statement).toMatchObject({
      historyStart: '2026-09-01',
      operations: [],
      openingBalance: null,
      closingBalance: null,
    });
  });

  test('выписка за октябрь: на начало 3 305,80, пришло 4 150,00, ушло 4 957,90, на конец 2 497,90', async () => {
    const october = await s.gateway.getStatement({
      accountId: 'acc_1',
      from: '2026-10-01',
      to: '2026-10-31',
    });
    const totals = [
      october.openingBalance,
      october.income,
      october.expense,
      october.closingBalance,
    ];
    expect(totals.map((m) => m?.kopecks)).toEqual([330580, 415000, 495790, 249790]);
    expect(october.operations).toHaveLength(11);
    expect(october.operations[0]).toMatchObject({
      id: 'op_11',
      counterpartyId: 'cp_32',
      documentId: 'd_202',
    });
    //обслуживание счета идет без контрагента (bank-api.md, раздел 12.3)
    expect(october.operations.find((o) => o.id === 'op_13')?.counterpartyId).toBeNull();
  });

  test('ноябрь до 23.11 сходится с остатком 3 950,00, будущий период – period_in_future', async () => {
    const november = await s.gateway.getStatement({
      accountId: 'acc_1',
      from: '2026-11-01',
      to: '2026-11-23',
    });
    const totals = [
      november.openingBalance,
      november.income,
      november.expense,
      november.closingBalance,
    ];
    expect(totals.map((m) => m?.kopecks)).toEqual([249790, 435000, 289790, 395000]);
    await expect(
      s.gateway.getStatement({ accountId: 'acc_1', from: '2026-12-01', to: '2026-12-31' }),
    ).rejects.toBeInstanceOf(PeriodInFutureError);
  });

  test('платеж контрагенту, удаление черновика и поиск документов', async () => {
    const draft = await s.gateway.createDraft({
      accountId: 'acc_1',
      type: 'counterparty',
      counterpartyId: 'cp_31',
      amount: { kopecks: 30000, currency: 'BYN' },
      purpose: ['Оплата за доставку'],
    });
    expect(draft.document).toMatchObject({
      beneficiary: { status: 'ip', fullName: 'Иванов Алексей Сергеевич' },
      purposeCode: { knp: '20103' },
    });
    expect(
      (await s.gateway.listDocuments({ status: ['draft'], counterpartyId: 'cp_31' })).map(
        (d) => d.id,
      ),
    ).toEqual([draft.document.id]);
    await s.gateway.deleteDraft(draft.document.id);
    await expect(s.gateway.getDocument(draft.document.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  test('регулярный платеж: расписание создается, видно в списке и останавливается', async () => {
    const schedule = await s.gateway.createSchedule({
      accountId: 'acc_1',
      counterpartyId: 'cp_51',
      amount: { kopecks: 65000, currency: 'BYN' },
      purpose: ['Аренда офиса'],
      purposeCode: { paymentKind: 'OTHR', sign: '1', knp: '21801' },
      dayOfMonth: 20,
      firstDate: '2026-12-20',
    });
    expect(schedule).toMatchObject({
      id: 'sch_3',
      status: 'active',
      nextDate: '2026-12-20',
      amount: { kopecks: 65000 },
    });
    expect(await s.gateway.listSchedules('acc_1')).toEqual([schedule]);
    expect((await s.gateway.stopSchedule(schedule.id)).status).toBe('stopped');
  });
});

describe('оба банка дают Вере одинаковые ответы', () => {
  test('счет, остаток, счета, налоги, контрагенты, черновик и документ совпадают поле в поле', async () => {
    const demoFake = new FakeBank();
    const secondFake = new FakeBank();
    const demoServer = await startDemoBank(demoFake);
    const secondServer = await startSecondBank(secondFake, { pageSize: 2 });
    try {
      const demo = new MockBankGateway({ baseUrl: demoServer.url });
      const second = new HttpBankGateway({
        baseUrl: secondServer.url,
        accounts: { acc_1: ACCOUNT.iban },
      });
      const ask = (g: BankGateway) =>
        Promise.all([
          g.getAccount('acc_1'),
          g.getBalance('acc_1'),
          g.listInvoices({ direction: 'payable' }),
          g.listInvoices({ direction: 'receivable' }),
          g.getTaxCalendar({ from: '2026-11-01', to: '2026-11-30' }),
          g.findCounterparties('Иванову'),
          g.getStatement({ accountId: 'acc_1', from: '2026-09-01', to: '2026-11-23' }),
        ]);
      expect(await ask(second)).toEqual(await ask(demo));
      const draft = {
        accountId: 'acc_1',
        type: 'invoice',
        invoiceId: 'inv_21',
        batchId: 'b_1',
      } as const;
      const [a, b] = [await demo.createDraft(draft), await second.createDraft(draft)];
      expect(b).toEqual(a);
      expect(await second.getDocument(b.document.id)).toEqual(
        await demo.getDocument(a.document.id),
      );
    } finally {
      await Promise.all([demoServer.close(), secondServer.close()]);
    }
  });
});
