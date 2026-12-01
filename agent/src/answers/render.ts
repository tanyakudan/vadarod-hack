//сборка ответа Веры из шаблона: модель текст не пишет, она здесь вообще не участвует
//на выходе не строка, а куски: текст шаблона отдельно, значения из банка отдельно.
//так verify.ts точно знает, откуда каждая цифра, а интерфейс рисует суммы чернилами
import templatesJson from './templates.json' with { type: 'json' };

//тип денег один на весь репозиторий, отдаем его дальше, чтобы импорты ответов не менялись
import type { Money } from '@vera/domain';
export type { Money };
export type ListItem = { label: string; amount: Money };

export type PlaceholderType =
  | 'money'
  | 'date'
  | 'shortDate'
  | 'dateTime'
  | 'count'
  | 'number'
  | 'invoiceRef'
  | 'invoiceList'
  | 'docRef'
  | 'name'
  | 'requisite'
  | 'text'
  | 'userText'
  | 'list';

export type PlaceholderDef = { type: PlaceholderType; about: string };
export type Value = string | number | Money | string[] | ListItem[];
export type Values = Record<string, Value>;

export type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'value'; name: string; type: PlaceholderType; text: string };

export type RenderResult =
  | { ok: true; segments: Segment[] }
  | {
      ok: false;
      code: 'unknown_template' | 'unknown_placeholder' | 'missing_value' | 'bad_value';
      name: string;
    };

const NBSP = ' ';
const PLACEHOLDER = /\{([A-Za-z]+)(?::([^{}]*))?\}/g;

export const placeholders = templatesJson.placeholders as Record<string, PlaceholderDef>;

//правило русского языка для форм после числа: 1 счет, 3 счета, 5 счетов, 11 счетов, 21 счет
export function pluralIndex(n: number): 0 | 1 | 2 {
  const mod10 = Math.abs(n) % 10;
  const mod100 = Math.abs(n) % 100;
  if (mod10 === 1 && mod100 !== 11) return 0;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 1;
  return 2;
}

//1 840,00 BYN: разряды и валюта через неразрывный пробел, чтобы сумма не рвалась на строки
export function formatMoney(m: Money): string {
  const sign = m.kopecks < 0 ? '−' : '';
  const abs = Math.abs(m.kopecks);
  const rubles = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const kopecks = String(abs % 100).padStart(2, '0');
  return `${sign}${rubles},${kopecks}${NBSP}${m.currency}`;
}

//даты приходят строкой ГГГГ-ММ-ДД из банка: через Date легко съехать на день из-за часового пояса
function dateParts(iso: string): { y: string; m: string; d: string; time: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(iso);
  if (!match) return null;
  //группы года, месяца и дня обязательны в выражении, пустые строки по умолчанию только для типов
  const [, y = '', m = '', d = '', time = ''] = match;
  return { y, m, d, time };
}

function isMoney(v: Value): v is Money {
  return typeof v === 'object' && !Array.isArray(v) && Number.isInteger(v.kopecks);
}

function joinWithAnd(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} и ${items[items.length - 1]}`;
}

//каждый тип форматируется одним способом, иначе одна и та же дата будет выглядеть по-разному
export function formatValue(type: PlaceholderType, v: Value): string | null {
  switch (type) {
    case 'money':
      return isMoney(v) ? formatMoney(v) : null;
    case 'date':
    case 'shortDate':
    case 'dateTime': {
      const p = typeof v === 'string' ? dateParts(v) : null;
      if (!p) return null;
      if (type === 'date') return `${p.d}.${p.m}.${p.y}`;
      if (type === 'shortDate') return `${p.d}.${p.m}`;
      return p.time ? `${p.d}.${p.m} в ${p.time}` : null;
    }
    case 'count':
    case 'number':
      return typeof v === 'number' && Number.isInteger(v) ? String(v) : null;
    case 'invoiceRef':
    case 'docRef':
      return typeof v === 'string' ? `№${NBSP}${v}` : null;
    case 'invoiceList':
      return Array.isArray(v) && v.every((x) => typeof x === 'string')
        ? joinWithAnd((v as string[]).map((x) => `№${NBSP}${x}`))
        : null;
    case 'list':
      return Array.isArray(v) && v.every((x) => typeof x === 'object' && isMoney(x.amount))
        ? (v as ListItem[]).map((x) => `${x.label} – ${formatMoney(x.amount)}`).join(', ')
        : null;
    default:
      return typeof v === 'string' ? v : null;
  }
}

//ищем шаблон по пути вида commands.draft_payment.understood, у шага берем нужную форму: steps.get_balance.done
export function getTemplate(path: string): string | null {
  let node: unknown = templatesJson;
  for (const key of path.split('.')) {
    if (!node || typeof node !== 'object') return null;
    node = (node as Record<string, unknown>)[key];
  }
  if (typeof node === 'string') return node;
  if (node && typeof node === 'object' && typeof (node as { text?: unknown }).text === 'string') {
    return (node as { text: string }).text;
  }
  return null;
}

//defs можно передать свои: интерфейс собирает тексты ui.json тем же способом, но со своими метками
export function renderText(
  template: string,
  values: Values,
  defs: Record<string, PlaceholderDef> = placeholders,
): RenderResult {
  const segments: Segment[] = [];
  let last = 0;
  for (const m of template.matchAll(PLACEHOLDER)) {
    const [whole, name = '', forms] = m;
    const def = defs[name];
    if (!def) return { ok: false, code: 'unknown_placeholder', name };
    const value = values[name];
    if (value === undefined) return { ok: false, code: 'missing_value', name };
    if (m.index > last) segments.push({ kind: 'text', text: template.slice(last, m.index) });
    last = m.index + whole.length;
    if (forms !== undefined) {
      //форма слова – часть текста шаблона, а не значение: цифр в ней нет
      if (typeof value !== 'number') return { ok: false, code: 'bad_value', name };
      const word = forms.split('|')[pluralIndex(value)] ?? '';
      segments.push({ kind: 'text', text: word });
      continue;
    }
    const text = formatValue(def.type, value);
    if (text === null) return { ok: false, code: 'bad_value', name };
    segments.push({ kind: 'value', name, type: def.type, text });
  }
  if (last < template.length) segments.push({ kind: 'text', text: template.slice(last) });
  return { ok: true, segments: mergeText(dropDoubleDots(segments)) };
}

//имя «ИП Лис Д. А.» само кончается точкой, а шаблон ставит свою: «Получатель: {counterparty}.»
//Вторую точку убираем из текста шаблона, значение из банка не трогаем
function dropDoubleDots(segments: Segment[]): Segment[] {
  return segments.map((s, i) => {
    const prev = segments[i - 1];
    if (s.kind !== 'text' || prev?.kind !== 'value' || !prev.text.endsWith('.')) return s;
    return s.text.startsWith('.') ? { ...s, text: s.text.slice(1) } : s;
  });
}

//соседние куски текста склеиваем, чтобы интерфейсу было проще их рисовать
function mergeText(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const s of segments) {
    const prev = out[out.length - 1];
    if (s.kind === 'text' && prev?.kind === 'text') prev.text += s.text;
    else out.push({ ...s });
  }
  return out;
}

export function render(path: string, values: Values): RenderResult {
  const template = getTemplate(path);
  if (template === null) return { ok: false, code: 'unknown_template', name: path };
  return renderText(template, values);
}

export function toPlainText(segments: Segment[]): string {
  return segments.map((s) => s.text).join('');
}
