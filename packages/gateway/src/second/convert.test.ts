import { describe, expect, test } from 'vitest';
import { InternalError, UnsupportedCurrencyError, isBankError } from '@vera/domain';
import {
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

  test('числа и префиксы', () => {
    expect(numericId('cp_', 'cp_31')).toBe(31);
    expect(() => numericId('inv_', 'inv_a1')).toThrow();
  });
});

describe('проверки, отказы и ошибки', () => {
  test('vars – закрытый список: незнакомое имя или формат – сбой банка, а не догадка', () => {
    const base = { rule: 'TAX_RESERVE', level: 'WARN' as const, code: 'AFTER_PAYMENT_BELOW_TAX' };
    expect(() => fromSecondValidation({ ...base, vars: { deficit: '200.00' } })).toThrow(
      InternalError,
    );
    expect(() => fromSecondValidation({ ...base, vars: { tax_items: '11;12' } })).toThrow(
      InternalError,
    );
    expect(() => fromSecondValidation({ ...base, rule: 'LIMIT', vars: {} })).toThrow(InternalError);
    const bankDay = fromSecondValidation({
      rule: 'BANK_DAY',
      level: 'WARN',
      code: 'AFTER_DUE_DATE',
      vars: { next_bank_day: '24.11.2026', tax_due: '23.11.2026' },
    });
    expect(bankDay).toMatchObject({
      rule: 'check_bank_day',
      ruleRef: 'docs/sources/02-sdbo/13, п. 4.11',
      params: { nextBankDay: '2026-11-24', taxDueDate: '2026-11-23' },
    });
  });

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

  test('отказ банка: номер причины и EAV-поле поручения', () => {
    expect(fromDecline({ no: 11, field: 'COMMON_COLUMNS_CONTRAGENT_ACCOUNT' })).toEqual({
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

  test('ошибки API v1 по спецификации архива (4xx/5xx)', () => {
    const wrong = secondError({
      status: 422,
      body: { error: { code: 'WRONG_CODE', message: 'wrong_code', details: { attemptsLeft: 2 } } },
    });
    expect(isBankError(wrong, 'wrong_code') && wrong.details.attemptsLeft).toBe(2);
    expect(
      isBankError(
        secondError({ status: 409, body: { error: { code: 'REVOKE_TOO_LATE' } } }),
        'revoke_too_late',
      ),
    ).toBe(true);
    expect(
      isBankError(
        secondError({ status: 404, body: { error: { code: 'ACCOUNT_NOT_FOUND' } } }),
        'not_found',
      ),
    ).toBe(true);
    expect(
      isBankError(secondError({ status: 500, body: { error: { code: 'OTHER' } } }), 'internal'),
    ).toBe(true);
    expect(isBankError(secondError({ status: 502, body: null }), 'bank_unavailable')).toBe(true);
    expect(isBankError(secondError({ status: 504, body: null }), 'bank_unavailable')).toBe(true);
    expect(
      isBankError(
        secondError({ status: 400, body: { error: { code: 'SANDBOX_REQUIRED' } } }),
        'sandbox_required',
      ),
    ).toBe(true);
    expect(secondError({ status: 200, body: { accountNumber: 'x' } })).toBeNull();
  });
});
