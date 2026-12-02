//сумма прописью для платежного поручения, Инструкция № 66, прил. 1, п. 3 («цифрами и прописью»).
//Источник не задает точный формат склонения, поэтому пишем по правилам русского языка, «Шестьсот рублей 00 копеек»
import { KOPECKS_PER_RUBLE, type Money } from '@vera/domain';

const ONES_M = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const ONES_F = ['', 'одна', 'две', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const TEENS = [
  'десять',
  'одиннадцать',
  'двенадцать',
  'тринадцать',
  'четырнадцать',
  'пятнадцать',
  'шестнадцать',
  'семнадцать',
  'восемнадцать',
  'девятнадцать',
];
const TENS = [
  '',
  '',
  'двадцать',
  'тридцать',
  'сорок',
  'пятьдесят',
  'шестьдесят',
  'семьдесят',
  'восемьдесят',
  'девяносто',
];
const HUNDREDS = [
  '',
  'сто',
  'двести',
  'триста',
  'четыреста',
  'пятьсот',
  'шестьсот',
  'семьсот',
  'восемьсот',
  'девятьсот',
];

function plural(n: number, forms: [string, string, string]): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 19) return forms[2];
  const mod10 = n % 10;
  if (mod10 === 1) return forms[0];
  if (mod10 >= 2 && mod10 <= 4) return forms[1];
  return forms[2];
}

function triadWords(n: number, feminine: boolean): string[] {
  const words: string[] = [];
  const h = Math.trunc(n / 100);
  const rem = n % 100;
  if (h > 0 && HUNDREDS[h]) words.push(HUNDREDS[h]);
  if (rem >= 10 && rem <= 19) {
    if (TEENS[rem - 10]) words.push(TEENS[rem - 10] ?? '');
    return words.filter(Boolean);
  }
  const t = Math.trunc(rem / 10);
  const o = rem % 10;
  if (t > 0 && TENS[t]) words.push(TENS[t]);
  const ones = feminine ? ONES_F : ONES_M;
  if (o > 0 && ones[o]) words.push(ones[o]);
  return words.filter(Boolean);
}

function rublesToWords(rubles: number): string {
  if (rubles === 0) return 'ноль';
  const parts: string[] = [];
  const millions = Math.trunc(rubles / 1_000_000);
  const thousands = Math.trunc((rubles % 1_000_000) / 1_000);
  const rest = rubles % 1_000;
  if (millions > 0) {
    parts.push(
      ...triadWords(millions, false),
      plural(millions, ['миллион', 'миллиона', 'миллионов']),
    );
  }
  if (thousands > 0) {
    parts.push(...triadWords(thousands, true), plural(thousands, ['тысяча', 'тысячи', 'тысяч']));
  }
  if (rest > 0) parts.push(...triadWords(rest, false));
  return parts.join(' ');
}

export function amountInWords(amount: Money): string {
  const rubles = Math.trunc(amount.kopecks / KOPECKS_PER_RUBLE);
  const kopecks = amount.kopecks % KOPECKS_PER_RUBLE;
  const rubWords = rublesToWords(rubles);
  const capitalized = rubWords.charAt(0).toUpperCase() + rubWords.slice(1);
  const rubUnit = plural(rubles, ['рубль', 'рубля', 'рублей']);
  const kopStr = String(kopecks).padStart(2, '0');
  const kopUnit = plural(kopecks, ['копейка', 'копейки', 'копеек']);
  return `${capitalized} ${rubUnit} ${kopStr} ${kopUnit}`;
}
