//заголовки, песочница, повтор и таймаут шлюзов, contracts/bank-api.md, разделы 1, 9 и 10.1,
//и шаги банка в журнале Веры (contracts/log-format.md, раздел 3)
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { BankUnavailableError, SandboxRequiredError } from '@vera/domain';
import { Journal, readRequest, verifyFile } from '@vera/log';
import { HttpBankGateway, MockBankGateway } from '../src/index.ts';
import { FakeBank } from './fake-bank/core.ts';
import { startDemoBank } from './fake-bank/demo-server.ts';
import { startSecondBank } from './fake-bank/second-server.ts';
import { ACCOUNT, DEMO_CODE } from './fake-bank/seed.ts';
import type { FakeServer } from './fake-bank/http-server.ts';

const SANDBOX = 'sb_0123456789abcdef';
const REQUEST = 'r_7f3a91c2';
let servers: FakeServer[] = [];
afterEach(async () => {
  await Promise.all(servers.map((s) => s.close()));
  servers = [];
});

async function demo(options: { demoMode?: boolean } = {}) {
  const fake = new FakeBank();
  const server = await startDemoBank(fake, options);
  servers.push(server);
  return { fake, server };
}

describe('MockBankGateway: заголовки и песочница', () => {
  test('X-Request-Id и X-Sandbox-Id в каждом запросе, Idempotency-Key – у черновика', async () => {
    const { server } = await demo({ demoMode: true });
    const gateway = new MockBankGateway({
      baseUrl: server.url,
      sandboxId: SANDBOX,
      requestId: REQUEST,
    });
    await gateway.getBalance('acc_1');
    await gateway.createDraft({ accountId: 'acc_1', type: 'invoice', invoiceId: 'inv_17' });
    const [balance, draft] = server.seen;
    expect(balance?.headers).toMatchObject({ 'x-request-id': REQUEST, 'x-sandbox-id': SANDBOX });
    expect(balance?.headers['idempotency-key']).toBeUndefined();
    expect(draft?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('в демо-режиме без песочницы банк отвечает sandbox_required', async () => {
    const { server } = await demo({ demoMode: true });
    const gateway = new MockBankGateway({ baseUrl: server.url });
    await expect(gateway.getBalance('acc_1')).rejects.toBeInstanceOf(SandboxRequiredError);
  });

  test('песочница и запрос проверяются при создании шлюза', () => {
    expect(() => new MockBankGateway({ baseUrl: 'http://x', sandboxId: 'sb_1' })).toThrow();
    expect(() => new MockBankGateway({ baseUrl: 'http://x', requestId: 'req' })).toThrow();
  });
});

describe('повтор при bank_unavailable и таймауте', () => {
  test('503 один раз – повтор с тем же ключом, второго черновика нет', async () => {
    const { fake, server } = await demo();
    const gateway = new MockBankGateway({ baseUrl: server.url });
    fake.unavailableNext = 1;
    const result = await gateway.createDraft({
      accountId: 'acc_1',
      type: 'invoice',
      invoiceId: 'inv_17',
    });
    expect(result.document.id).toBe('d_214');
    const keys = server.seen.map((r) => r.headers['idempotency-key']);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(await gateway.listDocuments({})).toHaveLength(1);
  });

  test('ответ на первый запрос потерялся – банк отдает тот же черновик по ключу', async () => {
    const { server } = await demo();
    const keys = ['11111111-1111-4111-8111-111111111111'];
    const gateway = new MockBankGateway({ baseUrl: server.url, newKey: () => keys[0] ?? '' });
    const draft = { accountId: 'acc_1', type: 'invoice', invoiceId: 'inv_17' } as const;
    const first = await gateway.createDraft(draft);
    const again = await gateway.createDraft(draft);
    expect(again.document.id).toBe(first.document.id);
  });

  test('банк молчит дольше таймаута – повтор, потом ответ', async () => {
    const { fake, server } = await demo();
    const gateway = new MockBankGateway({ baseUrl: server.url, timeoutMs: 100 });
    fake.silentNext = 1;
    expect((await gateway.getBalance('acc_1')).balance.kopecks).toBe(395000);
    expect(server.seen).toHaveLength(2);
  });

  test('два отказа подряд – bank_unavailable, третьего запроса нет', async () => {
    const { fake, server } = await demo();
    const gateway = new MockBankGateway({ baseUrl: server.url, timeoutMs: 100 });
    fake.unavailableNext = 1;
    fake.silentNext = 1;
    await expect(gateway.getBalance('acc_1')).rejects.toBeInstanceOf(BankUnavailableError);
    expect(server.seen).toHaveLength(2);
  });

  test('банка нет совсем – bank_unavailable', async () => {
    const gateway = new MockBankGateway({ baseUrl: 'http://127.0.0.1:1', timeoutMs: 200 });
    await expect(gateway.getBalance('acc_1')).rejects.toBeInstanceOf(BankUnavailableError);
  });

  test('Второй банк (API v1): в демо-режиме без песочницы – SANDBOX_REQUIRED', async () => {
    const server = await startSecondBank(new FakeBank(), { demoMode: true });
    servers.push(server);
    const accounts = { acc_1: ACCOUNT.iban };
    const bare = new HttpBankGateway({ baseUrl: server.url, accounts });
    await expect(bare.getBalance('acc_1')).rejects.toBeInstanceOf(SandboxRequiredError);
    const withSandbox = new HttpBankGateway({ baseUrl: server.url, accounts, sandboxId: SANDBOX });
    expect((await withSandbox.getBalance('acc_1')).balance.kopecks).toBe(395000);
    expect(server.seen.at(-1)?.headers['x-sandbox-id']).toBe(SANDBOX);
    expect(server.seen.at(-1)?.headers.authorization).toBe('Bearer vadarod-demo-token');
  });

  test('Второй банк (API v1): X-Idempotency-Key и X-Request-ID, повтор после 503 и цикл POST -> PATCH', async () => {
    const fake = new FakeBank();
    const server = await startSecondBank(fake);
    servers.push(server);
    const gateway = new HttpBankGateway({
      baseUrl: server.url,
      accounts: { acc_1: ACCOUNT.iban },
      requestId: REQUEST,
    });
    fake.unavailableNext = 1;
    await gateway.createDraft({ accountId: 'acc_1', type: 'invoice', invoiceId: 'inv_17' });
    const posts = server.seen.filter((r) => r.method === 'POST');
    const patches = server.seen.filter((r) => r.method === 'PATCH');
    expect(posts).toHaveLength(2);
    expect(patches).toHaveLength(1);
    expect(posts[0]?.headers['x-idempotency-key']).toBe(posts[1]?.headers['x-idempotency-key']);
    expect(posts[0]?.headers['x-request-id']).toBe(REQUEST);
  });
});

describe('шаги банка в журнале Веры', () => {
  test('каждый вызов – запись bank с именем банка, без имен, счетов и кода из СМС', async () => {
    const { fake, server } = await demo();
    const dir = mkdtempSync(join(tmpdir(), 'vera-gw-'));
    const journal = new Journal('agent', dir);
    const log = journal.request(REQUEST);
    const gateway = new MockBankGateway({ baseUrl: server.url, requestId: REQUEST, log });
    fake.unavailableNext = 1;
    await gateway.findCounterparties('Иванову');
    const draft = await gateway.createDraft({
      accountId: 'acc_1',
      type: 'invoice',
      invoiceId: 'inv_17',
    });
    const sr = await gateway.requestSignCode([{ id: draft.document.id, hash: draft.hash }], 'sign');
    await expect(gateway.signDrafts(sr.id, '135790')).rejects.toThrow();
    await gateway.signDrafts(sr.id, DEMO_CODE);
    await gateway.getStatement({ accountId: 'acc_1', from: '2019-01-01', to: '2019-12-31' });
    await gateway.getAccount('acc_1');
    await gateway.listSchedules('acc_1');

    const records = readRequest(journal.path(), REQUEST);
    expect(records.map((r) => [r.action, r.result])).toEqual([
      ['bank_retry', 'retry'],
      ['find_counterparties', 'ok'],
      ['create_draft', 'ok'],
      ['code_sent', 'ok'],
      ['sign_verified', 'wrong_code'],
      ['sign_verified', 'ok'],
      ['get_statement', 'empty'],
      ['get_account', 'ok'],
      ['list_schedules', 'empty'],
    ]);
    expect(records.every((r) => r.actor === 'bank' && r.bank === 'demo')).toBe(true);
    expect(records.some((r) => r.reason === 'log_pii_detected')).toBe(false);
    expect(records[1]?.output).toEqual({ count: 2, counterpartyIds: ['cp_31', 'cp_32'] });
    const text = readFileSync(journal.path(), 'utf8');
    for (const secret of ['Иванов', DEMO_CODE, '135790', 'BY', '999000'])
      expect(text).not.toContain(secret);
    expect(verifyFile(journal.path())).toMatchObject({ ok: true, count: 9 });
  });
});
