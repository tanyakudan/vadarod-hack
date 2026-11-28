//чтение журнала: экран «Как получен ответ» (contracts/log-format.md, раздел 6) и проверка цепочки
import { existsSync, readFileSync } from 'node:fs';
import { recordHash } from './chain.ts';
import { GENESIS_HASH, LogRecordSchema, type LogRecord } from './record.ts';

function fileLines(path: string): string[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').filter(Boolean);
}

//каждая строка снова проходит схему: файл – внешние данные, его мог поправить человек
export function readRecords(path: string): LogRecord[] {
  return fileLines(path).map((line) => LogRecordSchema.parse(JSON.parse(line)));
}

//все записи ответа по порядку step. В демо-режиме экран видит только свою песочницу
export function readRequest(path: string, requestId: string, sandboxId?: string): LogRecord[] {
  return readRecords(path)
    .filter((r) => r.requestId === requestId)
    .filter((r) => sandboxId === undefined || r.sandboxId === sandboxId)
    .sort((a, b) => a.step - b.step);
}

//с какого номера продолжать шаги запроса: подпись идет следом за планом под тем же requestId
export function resumeStep(path: string, requestId: string): number {
  const steps = readRequest(path, requestId).map((r) => r.step);
  return steps.length === 0 ? 1 : Math.max(...steps) + 1;
}

//время шага на экране – от первой записи запроса: «+1,3 с» (decisions.md, 72)
export function requestTimeline(records: LogRecord[]): { record: LogRecord; offsetMs: number }[] {
  const first = records[0];
  if (!first) return [];
  const start = Date.parse(first.ts);
  return records.map((record) => ({ record, offsetMs: Date.parse(record.ts) - start }));
}

export type ChainCheck =
  | { ok: true; count: number; lastHash: string }
  | { ok: false; line: number; reason: 'not_json' | 'bad_record' | 'prev_hash' | 'hash' };

//идем по строкам и останавливаемся на первой, где цепочка не сошлась: по ней видно, что тронули
export function verifyLines(lines: string[]): ChainCheck {
  let prev = GENESIS_HASH;
  for (const [index, text] of lines.entries()) {
    const line = index + 1;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return { ok: false, line, reason: 'not_json' };
    }
    const parsed = LogRecordSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, line, reason: 'bad_record' };
    const { hash, ...unsealed } = parsed.data;
    if (unsealed.prevHash !== prev) return { ok: false, line, reason: 'prev_hash' };
    if (recordHash(unsealed) !== hash) return { ok: false, line, reason: 'hash' };
    prev = hash;
  }
  return { ok: true, count: lines.length, lastHash: prev };
}

export function verifyFile(path: string): ChainCheck {
  return verifyLines(fileLines(path));
}
