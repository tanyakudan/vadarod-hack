import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { readRequest, requestTimeline, resumeStep, verifyFile } from './reader.ts';
import { Journal, newRequestId } from './writer.ts';
import { REQUEST_ID } from './record.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vera-log-'));
});

//часы с шагом в 100 мс: время в записях предсказуемо, а смещения шагов можно проверить
function clock(start = Date.parse('2026-11-23T11:05:00.000Z')) {
  let t = start;
  return () => new Date((t += 100));
}

describe('писатель журнала', () => {
  test('шаги нумеруются по порядку, каждая запись – одна строка, цепочка сходится', () => {
    const journal = new Journal('agent', dir);
    const log = journal.request('r_7f3a91c2', { now: clock() });
    log.write({
      actor: 'user',
      action: 'request_received',
      input: { length: 55 },
      result: 'ok',
      durationMs: 0,
    });
    log.write({
      actor: 'bank',
      bank: 'demo',
      action: 'list_invoices',
      input: { direction: 'payable' },
      output: { invoiceIds: ['inv_17'], totalKopecks: 124000 },
      result: 'ok',
      durationMs: 12,
    });
    const lines = readFileSync(journal.path(), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(String(lines[1]))).toMatchObject({ step: 2, ts: '2026-11-23T11:05:00.200Z' });
    expect(verifyFile(journal.path())).toMatchObject({ ok: true, count: 2 });
  });

  test('после перезапуска цепочка продолжается с последней записи файла', () => {
    const first = new Journal('bank', dir);
    first
      .request('r_00000001')
      .write({ actor: 'ui', action: 'demo_reset', input: {}, result: 'ok', durationMs: 1 });
    const second = new Journal('bank', dir);
    second
      .request('r_00000002')
      .write({ actor: 'ui', action: 'demo_reset', input: {}, result: 'ok', durationMs: 1 });
    expect(verifyFile(second.path())).toMatchObject({ ok: true, count: 2 });
  });

  test('реквизит в записи не пишется, а шаг остается с причиной log_pii_detected', () => {
    const journal = new Journal('agent', dir);
    const record = journal.request('r_00000003').write({
      actor: 'bank',
      bank: 'demo',
      action: 'find_counterparties',
      input: { query: 'Иванову' },
      output: { iban: 'BY54DEMO30130000000000000031' },
      result: 'ok',
      durationMs: 3,
    });
    expect(record).toMatchObject({ result: 'error', reason: 'log_pii_detected', input: {} });
    expect(record.output).toBeUndefined();
    const text = readFileSync(journal.path(), 'utf8');
    expect(text).not.toContain('Иванову');
    expect(text).not.toContain('BY54');
  });

  test('кривую запись не пишет: неизвестное действие, проверка без источника, банк без имени банка', () => {
    const log = new Journal('agent', dir).request('r_00000004');
    const base = { input: {}, result: 'ok' as const, durationMs: 0 };
    expect(() => log.write({ ...base, actor: 'rules', action: 'guess' as 'anonymize' })).toThrow();
    expect(() => log.write({ ...base, actor: 'rules', action: 'check_iban' })).toThrow();
    expect(() => log.write({ ...base, actor: 'bank', action: 'get_balance' })).toThrow();
    expect(() =>
      log.write({
        ...base,
        actor: 'rules',
        action: 'anonymize',
        ruleRef: 'docs/sources/01-platezhi/06',
      }),
    ).toThrow();
    expect(
      log.write({
        ...base,
        actor: 'rules',
        action: 'check_iban',
        ruleRef: 'docs/sources/01-platezhi/06, поле 59',
      }),
    ).toMatchObject({ step: 1 });
  });

  test('у каждой песочницы свой файл, своя цепочка и sandboxId в записи', () => {
    const journal = new Journal('agent', dir);
    const a = 'sb_0123456789abcdef';
    const b = 'sb_fedcba9876543210';
    journal
      .request('r_0000000a', { sandboxId: a })
      .write({ actor: 'ui', action: 'demo_reset', input: {}, result: 'ok', durationMs: 0 });
    journal
      .request('r_0000000b', { sandboxId: b })
      .write({ actor: 'ui', action: 'demo_reset', input: {}, result: 'ok', durationMs: 0 });
    expect(journal.path(a)).toBe(join(dir, 'agent', `${a}.jsonl`));
    const [recordA] = readRequest(journal.path(a), 'r_0000000a', a);
    expect(recordA).toMatchObject({ sandboxId: a, prevHash: '0'.repeat(64) });
    expect(readRequest(journal.path(b), 'r_0000000b')[0]?.prevHash).toBe('0'.repeat(64));
    expect(() => journal.path('sb_bad')).toThrow();
  });
});

describe('чтение для экрана «Как получен ответ»', () => {
  test('записи одного запроса по порядку шагов, подпись продолжает нумерацию', () => {
    const journal = new Journal('agent', dir);
    const now = clock();
    const plan = journal.request('r_11111111', { now });
    plan.write({
      actor: 'user',
      action: 'request_received',
      input: {},
      result: 'ok',
      durationMs: 0,
    });
    journal
      .request('r_22222222', { now })
      .write({ actor: 'user', action: 'request_received', input: {}, result: 'ok', durationMs: 0 });
    plan.write({ actor: 'rules', action: 'anonymize', input: {}, result: 'ok', durationMs: 1 });
    const nextStep = resumeStep(journal.path(), 'r_11111111');
    expect(nextStep).toBe(3);
    journal.request('r_11111111', { now, nextStep }).write({
      actor: 'ui',
      action: 'sign_requested',
      input: { documentIds: ['d_17'] },
      result: 'ok',
      durationMs: 0,
    });
    const records = readRequest(journal.path(), 'r_11111111');
    expect(records.map((r) => r.step)).toEqual([1, 2, 3]);
    expect(requestTimeline(records).map((s) => s.offsetMs)).toEqual([0, 200, 300]);
  });

  test('ручная правка файла видна проверкой', () => {
    const journal = new Journal('agent', dir);
    const log = journal.request('r_33333333');
    log.write({
      actor: 'rules',
      action: 'check_numbers',
      input: { planNumbers: [5] },
      result: 'ok',
      durationMs: 0,
    });
    log.write({
      actor: 'rules',
      action: 'check_numbers',
      input: { planNumbers: [7] },
      result: 'ok',
      durationMs: 0,
    });
    const path = journal.path();
    writeFileSync(path, readFileSync(path, 'utf8').replace('[5]', '[50]'));
    expect(verifyFile(path)).toEqual({ ok: false, line: 1, reason: 'hash' });
  });

  test('идентификатор запроса по формату контракта', () => {
    expect(newRequestId()).toMatch(REQUEST_ID);
  });
});
