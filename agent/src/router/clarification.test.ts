//тесты для бага 3, 10 кейсов ClarificationService
import { describe, expect, it } from 'vitest';
import { buildClarification, hasClarificationJargon } from './clarification.js';

describe('clarification (Bug 3: 10 cases)', () => {
  it('1. missing amount only', () => {
    const res = buildClarification({
      distilled_intent: 'transfer',
      missing_params: ['amount'],
      ambiguities: [],
    });
    expect(res.expected_input_type).toBe('amount');
    expect(hasClarificationJargon(res.question)).toBe(false);
  });

  it('2. missing recipient only', () => {
    const res = buildClarification({
      distilled_intent: 'transfer',
      missing_params: ['recipient'],
      ambiguities: [],
    });
    expect(res.expected_input_type).toBe('recipient');
    expect(hasClarificationJargon(res.question)).toBe(false);
  });

  it('3. priority: amount before recipient', () => {
    const res = buildClarification({
      distilled_intent: 'transfer',
      missing_params: ['recipient', 'amount', 'currency'],
      ambiguities: [],
    });
    expect(res.expected_input_type).toBe('amount');
  });

  it('4. priority: recipient before account', () => {
    const res = buildClarification({
      distilled_intent: 'transfer',
      missing_params: ['account', 'recipient'],
      ambiguities: [],
    });
    expect(res.expected_input_type).toBe('recipient');
  });

  it('5. priority: account before currency', () => {
    const res = buildClarification({
      distilled_intent: 'transfer',
      missing_params: ['currency', 'account'],
      ambiguities: [],
    });
    expect(res.expected_input_type).toBe('account');
  });

  it('6. priority: currency before comment with quick replies', () => {
    const res = buildClarification({
      distilled_intent: 'transfer',
      missing_params: ['comment', 'currency'],
      ambiguities: [],
    });
    expect(res.expected_input_type).toBe('currency');
    expect(res.quick_replies).toEqual(['BYN', 'USD', 'EUR', 'RUB']);
  });

  it('7. missing comment only', () => {
    const res = buildClarification({
      distilled_intent: 'transfer',
      missing_params: ['comment'],
      ambiguities: [],
    });
    expect(res.expected_input_type).toBe('comment');
  });

  it('8. ambiguous amount 1,500', () => {
    const res = buildClarification({
      distilled_intent: 'transfer',
      missing_params: ['amount'],
      ambiguities: ['неоднозначная сумма: 1,500'],
    });
    expect(res.expected_input_type).toBe('amount');
    expect(res.quick_replies).toEqual(['1500', '1.50']);
    expect(hasClarificationJargon(res.question)).toBe(false);
  });

  it('9. 3 Sasha candidates -> choice buttons', () => {
    const res = buildClarification({
      distilled_intent: 'transfer',
      missing_params: [],
      ambiguities: [],
      recipient_candidates: [
        { id: '1', name: 'Саша Иванов', detail: 'ИП' },
        { id: '2', name: 'Саша Петров', detail: 'ООО' },
        { id: '3', name: 'Саша Сидоров' },
      ],
    });
    expect(res.expected_input_type).toBe('choice');
    expect(res.quick_replies).toHaveLength(3);
    expect(hasClarificationJargon(res.question)).toBe(false);
  });

  it('10. fallback when nothing missing still asks one human question', () => {
    const res = buildClarification({
      distilled_intent: 'transfer',
      missing_params: [],
      ambiguities: [],
    });
    expect(res.question.length).toBeGreaterThan(5);
    expect(hasClarificationJargon(res.question)).toBe(false);
  });
});
