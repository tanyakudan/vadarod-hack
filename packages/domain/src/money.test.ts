import { describe, expect, test } from 'vitest';
import {
  addMoney,
  compareMoney,
  formatAmount19d,
  formatMoney,
  money,
  parseMoney,
  shortfall,
  subtractMoney,
  sumMoney,
} from './money.ts';

const NBSP = ' ';

describe('Money', () => {
  test('сложение копеек без float: 0,10 + 0,20 = 0,30', () => {
    expect(addMoney(money(10), money(20))).toEqual(money(30));
  });

  test('сумма трех счетов главного сценария – 2 160,00 BYN', () => {
    expect(sumMoney([money(124000), money(60000), money(32000)])).toEqual(money(216000));
  });

  test('дробные, отрицательные и огромные копейки не проходят', () => {
    expect(() => money(10.5)).toThrow(RangeError);
    expect(() => money(-1)).toThrow(RangeError);
    expect(() => money(Number.MAX_SAFE_INTEGER + 2)).toThrow(RangeError);
    expect(() => subtractMoney(money(100), money(200))).toThrow(RangeError);
  });

  test('нехватка до резерва: 1 790,00 против 1 990,00 – это 200,00', () => {
    expect(shortfall(money(179000), money(199000))).toEqual(money(20000));
    expect(shortfall(money(211000), money(199000))).toEqual(money(0));
  });

  test('сравнение', () => {
    expect(compareMoney(money(1), money(2))).toBe(-1);
    expect(compareMoney(money(2), money(2))).toBe(0);
    expect(compareMoney(money(3), money(2))).toBe(1);
  });

  test('формат для экрана с неразрывными пробелами', () => {
    expect(formatMoney(money(184000))).toBe(`1${NBSP}840,00${NBSP}BYN`);
    expect(formatMoney(money(500))).toBe(`5,00${NBSP}BYN`);
    expect(formatMoney(money(123456789))).toBe(`1${NBSP}234${NBSP}567,89${NBSP}BYN`);
    expect(formatMoney(money(7))).toBe(`0,07${NBSP}BYN`);
  });

  test('формат 19d для поручения: без разрядов, всегда два знака копеек', () => {
    expect(formatAmount19d(money(60000))).toBe('600,00');
    expect(formatAmount19d(money(184000))).toBe('1840,00');
  });

  test('разбор того, что пишут Вера и банк', () => {
    expect(parseMoney(`1${NBSP}840,00${NBSP}BYN`)).toEqual(money(184000));
    expect(parseMoney('1 840,00 BYN')).toEqual(money(184000));
    expect(parseMoney('1840,00')).toEqual(money(184000));
    expect(parseMoney('5')).toEqual(money(500));
    expect(parseMoney(formatMoney(money(123456789)))).toEqual(money(123456789));
  });

  test('неоднозначное не разбирается', () => {
    expect(parseMoney('1840,5')).toBeNull();
    expect(parseMoney('1840.00')).toBeNull();
    expect(parseMoney('18 40,00')).toBeNull();
    expect(parseMoney('-5')).toBeNull();
    expect(parseMoney('пять')).toBeNull();
    expect(parseMoney('')).toBeNull();
  });
});
