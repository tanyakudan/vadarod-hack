//тесты для Категории 7 (баги 51-60)
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  assertPinnedModelVersion,
  canStreamBranch,
  compressContextIfNeeded,
  formatAmountSpaced,
  LLM_BRANCH_CONFIG,
  orderRagChunksAntiMiddle,
  selectModelTier,
  stripReasoningTrace,
  validateRagCitations,
  validateStructuredAndSemantic,
  verifyAmountMatchesSourceText,
} from './llm-controls.js';

describe('Category 7: Bugs 51-60 (LLM Specifics)', () => {
  it('Bug 51: compresses context above 80% window and alerts above 90%', () => {
    const msgs = Array.from({ length: 10 }, (_, i) => `msg-${i} ${'а'.repeat(40)}`);
    const res = compressContextIfNeeded(msgs, 120);
    expect(res.compressed).toBe(true);
    expect(res.alertOver90).toBe(true);
    expect(res.messages.length).toBeLessThan(msgs.length);
  });

  it('Bug 52: puts top-1 first and top-2 last (anti-middle)', () => {
    expect(orderRagChunksAntiMiddle(['best', 'second', 'mid1', 'mid2'])).toEqual([
      'best',
      'mid1',
      'mid2',
      'second',
    ]);
  });

  it('Bug 53: formats amounts with spaces and verifies extracted amount against source text', () => {
    expect(formatAmountSpaced(50000)).toBe('50 000');
    expect(verifyAmountMatchesSourceText('Переведи 50 000 Васе', 50000)).toBe(true);
    expect(verifyAmountMatchesSourceText('Переведи 500 Васе', 5000)).toBe(false);
  });

  it('Bug 54 & 55: per-branch temperature=0 for router/extractor + structural/semantic validation', () => {
    expect(LLM_BRANCH_CONFIG.router.temperature).toBe(0);
    expect(LLM_BRANCH_CONFIG.action_extractor.temperature).toBe(0);
    expect(LLM_BRANCH_CONFIG.chitchat.temperature).toBe(0.7);

    const schema = z.object({ answer: z.string() });
    expect(
      validateStructuredAndSemantic(
        { answer: 'Комиссия составляет 0.5%' },
        schema,
        (v) => v.answer,
        ['комиссия', '0.5%'],
      ).ok,
    ).toBe(true);
  });

  it('Bug 56 & 57: rejects :latest model version and routes simple vs complex to model tier', () => {
    expect(() => assertPinnedModelVersion('qwen3:latest')).toThrow();
    expect(() => assertPinnedModelVersion('qwen3:4b-instruct-2507-q4_K_M')).not.toThrow();

    expect(selectModelTier('Какой баланс?').tier).toBe('fast');
    expect(selectModelTier('Сравни три тарифа и спланируй оптимизацию').tier).toBe('reasoning');
  });

  it('Bug 58, 59, 60: strips reasoning trace, enforces citations for numbers, blocks ACTION streaming', () => {
    expect(stripReasoningTrace('<thought>secret</thought>Итоговый ответ')).toBe('Итоговый ответ');
    expect(stripReasoningTrace('Let me think...\nStep 1: check\nКомиссия 1%')).toBe('Комиссия 1%');

    expect(validateRagCitations('Комиссия 2%', []).notFound).toBe(true);
    expect(
      validateRagCitations('Комиссия 2%', [{ title: 'Тарифы 2026', page: 4, chunk_id: 'c1' }]).ok,
    ).toBe(true);

    expect(canStreamBranch('ACTION', true)).toBe(false);
    expect(canStreamBranch('RAG', false)).toBe(false);
    expect(canStreamBranch('RAG', true)).toBe(true);
    expect(canStreamBranch('CHITCHAT', true)).toBe(true);
  });
});
