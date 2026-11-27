//последний рубеж перед показом ответа: в тексте шаблона не должно быть ни одной цифры и ни одного реквизита.
//все числа обязаны прийти из меток, то есть из банка или из расчета кода. Если цифра появилась
//в тексте, значит шаблон сломан или кто-то собрал ответ в обход render.ts, и ответ мы не показываем
import type { Segment } from './render.ts';

export type VerifyProblem =
  | { code: 'digit_outside_value'; text: string }
  | { code: 'requisite_outside_value'; text: string }
  | { code: 'unresolved_placeholder'; text: string }
  | { code: 'exclamation'; text: string }
  | { code: 'empty_value'; name: string };

export type VerifyResult = { ok: true } | { ok: false; problems: VerifyProblem[] };

//начало белорусского счета по СТБ ISO 13616-1 (docs/sources/01-platezhi/03): BY и две контрольные цифры.
//цифры уже ловит проверка выше, а это страховка от счета, записанного с пробелами или буквой О вместо нуля
const IBAN_START = /\bBY\s?[0-9OО]{2}/i;

export function verify(segments: Segment[]): VerifyResult {
  const problems: VerifyProblem[] = [];
  for (const s of segments) {
    if (s.kind === 'value') {
      if (s.text.trim() === '') problems.push({ code: 'empty_value', name: s.name });
      continue;
    }
    if (/\d/.test(s.text)) problems.push({ code: 'digit_outside_value', text: s.text });
    if (IBAN_START.test(s.text)) problems.push({ code: 'requisite_outside_value', text: s.text });
    if (/[{}]/.test(s.text)) problems.push({ code: 'unresolved_placeholder', text: s.text });
    if (s.text.includes('!')) problems.push({ code: 'exclamation', text: s.text });
  }
  return problems.length ? { ok: false, problems } : { ok: true };
}
