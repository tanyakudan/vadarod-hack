//даты банка и Веры. В данных ISO 8601 (2026-11-23), на экране и в поручении ДД.ММ.ГГГГ:
//contracts/README.md, «Общие соглашения». Считаем по календарю, без часовых поясов

export type IsoDate = string;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const RU_DATE = /^(\d{2})\.(\d{2})\.(\d{4})$/;
const MS_PER_DAY = 86_400_000;

//31.11 и 29.02 не в високосный год проходят по шаблону, поэтому сверяем с настоящим календарем
function isRealDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function isIsoDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  return m !== null && isRealDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

//23.11.2026 для экрана и поручения, Инструкция № 66, прил. 1, п. 1
export function formatDateRu(iso: IsoDate): string {
  const m = ISO_DATE.exec(iso);
  if (!m) throw new RangeError(`date_invalid: ${iso}`);
  return `${m[3]}.${m[2]}.${m[1]}`;
}

//обратный разбор ДД.ММ.ГГГГ: так даты присылает Второй банк (contracts/second-bank-api.md, раздел 1)
export function parseDateRu(text: string): IsoDate | null {
  const m = RU_DATE.exec(text);
  if (!m || !isRealDate(Number(m[3]), Number(m[2]), Number(m[1]))) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function toUtc(iso: IsoDate): Date {
  if (!isIsoDate(iso)) throw new RangeError(`date_invalid: ${iso}`);
  return new Date(`${iso}T00:00:00Z`);
}

export function addDays(iso: IsoDate, days: number): IsoDate {
  return new Date(toUtc(iso).getTime() + days * MS_PER_DAY).toISOString().slice(0, 10);
}

//0 – воскресенье, 6 – суббота, как у Date
export function dayOfWeek(iso: IsoDate): number {
  return toUtc(iso).getUTCDay();
}

//выходные имитации – суббота и воскресенье, праздники в нее не входят: contracts/bank-api.md, раздел 5.1
export function isBankDate(iso: IsoDate): boolean {
  const day = dayOfWeek(iso);
  return day !== 0 && day !== 6;
}

//следующий банковский день после этой даты: туда уходит документ, поступивший после окончания дня
export function nextBankDate(iso: IsoDate): IsoDate {
  let next = addDays(iso, 1);
  while (!isBankDate(next)) next = addDays(next, 1);
  return next;
}

//последний день месяца: до него считается резерв на обязательные платежи (AGENTS.md, раздел 7)
export function endOfMonth(iso: IsoDate): IsoDate {
  const d = toUtc(iso);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}
