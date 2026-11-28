//разбор сумм словами и цифрами из текста человека и перевод назначения платежа:
//contracts/commands.md, раздел 2 (AmountText и PurposeText)
import { KOPECKS_PER_RUBLE, money, type Money } from '@vera/domain';
import { deanonymize, type LabelMap } from '../privacy/index.ts';

//словарь разговорных и словесных сумм в копейках (contracts/commands.md, раздел 2 и раздел 5)
const WORD_AMOUNTS_KOPECKS: Readonly<Record<string, number>> = {
  один: 100,
  одну: 100,
  два: 200,
  две: 200,
  три: 300,
  четыре: 400,
  пять: 500,
  пятерка: 500,
  пятерку: 500,
  пятерки: 500,
  пятак: 500,
  шесть: 600,
  семь: 700,
  восемь: 800,
  девять: 900,
  десять: 1000,
  десятка: 1000,
  десятку: 1000,
  чирик: 1000,
  двадцать: 2000,
  тридцать: 3000,
  сорок: 4000,
  пятьдесят: 5000,
  полтинник: 5000,
  шестьдесят: 6000,
  семьдесят: 7000,
  восемьдесят: 8000,
  девяносто: 9000,
  сто: 10000,
  сотка: 10000,
  сотку: 10000,
  сотки: 10000,
  сотня: 10000,
  сотню: 10000,
  двести: 20000,
  триста: 30000,
  четыреста: 40000,
  пятьсот: 50000,
  шестьсот: 60000,
  семьсот: 70000,
  восемьсот: 80000,
  девятьсот: 90000,
  тысяча: 100000,
  тысячу: 100000,
  штука: 100000,
  штуку: 100000,
  косарь: 100000,
  'полторы тысячи': 150000,
  'полторы тыс': 150000,
  'две тысячи': 200000,
  'три тысячи': 300000,
  'четыре тысячи': 400000,
  'пять тысяч': 500000,
};

function normalizeSpaces(s: string): string {
  return s
    .toLowerCase()
    .replace(/\u0451/g, 'е')
    .replace(/[\s\u00A0\u202F]+/g, ' ')
    .replace(/\s*(?:бел\.?\s*)?(?:руб(?:лей|ля|ль|\.)?|р\.?|byn)\s*$/i, '')
    .trim();
}

export function isKnownWordAmount(raw: string): boolean {
  const norm = normalizeSpaces(raw);
  return norm in WORD_AMOUNTS_KOPECKS;
}

export function parseAmount(raw: string): Money | null {
  const norm = normalizeSpaces(raw);
  if (!norm) return null;

  const fromDict = WORD_AMOUNTS_KOPECKS[norm];
  if (fromDict !== undefined) return money(fromDict);

  //конструкции вида «5 тысяч», «1,5 тысячи», «2 тыс»
  const thousandMatch = /^(\d+(?:[.,]\d{1,2})?)\s*тыс(?:яч[аиу]?|\.)?$/.exec(norm);
  if (thousandMatch && thousandMatch[1] !== undefined) {
    const parts = thousandMatch[1].replace(',', '.').split('.');
    const intPart = Number(parts[0] ?? '0');
    const fracStr = (parts[1] ?? '').padEnd(3, '0').slice(0, 3);
    const rubles = intPart * 1000 + Number(fracStr);
    const total = rubles * KOPECKS_PER_RUBLE;
    return total > 0 && Number.isSafeInteger(total) ? money(total) : null;
  }

  //число цифрами с разрядами и копейками через запятую или точку: «5», «1 240,50», «85,50», «2 000»
  const numMatch = /^(\d{1,3}(?: \d{3})+|\d+)(?:[.,](\d{1,2}))?$/.exec(norm);
  if (!numMatch || numMatch[1] === undefined) return null;
  const rubles = Number(numMatch[1].replace(/\s+/g, ''));
  const kopRaw = numMatch[2];
  const kopecks = kopRaw === undefined ? 0 : Number(kopRaw.padEnd(2, '0'));
  const total = rubles * KOPECKS_PER_RUBLE + kopecks;
  if (!Number.isSafeInteger(total) || total <= 0) return null;
  return money(total);
}

//PurposeText: метки возвращаются в слова, «за …» превращается в «Оплата за …», первая буква заглавная
export function formatPurposeText(raw: string, labels: LabelMap = {}): string {
  const restored = deanonymize(raw, labels).trim();
  if (!restored) return '';
  if (/^за\s+/i.test(restored)) {
    return `Оплата за ${restored.replace(/^за\s+/i, '')}`;
  }
  return restored.charAt(0).toUpperCase() + restored.slice(1);
}
