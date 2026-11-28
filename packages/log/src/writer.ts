//писатель журнала. В каждом файле писатель один, поэтому цепочка хешей не ломается от двух процессов
//сразу (contracts/log-format.md, раздел 4): Вера пишет logs/agent.jsonl, банк – logs/bank.jsonl,
//в демо-режиме у каждой песочницы свой файл и своя цепочка
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { recordLine, sealRecord } from './chain.ts';
import { findPii } from './pii.ts';
import {
  GENESIS_HASH,
  LogRecordSchema,
  REQUEST_ID,
  SANDBOX_ID,
  UnsealedRecordSchema,
  type LogRecord,
  type StepInput,
  type StepSink,
  type UnsealedRecord,
} from './record.ts';

//два журнала, по одному на процесс: log-format.md, раздел 4
export const JOURNALS = ['agent', 'bank'] as const;
export type JournalName = (typeof JOURNALS)[number];

//папка logs/ в .gitignore, путь считаем от корня репозитория, откуда запускается npm run
export const DEFAULT_LOG_DIR = 'logs';

export function journalPath(dir: string, name: JournalName, sandboxId?: string): string {
  if (sandboxId === undefined) return join(dir, `${name}.jsonl`);
  if (!SANDBOX_ID.test(sandboxId)) throw new TypeError('log_bad_sandbox_id');
  return join(dir, name, `${sandboxId}.jsonl`);
}

//после перезапуска цепочка продолжается с последней записи файла, а не начинается заново
function lastHash(path: string): string {
  if (!existsSync(path)) return GENESIS_HASH;
  const lines = readFileSync(path, 'utf8').split('\n').filter(Boolean);
  const last = lines.at(-1);
  if (last === undefined) return GENESIS_HASH;
  return LogRecordSchema.parse(JSON.parse(last)).hash;
}

//утечку не пишем, но и шаг не теряем: та же запись с error и без данных (log-format.md, раздел 5)
function withoutPii(record: UnsealedRecord): UnsealedRecord {
  const findings = [...findPii(record.input, 'input'), ...findPii(record.output ?? {}, 'output')];
  if (findings.length === 0) return record;
  const safe: UnsealedRecord = {
    ...record,
    input: {},
    result: 'error',
    reason: 'log_pii_detected',
  };
  delete safe.output;
  return safe;
}

export class LogWriter {
  readonly path: string;
  readonly sandboxId: string | undefined;
  private prevHash: string;

  constructor(path: string, sandboxId?: string) {
    this.path = path;
    this.sandboxId = sandboxId;
    this.prevHash = lastHash(path);
    mkdirSync(dirname(path), { recursive: true });
  }

  //пишет синхронно: следующий шаг запроса не должен обогнать запись предыдущего
  append(record: Omit<UnsealedRecord, 'prevHash' | 'sandboxId'>): LogRecord {
    const draft = { ...record, prevHash: this.prevHash } as UnsealedRecord;
    if (this.sandboxId !== undefined) draft.sandboxId = this.sandboxId;
    //кривая запись – ошибка кода шага, ее надо увидеть в тестах, а не молча сохранить
    const checked = UnsealedRecordSchema.parse(withoutPii(draft));
    const sealed = sealRecord(checked);
    appendFileSync(this.path, `${recordLine(sealed)}\n`, 'utf8');
    this.prevHash = sealed.hash;
    return sealed;
  }
}

//журнал одного процесса: сам выбирает файл по песочнице и держит по одному писателю на файл
export class Journal {
  readonly dir: string;
  readonly name: JournalName;
  private readonly writers = new Map<string, LogWriter>();

  constructor(name: JournalName, dir: string = DEFAULT_LOG_DIR) {
    this.name = name;
    this.dir = dir;
  }

  path(sandboxId?: string): string {
    return journalPath(this.dir, this.name, sandboxId);
  }

  writer(sandboxId?: string): LogWriter {
    const path = this.path(sandboxId);
    let writer = this.writers.get(path);
    if (!writer) {
      writer = new LogWriter(path, sandboxId);
      this.writers.set(path, writer);
    }
    return writer;
  }

  //журнал одного запроса человека. Подпись и смена статусов продолжают нумерацию шагов,
  //поэтому номер первого шага можно передать: его дает resumeStep
  request(requestId: string, options: RequestLogOptions = {}): RequestLog {
    return new RequestLog(this.writer(options.sandboxId), requestId, options);
  }
}

export type RequestLogOptions = {
  sandboxId?: string;
  //с какого номера продолжить, если запрос уже писал шаги
  nextStep?: number;
  //часы подменяются в тестах, в работе – настоящее время в UTC
  now?: () => Date;
};

export function newRequestId(): string {
  return `r_${randomBytes(4).toString('hex')}`;
}

//шаги одного requestId: номер и время ставит журнал, код шага отдает только суть
export class RequestLog implements StepSink {
  readonly requestId: string;
  private readonly writer: LogWriter;
  private readonly now: () => Date;
  private step: number;

  constructor(writer: LogWriter, requestId: string, options: RequestLogOptions = {}) {
    if (!REQUEST_ID.test(requestId)) throw new TypeError('log_bad_request_id');
    this.writer = writer;
    this.requestId = requestId;
    this.step = options.nextStep ?? 1;
    this.now = options.now ?? (() => new Date());
  }

  get nextStep(): number {
    return this.step;
  }

  write(step: StepInput): LogRecord {
    const record = this.writer.append({
      ...step,
      ts: this.now().toISOString(),
      requestId: this.requestId,
      step: this.step,
    });
    this.step += 1;
    return record;
  }
}
