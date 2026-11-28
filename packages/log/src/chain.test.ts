import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { recordHash, recordLine } from './chain.ts';
import { verifyLines } from './reader.ts';
import { GENESIS_HASH, LogRecordSchema } from './record.ts';

//строки берем прямо из contracts/log-format.md, раздел 4, «Пример: начало главного сценария»,
//вместе с хешами. Копии нет: правка контракта или правила хеша сразу видна в этом тесте
const contract = readFileSync(new URL('../../../contracts/log-format.md', import.meta.url), 'utf8');
const example = contract.split('### Пример: начало главного сценария')[1] ?? '';
const block = (example.split('```json')[1] ?? '').split('```')[0] ?? '';
const lines = block.split('\n').filter((line) => line.startsWith('{'));

describe('цепочка хешей из контракта', () => {
  test('в примере семь записей', () => {
    expect(lines).toHaveLength(7);
  });

  test('каждая запись дает тот же хеш, что в контракте, и ту же строку', () => {
    let prev = GENESIS_HASH;
    for (const line of lines) {
      const record = LogRecordSchema.parse(JSON.parse(line));
      const { hash, ...unsealed } = record;
      expect(unsealed.prevHash).toBe(prev);
      expect(recordHash(unsealed)).toBe(hash);
      expect(recordLine(record)).toBe(line);
      prev = hash;
    }
    expect(prev).toBe('9244604cb8168b78a954e7eeb81d56d58c9eac755e9b9bffeaaf91ca046a8aa7');
  });

  test('проверка цепочки проходит пример целиком', () => {
    expect(verifyLines(lines)).toMatchObject({ ok: true, count: 7 });
  });

  test('измененная сумма в одной записи ломает цепочку на ней', () => {
    const tampered = [...lines];
    tampered[5] = String(tampered[5]).replace('216000', '216500');
    expect(verifyLines(tampered)).toEqual({ ok: false, line: 6, reason: 'hash' });
  });

  test('удаленная запись ломает цепочку на следующей', () => {
    const cut = lines.filter((_, i) => i !== 2);
    expect(verifyLines(cut)).toEqual({ ok: false, line: 3, reason: 'prev_hash' });
  });
});
