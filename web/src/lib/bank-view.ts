//что экраны банка показывают поверх ответов API: свободная сумма, время банка, текст причины отказа.
//Считаем так же, как Вера в get_balance (contracts/commands.md, раздел 3.1), чтобы главная и Вера не расходились
import { endOfMonth } from '../../../packages/domain/src/dates.ts';
import templates from '../../../agent/src/answers/templates.json' with { type: 'json' };
import type { Balance, Money, PaymentDocument, TaxItem } from './types.ts';

export type FreeAmount = {
  free: Money;
  reserve: Money;
  shortage: Money;
};

const money = (kopecks: number): Money => ({ kopecks, currency: 'BYN' });

//свободно = остаток минус pending минус обязательные платежи с сегодня до конца месяца
export function freeUntilMonthEnd(balance: Balance, taxes: TaxItem[], today: string): FreeAmount {
  const monthEnd = endOfMonth(today);
  const reserve = taxes
    .filter((t) => t.status === 'due' && t.dueDate >= today && t.dueDate <= monthEnd)
    .reduce((sum, t) => sum + t.amount.kopecks, 0);
  const available = Math.max(0, balance.balance.kopecks - balance.pending.kopecks);
  return {
    free: money(Math.max(0, available - reserve)),
    reserve: money(reserve),
    shortage: money(Math.max(0, reserve - available)),
  };
}

//у банка нет отдельного поля времени, берем его из asOf остатка: из 2026-11-23T14:05:03+03:00 получится 14:05
export function bankTime(asOf: string): string {
  return asOf.slice(11, 16);
}

export function purposeText(doc: PaymentDocument): string {
  return doc.purpose.join(' ');
}

type RejectNode = { reason: string; fix: string };
const REJECT_REASONS = templates.rejectReasons as unknown as Record<string, RejectNode | string>;

//тексты причин отказа живут в agent/src/answers/templates.json, ключ – rejectReason.code из банка
export function rejectText(doc: PaymentDocument): string | null {
  const code = doc.rejectReason?.code;
  if (!code) return null;
  const node = REJECT_REASONS[code];
  if (!node || typeof node === 'string') return null;
  return `Банк отклонил: ${node.reason}. Деньги не списаны`;
}

export function initials(fullName: string | null, name: string): string {
  const source = fullName ?? name.replace(/^ИП\s+/, '');
  const [last, first] = source.split(/\s+/);
  return `${first?.[0] ?? ''}${last?.[0] ?? ''}`.toUpperCase();
}
