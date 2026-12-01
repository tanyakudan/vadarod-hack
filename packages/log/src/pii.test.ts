import { expect, test } from 'vitest';
import { findPii } from './pii.ts';

test('ловит реквизиты в строках и запрещенные ключи', () => {
  expect(findPii({ to: 'BY54DEMO30130000000000000031' })).toEqual([{ path: 'to', kind: 'iban' }]);
  expect(findPii({ note: 'УНП 999000031' })).toEqual([{ path: 'note', kind: 'unp' }]);
  expect(findPii({ note: 'звонить +375 (29) 123-45-67' })).toEqual([
    { path: 'note', kind: 'phone' },
  ]);
  expect(findPii({ list: [{ fullName: 'x' }] })).toEqual([
    { path: 'list[0].fullName', kind: 'key' },
  ]);
  for (const key of ['name', 'iban', 'unp', 'phone', 'text', 'query', 'smsCode', 'payerIban']) {
    expect(findPii({ [key]: 'x' })).toHaveLength(1);
  }
});

test('не трогает то, что журналу можно', () => {
  const allowed = {
    draftIds: ['d_17', 'd_21', 'd_23'],
    label: '{{CP_1}}',
    hash: '9244604cb8168b78a954e7eeb81d56d58c9eac755e9b9bffeaaf91ca046a8aa7',
    key: '123e4567-e89b-12d3-a456-426614174000',
    dueFrom: '2026-11-23',
    textNumbers: [],
    queryLength: 7,
    shortageKopecks: 999000001,
    number: '000215',
  };
  expect(findPii(allowed)).toEqual([]);
});

test('хеш с девятью цифрами подряд не похож на УНП', () => {
  expect(findPii({ hash: 'ab123456789cd' })).toEqual([]);
});

test('счетчик меток из шага anonymize не считается утечкой, а текст под тем же ключом считается', () => {
  expect(findPii({ labels: { CP: 1, ACC: 0, UNP: 0, PHONE: 0 } })).toEqual([]);
  expect(findPii({ labels: { UNP: '999000031' } })).toEqual([{ path: 'labels.UNP', kind: 'key' }]);
  expect(findPii({ name: ['ИП Иванов А. С.'] })).toEqual([{ path: 'name', kind: 'key' }]);
});
