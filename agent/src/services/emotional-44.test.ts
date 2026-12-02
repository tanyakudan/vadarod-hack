//стресс-аудит всех 44 джсоно-укладчиков в 5 эмоциональных/разговорных/срочных окрасках (220 кейсов)
import { describe, expect, it } from 'vitest';
import { buildServiceRequestJson } from './builder.ts';
import { BANK_SERVICES } from './catalog.ts';
import { stripConversationalNoise } from './semantic.ts';

const EMOTIONAL_STYLES: Array<{ name: string; wrap: (example: string) => string }> = [
  {
    name: 'спешка/паника',
    wrap: (ex) => `Срочно, прямо сейчас, горит! ${ex} быстренько`,
  },
  {
    name: 'усталость/раздражение',
    wrap: (ex) => `Слушай, устал уже, сил нет, блин, ${ex} пожалуйста`,
  },
  {
    name: 'разговорный/панибратский',
    wrap: (ex) => `По-братски, выручай, короче, ${ex}`,
  },
  {
    name: 'вежливый/длинный',
    wrap: (ex) => `Добрый день, очень прошу, если не сложно, ${ex}, заранее спасибо`,
  },
  {
    name: 'тревога/эмоции',
    wrap: (ex) => `Я в шоке, нервничаю, боюсь опоздать, ${ex}, очень надо`,
  },
];

describe('all 44 JSON builders under emotional, urgency & colloquial styles (220 cases)', () => {
  for (const style of EMOTIONAL_STYLES) {
    it(`matches all 44 services under style: ${style.name}`, () => {
      const failures: string[] = [];
      for (const spec of BANK_SERVICES) {
        const base = spec.examples[0] ?? spec.title;
        const noisy = style.wrap(base);
        const denoised = stripConversationalNoise(noisy);
        const built = buildServiceRequestJson(noisy, denoised);
        if (!built || built.spec.id !== spec.id) {
          failures.push(
            `${spec.id}: expected=${spec.id}, got=${built?.spec.id ?? 'null'} (input="${noisy}")`,
          );
        }
      }
      expect(failures).toEqual([]);
    });
  }
});
