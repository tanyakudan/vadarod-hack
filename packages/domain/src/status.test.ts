import { describe, expect, test } from 'vitest';
import { DOCUMENT_STATUSES, canTransition, isFinalStatus, type DocumentStatus } from './status.ts';

//все разрешенные переходы из contracts/bank-api.md, раздел 5. Остальное запрещено
const ALLOWED: [DocumentStatus | null, DocumentStatus][] = [
  [null, 'draft'],
  ['draft', 'signed'],
  ['signed', 'sent'],
  ['sent', 'accepted'],
  ['sent', 'rejected'],
  ['sent', 'revoked'],
  ['accepted', 'executed'],
];

describe('переходы статусов', () => {
  test('разрешено ровно то, что в контракте', () => {
    for (const from of [null, ...DOCUMENT_STATUSES]) {
      for (const to of DOCUMENT_STATUSES) {
        const expected = ALLOWED.some(([f, t]) => f === from && t === to);
        expect(canTransition(from, to), `${from} → ${to}`).toBe(expected);
      }
    }
  });

  test('отзыв только из sent: после приема банком уже поздно', () => {
    expect(canTransition('accepted', 'revoked')).toBe(false);
    expect(canTransition('draft', 'revoked')).toBe(false);
    expect(canTransition('sent', 'revoked')).toBe(true);
  });

  test('конечные статусы', () => {
    expect(DOCUMENT_STATUSES.filter(isFinalStatus)).toEqual(['executed', 'rejected', 'revoked']);
  });
});
