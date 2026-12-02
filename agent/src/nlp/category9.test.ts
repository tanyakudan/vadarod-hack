//тесты для Категории 9 (баги 69-76)
import { describe, expect, it } from 'vitest';
import {
  detectMajorityLanguage,
  handleNonTextInput,
  isTransferSynonymInLocale,
  matchContactsByName,
  normalizeSpokenNumbers,
  normalizeTyposAndLayout,
  prepareMultiLangRagQuery,
} from './language.js';

describe('Category 9: Bugs 69-76 (Language & Semantics)', () => {
  it('Bugs 69 & 70: morphology, fuzzy typos, transliteration, and homonyms', () => {
    const contacts = [
      'Василий Иванов',
      'Александр Петров',
      'Александра Сидорова',
      'Андрей Смирнов',
    ];
    expect(matchContactsByName('Васе', contacts).recipient_candidates).toEqual(['Василий Иванов']);
    expect(matchContactsByName('Васелий', contacts).recipient_candidates).toEqual([
      'Василий Иванов',
    ]);
    expect(matchContactsByName('Эндрю', contacts).recipient_candidates).toEqual(['Андрей Смирнов']);
    expect(matchContactsByName('Саша', contacts).recipient_candidates).toEqual([
      'Александр Петров',
      'Александра Сидорова',
    ]);
  });

  it('Bug 71: normalizes spoken numbers and slang', () => {
    expect(normalizeSpokenNumbers('переведи пятьсот рублей')).toContain('500');
    expect(normalizeSpokenNumbers('скинь полторы тысячи')).toContain('1500');
    expect(normalizeSpokenNumbers('закинь 5 косарей')).toContain('5000');
    expect(normalizeSpokenNumbers('нужна штука')).toContain('1000');
    expect(normalizeSpokenNumbers('переведи 1.5к')).toContain('1500');
  });

  it('Bug 72 & 73: fixes typos/layout and detects majority language', () => {
    expect(normalizeTyposAndLayout('пиривиди 500')).toBe('переведи 500');
    expect(normalizeTyposAndLayout('ghbdtn')).toBe('привет');

    expect(detectMajorityLanguage('Переведи 500 rubles Васе, please')).toBe('ru');
    expect(detectMajorityLanguage('Send 500 to Vasya')).toBe('en');
  });

  it('Bug 74, 75, 76: handles emoji/voice, preserves chargeback in multi-lang RAG, locale synonyms', () => {
    expect(handleNonTextInput({ text: '🍕🍕🍕' }).handled).toBe(true);
    expect(
      handleNonTextInput({ text: 'переведи 500 Васе', isVoiceTranscript: true }).reply,
    ).toContain('Верно?');
    expect(handleNonTextInput({ isSticker: true }).handled).toBe(true);

    const ml = prepareMultiLangRagQuery('What is the card fee for chargeback?');
    expect(ml.responseLanguage).toBe('en');
    expect(ml.kbQuery).toContain('chargeback');
    expect(ml.kbQuery).toContain('комиссия');

    expect(isTransferSynonymInLocale('скинь', 'by')).toBe(true);
    expect(isTransferSynonymInLocale('send', 'en')).toBe(true);
  });
});
