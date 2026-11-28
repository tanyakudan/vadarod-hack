import { expect, test } from 'vitest';
import { checkUnp } from './unp.ts';

test('УНП: только 9 знаков, контрольную цифру не считаем (В-11)', () => {
  expect(checkUnp('999000001')).toEqual({ ok: true });
  expect(checkUnp('99900001')).toEqual({ ok: false, reason: 'unp_format' });
  expect(checkUnp('9990000011')).toEqual({ ok: false, reason: 'unp_format' });
  expect(checkUnp('999 00001')).toEqual({ ok: false, reason: 'unp_format' });
  expect(checkUnp('')).toEqual({ ok: false, reason: 'unp_format' });
});
