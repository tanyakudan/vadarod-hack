import { describe, expect, test } from 'vitest';
import {
  addDays,
  endOfMonth,
  formatDateRu,
  isBankDate,
  isIsoDate,
  nextBankDate,
  parseDateRu,
} from './dates.ts';

describe('даты', () => {
  test('ISO и настоящий календарь', () => {
    expect(isIsoDate('2026-11-23')).toBe(true);
    expect(isIsoDate('2026-11-31')).toBe(false);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('23.11.2026')).toBe(false);
  });

  test('ДД.ММ.ГГГГ туда и обратно', () => {
    expect(formatDateRu('2026-11-23')).toBe('23.11.2026');
    expect(parseDateRu('23.11.2026')).toBe('2026-11-23');
    expect(parseDateRu('31.11.2026')).toBeNull();
    expect(parseDateRu('2026-11-23')).toBeNull();
  });

  test('22.11.2026 – воскресенье, следующий банковский день – 23.11', () => {
    expect(isBankDate('2026-11-22')).toBe(false);
    expect(isBankDate('2026-11-23')).toBe(true);
    expect(nextBankDate('2026-11-23')).toBe('2026-11-24');
    expect(nextBankDate('2026-11-27')).toBe('2026-11-30');
  });

  test('сдвиг и конец месяца', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-11-23', -30)).toBe('2026-10-24');
    expect(endOfMonth('2026-11-23')).toBe('2026-11-30');
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29');
  });
});
