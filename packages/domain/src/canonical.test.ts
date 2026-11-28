import { expect, test } from 'vitest';
import { canonicalJson } from './canonical.ts';

test('ключи по алфавиту на всех уровнях, без пробелов, кириллица как есть', () => {
  expect(canonicalJson({ b: 1, a: { d: [2, { z: 'я', y: null }], c: true } })).toBe(
    '{"a":{"c":true,"d":[2,{"y":null,"z":"я"}]},"b":1}',
  );
});

test('то, чего нет в JSON, не превращается молча в null', () => {
  expect(() => canonicalJson({ a: undefined })).toThrow(TypeError);
  expect(() => canonicalJson(Number.NaN)).toThrow(TypeError);
});
