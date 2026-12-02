//тесты на Vitest, как весь репозиторий, npm test. assert из node,assert/strict оставлен,
//поэтому при переезде с node,test поменялась только строка импорта test
import { test } from 'vitest';
import assert from 'node:assert/strict';
import templatesJson from './templates.json' with { type: 'json' };
import uiJson from '../../../web/src/copy/ui.json' with { type: 'json' };
import {
  formatMoney,
  placeholders,
  pluralIndex,
  render,
  renderText,
  toPlainText,
  type PlaceholderDef,
  type PlaceholderType,
  type Value,
  type Values,
} from './render.ts';
import { verify } from './verify.ts';

const NBSP = ' ';
//в тестах удобнее писать обычный пробел, а сравнивать с неразрывным
const plain = (s: string) => s.replaceAll(NBSP, ' ');

const allPlaceholders: Record<string, PlaceholderDef> = {
  ...placeholders,
  ...(uiJson.placeholders as Record<string, PlaceholderDef>),
};

//по одному правдоподобному значению на каждый тип метки
const SAMPLE: Record<PlaceholderType, Value> = {
  money: { kopecks: 184000, currency: 'BYN' },
  date: '2026-11-23',
  shortDate: '2026-11-23',
  dateTime: '2026-11-23T14:05',
  count: 3,
  number: 35,
  invoiceRef: '23',
  invoiceList: ['17', '21'],
  docRef: '000215',
  name: 'ООО «Ромашка»',
  requisite: 'BY00DEMO30120000000000000000',
  text: 'налог',
  userText: 'на этой неделе',
  list: [{ label: 'аренда', amount: { kopecks: 65000, currency: 'BYN' } }],
};

function sampleValues(): Values {
  const values: Values = {};
  for (const [name, def] of Object.entries(allPlaceholders)) values[name] = SAMPLE[def.type];
  return values;
}

//все строки файла, кроме служебных разделов
function collectStrings(
  node: unknown,
  path: string[] = [],
  out: [string, string][] = [],
): [string, string][] {
  if (typeof node === 'string') out.push([path.join('.'), node]);
  else if (Array.isArray(node))
    node.forEach((v, i) => collectStrings(v, [...path, String(i)], out));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (
        k.startsWith('$') ||
        k === 'placeholders' ||
        k === 'actions' ||
        k === 'action' ||
        k === 'opens'
      )
        continue;
      collectStrings(v, [...path, k], out);
    }
  }
  return out;
}

test('формы слов после числа по правилам русского языка', () => {
  const forms = ['счет', 'счета', 'счетов'];
  const cases: [number, string][] = [
    [1, 'счет'],
    [2, 'счета'],
    [4, 'счета'],
    [5, 'счетов'],
    [11, 'счетов'],
    [12, 'счетов'],
    [14, 'счетов'],
    [21, 'счет'],
    [22, 'счета'],
    [111, 'счетов'],
    [0, 'счетов'],
  ];
  for (const [n, word] of cases) assert.equal(forms[pluralIndex(n)], word, `для ${n}`);
});

test('сумма: разряды и валюта через неразрывный пробел', () => {
  assert.equal(formatMoney({ kopecks: 184000, currency: 'BYN' }), `1${NBSP}840,00${NBSP}BYN`);
  assert.equal(formatMoney({ kopecks: 500, currency: 'BYN' }), `5,00${NBSP}BYN`);
  assert.equal(formatMoney({ kopecks: 7, currency: 'BYN' }), `0,07${NBSP}BYN`);
  assert.equal(plain(formatMoney({ kopecks: 123456789, currency: 'BYN' })), '1 234 567,89 BYN');
});

test('главный сценарий демо собирается как в flows.md', () => {
  const result = render('commands.draft_batch.proposePlan', {
    count: 3,
    total: { kopecks: 216000, currency: 'BYN' },
    taxDueDate: '2026-11-23',
    taxName: 'налоги',
    shortage: { kopecks: 20000, currency: 'BYN' },
    payNowCount: 2,
    payNowList: ['17', '21'],
    postponedCount: 1,
    postponedList: ['23'],
    postponeDate: '2026-11-28',
    incomingAmount: { kopecks: 240000, currency: 'BYN' },
  });
  assert.ok(result.ok);
  assert.equal(
    plain(toPlainText(result.segments)),
    'Нашла 3 счета на 2 160,00 BYN. Если оплатить все сразу, 23.11 на налоги не хватит 200,00 BYN. ' +
      'Предлагаю сегодня оплатить счета № 17 и № 21, а счет № 23 перенести на 28.11: ' +
      'в этот день ожидается поступление 2 400,00 BYN.',
  );
  assert.deepEqual(verify(result.segments), { ok: true });
});

test('суммы приходят отдельными кусками, чтобы интерфейс нарисовал их чернилами', () => {
  const result = render('commands.get_balance.answerNoTaxes', {
    balance: { kopecks: 395000, currency: 'BYN' },
  });
  assert.ok(result.ok);
  const money = result.segments.filter((s) => s.kind === 'value' && s.type === 'money');
  assert.equal(money.length, 1);
  assert.equal(plain(money[0]?.text ?? ''), '3 950,00 BYN');
});

test('даты и номера в своих форматах', () => {
  const r = renderText('{periodStart} {taxDueDate} {sentAt} {docNo} {invoiceList}', {
    periodStart: '2026-09-01',
    taxDueDate: '2026-11-23',
    sentAt: '2026-11-23T14:05:00Z',
    docNo: '000215',
    invoiceList: ['17', '21', '23'],
  });
  assert.ok(r.ok);
  assert.equal(
    plain(toPlainText(r.segments)),
    '01.09.2026 23.11 23.11 в 14:05 № 000215 № 17, № 21 и № 23',
  );
});

test('без значения ответ не собирается, а не показывает пустое место', () => {
  assert.deepEqual(render('commands.get_balance.answerNoTaxes', {}), {
    ok: false,
    code: 'missing_value',
    name: 'balance',
  });
});

test('сумма не того вида отклоняется: дробные копейки и строка вместо денег', () => {
  assert.equal(render('commands.get_balance.answerNoTaxes', { balance: '3950' }).ok, false);
  assert.equal(
    render('commands.get_balance.answerNoTaxes', { balance: { kopecks: 1.5, currency: 'BYN' } }).ok,
    false,
  );
});

test('неизвестный шаблон и неизвестная метка', () => {
  assert.equal(render('commands.nope.answer', {}).ok, false);
  assert.deepEqual(renderText('{nope}', {}), {
    ok: false,
    code: 'unknown_placeholder',
    name: 'nope',
  });
});

test('каждый шаблон Веры собирается и проходит verify', () => {
  const values = sampleValues();
  for (const [path, text] of collectStrings(templatesJson)) {
    const r = renderText(text, values);
    assert.ok(r.ok, `${path}: ${JSON.stringify(r)}`);
    assert.deepEqual(verify(r.segments), { ok: true }, path);
  }
});

test('каждый текст интерфейса собирается и проходит verify', () => {
  const values = sampleValues();
  for (const [path, text] of collectStrings(uiJson)) {
    const r = renderText(text, values, allPlaceholders);
    assert.ok(r.ok, `${path}: ${JSON.stringify(r)}`);
    assert.deepEqual(verify(r.segments), { ok: true }, path);
  }
});

test('имя с точкой на конце не дает двух точек подряд', () => {
  const res = renderText('Получатель: {counterparty}. Назначение: {purpose}.', {
    counterparty: 'ИП Лис Д. А.',
    purpose: 'Аренда офиса за месяц',
  });
  assert.ok(res.ok);
  assert.equal(
    res.segments.map((s) => s.text).join(''),
    'Получатель: ИП Лис Д. А. Назначение: Аренда офиса за месяц.',
  );
});
