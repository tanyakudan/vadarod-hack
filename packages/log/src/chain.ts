//цепочка хешей, contracts/log-format.md, раздел 4: запись без hash, но с prevHash, в каноническом
//виде, хеш – SHA-256 от строки prevHash + "\n" + канонический JSON. Поменяли или удалили запись –
//все хеши после нее перестают сходиться
import { createHash } from 'node:crypto';
import { canonicalJson } from '@vera/domain';
import type { LogRecord, UnsealedRecord } from './record.ts';

export function recordHash(record: UnsealedRecord): string {
  return createHash('sha256')
    .update(`${record.prevHash}\n${canonicalJson(record)}`, 'utf8')
    .digest('hex');
}

export function sealRecord(record: UnsealedRecord): LogRecord {
  return { ...record, hash: recordHash(record) };
}

//в файл идет канонический JSON уже с hash: одна запись – одна строка
export function recordLine(record: LogRecord): string {
  return canonicalJson(record);
}
