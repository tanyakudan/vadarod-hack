import { describe, expect, test } from 'vitest';
import { checkIban, ibanCheckDigits, isValidIban, normalizeIban } from './iban.ts';

//все счета сида из contracts/bank-api.md, раздел 12, контрольные цифры у них должны сходиться
const SEED_IBANS = [
  'BY88DEMO30130000000000000001',
  'BY44DEMO30130000000000000017',
  'BY33DEMO30130000000000000021',
  'BY76DEMO30130000000000000023',
  'BY54DEMO30130000000000000031',
  'BY27DEMO30130000000000000032',
  'BY75DEMO30130000000000000041',
  'BY21DEMO30130000000000000043',
  'BY96DEMO30130000000000000051',
  'BY13DEMO30130000000000000090',
];

describe('IBAN', () => {
  test.each(SEED_IBANS)('счет сида %s проходит', (iban) => {
    expect(checkIban(iban)).toEqual({ ok: true });
  });

  test('одна неверная цифра ловится контрольными цифрами', () => {
    expect(checkIban('BY88DEMO30130000000000000002')).toEqual({
      ok: false,
      reason: 'iban_checksum',
    });
  });

  test('переставленные соседние цифры тоже ловятся', () => {
    expect(isValidIban('BY88DEMO30130000000000000010')).toBe(false);
  });

  test('длина и страна', () => {
    expect(checkIban('BY88DEMO3013000000000000001')).toEqual({ ok: false, reason: 'iban_length' });
    expect(checkIban('DE88DEMO30130000000000000001')).toEqual({
      ok: false,
      reason: 'iban_country',
    });
    expect(checkIban('BY88DEMO3013000000000000000-')).toEqual({
      ok: false,
      reason: 'iban_checksum',
    });
  });

  test('счет, вставленный с пробелами и строчными буквами', () => {
    expect(normalizeIban('by88 demo 3013 0000 0000 0000 0001')).toBe(SEED_IBANS[0]);
  });

  test('контрольные цифры для нового счета сида', () => {
    expect(ibanCheckDigits('BY', 'DEMO30130000000000000021')).toBe('33');
    expect(ibanCheckDigits('BY', 'DEMO30130000000000000090')).toBe('13');
  });
});
