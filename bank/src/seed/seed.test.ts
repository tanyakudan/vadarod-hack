//тесты сида банка и состояний /demo/state, contracts/bank-api.md, разделы 12.1-12.6
import { describe, expect, test } from 'vitest';
import { sumMoney } from '@vera/domain';
import { BankStore } from '../store.ts';

function categoryExpenses(store: BankStore, from: string, to: string): Record<string, number> {
  const st = store.getStatement({ accountId: 'acc_1', from, to, direction: 'outgoing' });
  const totals: Record<string, number> = {
    goods: 0,
    rent: 0,
    delivery: 0,
    comms: 0,
    bank: 0,
    taxes: 0,
  };
  for (const op of st.operations) {
    totals[op.category] = (totals[op.category] ?? 0) + op.amount.kopecks;
  }
  return totals;
}

describe('сид банка, contracts/bank-api.md, раздел 12', () => {
  test('остаток на 23.11.2026, 14:05 равен 3 950,00 BYN, обороты по месяцам (раздел 12.4) сходятся до копейки', () => {
    const store = new BankStore();
    try {
      const bal = store.getBalance('acc_1');
      expect(bal.balance.kopecks).toBe(395000);
      expect(bal.pending.kopecks).toBe(0);
      expect(bal.asOf).toBe('2026-11-23T14:05:03+03:00');

      const sep = store.getStatement({
        accountId: 'acc_1',
        from: '2026-09-01',
        to: '2026-09-30',
      });
      expect([
        sep.openingBalance?.kopecks,
        sep.income.kopecks,
        sep.expense.kopecks,
        sep.closingBalance?.kopecks,
      ]).toEqual([0, 615000, 284420, 330580]);

      const oct = store.getStatement({
        accountId: 'acc_1',
        from: '2026-10-01',
        to: '2026-10-31',
      });
      expect([
        oct.openingBalance?.kopecks,
        oct.income.kopecks,
        oct.expense.kopecks,
        oct.closingBalance?.kopecks,
      ]).toEqual([330580, 415000, 495790, 249790]);

      const nov = store.getStatement({
        accountId: 'acc_1',
        from: '2026-11-01',
        to: '2026-11-23',
      });
      expect([
        nov.openingBalance?.kopecks,
        nov.income.kopecks,
        nov.expense.kopecks,
        nov.closingBalance?.kopecks,
      ]).toEqual([249790, 435000, 289790, 395000]);
    } finally {
      store.close();
    }
  });

  test('расходы по категориям из раздела 12.5 сходятся до копейки во всех четырех периодах', () => {
    const store = new BankStore();
    try {
      const sep = categoryExpenses(store, '2026-09-01', '2026-09-30');
      expect(sep).toEqual({
        goods: 161700,
        rent: 65000,
        delivery: 50000,
        comms: 4220,
        bank: 3500,
        taxes: 0,
      });

      const octPart = categoryExpenses(store, '2026-10-01', '2026-10-23');
      expect(octPart).toEqual({
        goods: 215000,
        rent: 65000,
        delivery: 18000,
        comms: 4290,
        bank: 3500,
        taxes: 160000,
      });

      const octFull = categoryExpenses(store, '2026-10-01', '2026-10-31');
      expect(octFull).toEqual({
        goods: 215000,
        rent: 65000,
        delivery: 48000,
        comms: 4290,
        bank: 3500,
        taxes: 160000,
      });

      const novPart = categoryExpenses(store, '2026-11-01', '2026-11-23');
      expect(novPart).toEqual({
        goods: 189000,
        rent: 65000,
        delivery: 28000,
        comms: 4290,
        bank: 3500,
        taxes: 0,
      });
    } finally {
      store.close();
    }
  });

  test('paymentCount и lastPayment считаются из исполненных документов, отозванный d_209 не учитывается', () => {
    const store = new BankStore();
    try {
      const cps = Object.fromEntries(store.allCounterparties().map((c) => [c.id, c]));
      expect(cps.cp_31?.paymentCount).toBe(4);
      expect(cps.cp_31?.lastPayment).toEqual({
        date: '2026-11-12',
        amount: { kopecks: 28000, currency: 'BYN' },
        documentId: 'd_212',
      });
      expect(cps.cp_32?.paymentCount).toBe(1);
      expect(cps.cp_32?.lastPayment?.documentId).toBe('d_202');
      expect(cps.cp_17?.paymentCount).toBe(3);
      expect(cps.cp_17?.lastPayment?.documentId).toBe('d_211');
      expect(cps.cp_21?.paymentCount).toBe(1);
      expect(cps.cp_21?.lastPayment?.documentId).toBe('d_204');
      expect(cps.cp_23?.paymentCount).toBe(2);
      expect(cps.cp_23?.lastPayment?.documentId).toBe('d_210');
      expect(cps.cp_51?.paymentCount).toBe(3);
      expect(cps.cp_51?.lastPayment?.documentId).toBe('d_213');
      expect(cps.cp_41?.paymentCount).toBe(0);
      expect(cps.cp_41?.lastPayment).toBeNull();
      expect(cps.cp_43?.paymentCount).toBe(0);
      expect(cps.cp_43?.lastPayment).toBeNull();

      //новые документы нумеруются с 000214
      const draft = store.createDraft({
        accountId: 'acc_1',
        type: 'invoice',
        invoiceId: 'inv_17',
      });
      expect(draft.document.id).toBe('d_214');
      expect(draft.document.number).toBe('000214');
    } finally {
      store.close();
    }
  });

  test('состояния /demo/state: seed, batch_signed, rejected (раздел 12.6)', () => {
    const store = new BankStore();
    try {
      store.setState('batch_signed');
      const b1 = store.getBalance('acc_1');
      expect(b1.balance.kopecks).toBe(395000);
      expect(b1.pending.kopecks).toBe(184000);
      const d17 = store.getDocument('d_17');
      const d21 = store.getDocument('d_21');
      expect([d17.number, d17.status, d21.number, d21.status]).toEqual([
        '000214',
        'sent',
        '000215',
        'sent',
      ]);

      store.setState('rejected');
      const b2 = store.getBalance('acc_1');
      expect(b2.balance.kopecks).toBe(252000);
      expect(b2.pending.kopecks).toBe(0);
      const d23 = store.getDocument('d_23');
      expect(d23).toMatchObject({
        id: 'd_23',
        number: '000218',
        status: 'rejected',
        rejectedAt: '2026-11-28T11:05:00+03:00',
        rejectReason: {
          code: 'account_closed',
          ruleRef: 'docs/sources/01-platezhi/07, раздел 3',
          field: 'beneficiary.iban',
        },
      });
      const taxes = store.getTaxCalendar({ from: '2026-10-01', to: '2026-11-30' });
      expect(taxes.every((t) => t.status === 'paid')).toBe(true);
      expect(sumMoney(taxes.map((t) => t.amount)).kopecks).toBe(359000);

      store.setState('seed');
      expect(store.getBalance('acc_1').balance.kopecks).toBe(395000);
      expect(store.getBalance('acc_1').pending.kopecks).toBe(0);
    } finally {
      store.close();
    }
  });
});
