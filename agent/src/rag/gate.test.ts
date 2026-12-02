//тесты быстрого pre-RAG классификатора chitchat vs knowledge_query
import { describe, expect, it } from 'vitest';
import { ROUTING_300_DATASET } from '../services/routing-300.dataset.ts';
import { classifyRagGate } from './gate.ts';

describe('pre-RAG классификатор chitchat vs knowledge_query', () => {
  it('относит светскую беседу, прозвища, шутки и бытовой оффтоп к chitchat', () => {
    const chitchatCases = [
      'как к тебе обращаться?',
      'я буду звать тебя оптимус прайм',
      'как настроение сегодня?',
      'расскажи рецепт борща',
      'придумай стих про космического кота',
      'какая завтра погода в Минске?',
      'посоветуй хороший фильм на вечер',
      'ок',
      'понятно, круто',
      'скучно, давай поболтаем',
    ];
    for (const q of chitchatCases) {
      expect(classifyRagGate(q).type, q).toBe('chitchat');
    }
  });

  it('пропускает в knowledge_query все вопросы по базе знаний, Сбер Банку, Вере и личному чату', () => {
    const knowledgeCases = [
      'Кто ты такая?',
      'Какие функции у тебя есть?',
      'Что такое УНП и зачем он нужен?',
      'Какие тарифные пакеты есть в Сбер Банке для ИП?',
      'О чем мы говорили в последних сообщениях?',
      'Сколько я потратил на аренду за все время?',
      'Какой КНП выбрать для ремонта кофемашины?',
      'Что такое овердрафт и как он работает?',
    ];
    for (const q of knowledgeCases) {
      expect(classifyRagGate(q).type, q).toBe('knowledge_query');
    }
  });

  it('не отбрасывает как chitchat ни один из 270 целевых кейсов (220 JSON + 50 RAG) датасета 300', () => {
    for (const tc of ROUTING_300_DATASET) {
      if (tc.expectedRoute === 'json' || tc.expectedRoute === 'rag') {
        expect(classifyRagGate(tc.text).type, `${tc.id}: ${tc.text}`).toBe('knowledge_query');
      }
    }
  });
});
