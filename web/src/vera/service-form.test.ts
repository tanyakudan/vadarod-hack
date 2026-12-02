//тесты формы недостающих параметров для джсоно-укладчиков
import { describe, expect, it } from 'vitest';
import { buildServiceFormSubmission, getServiceFieldSpec } from './service-form.tsx';

describe('service-form', () => {
  it('returns human field specs for known service params', () => {
    expect(getServiceFieldSpec('amount').kind).toBe('number');
    expect(getServiceFieldSpec('currency').kind).toBe('select');
    expect(getServiceFieldSpec('termMonths').label).toContain('Срок');
  });

  it('formats amount + currency + termMonths into parseable continuation text', () => {
    const sub = buildServiceFormSubmission(['amount', 'currency', 'termMonths'], {
      amount: '5000',
      currency: 'BYN',
      termMonths: '12',
    });
    expect(sub.value).toBe('5000 BYN, на 12 месяцев');
  });

  it('formats direction + channel + quantity cleanly', () => {
    const sub = buildServiceFormSubmission(['direction', 'channel', 'quantity'], {
      direction: 'buy',
      channel: 'electronic',
      quantity: '3',
    });
    expect(sub.value).toBe('покупка валюты, электронно, 3 штук');
  });
});
