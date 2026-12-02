//тесты для Категории 6 (баги 41-50)
import { describe, expect, it } from 'vitest';
import {
  AmlService,
  calculateFeeBreakdown,
  canManageStandingOrderViaChat,
  CancelBufferStore,
  checkAccountStatusForTransfer,
  checkPepRecipient,
  formatTransferStatusForUser,
  handleStandingOrderFailure,
  localIsoToUtcIso,
  planBatchTransfers,
  verifyFxQuoteAtConfirm,
} from './compliance-and-ops.js';

describe('Category 6: Bugs 41-50 (Financial Edge Cases)', () => {
  it('Bug 41: AML structuring (2x4500) and velocity (10/hour) trigger HOLD + compliance escalation', () => {
    const aml = new AmlService(['sanctioned-corp']);
    const now = 1_000_000_000;

    const structured = aml.evaluate(
      450_000,
      'rec-1',
      [{ recipientId: 'rec-1', amountMinor: 450_000, timestampMs: now - 60_000 }],
      now,
    );
    expect(structured.action).toBe('HOLD');
    expect(structured.escalateToCompliance).toBe(true);

    const many = Array.from({ length: 10 }, (_, i) => ({
      recipientId: `r-${i}`,
      amountMinor: 10_000,
      timestampMs: now - 10_000,
    }));
    expect(aml.evaluate(10_000, 'r-11', many, now).action).toBe('HOLD');
    expect(aml.evaluate(10_000, 'sanctioned-corp', [], now).action).toBe('HOLD');
  });

  it('Bug 42: PEP recipient blocks auto draft and escalates', () => {
    const pep = checkPepRecipient('pep-1', new Set(['pep-1']));
    expect(pep.isPep).toBe(true);
    expect(pep.allowAutoDraft).toBe(false);
    expect(checkPepRecipient('normal-1', new Set(['pep-1'])).allowAutoDraft).toBe(true);
  });

  it('Bug 43: FROZEN and DECEASED accounts are refused without disclosing reason', () => {
    expect(checkAccountStatusForTransfer('ACTIVE').allowed).toBe(true);
    const frozen = checkAccountStatusForTransfer('FROZEN');
    expect(frozen.allowed).toBe(false);
    expect(frozen.userMessage).not.toMatch(/frozen|арест|заморож/i);
    const deceased = checkAccountStatusForTransfer('DECEASED');
    expect(deceased.allowed).toBe(false);
    expect(deceased.userMessage).not.toMatch(/deceased|умер/i);
  });

  it('Bug 44: 60s cancel buffer works within window and fails after', () => {
    let now = 10_000;
    const store = new CancelBufferStore(() => now);
    store.schedule('tx-1', false, 60_000);
    now += 30_000;
    expect(store.cancel('tx-1').ok).toBe(true);

    store.schedule('tx-2', false, 60_000);
    now += 61_000;
    expect(store.cancel('tx-2').ok).toBe(false);

    store.schedule('tx-urgent', true, 60_000);
    expect(store.cancel('tx-urgent').ok).toBe(false);
  });

  it('Bug 45: all-or-nothing default vs explicit partial confirmation', () => {
    const items = [
      { recipient: 'Вася', amountMinor: 300_000 },
      { recipient: 'Петя', amountMinor: 200_000 },
    ];
    expect(planBatchTransfers(items, 400_000, false).status).toBe('REJECTED_ALL');
    const partial = planBatchTransfers(items, 400_000, true);
    expect(partial.status).toBe('EXECUTED_PARTIAL');
    expect(partial.executed).toHaveLength(1);
  });

  it('Bug 46: fee calculation uses bankers rounding and checks limit on amount+fee', () => {
    const b1 = calculateFeeBreakdown('333', '2.5', '1000');
    expect(b1.fee).toBe('8.32');
    expect(b1.total).toBe('341.32');
    expect(b1.withinLimit).toBe(true);

    const b2 = calculateFeeBreakdown('100', '2.5', '101');
    expect(b2.fee).toBe('2.50');
    expect(b2.withinLimit).toBe(false);
  });

  it('Bug 47: converts user local timezone (Dubai +04:00) to UTC ISO', () => {
    expect(localIsoToUtcIso('2026-12-05T09:00:00+04:00')).toBe('2026-12-05T05:00:00.000Z');
  });

  it('Bug 48: standing order retry policy and chat management restriction', () => {
    expect(canManageStandingOrderViaChat('create')).toBe(true);
    expect(canManageStandingOrderViaChat('edit')).toBe(false);
    expect(canManageStandingOrderViaChat('cancel')).toBe(false);

    const r1 = handleStandingOrderFailure({
      id: 'so-1',
      userId: 'u1',
      recipient: 'Вася',
      amountMinor: 50_000,
      frequency: 'monthly',
      retryPolicy: { maxRetries: 3, retryIntervalHours: 24, onFail: 'notify' },
      retriesUsed: 0,
      status: 'ACTIVE',
    });
    expect(r1.nextAction).toBe('RETRY');
    expect(r1.order.retriesUsed).toBe(1);
  });

  it('Bug 49 & 50: FX quote TTL requote + PENDING_SCREENING status wording', () => {
    expect(verifyFxQuoteAtConfirm({ rate: 3.21, expiresAtMs: 1000 }, 900).ok).toBe(true);
    expect(verifyFxQuoteAtConfirm({ rate: 3.21, expiresAtMs: 1000 }, 1500).ok).toBe(false);

    const screeningMsg = formatTransferStatusForUser('PENDING_SCREENING');
    expect(screeningMsg).toContain('проверку');
    expect(screeningMsg).not.toContain('выполнен');
  });
});
