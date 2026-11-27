//verify должен ловить то, что режим нечестной модели подсунет в ответ в обход шаблона
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verify } from './verify.ts';
import type { Segment } from './render.ts';

const value = (text: string): Segment => ({ kind: 'value', name: 'amount', type: 'money', text });
const text = (t: string): Segment => ({ kind: 'text', text: t });

test('цифры внутри значений из банка разрешены', () => {
  assert.deepEqual(verify([text('Перевести '), value('5,00 BYN'), text('.')]), { ok: true });
});

test('цифра в тексте отклоняется: человек написал 5, а в ответе 50', () => {
  const r = verify([text('Перевести 50 рублей, получатель: '), value('ИП Андреев А. В.')]);
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.problems.some((p) => p.code === 'digit_outside_value'));
});

test('счет в тексте ловится, даже если ноль заменен буквой О', () => {
  const r = verify([text('Счет BY OO DEMO')]);
  assert.ok(!r.ok && r.problems.some((p) => p.code === 'requisite_outside_value'));
});

test('неподставленная метка и восклицательный знак', () => {
  const r = verify([text('Остаток {balance}!')]);
  assert.ok(!r.ok);
  const codes = r.problems.map((p) => p.code);
  assert.ok(codes.includes('unresolved_placeholder'));
  assert.ok(codes.includes('exclamation'));
});

test('пустое значение не показываем', () => {
  const r = verify([text('Получатель: '), value(' ')]);
  assert.ok(!r.ok && r.problems[0]?.code === 'empty_value');
});
