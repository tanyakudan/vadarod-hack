import { describe, expect, test } from 'vitest';
import type { AnswerCard } from '../lib/vera.ts';
import type { BankData } from '../state/bank.tsx';
import { documentOf, requestFor } from './requests.ts';

const data = {
  counterparties: [{ id: 'cp_43', name: 'ООО «Бета»' }],
  invoices: [{ id: 'inv_17', number: '17' }],
  taxes: [],
  documents: [{ id: 'd_215', number: '000215' }],
} as unknown as BankData;

const card = (values: Record<string, unknown>): AnswerCard =>
  ({ template: 't', kind: 'answer', values, segments: [], text: '', actions: [] }) as AnswerCard;

describe('кнопки ответа Веры', () => {
  test('документ ищется по номеру поручения из карточки', () => {
    expect(documentOf(card({ docNo: '000215' }), data)?.id).toBe('d_215');
    expect(documentOf(card({}), data)).toBeUndefined();
  });

  test('просьба за человека собирается из имен и номеров банка, без идентификаторов', () => {
    expect(requestFor('preparePayment', card({ counterparty: 'cp_43' }), data)).toBe(
      'Переведи ООО «Бета»',
    );
    expect(requestFor('preparePayment', card({ invoice: 'inv_17' }), data)).toBe(
      'Оплати счет № 17',
    );
    expect(requestFor('preparePayments', card({ periodEnd: '2026-11-27' }), data)).toBe(
      'Оплати счета до 27.11.2026',
    );
    expect(requestFor('preparePayments', card({}), data)).toBe('Оплати все неоплаченные счета');
    expect(requestFor('showFromHistoryStart', card({ historyStart: '2026-09-01' }), data)).toBe(
      'Покажи выписку с 01.09.2026',
    );
  });
});
