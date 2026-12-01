import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { BankContext } from '../../bank/src/sandboxes.ts';
import { buildDemoBank } from '../../bank/src/server.ts';
import { buildSecondBank } from '../../bank/src/second/server.ts';
import { buildServer } from './server.ts';
import { readConfig } from './config.ts';

const config = readConfig({});
const TEST_SANDBOX_ID = 'sb_abcdef0123456789';

describe('сервер Веры отвечает', () => {
  test('/health', async () => {
    const res = await buildServer(config).inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', service: 'vera' });
  });

  //эти два пути интерфейс видит через прокси Vite, проверяем, что они живут именно в Вере
  test('/api/vera/health показывает режим модели', async () => {
    const res = await buildServer(config).inject({ method: 'GET', url: '/api/vera/health' });
    expect(res.json()).toMatchObject({ llmMode: 'ollama', llmModel: 'qwen2.5:14b' });
  });

  test('/api/bank/health показывает выбранный банк', async () => {
    const second = readConfig({ BANK_GATEWAY: 'second' });
    const res = await buildServer(second).inject({ method: 'GET', url: '/api/bank/health' });
    expect(res.json()).toEqual({ status: 'ok', service: 'gateway', bank: 'second' });
  });
});

describe('настройки Веры', () => {
  test('без .env берутся адрес и режим по умолчанию', () => {
    expect(readConfig({})).toEqual({
      host: '127.0.0.1',
      port: 4020,
      bank: 'demo',
      llmMode: 'ollama',
      llmModel: 'qwen2.5:14b',
    });
  });

  test('опечатка в режиме модели роняет запуск', () => {
    expect(() => readConfig({ LLM_MODE: 'adversarail' })).toThrow();
  });

  test('неизвестный банк роняет запуск', () => {
    expect(() => readConfig({ BANK_GATEWAY: 'realbank' })).toThrow();
  });
});

describe('HTTP API Веры и шлюза к банку', () => {
  let demoUrl: string;
  let secondUrl: string;
  let logDir: string;
  let closeBanks: () => Promise<void>;

  beforeAll(async () => {
    logDir = mkdtempSync(join(tmpdir(), 'vera-server-test-'));
    const ctx = new BankContext({
      dbPath: ':memory:',
      demoMode: true,
      bankDayEnd: '16:30',
      logDir,
    });
    const demoApp = buildDemoBank(ctx);
    const secondApp = buildSecondBank(ctx);
    await demoApp.listen({ host: '127.0.0.1', port: 0 });
    await secondApp.listen({ host: '127.0.0.1', port: 0 });
    demoUrl = `http://127.0.0.1:${(demoApp.server.address() as AddressInfo).port}`;
    secondUrl = `http://127.0.0.1:${(secondApp.server.address() as AddressInfo).port}`;
    closeBanks = async () => {
      await demoApp.close();
      await secondApp.close();
      ctx.close();
    };
  });

  afterAll(async () => {
    await closeBanks();
  });

  test('уточнение приходит с текстом вопроса и подписями вариантов, а не с cp_31', async () => {
    const app = buildServer(readConfig({ LLM_MODE: 'replay', BANK_GATEWAY: 'demo' }), {
      logDir,
      runtime: { bankUrl: demoUrl, secondBankUrl: secondUrl },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': 'sb_abcdef0123456700' },
      payload: { text: 'Переведи Иванову 300 рублей' },
    });
    const body = res.json() as {
      kind: string;
      clarifyView: { text: string; options: { id: string; title: string; details: string }[] };
    };
    expect(body.kind).toBe('clarify');
    expect(body.clarifyView.text).toContain('Кому перевести 300,00\u00a0BYN?');
    expect(body.clarifyView.options).toEqual([
      {
        id: 'cp_31',
        title: 'ИП Иванов А. С.',
        details: 'УНП 999000031, 4 платежа, последний 12.11.2026',
      },
      {
        id: 'cp_32',
        title: 'ИП Иванова Е. Н.',
        details: 'УНП 999000032, 1 платеж, последний 03.10.2026',
      },
    ]);
  });

  test('вне демо-режима код подписи через Веру не выдается', async () => {
    const app = buildServer(readConfig({}), { logDir, runtime: { demoMode: false } });
    const res = await app.inject({ method: 'GET', url: '/api/vera/demo/sign-code' });
    expect(res.statusCode).toBe(404);
  });

  test('выполняет главный сценарий через /api/vera/chat, отдает журнал по /api/vera/log/:requestId и переключает банк', async () => {
    const app = buildServer(readConfig({ LLM_MODE: 'replay', BANK_GATEWAY: 'demo' }), {
      logDir,
      runtime: {
        bankUrl: demoUrl,
        secondBankUrl: secondUrl,
      },
    });

    const chatRes = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': TEST_SANDBOX_ID },
      payload: {
        text: 'Оплати счета на этой неделе, чтобы хватило на налог',
      },
    });
    expect(chatRes.statusCode).toBe(200);
    const body = chatRes.json() as {
      requestId: string;
      kind: string;
      drafts: { document: { id: string }; hash: string }[];
      answer: { template: string }[];
    };
    expect(body.requestId).toMatch(/^r_[0-9a-f]{8}$/);
    expect(body.kind).toBe('commands');
    expect(body.drafts).toHaveLength(2);
    expect(body.answer.map((a) => a.template)).toEqual([
      'commands.draft_batch.proposePlan',
      'commands.draft_batch.understood',
    ]);

    const logRes = await app.inject({
      method: 'GET',
      url: `/api/vera/log/${body.requestId}`,
      headers: { 'x-sandbox-id': TEST_SANDBOX_ID },
    });
    expect(logRes.statusCode).toBe(200);
    const logData = logRes.json() as {
      records: { action: string; shortHash: string }[];
      chain: { ok: boolean };
    };
    expect(logData.chain.ok).toBe(true);
    expect(logData.records.length).toBeGreaterThan(15);

    //переключаем банк на Второй банк через /api/vera/demo/mode и проверяем баланс
    const switchRes = await app.inject({
      method: 'POST',
      url: '/api/vera/demo/mode',
      headers: { 'x-sandbox-id': TEST_SANDBOX_ID },
      payload: { bank: 'second' },
    });
    expect(switchRes.statusCode).toBe(200);
    expect(switchRes.json()).toMatchObject({ bank: 'second' });

    const balRes = await app.inject({
      method: 'GET',
      url: '/api/bank/accounts/acc_1/balance',
      headers: { 'x-sandbox-id': TEST_SANDBOX_ID },
    });
    expect(balRes.statusCode).toBe(200);
    expect(balRes.json()).toMatchObject({
      accountId: 'acc_1',
      balance: { kopecks: 395000, currency: 'BYN' },
    });
  });

  test('при выключенной модели отвечает errors.llm_unavailable, а банк и подпись черновиков продолжают работать', async () => {
    const app = buildServer(readConfig({ LLM_MODE: 'replay', BANK_GATEWAY: 'demo' }), {
      logDir,
      runtime: {
        bankUrl: demoUrl,
        secondBankUrl: secondUrl,
      },
    });

    await app.inject({
      method: 'POST',
      url: '/api/vera/demo/state',
      headers: { 'x-sandbox-id': TEST_SANDBOX_ID },
      payload: { state: 'seed' },
    });

    await app.inject({
      method: 'POST',
      url: '/api/vera/demo/mode',
      headers: { 'x-sandbox-id': TEST_SANDBOX_ID },
      payload: { llmAvailable: false },
    });

    const chatRes = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': TEST_SANDBOX_ID },
      payload: { text: 'Покажи остаток на счете' },
    });
    expect(chatRes.statusCode).toBe(200);
    expect(chatRes.json()).toMatchObject({
      kind: 'refusal',
      template: 'errors.llm_unavailable',
    });

    //при этом ручное создание черновика и подпись через /api/bank работают
    const draftRes = await app.inject({
      method: 'POST',
      url: '/api/bank/drafts',
      headers: { 'x-sandbox-id': TEST_SANDBOX_ID },
      payload: {
        type: 'invoice',
        accountId: 'acc_1',
        invoiceId: 'inv_21',
      },
    });
    expect(draftRes.statusCode).toBe(201);
    const draft = draftRes.json() as { document: { id: string }; hash: string };

    const signReqRes = await app.inject({
      method: 'POST',
      url: '/api/bank/sign-requests',
      headers: { 'x-sandbox-id': TEST_SANDBOX_ID },
      payload: {
        action: 'sign',
        documents: [{ id: draft.document.id, hash: draft.hash }],
      },
    });
    expect(signReqRes.statusCode).toBe(201);
    const sr = signReqRes.json() as { id: string; demoCode?: string };

    const confirmRes = await app.inject({
      method: 'POST',
      url: `/api/bank/sign-requests/${sr.id}/confirm`,
      headers: { 'x-sandbox-id': TEST_SANDBOX_ID },
      payload: {
        code: sr.demoCode ?? '482913',
      },
    });
    expect(confirmRes.statusCode).toBe(200);
    expect(confirmRes.json()).toMatchObject({ result: 'ok' });
  });
});
