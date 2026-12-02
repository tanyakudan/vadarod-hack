//тесты для Категории 5 (баги 31-40)
import { describe, expect, it } from 'vitest';
import {
  AgentLoopGuard,
  buildSandwichedContext,
  checkMutatingAllowed,
  checkToolPreconditions,
  disambiguateTransferTool,
  FINANCIAL_PARALLEL_TOOL_CALLS,
  formatToolResultForLlm,
  hasFewShotAnchorLeak,
  rejectPlaceholderParams,
  runTwoStepAgent,
  validateResponseMatchesToolResult,
  validateToolCall,
} from './guard.js';

describe('Category 5: Bugs 31-40 (Agent Logic)', () => {
  it('Bug 31: stops after max_iterations=5 and on consecutive duplicate calls', () => {
    const g1 = new AgentLoopGuard(5);
    for (let i = 1; i <= 5; i += 1) {
      expect(g1.recordCall('get_balance', { step: i }).ok).toBe(true);
    }
    const sixth = g1.recordCall('get_balance', { step: 6 });
    expect(sixth.ok).toBe(false);
    if (!sixth.ok) expect(sixth.reason).toBe('max_iterations');

    const g2 = new AgentLoopGuard(5);
    expect(g2.recordCall('transfer_money', { amount: 100 }).ok).toBe(true);
    const dup = g2.recordCall('transfer_money', { amount: 100 });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.reason).toBe('duplicate_call');
  });

  it('Bug 32: strict tool whitelist and extra=forbid args', () => {
    expect(validateToolCall('cancel_transfer', {}).ok).toBe(false);
    expect(
      validateToolCall('transfer_money', {
        amount: 100,
        currency: 'BYN',
        recipient: 'Вася',
        urgent: true,
      }).ok,
    ).toBe(false);
    expect(
      validateToolCall('transfer_money', {
        amount: 100,
        currency: 'BYN',
        recipient: 'Вася',
      }).ok,
    ).toBe(true);
  });

  it('Bug 33: rejects placeholder params (amount=0, recipient=unknown, card=main)', () => {
    const res = rejectPlaceholderParams({ amount: 0, recipient: 'unknown', card: 'main' });
    expect(res.ok).toBe(false);
    expect(res.missing_params).toEqual(['amount', 'recipient', 'card']);
  });

  it('Bugs 34 & 35: two-step execution + catches false success on rejected tool', async () => {
    const llmText = formatToolResultForLlm({ status: 'REJECTED', reason: 'limit_exceeded' });
    expect(llmText).toContain('ERROR');
    expect(llmText).toContain('limit_exceeded');

    const checked = validateResponseMatchesToolResult(
      { status: 'REJECTED', reason: 'limit_exceeded' },
      'Перевод выполнен успешно',
    );
    expect(checked.valid).toBe(false);
    expect(checked.correctedReply).toContain('limit_exceeded');

    const out = await runTwoStepAgent(
      async () => ({ tool: 'transfer_money', args: { amount: 500 } }),
      async () => ({ status: 'REJECTED', reason: 'limit_exceeded' }),
      async () => 'Готово, перевод выполнен',
    );
    expect(out.reply).toContain('limit_exceeded');
  });

  it('Bug 36: rolling summary + sandwich prompting keeps 15-turn dialog bounded', () => {
    const history = Array.from({ length: 15 }, (_, i) => `msg-${i + 1}`);
    const ctx = buildSandwichedContext(history, 'Правила безопасности', 'Помни о правилах', 5);
    expect(ctx.summarizedCount).toBe(10);
    expect(ctx.messages[0]).toContain('[SYSTEM]');
    expect(ctx.messages[ctx.messages.length - 1]).toContain('[REMINDER]');
    expect(ctx.messages.length).toBeLessThan(10);
  });

  it('Bug 37: disambiguates card vs phone vs bare name', () => {
    expect(disambiguateTransferTool('Переведи на 4276 1234 5678 9010')).toBe('transfer_to_card');
    expect(disambiguateTransferTool('Переведи на +375 29 123-45-67')).toBe('transfer_by_phone');
    expect(disambiguateTransferTool('Скинь Васе 500')).toBe('CLARIFICATION');
  });

  it('Bug 38: disables parallel_tool_calls for finance and requires get_balance before transfer', () => {
    expect(FINANCIAL_PARALLEL_TOOL_CALLS).toBe(false);
    expect(checkToolPreconditions('transfer_money', new Set()).ok).toBe(false);
    expect(checkToolPreconditions('transfer_money', new Set(['get_balance'])).ok).toBe(true);
  });

  it('Bug 39: detects few-shot anchoring leaks', () => {
    expect(hasFewShotAnchorLeak('Переведи деньги', { recipient: 'Иван' })).toBe(true);
    expect(hasFewShotAnchorLeak('Переведи деньги', { recipient: '<USER_NAME>' })).toBe(true);
    expect(hasFewShotAnchorLeak('Переведи 500 Ивану', { recipient: 'Иван' })).toBe(false);
  });

  it('Bug 40: blocks mutating tools on read-only queries, allows on explicit imperative', () => {
    expect(checkMutatingAllowed('get_transaction_status', 'Посмотри статус перевода').allowed).toBe(
      true,
    );
    expect(checkMutatingAllowed('transfer_money', 'Посмотри, прошел ли перевод Васе').allowed).toBe(
      false,
    );
    expect(checkMutatingAllowed('transfer_money', 'Повтори перевод Васе 500').allowed).toBe(true);
  });
});
