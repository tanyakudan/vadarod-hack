//тесты устойчивости 44 джсоно-укладчиков и double-parse к эмоциональным, срочным и разговорным формулировкам
import { describe, expect, it } from 'vitest';
import { stripCommandVerbPurpose } from '../guards/double-parse.ts';
import { buildServiceRequestJson, numberGroundedInText } from './builder.ts';
import { stripConversationalNoise } from './semantic.ts';

describe('emotional, state-adjective & colloquial phrasings', () => {
  it('strips emotional/urgency filler words without losing banking meaning', () => {
    expect(
      stripConversationalNoise('слушай, устал уже, открой мне депозит на 5000 быстренько'),
    ).toBe(', уже, открой мне депозит на 5000');
    expect(stripConversationalNoise('переведи 100 иванову быстро')).toBe('переведи 100 иванову');
    expect(stripConversationalNoise('я в панике, срочно нужна справка об остатке')).toContain(
      'справка об остатке',
    );
  });

  it('ignores urgency adverbs as payment purpose in double-parse', () => {
    expect(stripCommandVerbPurpose('быстро')).toBeNull();
    expect(stripCommandVerbPurpose('срочно')).toBeNull();
    expect(stripCommandVerbPurpose('пожалуйста')).toBeNull();
    expect(stripCommandVerbPurpose('прямо сейчас')).toBeNull();
    expect(stripCommandVerbPurpose('оплата аренды офиса')).toBe('оплата аренды офиса');
  });

  it('matches service builders cleanly even with emotional/noisy phrasing', () => {
    const depText = 'устал уже, открой депозит на 5000 BYN на 6 месяцев быстренько';
    const dep = buildServiceRequestJson(depText, depText);
    expect(dep?.spec.id).toBe('finance.deposit');

    const certText = 'я в панике, срочно нужна справка об остатке на счете';
    const cert = buildServiceRequestJson(certText, certText);
    expect(cert?.spec.id).toBe('rko.certificates_statements');

    const fxText = 'поменяй по-братски 200 долларов срочно';
    const fx = buildServiceRequestJson(fxText, fxText);
    expect(fx?.spec.id).toBe('ved.fx_conversion');
  });

  it('enforces token boundaries and thousand-suffix rules in numberGroundedInText', () => {
    expect(numberGroundedInText(10, 'переведи 1000 рублей')).toBeNull();
    expect(numberGroundedInText(1000, 'переведи 1000 рублей')).toBe(1000);
    expect(numberGroundedInText(1000, 'переведи 1 000 рублей')).toBe(1000);
    expect(numberGroundedInText(5000, 'переведи 5 рублей')).toBeNull();
    expect(numberGroundedInText(5000, 'переведи 5 тыс рублей')).toBe(5000);
    expect(numberGroundedInText(5000, 'переведи 5к рублей')).toBe(5000);
    expect(numberGroundedInText(5000, 'переведи 5k рублей')).toBe(5000);
  });
});
