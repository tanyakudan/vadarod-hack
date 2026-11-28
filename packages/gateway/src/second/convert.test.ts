import { describe, expect, test } from 'vitest';
import { InternalError, UnsupportedCurrencyError, isBankError } from '@vera/domain';
import {
  bankDayAt,
  fromDecline,
  fromSecondSum,
  fromSecondTime,
  fromSecondValidation,
  numericId,
  secondError,
  toSecondSum,
  toSecondTime,
} from './convert.ts';

describe('суммы Второго банка', () => {
  test('строка с точкой в копейки без float', () => {
    expect(fromSecondSum('3950.00')).toEqual({ kopecks: 395000, currency: 'BYN' });
    expect(fromSecondSum('0.10')).toEqual({ kopecks: 10, currency: 'BYN' });
    expect(fromSecondSum('1240.07')).toEqual({ kopecks: 124007, currency: 'BYN' });
    expect(toSecondSum({ kopecks: 184000, currency: 'BYN' })).toBe('1840.00');
    expect(toSecondSum({ kopecks: 7, currency: 'BYN' })).toBe('0.07');
  });

  test('не тот формат – сбой банка, не 933 – unsupported_currency (В-12)', () => {
    for (const bad of ['3950', '3950.0', '3 950.00', '3950,00', '-1.00', '1e3']) {
      expect(() => fromSecondSum(bad)).toThrow(InternalError);
    }
    expect(() => fromSecondSum('10.00', '840')).toThrow(UnsupportedCurrencyError);
  });
});

describe('даты, время и идентификаторы', () => {
  test('время по Минску', () => {
    expect(fromSecondTime('23.11.2026 14:05:03')).toBe('2026-11-23T14:05:03+03:00');
    expect(toSecondTime('2026-11-23T14:05:03+03:00')).toBe('23.11.2026 14:05:03');
    expect(() => fromSecondTime('31.11.2026 14:05:03')).toThrow(InternalError);
  });

  test('банковский день по часам банка, выходные – суббота и воскресенье', () => {
    expect(bankDayAt('2026-11-23T14:05:03+03:00', '16:00')).toEqual({
      date: '2026-11-23',
      end: '16:00',
      isOpen: true,
      next: '2026-11-24',
    });
    expect(bankDayAt('2026-11-23T16:00:00+03:00', '16:00').isOpen).toBe(false);
    expect(bankDayAt('2026-11-28T11:00:00+03:00', '16:00')).toMatchObject({
      isOpen: false,
      next: '2026-11-30',
    });
  });

  test('числа и префиксы', () => {
    expect(numericId('cp_', 'cp_31')).toBe(31);
    expect(() => numericId('inv_', 'inv_a1')).toThrow();
  });
});

describe('проверки, отказы и ошибки', () => {
  test('проверка резерва с нехваткой приводится к RuleCheck Демобанка', () => {
    const check = fromSecondValidation({
      rule: 'TAX_RESERVE',
      level: 'WARN',
      code: 'AFTER_PAYMENT_BELOW_TAX',
      vars: { shortage: '200.00', tax_items: '11,12', tax_due: '23.11.2026' },
    });
    expect(check).toEqual({
      rule: 'check_tax_reserve',
      result: 'warn',
      reason: 'after_payment_below_tax',
      ruleRef: 'docs/sources/03-nalogi/03',
      params: {
        shortage: { kopecks: 20000, currency: 'BYN' },
        taxItemIds: ['tax_11', 'tax_12'],
        taxDueDate: '2026-11-23',
      },
    });
  });

  test('vars из примера контракта: lines и line_len – целые числа', () => {
    expect(
      fromSecondValidation({
        rule: 'DETAILS_LEN',
        level: 'INFO',
        code: null,
        vars: { lines: '3', line_len: '35' },
      }).params,
    ).toEqual({ maxLines: 3, maxLineLength: 35 });
  });

  test('отказ банка: номер причины и поле поручения', () => {
    expect(fromDecline({ no: 11, field: 'f59.acc' })).toEqual({
      code: 'account_closed',
      ruleRef: 'docs/sources/01-platezhi/07, раздел 3',
      field: 'beneficiary.iban',
    });
    expect(fromDecline({ no: 99, field: null })).toEqual({
      code: 'unknown',
      ruleRef: null,
      field: null,
    });
  });

  test('ошибка приходит с HTTP 200 в поле err', () => {
    const wrong = secondError({
      status: 200,
      body: { err: { no: 4101, text: 'otp mismatch', tries: 2 } },
    });
    expect(isBankError(wrong, 'wrong_code') && wrong.details.attemptsLeft).toBe(2);
    expect(
      isBankError(secondError({ status: 200, body: { err: { no: 3104 } } }), 'revoke_too_late'),
    ).toBe(true);
    expect(isBankError(secondError({ status: 200, body: { err: { no: 7777 } } }), 'internal')).toBe(
      true,
    );
    expect(isBankError(secondError({ status: 502, body: null }), 'bank_unavailable')).toBe(true);
    expect(
      isBankError(secondError({ status: 200, body: { err: { no: 5001 } } }), 'bank_unavailable'),
    ).toBe(true);
    expect(secondError({ status: 200, body: { iban: 'x' } })).toBeNull();
  });
});
