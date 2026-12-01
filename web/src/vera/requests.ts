//что делают кнопки в ответах Веры, которым нужны данные банка: какой документ отзывать или удалять
//и какой просьбой ответить за человека. Чистые функции, их проверяет requests.test.ts
import type { PaymentDocument } from '@vera/domain';
import { displayValues, uiText } from '../lib/copy.ts';
import type { AnswerCard } from '../lib/vera.ts';
import type { BankData } from '../state/bank.tsx';

//в карточке документ назван номером поручения (docNo: 000215), идентификатор берем из банка
export function documentOf(card: AnswerCard, data: BankData | null): PaymentDocument | undefined {
  const docNo = card.values?.docNo;
  if (typeof docNo !== 'string') return undefined;
  return data?.documents.find((d) => d.number === docNo || d.id === docNo);
}

//«Подготовить платеж» у найденного контрагента, просроченного счета или налога и «Показать с 01.09.2026»
//отвечают за человека его словами. Модель разбирает их как обычную просьбу, все проверки на месте.
//Значения берем из карточки, переводим в имена и номера банка, своего текст не добавляет
export function requestFor(action: string, card: AnswerCard, data: BankData | null): string | null {
  const raw = card.values ?? {};
  const values = displayValues(raw, data);
  if (action === 'preparePayment') {
    if (raw.invoice !== undefined) return uiText('requests.payInvoice', values);
    if (raw.taxName !== undefined) return uiText('requests.payTax', values);
    if (raw.counterparty !== undefined) return uiText('requests.payCounterparty', values);
    return null;
  }
  if (action === 'preparePayments') {
    return raw.periodEnd !== undefined
      ? uiText('requests.payInvoicesUntil', values)
      : uiText('requests.payAllInvoices', values);
  }
  if (action === 'showFromHistoryStart') return uiText('requests.statementFromHistory', values);
  return null;
}
