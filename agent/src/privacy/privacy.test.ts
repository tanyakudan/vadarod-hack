import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { anonymize, deanonymize } from './index.ts';

const casesDir = fileURLToPath(new URL('../../../eval/cases/', import.meta.url));

describe('обезличивание запросов, contracts/commands.md и eval/cases/*.jsonl', () => {
  test('заменяет имена, счета, УНП и телефоны метками и возвращает обратно', () => {
    const res = anonymize(
      'Переведи ИП Иванов А. С. на счет BY20DEMO30130000000000000099 УНП 999000031 тел +375 29 123-45-67',
    );
    expect(res.anonymized).toBe(
      'Переведи {{CP_1}} на счет {{ACC_1}} УНП {{UNP_1}} тел {{PHONE_1}}',
    );
    expect(res.counts).toEqual({ ACC: 1, CP: 1, PHONE: 1, UNP: 1 });
    expect(deanonymize(res.anonymized, res.labels)).toContain('BY20DEMO30130000000000000099');
  });

  test('совпадает с полями anonymized и labels во всех 50 запросах eval/cases/*.jsonl', () => {
    const files = readdirSync(casesDir).filter((f) => f.endsWith('.jsonl'));
    let checked = 0;
    for (const file of files) {
      const lines = readFileSync(join(casesDir, file), 'utf8')
        .split('\n')
        .filter((l) => l.trim() !== '');
      for (const line of lines) {
        const item = JSON.parse(line) as {
          id: string;
          text: string;
          anonymized: string;
          labels: Record<string, string>;
        };
        const res = anonymize(item.text);
        expect(res.anonymized, `case ${item.id}`).toBe(item.anonymized);
        expect(res.labels, `case ${item.id}`).toEqual(item.labels);
        expect(deanonymize(res.anonymized, res.labels), `case ${item.id}`).toBe(item.text);
        checked += 1;
      }
    }
    expect(checked).toBe(50);
  });
});
