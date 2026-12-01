//форматирование сумм и дат по правилам AGENTS.md, раздел 11
const NBSP = '\u00A0';

export function formatMoney(kopecks: number, currency = 'BYN'): string {
  const sign = kopecks < 0 ? '\u2212' : '';
  const abs = Math.abs(Math.round(kopecks));
  const rub = Math.floor(abs / 100);
  const kop = String(abs % 100).padStart(2, '0');
  const rubStr = String(rub).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return `${sign}${rubStr},${kop}${NBSP}${currency}`;
}

export function formatDate(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}`;
}
