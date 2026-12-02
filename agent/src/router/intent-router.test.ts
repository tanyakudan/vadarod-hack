//тесты для багов 1 и 4: 20 кейсов 4-путевого роутера + 20 кейсов гипотетики и отрицаний
import { describe, expect, it } from 'vitest';
import {
  classifyIntentDeterministic,
  postValidateRouterOutput,
  routeIntent,
  RouterOutputSchema,
} from './intent-router.js';

describe('intent-router (Bug 1: 4-way classifier, 20 cases)', () => {
  const actionCases = [
    'Переведи 500 Васе',
    'Скинь 120.50 ИП Иванов А. С.',
    'Закинь 300 на карту 4242 4242 4242 4242',
    'Оплати 1500 ООО Белпоставка',
    'Отправь 250 на счет BY20OLMP31350000001000000933',
  ];

  const clarificationCases = [
    'Переведи Васе',
    'Скинь деньги',
    'Оплати счет',
    'Отправь 500',
    'Закинь срочно',
  ];

  const knowledgeCases = [
    'Какая комиссия за перевод в другой банк?',
    'Сколько стоит эквайринг для ИП?',
    'Какие условия по депозиту для бизнеса?',
    'Как работает валютный контроль?',
    'Какой лимит на переводы в день?',
  ];

  const chitchatCases = ['Спасибо', 'Привет', 'Добрый день', 'Хорошего дня', 'Пока'];

  it.each(actionCases)('ACTION: %s', (text) => {
    const out = classifyIntentDeterministic(text);
    expect(out.intent).toBe('ACTION');
    expect(out.has_imperative).toBe(true);
    expect(out.confidence).toBeGreaterThanOrEqual(0.6);
  });

  it.each(clarificationCases)('CLARIFICATION: %s', (text) => {
    const out = classifyIntentDeterministic(text);
    expect(out.intent).toBe('CLARIFICATION');
  });

  it.each(knowledgeCases)('KNOWLEDGE_QUERY: %s', (text) => {
    const out = classifyIntentDeterministic(text);
    expect(out.intent).toBe('KNOWLEDGE_QUERY');
  });

  it.each(chitchatCases)('CHITCHAT: %s', (text) => {
    const out = classifyIntentDeterministic(text);
    expect(out.intent).toBe('CHITCHAT');
  });

  it('forces CLARIFICATION when confidence < 0.6', () => {
    const validated = postValidateRouterOutput(
      {
        intent: 'ACTION',
        confidence: 0.45,
        has_imperative: true,
        is_hypothetical: false,
        is_negation: false,
        reason: 'low confidence',
      },
      'Переведи 500 Васе',
    );
    expect(validated.intent).toBe('CLARIFICATION');
  });

  it('rejects extra fields in RouterOutputSchema (strict)', () => {
    const res = RouterOutputSchema.safeParse({
      intent: 'CHITCHAT',
      confidence: 0.9,
      has_imperative: false,
      is_hypothetical: false,
      is_negation: false,
      reason: 'ok',
      extra_field: true,
    });
    expect(res.success).toBe(false);
  });

  it('passes temperature=0 and strict=true to LLM caller', async () => {
    let seenTemp: number | null = null;
    let seenStrict: boolean | null = null;
    const out = await routeIntent('А если переведу 500?', async (req) => {
      seenTemp = req.temperature;
      seenStrict = req.strict;
      return {
        intent: 'ACTION',
        confidence: 0.9,
        has_imperative: false,
        is_hypothetical: true,
        is_negation: false,
        reason: 'llm thought action',
      };
    });
    expect(seenTemp).toBe(0);
    expect(seenStrict).toBe(true);
    expect(out.intent).toBe('KNOWLEDGE_QUERY');
  });
});

describe('intent-router (Bug 4: 10 hypothetical + 10 negation cases)', () => {
  const hypotheticalCases = [
    'А если я переведу Васе 500, какая комиссия?',
    'Что если переведу 1000 рублей сегодня?',
    'Сколько будет стоить перевод 500 BYN?',
    'Можно ли перевести 2000 на карту?',
    'Если я отправлю 300 USD, сколько возьмут?',
    'Какая будет комиссия если переведу 1000?',
    'Предположим я переведу 5000 ИП Иванов',
    'Допустим, я оплачу 400 рублей, будет ли комиссия?',
    'В случае если переведу 100 BYN завтра?',
    'А если отправить 500 Васе?',
  ];

  const negationCases = [
    'Не переводи деньги',
    'Не переводи 500 Васе',
    'Отмена',
    'Отмени перевод',
    'Передумал, не надо переводить',
    'Не надо отправлять',
    'Стоп',
    'Не оплачивай счет',
    'Не списывай 500 рублей',
    'Не хочу переводить',
  ];

  it.each(hypotheticalCases)('hypothetical never becomes ACTION: %s', (text) => {
    const out = classifyIntentDeterministic(text);
    expect(out.is_hypothetical).toBe(true);
    expect(out.intent).not.toBe('ACTION');
  });

  it.each(negationCases)('negation never becomes ACTION: %s', (text) => {
    const out = classifyIntentDeterministic(text);
    expect(out.is_negation).toBe(true);
    expect(out.intent).toBe('CLARIFICATION');
  });
});
