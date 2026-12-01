//форматы денег и дат по AGENTS.md, раздел 11: 1 840,00 BYN с неразрывными пробелами, 23.11.2026, 14:05
import { formatMoney, type Money } from '@vera/domain';

export { formatMoney };
export const NBSP = ' ';

//сумма со знаком для строк выписки: поступление «+», списание «−» (знак минуса, а не дефис)
export function signedMoney(m: Money, direction: 'incoming' | 'outgoing'): string {
  return `${direction === 'incoming' ? '+' : '−'}${formatMoney(m)}`;
}

//сумма без валюты: в карточке счета валюта стоит отдельно мельче
export function moneyNumber(m: Money): string {
  return formatMoney(m).replace(`${NBSP}BYN`, '');
}

const parts = (iso: string) => {
  const [y = '', m = '', d = ''] = iso.slice(0, 10).split('-');
  return { y, m, d };
};

export const dateRu = (iso: string): string => {
  const p = parts(iso);
  return `${p.d}.${p.m}.${p.y}`;
};

export const shortDate = (iso: string): string => {
  const p = parts(iso);
  return `${p.d}.${p.m}`;
};

//время берем из строки банка как есть: банк живет по Минску, а браузер жюри может стоять в другом поясе
export const timeOf = (ts: string): string => ts.slice(11, 16);

//день недели словами берем у браузера, а не из своего списка: Intl знает русские названия
const WEEKDAY = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', timeZone: 'UTC' });
export function weekdayLong(iso: string): string {
  const p = parts(iso);
  const name = WEEKDAY.format(new Date(Date.UTC(Number(p.y), Number(p.m) - 1, Number(p.d))));
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function addDaysIso(iso: string, days: number): string {
  const p = parts(iso);
  const d = new Date(Date.UTC(Number(p.y), Number(p.m) - 1, Number(p.d) + days));
  return d.toISOString().slice(0, 10);
}

export const monthStart = (iso: string): string => `${iso.slice(0, 7)}-01`;

export function monthEnd(iso: string): string {
  const p = parts(iso);
  return new Date(Date.UTC(Number(p.y), Number(p.m), 0)).toISOString().slice(0, 10);
}

//счет группами по 4, как в договоре: BY88 DEMO 3013 0000 …
export const ibanGroups = (iban: string): string => iban.replace(/(.{4})/g, '$1 ').trim();

//инициалы для кружка организации: ИП Котова Анна Викторовна – АК
export function initials(fullName: string): string {
  const [last = '', first = ''] = fullName.split(' ');
  return `${first.charAt(0)}${last.charAt(0)}`;
}
