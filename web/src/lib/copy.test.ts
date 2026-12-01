import { describe, expect, test } from 'vitest';
import { answer, displayValues } from './copy.ts';
import type { BankData } from '../state/bank.tsx';

const data = {
  counterparties: [{ id: 'cp_51', name: 'ИП Лис Д. А.' }],
  invoices: [{ id: 'inv_17', number: '17' }],
  taxes: [],
  documents: [],
} as unknown as BankData;

describe('уточнение без идентификаторов в тексте', () => {
  test('cp_51 становится именем, а точка после имени не удваивается', () => {
    const segs = answer(
      'commands.repeat_payment.duplicate',
      displayValues(
        {
          prevDate: '2026-11-20',
          amount: { kopecks: 65000, currency: 'BYN' },
          counterparty: 'cp_51',
        },
        data,
      ),
    );
    const text = segs?.map((s) => s.text).join('') ?? '';
    expect(text).toContain('этому получателю: ИП Лис Д. А. Это новый счет');
    expect(text).not.toMatch(/cp_\d/);
  });
});
