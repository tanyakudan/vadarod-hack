//тесты для бага 2, 25 кейсов строгого парсинга ActionParams
import { describe, expect, it } from 'vitest';
import {
  ACTION_EXTRACTOR_SYSTEM_PROMPT,
  ActionParamsSchema,
  extractActionParamsDeterministic,
} from './action-params.js';

describe('action-params (Bug 2: strict schema & 25 cases)', () => {
  it('uses only abstract placeholders in system prompt', () => {
    expect(ACTION_EXTRACTOR_SYSTEM_PROMPT).toContain('<USER_NAME>');
    expect(ACTION_EXTRACTOR_SYSTEM_PROMPT).toContain('<AMOUNT>');
    expect(ACTION_EXTRACTOR_SYSTEM_PROMPT).toContain('<CURRENCY>');
    expect(ACTION_EXTRACTOR_SYSTEM_PROMPT).not.toMatch(/\bИван\b|\bВася\b|\b1000\b/);
  });

  it('rejects extra fields (strict / extra=forbid)', () => {
    const res = ActionParamsSchema.safeParse({
      amount: 100,
      currency: 'BYN',
      recipient_query: 'Вася',
      recipient_card: null,
      comment: null,
      scheduled_at: null,
      unexpected: 'hack',
    });
    expect(res.success).toBe(false);
  });

  it('rejects comment longer than 140 chars', () => {
    const res = ActionParamsSchema.safeParse({
      amount: 100,
      currency: 'BYN',
      recipient_query: 'Вася',
      recipient_card: null,
      comment: 'а'.repeat(141),
      scheduled_at: null,
    });
    expect(res.success).toBe(false);
  });

  const cases: Array<{
    name: string;
    input: string;
    expectedAmount: number | null;
    expectedCurrency: string | null;
    expectAmbiguity?: boolean;
    expectMissing?: string[];
  }> = [
    {
      name: '1. basic transfer',
      input: 'Переведи 500 BYN Васе',
      expectedAmount: 500,
      expectedCurrency: 'BYN',
    },
    {
      name: '2. slang скинь',
      input: 'Скинь 250 Васе',
      expectedAmount: 250,
      expectedCurrency: null,
    },
    {
      name: '3. slang закинь',
      input: 'Закинь 100 USD Пете',
      expectedAmount: 100,
      expectedCurrency: 'USD',
    },
    {
      name: '4. ambiguous 1,500',
      input: 'Переведи 1,500 рублей Васе',
      expectedAmount: null,
      expectedCurrency: null,
      expectAmbiguity: true,
      expectMissing: ['amount'],
    },
    {
      name: '5. ambiguous 2,000',
      input: 'Скинь 2,000 BYN ИП Иванов',
      expectedAmount: null,
      expectedCurrency: 'BYN',
      expectAmbiguity: true,
    },
    {
      name: '6. decimal dot',
      input: 'Переведи 120.50 BYN ИП Иванов',
      expectedAmount: 120.5,
      expectedCurrency: 'BYN',
    },
    {
      name: '7. decimal comma',
      input: 'Переведи 120,50 BYN ИП Иванов',
      expectedAmount: 120.5,
      expectedCurrency: 'BYN',
    },
    {
      name: '8. EUR currency',
      input: 'Отправь 75 EUR Маше',
      expectedAmount: 75,
      expectedCurrency: 'EUR',
    },
    {
      name: '9. RUB currency',
      input: 'Переведи 3000 RUB поставщику',
      expectedAmount: 3000,
      expectedCurrency: 'RUB',
    },
    {
      name: '10. no amount',
      input: 'Переведи Васе',
      expectedAmount: null,
      expectedCurrency: null,
      expectMissing: ['amount'],
    },
    {
      name: '11. no recipient',
      input: 'Переведи 500 BYN',
      expectedAmount: 500,
      expectedCurrency: 'BYN',
      expectMissing: ['recipient'],
    },
    {
      name: '12. neither amount nor recipient',
      input: 'Переведи деньги',
      expectedAmount: null,
      expectedCurrency: null,
      expectMissing: ['amount', 'recipient'],
    },
    {
      name: '13. card number',
      input: 'Закинь 400 на карту 4242 4242 4242 4242',
      expectedAmount: 400,
      expectedCurrency: null,
    },
    {
      name: '14. card without amount',
      input: 'Скинь на карту 5555-5555-5555-5555',
      expectedAmount: null,
      expectedCurrency: null,
      expectMissing: ['amount'],
    },
    {
      name: '15. with comment',
      input: 'Переведи 500 BYN Васе за аренду офиса',
      expectedAmount: 500,
      expectedCurrency: 'BYN',
    },
    {
      name: '16. with scheduled ISO',
      input: 'Переведи 100 BYN Васе 2026-12-10T09:00:00Z',
      expectedAmount: 100,
      expectedCurrency: 'BYN',
    },
    {
      name: '17. dollar sign',
      input: 'Скинь 50 $ Саше',
      expectedAmount: 50,
      expectedCurrency: 'USD',
    },
    {
      name: '18. euro sign',
      input: 'Отправь 80 € Оле',
      expectedAmount: 80,
      expectedCurrency: 'EUR',
    },
    {
      name: '19. company OOO',
      input: 'Оплати 1200 BYN ООО Белпоставка',
      expectedAmount: 1200,
      expectedCurrency: 'BYN',
    },
    {
      name: '20. company IP',
      input: 'Оплати 350.25 BYN ИП Петров А. А.',
      expectedAmount: 350.25,
      expectedCurrency: 'BYN',
    },
    {
      name: '21. zero amount ignored',
      input: 'Переведи 0 BYN Васе',
      expectedAmount: null,
      expectedCurrency: 'BYN',
      expectMissing: ['amount'],
    },
    {
      name: '22. empty input',
      input: '',
      expectedAmount: null,
      expectedCurrency: null,
      expectMissing: ['amount', 'recipient'],
    },
    {
      name: '23. long comment truncated to 140',
      input: `Переведи 10 BYN Васе за ${'x'.repeat(200)}`,
      expectedAmount: 10,
      expectedCurrency: 'BYN',
    },
    {
      name: '24. no default currency',
      input: 'Скинь 999 Васе',
      expectedAmount: 999,
      expectedCurrency: null,
    },
    {
      name: '25. belarusian rubles phrase',
      input: 'Переведи 45 бел. руб. Васе',
      expectedAmount: 45,
      expectedCurrency: 'BYN',
    },
  ];

  it.each(cases)('$name', (tc) => {
    const out = extractActionParamsDeterministic(tc.input);
    expect(out.params.amount).toBe(tc.expectedAmount);
    expect(out.params.currency).toBe(tc.expectedCurrency);
    if (tc.expectAmbiguity) {
      expect(out.ambiguities.length).toBeGreaterThan(0);
    }
    if (tc.expectMissing) {
      for (const m of tc.expectMissing) {
        expect(out.missing_params).toContain(m);
      }
    }
    if (out.params.comment !== null) {
      expect(out.params.comment.length).toBeLessThanOrEqual(140);
    }
  });
});
