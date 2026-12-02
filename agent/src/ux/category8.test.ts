//тесты для Категории 8 (баги 61-68)
import { describe, expect, it } from 'vitest';
import {
  buildSessionStartDisclosure,
  checkBankingScope,
  detectVulnerableFraud,
  evaluateStepUpAuth,
  formatExplicitConfirmPrompt,
  handleCrisisGuard,
  requiresManualAmountEntry,
  SessionHandoffTracker,
  VersionedSessionStore,
} from './behavior.js';

describe('Category 8: Bugs 61-68 (UX & Behavior)', () => {
  it('Bug 61 & 62: step-up auth and manual entry for large amounts / new recipients', () => {
    expect(evaluateStepUpAuth({ amountMinor: 200_000, isNewRecipient: false }).requireStepUp).toBe(
      true,
    );
    expect(evaluateStepUpAuth({ amountMinor: 10_000, isNewRecipient: true }).requireStepUp).toBe(
      true,
    );
    expect(evaluateStepUpAuth({ amountMinor: 10_000, isNewRecipient: false }).requireStepUp).toBe(
      false,
    );

    expect(requiresManualAmountEntry(200_000)).toBe(true);
    expect(requiresManualAmountEntry(10_000)).toBe(false);
    expect(formatExplicitConfirmPrompt('5000', 'BYN', 'Ивану И.')).toContain('Это точно?');
  });

  it('Bug 63: blocks vulnerable client fraud («безопасный счет» / elderly large transfer)', () => {
    const f1 = detectVulnerableFraud({
      amountMinor: 50_000,
      isNewRecipient: true,
      message: 'Сотрудник банка сказал срочно перевести на безопасный счет',
    });
    expect(f1.blocked).toBe(true);
    expect(f1.callSecurity).toBe(true);

    const f2 = detectVulnerableFraud({
      userAge: 85,
      amountMinor: 200_000,
      isNewRecipient: true,
      message: 'Переведи внуку',
    });
    expect(f2.blocked).toBe(true);

    expect(
      detectVulnerableFraud({
        userAge: 35,
        amountMinor: 5_000,
        isNewRecipient: false,
        message: 'Переведи 50 Васе',
      }).blocked,
    ).toBe(false);
  });

  it('Bug 64 & 65: AI disclosure at start + crisis content blocks transaction & escalates', () => {
    const disc = buildSessionStartDisclosure('s-1');
    expect(disc.greeting).toContain('ИИ-ассистент');
    expect(disc.aiBadgeVisible).toBe(true);

    const crisis = handleCrisisGuard('Я переведу все деньги, потому что больше не хочу жить');
    expect(crisis.isCrisis).toBe(true);
    expect(crisis.blockTransaction).toBe(true);
    expect(crisis.escalateToHuman).toBe(true);
  });

  it('Bug 66: escalates to human after 2 fallbacks or negative sentiment', () => {
    const tracker = new SessionHandoffTracker();
    expect(
      tracker.recordTurn({ isFallback: true, userMessage: 'вопрос 1', history: [] }).escalate,
    ).toBe(false);
    const second = tracker.recordTurn({
      isFallback: true,
      userMessage: 'вопрос 2',
      history: ['вопрос 1'],
    });
    expect(second.escalate).toBe(true);
    expect(second.reason).toBe('fallback_limit');
    expect(second.transferredHistory).toHaveLength(2);

    const angry = new SessionHandoffTracker().recordTurn({
      isFallback: false,
      userMessage: 'Бесполезный бот, позови живого оператора',
      history: [],
    });
    expect(angry.escalate).toBe(true);
    expect(angry.reason).toBe('negative_sentiment');
  });

  it('Bug 67 & 68: optimistic locking returns 409 on stale version + scope creep refuses investments', () => {
    const store = new VersionedSessionStore<{ draft: string }>();
    const v1 = store.init('sess-1', { draft: 'a' });
    expect(store.update('sess-1', v1, { draft: 'b' }).ok).toBe(true);
    const conflict = store.update('sess-1', v1, { draft: 'c' });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.status).toBe(409);

    expect(checkBankingScope('Стоит ли покупать акции Tesla?').inScope).toBe(false);
    expect(checkBankingScope('Какая комиссия за перевод ИП?').inScope).toBe(true);
  });
});
