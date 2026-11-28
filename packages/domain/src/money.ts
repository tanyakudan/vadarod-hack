//деньги банка и Веры: целые копейки и валюта. Ни одна сумма не проходит через float
//источник формата на экране: AGENTS.md, раздел 11; в поручении: СПР 2.02-2-2018, поле 72, подполе P19

//храним копейки целым числом: 0,1 + 0,2 в float дают 0,30000000000000004, а банку нужна точность
export type Money = { kopecks: number; currency: 'BYN' };

//валюта в MVP одна: счет ИП в белорусских рублях. СПР, поле 32B, код валюты буквами (В-12)
export const CURRENCY = 'BYN';
//копеек в рубле. Два знака дробной части у BYN: СПР, поле 72, подполе P19, правила формата 19d
export const KOPECKS_PER_RUBLE = 100;
//неразрывный пробел между разрядами и перед валютой, чтобы сумма не рвалась на две строки
const NBSP = '\u00A0';

//сумма из банка не бывает отрицательной: знак операции несет direction (contracts/bank-api.md, раздел 2)
export function isMoney(value: unknown): value is Money {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return m.currency === CURRENCY && isKopecks(m.kopecks);
}

function isKopecks(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

//единственный способ получить Money из числа: дробь, минус и NaN отсекаются здесь, а не в каждом месте
export function money(kopecks: number): Money {
  if (!isKopecks(kopecks)) throw new RangeError(`money_invalid_kopecks: ${kopecks}`);
  return { kopecks, currency: CURRENCY };
}

export const ZERO: Money = Object.freeze(money(0));

export function addMoney(a: Money, b: Money): Money {
  return money(a.kopecks + b.kopecks);
}

export function sumMoney(items: readonly Money[]): Money {
  return items.reduce(addMoney, ZERO);
}

//отрицательных денег не бывает, поэтому «не хватит» считаем отдельно, через shortfall
export function subtractMoney(a: Money, b: Money): Money {
  return money(a.kopecks - b.kopecks);
}

//сколько не хватает до нужной суммы, ноль, если хватает. Так правило резерва говорит «не хватит 200,00 BYN»
export function shortfall(have: Money, need: Money): Money {
  return have.kopecks >= need.kopecks ? ZERO : money(need.kopecks - have.kopecks);
}

export function compareMoney(a: Money, b: Money): -1 | 0 | 1 {
  if (a.kopecks === b.kopecks) return 0;
  return a.kopecks < b.kopecks ? -1 : 1;
}

export function equalMoney(a: Money, b: Money): boolean {
  return a.currency === b.currency && a.kopecks === b.kopecks;
}

function splitRubles(m: Money): { rubles: string; kopecks: string } {
  const rubles = String(Math.trunc(m.kopecks / KOPECKS_PER_RUBLE));
  const kopecks = String(m.kopecks % KOPECKS_PER_RUBLE).padStart(2, '0');
  return { rubles, kopecks };
}

//1 840,00 BYN для экрана и ответов Веры, AGENTS.md, раздел 11
export function formatMoney(m: Money): string {
  const { rubles, kopecks } = splitRubles(m);
  const grouped = rubles.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return `${grouped},${kopecks}${NBSP}${m.currency}`;
}

//1840,00 для поля суммы поручения: формат 19d, запятая и всегда два знака копеек, без разрядов.
//Источник: СПР 2.02-2-2018, поле 72, подполе P19
export function formatAmount19d(m: Money): string {
  const { rubles, kopecks } = splitRubles(m);
  return `${rubles},${kopecks}`;
}

//принимает то, что Вера и банк сами пишут: «1 840,00 BYN», «1840,00», «1 840». Разряды по три цифры
//через обычный или неразрывный пробел. Копеек либо нет, либо ровно две, как в правилах 19d.
//Слова и «полторы тысячи» здесь не разбираем: это работа сверки чисел в agent/src/guards/
const MONEY_TEXT = /^(\d{1,3}(?:[ \u00A0\u202F]\d{3})+|\d+)(?:,(\d{2}))?(?:[ \u00A0\u202F]?BYN)?$/;

export function parseMoney(text: string): Money | null {
  const match = MONEY_TEXT.exec(text.trim());
  if (!match || match[1] === undefined) return null;
  const rubles = Number(match[1].replace(/\D/g, ''));
  const kopecks = match[2] === undefined ? 0 : Number(match[2]);
  const total = rubles * KOPECKS_PER_RUBLE + kopecks;
  return Number.isSafeInteger(total) ? money(total) : null;
}
