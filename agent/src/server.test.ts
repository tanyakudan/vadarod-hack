import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { BankContext } from '../../bank/src/sandboxes.ts';
import { buildDemoBank } from '../../bank/src/server.ts';
import { buildSecondBank } from '../../bank/src/second/server.ts';
import { buildServer } from './server.ts';
import { readConfig, readRuntimeConfig } from './config.ts';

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

describe('демо-режим', () => {
  //без DEMO_MODE=1 человек не может переставить дату банка, сбросить данные или сменить модель
  test('вне демо-режима /api/vera/demo/* отвечает 404', async () => {
    const app = buildServer(config);
    for (const url of ['/api/vera/demo/mode', '/api/vera/demo/state', '/api/vera/demo/reset']) {
      const res = await app.inject({ method: 'POST', url, payload: {} });
      expect(res.statusCode).toBe(404);
    }
  });

  test('настройки сервера Веры берутся из .env, а не только по умолчанию', () => {
    const rt = readRuntimeConfig({ LLM_TIMEOUT_MS: '60000', DEMO_MODE: '1' });
    expect(rt.llmTimeoutMs).toBe(60000);
    expect(rt.demoMode).toBe(true);
    expect(readRuntimeConfig({}).demoMode).toBe(false);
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

  test('выполняет главный сценарий через /api/vera/chat, отдает журнал по /api/vera/log/:requestId и переключает банк', async () => {
    const app = buildServer(readConfig({ LLM_MODE: 'replay', BANK_GATEWAY: 'demo' }), {
      logDir,
      runtime: {
        bankUrl: demoUrl,
        secondBankUrl: secondUrl,
        demoMode: true,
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
        demoMode: true,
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

  test('режим банка и модели у каждой песочницы свой: переключение на одном устройстве не меняет другие', async () => {
    const sbPhoneA = 'sb_1111111111111111';
    const sbPhoneB = 'sb_2222222222222222';
    const app = buildServer(readConfig({ LLM_MODE: 'replay', BANK_GATEWAY: 'demo' }), {
      logDir,
      runtime: {
        bankUrl: demoUrl,
        secondBankUrl: secondUrl,
        demoMode: true,
      },
    });

    //первое устройство переключает банк на second и выключает модель
    const modeResA = await app.inject({
      method: 'POST',
      url: '/api/vera/demo/mode',
      headers: { 'x-sandbox-id': sbPhoneA },
      payload: { bank: 'second', llmMode: 'adversarial', llmAvailable: false },
    });
    expect(modeResA.statusCode).toBe(200);
    expect(modeResA.json()).toEqual({
      bank: 'second',
      llmMode: 'adversarial',
      llmAvailable: false,
    });

    //проверяем health обеих песочниц: у A – новые режимы, у B – исходные
    const healthA = await app.inject({
      method: 'GET',
      url: '/api/vera/health',
      headers: { 'x-sandbox-id': sbPhoneA },
    });
    expect(healthA.json()).toMatchObject({
      bank: 'second',
      llmMode: 'adversarial',
      llmAvailable: false,
    });

    const healthB = await app.inject({
      method: 'GET',
      url: '/api/vera/health',
      headers: { 'x-sandbox-id': sbPhoneB },
    });
    expect(healthB.json()).toMatchObject({
      bank: 'demo',
      llmMode: 'replay',
      llmAvailable: true,
    });

    const bankHealthA = await app.inject({
      method: 'GET',
      url: '/api/bank/health',
      headers: { 'x-sandbox-id': sbPhoneA },
    });
    expect(bankHealthA.json()).toMatchObject({ bank: 'second' });

    const bankHealthB = await app.inject({
      method: 'GET',
      url: '/api/bank/health',
      headers: { 'x-sandbox-id': sbPhoneB },
    });
    expect(bankHealthB.json()).toMatchObject({ bank: 'demo' });

    //у A модель выключена, а у B чат работает на Демобанке в режиме replay
    const chatA = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sbPhoneA },
      payload: { text: 'Сколько денег свободно до конца месяца' },
    });
    expect(chatA.json()).toMatchObject({
      bank: 'second',
      kind: 'refusal',
      template: 'errors.llm_unavailable',
    });

    const chatB = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sbPhoneB },
      payload: { text: 'Сколько денег свободно до конца месяца' },
    });
    expect(chatB.json()).toMatchObject({
      bank: 'demo',
      kind: 'commands',
    });
  });

  test('два устройства одновременно: компьютер подписывает главный сценарий, телефон проходит двух Ивановых, данные не смешиваются', async () => {
    const sbDesktop = 'sb_aaaaaaaaaaaaaaaa';
    const sbPhone = 'sb_bbbbbbbbbbbbbbbb';
    const app = buildServer(readConfig({ LLM_MODE: 'replay', BANK_GATEWAY: 'demo' }), {
      logDir,
      runtime: {
        bankUrl: demoUrl,
        secondBankUrl: secondUrl,
        demoMode: true,
      },
    });

    //компьютер запускает главный сценарий и подписывает два черновика
    const desktopChat = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sbDesktop },
      payload: { text: 'Оплати счета на этой неделе, чтобы хватило на налог' },
    });
    expect(desktopChat.statusCode).toBe(200);
    const desktopBody = desktopChat.json() as {
      requestId: string;
      drafts: { document: { id: string }; hash: string }[];
    };
    expect(desktopBody.drafts).toHaveLength(2);

    //параллельно телефон запускает сценарий «два Иванова»
    const phoneChat1 = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sbPhone },
      payload: { text: 'Переведи Иванову 300 рублей' },
    });
    expect(phoneChat1.statusCode).toBe(200);
    const phoneBody1 = phoneChat1.json() as {
      kind: string;
      clarify: { template: string; options?: string[] }[];
    };
    expect(phoneBody1.kind).toBe('clarify');
    expect(phoneBody1.clarify[0]?.template).toBe('errors.ambiguous_counterparty');
    const firstIvanov = phoneBody1.clarify[0]?.options?.[0] ?? 'ИП Иванов А. С.';

    //компьютер подписывает свои два черновика
    const signReq = await app.inject({
      method: 'POST',
      url: '/api/bank/sign-requests',
      headers: { 'x-sandbox-id': sbDesktop },
      payload: {
        action: 'sign',
        requestId: desktopBody.requestId,
        documents: desktopBody.drafts.map((d) => ({ id: d.document.id, hash: d.hash })),
      },
    });
    expect(signReq.statusCode).toBe(201);
    const sr = signReq.json() as { id: string; demoCode?: string };

    const confirm = await app.inject({
      method: 'POST',
      url: `/api/bank/sign-requests/${sr.id}/confirm`,
      headers: { 'x-sandbox-id': sbDesktop },
      payload: { code: sr.demoCode ?? '482913', requestId: desktopBody.requestId },
    });
    expect(confirm.statusCode).toBe(200);
    expect(confirm.json()).toMatchObject({ result: 'ok' });

    //телефон выбирает первого Иванова и получает следующий шаг уточнения (назначение)
    const phoneChat2 = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sbPhone },
      payload: {
        text: 'Переведи Иванову 300 рублей',
        choices: [firstIvanov],
      },
    });
    expect(phoneChat2.statusCode).toBe(200);
    const phoneBody2 = phoneChat2.json() as {
      kind: string;
      clarify: { template: string; options?: string[]; choose?: string }[];
    };
    expect(phoneBody2.kind).toBe('clarify');
    expect(phoneBody2.clarify[0]?.choose).toBe(firstIvanov);
    expect(phoneBody2.clarify[1]?.template).toBe('commands.draft_payment.askPurpose');
    expect(phoneBody2.clarify[1]?.options).toEqual(['Оплата за доставку']);

    //сверяем изоляцию: у компьютера pending 1 840,00 BYN, у телефона pending 0 и счета не оплачены
    const desktopBal = await app.inject({
      method: 'GET',
      url: '/api/bank/accounts/acc_1/balance',
      headers: { 'x-sandbox-id': sbDesktop },
    });
    expect(desktopBal.json()).toMatchObject({
      pending: { kopecks: 184000, currency: 'BYN' },
    });

    const phoneBal = await app.inject({
      method: 'GET',
      url: '/api/bank/accounts/acc_1/balance',
      headers: { 'x-sandbox-id': sbPhone },
    });
    expect(phoneBal.json()).toMatchObject({
      pending: { kopecks: 0, currency: 'BYN' },
    });

    const phoneInvoices = await app.inject({
      method: 'GET',
      url: '/api/bank/invoices?direction=payable&status=unpaid',
      headers: { 'x-sandbox-id': sbPhone },
    });
    expect((phoneInvoices.json() as { items: unknown[] }).items).toHaveLength(3);
  });

  test('/api/vera/warmup прогревает провайдер модели', async () => {
    const app = buildServer(readConfig({ LLM_MODE: 'replay' }), {
      logDir,
      runtime: { bankUrl: demoUrl, secondBankUrl: secondUrl, demoMode: true },
    });
    const res = await app.inject({ method: 'POST', url: '/api/vera/warmup' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, llmMode: 'replay' });
  });

  test('в чате можно спросить «Почему ты так решила?» после запроса и получить честное объяснение по журналу', async () => {
    const sbExplain = 'sb_9999888877776666';
    const app = buildServer(readConfig({ LLM_MODE: 'replay', BANK_GATEWAY: 'demo' }), {
      logDir,
      runtime: { bankUrl: demoUrl, secondBankUrl: secondUrl, demoMode: true },
    });

    //до первого запроса в чате честно говорит, что пока нечего объяснять
    const emptyRes = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sbExplain },
      payload: { text: 'Почему ты так решила?' },
    });
    expect(emptyRes.statusCode).toBe(200);
    expect(emptyRes.json()).toMatchObject({
      template: 'explain.no_history',
    });

    //выполняем главный сценарий со счетами и налоговым резервом
    const firstRes = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sbExplain },
      payload: { text: 'Оплати счета на этой неделе, чтобы хватило на налог' },
    });
    expect(firstRes.statusCode).toBe(200);
    const firstBody = firstRes.json() as { requestId: string };

    //сразу в чате спрашиваем «Почему ты так решила?»
    const whyRes = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sbExplain },
      payload: { text: 'Почему ты так решила?' },
    });
    expect(whyRes.statusCode).toBe(200);
    const whyBody = whyRes.json() as {
      template: string;
      values: { targetRequestId?: string };
      answer: { text: string; actions?: string[] }[];
    };
    expect(whyBody.template).toBe('explain.last_decision');
    expect(whyBody.values.targetRequestId).toBe(firstBody.requestId);
    expect(whyBody.answer[0]?.actions).toContain('howAnswerMade');
    expect(whyBody.answer[0]?.text).toContain('Я действовала по порядку');
    expect(whyBody.answer[0]?.text).toContain('проверки');
    expect(whyBody.answer[0]?.text).toContain('цепочка хешей журнала цела');
  });

  test('у каждого пользователя свой личный RAG с последними сообщениями чата и выпиской', async () => {
    const sbA = 'sb_1111222233334444';
    const sbB = 'sb_5555666677778888';
    const app = buildServer(readConfig({ LLM_MODE: 'replay', BANK_GATEWAY: 'demo' }), {
      logDir,
      runtime: { bankUrl: demoUrl, secondBankUrl: secondUrl, demoMode: true },
    });

    //пользователь A задает вопрос про УНП, пользователь B – про электронную подпись
    await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sbA },
      payload: { text: 'Что такое УНП и зачем он нужен?' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sbB },
      payload: { text: 'Почему нужна электронная подпись?' },
    });

    //пользователь A спрашивает, о чем мы говорили – видит свой контекст, но не чужой
    const resA = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sbA },
      payload: { text: 'О чем мы говорили в последних сообщениях?' },
    });
    expect(resA.statusCode).toBe(200);
    const bodyA = resA.json() as { answer?: { text: string }[] };
    const textA = bodyA.answer?.[0]?.text ?? '';
    expect(textA).toContain('УНП');
    expect(textA).not.toContain('электронная подпись');

    //пользователь B видит только свой контекст
    const resB = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sbB },
      payload: { text: 'О чем мы говорили в последних сообщениях?' },
    });
    expect(resB.statusCode).toBe(200);
    const bodyB = resB.json() as { answer?: { text: string }[] };
    const textB = bodyB.answer?.[0]?.text ?? '';
    expect(textB).toContain('подпись');
    expect(textB).not.toContain('УНП');
  });

  test('/ready возвращает статус готовности, а rate limit ограничивает спам по песочнице (Баги 79, 123, 125)', async () => {
    const app = buildServer(readConfig({ LLM_MODE: 'replay', BANK_GATEWAY: 'demo' }), {
      logDir,
      runtime: { bankUrl: demoUrl, secondBankUrl: secondUrl, demoMode: true },
      rateLimitPerMin: 2,
    });

    const readyRes = await app.inject({ method: 'GET', url: '/ready' });
    expect(readyRes.statusCode).toBe(200);
    expect(readyRes.json()).toMatchObject({ ready: true, service: 'vera' });

    const sb = 'sb_aaaa1111bbbb2222';
    const r1 = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sb },
      payload: { text: 'Привет' },
    });
    const r2 = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sb },
      payload: { text: 'Спасибо' },
    });
    const r3 = await app.inject({
      method: 'POST',
      url: '/api/vera/chat',
      headers: { 'x-sandbox-id': sb },
      payload: { text: 'Привет' },
    });
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    expect(r3.statusCode).toBe(429);
    expect(r3.json()).toMatchObject({ error: { code: 'rate_limited' } });
  });
});
