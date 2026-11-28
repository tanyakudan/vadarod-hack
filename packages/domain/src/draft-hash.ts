//хеш черновика: человек подписывает именно ту версию, которую видел (AGENTS.md, правило 2).
//Состав полей и правило – contracts/bank-api.md, раздел 3, «Хеш черновика». Функция одна на весь
//репозиторий: банк считает хеш при создании и при подписи, а Вера и интерфейс только сравнивают его
import { canonicalJson } from './canonical.ts';
import type { PaymentDocument } from './schemas.ts';

//поля, которые меняют деньги или получателя. Номер и дату тоже берем: это другой документ
export type DraftHashInput = Pick<
  PaymentDocument,
  | 'number'
  | 'date'
  | 'amount'
  | 'urgency'
  | 'purpose'
  | 'purposeCode'
  | 'priority'
  | 'charges'
  | 'valueDate'
  | 'budget'
> & {
  payer: Pick<PaymentDocument['payer'], 'iban' | 'unp'>;
  beneficiary: Pick<PaymentDocument['beneficiary'], 'iban' | 'unp' | 'name' | 'fullName'> & {
    bank: Pick<PaymentDocument['beneficiary']['bank'], 'bic'>;
  };
};

//вложенность сохраняем как в документе: payer.iban остается полем iban внутри payer.
//Лишние поля документа отбрасываем, иначе смена статуса меняла бы хеш
export function draftHashPayload(doc: DraftHashInput): DraftHashInput {
  return {
    number: doc.number,
    date: doc.date,
    amount: { kopecks: doc.amount.kopecks, currency: doc.amount.currency },
    urgency: doc.urgency,
    payer: { iban: doc.payer.iban, unp: doc.payer.unp },
    beneficiary: {
      iban: doc.beneficiary.iban,
      unp: doc.beneficiary.unp,
      name: doc.beneficiary.name,
      fullName: doc.beneficiary.fullName,
      bank: { bic: doc.beneficiary.bank.bic },
    },
    purpose: [...doc.purpose],
    purposeCode: doc.purposeCode,
    priority: doc.priority,
    charges: doc.charges,
    valueDate: doc.valueDate,
    budget: doc.budget,
  };
}

//SHA-256 через Web Crypto: он есть и в Node, и в браузере, поэтому пакет домена годится и интерфейсу
export async function draftHash(doc: DraftHashInput): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(draftHashPayload(doc)));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

//на экране хватает первых 8 знаков хеша (contracts/bank-api.md, раздел 3)
export const HASH_SHORT_LENGTH = 8;

export function shortHash(hash: string): string {
  return hash.slice(0, HASH_SHORT_LENGTH);
}
