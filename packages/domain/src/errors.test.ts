import { describe, expect, test } from 'vitest';
import {
  API_ERROR_CODES,
  BANK_ERROR_CODES,
  BankError,
  NotFoundError,
  WrongCodeError,
  bankErrorFromCode,
  isBankError,
} from './errors.ts';

//все коды из contracts/bank-api.md, раздел 9
const CONTRACT_CODES = [
  'validation_failed',
  'sandbox_required',
  'period_in_future',
  'not_found',
  'not_draft',
  'hash_mismatch',
  'not_sent',
  'revoke_too_late',
  'already_executed',
  'already_revoked',
  'idempotency_conflict',
  'rule_blocked',
  'wrong_code',
  'code_expired',
  'attempts_exceeded',
  'bank_unavailable',
  'internal',
];

describe('ошибки банка', () => {
  test('на каждый код из контракта свой класс со своим кодом', () => {
    expect([...API_ERROR_CODES].sort()).toEqual([...CONTRACT_CODES].sort());
    const classes = new Set<unknown>();
    for (const code of BANK_ERROR_CODES) {
      const error = bankErrorFromCode(code);
      expect(error).toBeInstanceOf(BankError);
      expect(error.code).toBe(code);
      classes.add(error.constructor);
    }
    expect(classes.size).toBe(BANK_ERROR_CODES.length);
  });

  test('HTTP-статусы из контракта, у ошибки шлюза статуса нет', () => {
    expect(bankErrorFromCode('rule_blocked').httpStatus).toBe(422);
    expect(bankErrorFromCode('sandbox_required').httpStatus).toBe(400);
    expect(bankErrorFromCode('attempts_exceeded').httpStatus).toBe(429);
    expect(bankErrorFromCode('unsupported_currency').httpStatus).toBeNull();
  });

  test('details и попытки кода', () => {
    const error = bankErrorFromCode('wrong_code', { details: { attemptsLeft: 2 } });
    expect(error).toBeInstanceOf(WrongCodeError);
    expect((error as WrongCodeError).attemptsLeft).toBe(2);
    expect(isBankError(new NotFoundError(), 'not_found')).toBe(true);
    expect(isBankError(new NotFoundError(), 'not_draft')).toBe(false);
  });

  test('повторяем только недоступный банк и сбой в банке', () => {
    const retryable = BANK_ERROR_CODES.filter((c) => bankErrorFromCode(c).retryable);
    expect(retryable.sort()).toEqual(['bank_unavailable', 'internal']);
  });
});
