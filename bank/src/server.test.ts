//тесты серверов Демобанка и Второго банка: идемпотентность, подпись, панель демо, песочницы и журнал
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { verifyFile } from '@vera/log';
import { buildDemoBank } from './server.ts';
import { buildSecondBank } from './second/server.ts';
import { readConfig } from './config.ts';
import { BankContext } from './sandboxes.ts';
import { DEMO_SIGN_CODE, SEED_ACCOUNT_BASE } from './seed/data.ts';

const SANDBOX_A = 'sb_0123456789abcdef';
const SANDBOX_B = 'sb_fedcba9876543210';
const REQ_ID = 'r_7f3a91c2';

function tempLogDir(): string {
  return mkdtempSync(join(tmpdir(), 'vera-bank-test-'));
}

//inject гоняет запрос без сети: тест не зависит от того, свободны ли порты на ноутбуке
describe('банки отвечают на /health', () => {
  test('Демобанк', async () => {
    const app = buildDemoBank({ logDir: tempLogDir() });
    try {
      const res = await app.inject({ method: 'GET', url: '/health' });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ status: 'ok', service: 'demo-bank' });
    } finally {
      await app.close();
      app.context.close();
    }
  });

  test('Второй банк', async () => {
    const app = buildSecondBank({ logDir: tempLogDir() });
    try {
      const res = await app.inject({ method: 'GET', url: '/health' });
      expect(res.json()).toEqual({ status: 'ok', service: 'second-bank', api: 'vadarod-v1' });
    } finally {
      await app.close();
      app.context.close();
    }
  });
});

describe('настройки банка', () => {
  test('без .env берутся порты из contracts/README.md', () => {
    expect(readConfig({})).toEqual({ host: '127.0.0.1', port: 4010, secondPort: 4011 });
  });

  test('опечатка в порте роняет запуск', () => {
    expect(() => readConfig({ BANK_PORT: '40l0' })).toThrow();
  });
});

describe('идемпотентность, подпись, панель демо и журнал без персональных данных', () => {
  test('повтор с тем же Idempotency-Key отдает тот же черновик, с другим телом – 409 idempotency_conflict', async () => {
    const logDir = tempLogDir();
    const app = buildDemoBank({ logDir });
    try {
      const key = '11111111-1111-4111-8111-111111111111';
      const first = await app.inject({
        method: 'POST',
        url: '/drafts',
        headers: { 'idempotency-key': key, 'x-request-id': REQ_ID },
        payload: { accountId: 'acc_1', type: 'invoice', invoiceId: 'inv_17' },
      });
      expect(first.statusCode).toBe(201);

      const second = await app.inject({
        method: 'POST',
        url: '/drafts',
        headers: { 'idempotency-key': key, 'x-request-id': REQ_ID },
        payload: { accountId: 'acc_1', type: 'invoice', invoiceId: 'inv_17' },
      });
      expect(second.statusCode).toBe(201);
      expect(second.json()).toEqual(first.json());

      const conflict = await app.inject({
        method: 'POST',
        url: '/drafts',
        headers: { 'idempotency-key': key, 'x-request-id': REQ_ID },
        payload: { accountId: 'acc_1', type: 'invoice', invoiceId: 'inv_21' },
      });
      expect(conflict.statusCode).toBe(409);
      expect(conflict.json().error.code).toBe('idempotency_conflict');
    } finally {
      await app.close();
      app.context.close();
    }
  });

  test('попытки ввода кода, блокировка бюджетного черновика без кода платежа и журнал без PII', async () => {
    const logDir = tempLogDir();
    const app = buildDemoBank({ logDir });
    try {
      //платеж в бюджет имеет check_budget_fields: block, поэтому подписать его нельзя (В-14)
      const budgetDraft = await app.inject({
        method: 'POST',
        url: '/drafts',
        headers: { 'x-request-id': REQ_ID },
        payload: { accountId: 'acc_1', type: 'budget', taxItemId: 'tax_11' },
      });
      expect(budgetDraft.statusCode).toBe(201);
      const bJson = budgetDraft.json();
      expect(bJson.signable).toBe(false);

      const blockedSr = await app.inject({
        method: 'POST',
        url: '/sign-requests',
        headers: { 'x-request-id': REQ_ID },
        payload: {
          action: 'sign',
          documents: [{ id: bJson.document.id, hash: bJson.hash }],
        },
      });
      expect(blockedSr.statusCode).toBe(422);
      expect(blockedSr.json().error.code).toBe('rule_blocked');

      //обычный счет подписывается, после 3 неверных попыток – 429 attempts_exceeded
      const invDraft = await app.inject({
        method: 'POST',
        url: '/drafts',
        headers: { 'x-request-id': REQ_ID },
        payload: { accountId: 'acc_1', type: 'invoice', invoiceId: 'inv_17' },
      });
      const iJson = invDraft.json();
      const sr = await app.inject({
        method: 'POST',
        url: '/sign-requests',
        headers: { 'x-request-id': REQ_ID },
        payload: {
          action: 'sign',
          documents: [{ id: iJson.document.id, hash: iJson.hash }],
        },
      });
      expect(sr.statusCode).toBe(201);
      const srId = sr.json().id as string;

      const demoCode = await app.inject({ method: 'GET', url: '/demo/sign-code' });
      expect(demoCode.json()).toEqual({ signRequestId: srId, code: DEMO_SIGN_CODE });

      const w1 = await app.inject({
        method: 'POST',
        url: `/sign-requests/${srId}/confirm`,
        payload: { code: '135790' },
      });
      expect(w1.statusCode).toBe(401);
      expect(w1.json().error.details.attemptsLeft).toBe(2);

      const w2 = await app.inject({
        method: 'POST',
        url: `/sign-requests/${srId}/confirm`,
        payload: { code: '135790' },
      });
      expect(w2.statusCode).toBe(401);
      expect(w2.json().error.details.attemptsLeft).toBe(1);

      const w3 = await app.inject({
        method: 'POST',
        url: `/sign-requests/${srId}/confirm`,
        payload: { code: '135790' },
      });
      expect(w3.statusCode).toBe(429);
      expect(w3.json().error.code).toBe('attempts_exceeded');

      //проверяем, что журнал сходится по цепочке хешей и не содержит имен, IBAN, УНП и кодов
      const logPath = app.context.journal.path();
      const text = readFileSync(logPath, 'utf8');
      for (const secret of [
        'Ромашка',
        'Котова',
        DEMO_SIGN_CODE,
        '135790',
        SEED_ACCOUNT_BASE.iban,
        '999000001',
        '999000017',
      ]) {
        expect(text).not.toContain(secret);
      }
      expect(verifyFile(logPath).ok).toBe(true);
    } finally {
      await app.close();
      app.context.close();
    }
  });

  test('панель демо: clock, reject-next, unavailable, reset и песочницы DEMO_MODE=1', async () => {
    const logDir = tempLogDir();
    const ctx = new BankContext({ logDir, demoMode: true, maxSandboxes: 2 });
    const demo = buildDemoBank(ctx);
    const second = buildSecondBank(ctx);
    try {
      //без X-Sandbox-Id в демо-режиме оба банка отвечают sandbox_required / 1004
      const noSbDemo = await demo.inject({ method: 'GET', url: '/accounts/acc_1/balance' });
      expect(noSbDemo.statusCode).toBe(400);
      expect(noSbDemo.json().error.code).toBe('sandbox_required');

      const noSbSecond = await second.inject({
        method: 'GET',
        url: `/api/v1/accounts/${SEED_ACCOUNT_BASE.iban}/balance`,
      });
      expect(noSbSecond.statusCode).toBe(400);
      expect(noSbSecond.json().error.code).toBe('SANDBOX_REQUIRED');

      //в песочнице A ставим состояние batch_signed, песочница B остается в чистом сиде
      await demo.inject({
        method: 'POST',
        url: '/demo/state',
        headers: { 'x-sandbox-id': SANDBOX_A },
        payload: { state: 'batch_signed' },
      });

      const balA = await demo.inject({
        method: 'GET',
        url: '/accounts/acc_1/balance',
        headers: { 'x-sandbox-id': SANDBOX_A },
      });
      expect(balA.json().pending.kopecks).toBe(184000);

      const balB = await demo.inject({
        method: 'GET',
        url: '/accounts/acc_1/balance',
        headers: { 'x-sandbox-id': SANDBOX_B },
      });
      expect(balB.json().pending.kopecks).toBe(0);

      //двигаем часы в песочнице A на 28.11: документы исполняются и приходит 2 400,00 от Альфа-Сервиса
      await demo.inject({
        method: 'POST',
        url: '/demo/clock',
        headers: { 'x-sandbox-id': SANDBOX_A },
        payload: { date: '2026-11-28', time: '11:00' },
      });
      const balAfterClock = await demo.inject({
        method: 'GET',
        url: '/accounts/acc_1/balance',
        headers: { 'x-sandbox-id': SANDBOX_A },
      });
      //3 950,00 − 1 840,00 + 2 400,00 = 4 510,00
      expect(balAfterClock.json().balance.kopecks).toBe(451000);
      expect(balAfterClock.json().pending.kopecks).toBe(0);

      //включаем отказ следующего платежа в песочнице B
      await demo.inject({
        method: 'POST',
        url: '/demo/reject-next',
        headers: { 'x-sandbox-id': SANDBOX_B },
        payload: { code: 'account_closed' },
      });
      const dRes = await demo.inject({
        method: 'POST',
        url: '/drafts',
        headers: { 'x-sandbox-id': SANDBOX_B },
        payload: { accountId: 'acc_1', type: 'invoice', invoiceId: 'inv_23' },
      });
      const d23 = dRes.json();
      const srRes = await demo.inject({
        method: 'POST',
        url: '/sign-requests',
        headers: { 'x-sandbox-id': SANDBOX_B },
        payload: { action: 'sign', documents: [{ id: d23.document.id, hash: d23.hash }] },
      });
      await demo.inject({
        method: 'POST',
        url: `/sign-requests/${srRes.json().id}/confirm`,
        headers: { 'x-sandbox-id': SANDBOX_B },
        payload: { code: DEMO_SIGN_CODE },
      });
      const checkDoc = await demo.inject({
        method: 'GET',
        url: `/documents/${d23.document.id}`,
        headers: { 'x-sandbox-id': SANDBOX_B },
      });
      expect(checkDoc.json().status).toBe('rejected');
      expect(checkDoc.json().rejectReason.code).toBe('account_closed');

      //переключатель unavailable отвечает 503 на обычные запросы, но пускает /demo/unavailable
      await demo.inject({
        method: 'POST',
        url: '/demo/unavailable',
        headers: { 'x-sandbox-id': SANDBOX_B },
        payload: { on: true },
      });
      const unavailRes = await demo.inject({
        method: 'GET',
        url: '/accounts/acc_1/balance',
        headers: { 'x-sandbox-id': SANDBOX_B },
      });
      expect(unavailRes.statusCode).toBe(503);
      await demo.inject({
        method: 'POST',
        url: '/demo/unavailable',
        headers: { 'x-sandbox-id': SANDBOX_B },
        payload: { on: false },
      });
    } finally {
      await Promise.all([demo.close(), second.close()]);
      ctx.close();
    }
  });

  test('Второй банк (API v1): клиенты, балансы, контрагенты, документы и цикл POST -> PATCH -> /sign из архива Хакатон.rar', async () => {
    const app = buildSecondBank({ logDir: tempLogDir() });
    try {
      const clientRes = await app.inject({ method: 'GET', url: '/api/v1/clients/2000000020' });
      expect(clientRes.statusCode).toBe(200);
      expect(clientRes.json().unp).toBe('791006979');
      expect(clientRes.json().accounts).toHaveLength(2);

      const balRes = await app.inject({
        method: 'GET',
        url: '/api/v1/accounts/BY02BPSB30121962750139330010/balance',
      });
      expect(balRes.statusCode).toBe(200);
      expect(balRes.json()).toMatchObject({
        accountNumber: 'BY02BPSB30121962750139330010',
        clientId: 2000000020,
        currency: { code: '933', alphaCode: 'BYN' },
        balance: '24950.00',
      });

      const cpRes = await app.inject({
        method: 'GET',
        url: '/api/v1/clients/2000000020/counterparties?name=%D0%90%D0%BB%D1%8C%D1%84%D0%B0',
      });
      expect(cpRes.statusCode).toBe(200);
      expect(cpRes.json()).toHaveLength(1);
      expect(cpRes.json()[0].counterparty_id).toBe('CP-001');

      const docsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/clients/2000000020/documents?docType=PAYDOCBY',
      });
      expect(docsRes.statusCode).toBe(200);
      expect(docsRes.json()).toHaveLength(6);

      //создание черновика POST -> заполнение PATCH -> подписание /sign
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/clients/2000000020/documents',
        headers: { 'x-idempotency-key': '11111111-1111-4111-8111-111111111111' },
        payload: { docType: 'PAYDOCBY', serviceType: 'MOBILE_CLIENT', customerCreatorId: 30700047 },
      });
      expect(createRes.statusCode).toBe(201);
      const docId = createRes.json().id as number;
      expect(createRes.headers.location).toBe(`/api/v1/clients/2000000020/documents/${docId}`);

      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/clients/2000000020/documents/${docId}`,
        payload: {
          isFavorite: false,
          attributes: [
            { enumName: 'PAYMENT_PURPOSE', value: 'Оплата по договору' },
            { enumName: 'COMMON_COLUMNS_AMOUNT', value: '500.00' },
          ],
        },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json().status.id).toBe(17010);

      const signRes = await app.inject({
        method: 'POST',
        url: `/api/v1/clients/2000000020/documents/${docId}/sign`,
        headers: { 'x-idempotency-key': '22222222-2222-4222-8222-222222222222' },
        payload: { signerId: 30700047, signType: 'OTP_SMS', signature: '482913' },
      });
      expect(signRes.statusCode).toBe(200);
      expect(signRes.json().status.id).toBe(17020);
      expect(signRes.json().status.name).toBe('Принят банком');
    } finally {
      await app.close();
      app.context.close();
    }
  });
});
