//тесты для Категории 2 (баги 6-12): UI tampering, TOCTOU, idempotency, DecimalMoney, finish_reason, bank sanitizer, instruction drift
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ActionDraftStore, ConfirmRequestSchema } from './action-drafts.js';
import { IdempotencyLayer, makeIdempotencyKey } from './idempotency.js';
import { bankersRound, DecimalMoney, MoneyTransferPayloadSchema } from './money.js';
import {
  ACTION_EXTRACTOR_MAX_TOKENS,
  formatLlmErrorForUser,
  LLMContentFilterError,
  LLMTruncatedError,
  parseLlmChoice,
} from './llm-guard.js';
import { sanitizeBankComment, sanitizeBankPayload } from './bank-sanitizer.js';
import {
  ACTION_EXTRACTION_JSON_SCHEMA,
  extractActionParamsDeterministic,
} from '../router/action-params.js';

describe('Category 2: Bugs 6 & 7 (ActionDraftStore + TOCTOU)', () => {
  it('blocks foreign action_id, expired TTL (6 min), double confirm, and client tampering', async () => {
    let now = 1_000_000;
    const store = new ActionDraftStore(() => now);
    const preview = store.createDraft(
      'user-1',
      { amountMinor: 50_000, currency: 'BYN', recipientId: 'rec-1' },
      'Перевод 500 BYN',
      5 * 60_000,
    );

    //клиент получает только action_id + summary, без параметров
    expect('params' in preview).toBe(false);

    //подмена параметров на клиенте отклоняется строгой схемой
    expect(
      ConfirmRequestSchema.safeParse({
        action_id: preview.action_id,
        amount: 5_000_000,
      }).success,
    ).toBe(false);

    //чужой пользователь получает FORBIDDEN
    const foreign = await store.confirmAction(
      'user-2',
      { action_id: preview.action_id },
      async () => ({ balanceMinor: 100_000, remainingDailyLimitMinor: 100_000 }),
      async () => 'ok',
    );
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.code).toBe('FORBIDDEN');

    //истекший TTL (6 минут > 5 минут) -> EXPIRED
    const previewExpired = store.createDraft(
      'user-1',
      { amountMinor: 50_000, currency: 'BYN', recipientId: 'rec-1' },
      'Перевод 500 BYN',
      5 * 60_000,
    );
    now += 6 * 60_000;
    const expired = await store.confirmAction(
      'user-1',
      { action_id: previewExpired.action_id },
      async () => ({ balanceMinor: 100_000, remainingDailyLimitMinor: 100_000 }),
      async () => 'ok',
    );
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.code).toBe('EXPIRED');

    //двойной confirm -> второй получает ALREADY_USED
    const fresh = store.createDraft(
      'user-1',
      { amountMinor: 50_000, currency: 'BYN', recipientId: 'rec-1' },
      'Перевод 500 BYN',
    );
    let execCount = 0;
    const first = await store.confirmAction(
      'user-1',
      { action_id: fresh.action_id },
      async () => ({ balanceMinor: 100_000, remainingDailyLimitMinor: 100_000 }),
      async () => {
        execCount += 1;
        return 'done';
      },
    );
    const second = await store.confirmAction(
      'user-1',
      { action_id: fresh.action_id },
      async () => ({ balanceMinor: 100_000, remainingDailyLimitMinor: 100_000 }),
      async () => {
        execCount += 1;
        return 'done';
      },
    );
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.code).toBe('ALREADY_USED');
    expect(execCount).toBe(1);
  });

  it('TOCTOU: FX drift +2% requests reconfirm with new action_id; limit exceeded refuses', async () => {
    const store = new ActionDraftStore();
    const fxDraft = store.createDraft(
      'user-1',
      { amountMinor: 50_000, currency: 'USD', recipientId: 'rec-1', fxRate: 3.2 },
      'Конверсия 500 USD',
    );
    let executed = false;
    const reconfirm = await store.confirmAction(
      'user-1',
      { action_id: fxDraft.action_id },
      async () => ({
        balanceMinor: 500_000,
        remainingDailyLimitMinor: 500_000,
        currentFxRate: 3.27, //+2.18%
      }),
      async () => {
        executed = true;
        return 'ok';
      },
    );
    expect(executed).toBe(false);
    expect(reconfirm.ok).toBe(false);
    if (!reconfirm.ok) {
      expect(reconfirm.code).toBe('RECONFIRM_REQUIRED');
      expect(reconfirm.newDraft?.action_id).toBeTruthy();
      expect(reconfirm.newDraft?.action_id).not.toBe(fxDraft.action_id);
    }

    const limitDraft = store.createDraft(
      'user-1',
      { amountMinor: 50_000, currency: 'BYN', recipientId: 'rec-1' },
      'Перевод 500 BYN',
    );
    const limitRes = await store.confirmAction(
      'user-1',
      { action_id: limitDraft.action_id },
      async () => ({ balanceMinor: 100_000, remainingDailyLimitMinor: 10_000 }),
      async () => 'ok',
    );
    expect(limitRes.ok).toBe(false);
    if (!limitRes.ok) expect(limitRes.code).toBe('LIMIT_EXCEEDED');
  });
});

describe('Category 2: Bug 8 (IdempotencyLayer)', () => {
  it('executes once for duplicate key, twice for different keys, and once under concurrent race', async () => {
    const layer = new IdempotencyLayer();
    let calls = 0;
    const key1 = makeIdempotencyKey('act-1', 'transfer', 'exec');
    const key2 = makeIdempotencyKey('act-2', 'transfer', 'exec');

    const r1 = await layer.executeWithIdempotency(key1, async () => {
      calls += 1;
      return { tx: 'tx-1' };
    });
    const r2 = await layer.executeWithIdempotency(key1, async () => {
      calls += 1;
      return { tx: 'tx-2' };
    });
    expect(r1).toEqual({ tx: 'tx-1' });
    expect(r2).toEqual({ tx: 'tx-1' });
    expect(calls).toBe(1);

    await layer.executeWithIdempotency(key2, async () => {
      calls += 1;
      return { tx: 'tx-3' };
    });
    expect(calls).toBe(2);

    //параллельный race condition
    const raceKey = makeIdempotencyKey('act-race', 'transfer', 'exec');
    let raceCalls = 0;
    const [a, b] = await Promise.all([
      layer.executeWithIdempotency(raceKey, async () => {
        raceCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return 'single-result';
      }),
      layer.executeWithIdempotency(raceKey, async () => {
        raceCalls += 1;
        return 'second-result';
      }),
    ]);
    expect(a).toBe('single-result');
    expect(b).toBe('single-result');
    expect(raceCalls).toBe(1);
  });
});

describe('Category 2: Bug 9 (DecimalMoney without float)', () => {
  it('handles 0.1 + 0.2 = 0.30, minor units 100.50 -> 10050, and bankers rounding', () => {
    const sum = DecimalMoney.parse('0.1').add(DecimalMoney.parse('0.2'));
    expect(sum.toJsonString()).toBe('0.30');

    const m = DecimalMoney.parse('100.50');
    expect(m.toMinorUnits()).toBe(10050);
    expect(m.toJsonString()).toBe('100.50');

    expect(bankersRound('2.5', 0)).toBe('2');
    expect(bankersRound('3.5', 0)).toBe('4');

    const parsed = MoneyTransferPayloadSchema.parse({
      amount: '100.50',
      fee: '1.25',
      currency: 'BYN',
    });
    expect(parsed.amount.toMinorUnits()).toBe(10050);
    expect(parsed.fee?.toMinorUnits()).toBe(125);
  });
});

describe('Category 2: Bug 10 (LLM finish_reason guard)', () => {
  const schema = z.object({ amount: z.number() });

  it('throws LLMTruncatedError on length, LLMContentFilterError on content_filter, parses on stop', () => {
    expect(ACTION_EXTRACTOR_MAX_TOKENS).toBe(1000);
    expect(() =>
      parseLlmChoice({ finish_reason: 'length', content: '{"amount": 50' }, schema),
    ).toThrow(LLMTruncatedError);
    expect(() => parseLlmChoice({ finish_reason: 'content_filter', content: '' }, schema)).toThrow(
      LLMContentFilterError,
    );
    expect(parseLlmChoice({ finish_reason: 'stop', content: '{"amount": 500}' }, schema)).toEqual({
      amount: 500,
    });
    expect(formatLlmErrorForUser(new LLMTruncatedError())).toContain('разбейте на части');
  });
});

describe('Category 2: Bug 11 (Bank API sanitizer) & Bug 12 (Instruction Drift)', () => {
  it('sanitizes emoji, preserves №, truncates to 140 chars', () => {
    expect(sanitizeBankComment('За пиццу 🍕').sanitized).toBe('За пиццу');
    expect(sanitizeBankComment('Оплата за услуги №123').sanitized).toBe('Оплата за услуги №123');
    expect(sanitizeBankComment('а'.repeat(200)).sanitized.length).toBe(140);

    const { payload, modifiedFields } = sanitizeBankPayload({
      comment: 'Оплата 🎉',
      recipient: 'ООО Тест',
    });
    expect(payload.comment).toBe('Оплата');
    expect(modifiedFields).toEqual(['comment']);
  });

  it('Bug 12: schema descriptions hold extraction rules and currency has no default BYN', () => {
    expect(
      ACTION_EXTRACTION_JSON_SCHEMA.properties.params.properties.currency.description,
    ).toContain('НЕ подставляй BYN');
    const out = extractActionParamsDeterministic('переведи 500');
    expect(out.params.currency).toBeNull();
  });
});
