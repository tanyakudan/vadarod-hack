import { expect, test } from 'vitest';
import { formatPurposeCode } from './purpose-code.ts';

test('код назначения печатается с пробелами, пустой вид платежа не печатается', () => {
  expect(formatPurposeCode({ paymentKind: 'OTHR', sign: '1', knp: '12301' })).toBe('OTHR 1 12301');
  expect(formatPurposeCode({ paymentKind: null, sign: '1', knp: '90101' })).toBe('1 90101');
});
