//перевод формата Второго банка в типы Веры и обратно, contracts/second-bank-api.md, раздел 1,
//«Как адаптер приводит значения». Вера про разницу не знает: это и есть работа адаптера
import type { z } from 'zod';
import {
  InternalError,
  KOPECKS_PER_RUBLE,
  UnsupportedCurrencyError,
  ValidationFailedError,
  bankErrorFromCode,
  isBankDate,
  money,
  nextBankDate,
  parseDateRu,
  formatDateRu,
  rejectRefFor,
  ruleRefFor,
  type BankDay,
  type BankErrorCode,
  type BankInfo,
  type ErrorDetails,
  type DocumentStatus,
  type Money,
  type PurposeCode,
  type RejectCode,
  type RuleCheck,
  type RuleName,
  type RuleParam,
} from '@vera/domain';
import type { HttpResponse } from '../http.ts';
import { SecondError, type SecondValidation } from './schemas.ts';

//источник кода 933 не найден, В-12: принимаем только его и считаем рублями BYN
export const SECOND_CURRENCY = '933';
//вымышленный банк имитации помечен в справочнике как демо (AGENTS.md, раздел 7). Второй банк признака
//demo не присылает, поэтому адаптер узнает демо-банк по БИК
export const DEMO_BIC = 'DEMOBY2X';
export const DEMO_BANK_NAME = 'Демобанк';
//Минск живет по UTC+3 круглый год, без перехода на летнее время: Europe/Minsk из раздела 1
const MINSK_OFFSET = '+03:00';

//рубли и копейки берем из строки целыми числами: parseFloat и деление запрещены (AGENTS.md, правило 9)
export function fromSecondSum(sum: string, ccy: string = SECOND_CURRENCY): Money {
  if (ccy !== SECOND_CURRENCY) throw new UnsupportedCurrencyError({ details: { ccy } });
  const match = /^(\d+)\.(\d{2})$/.exec(sum);
  if (!match) throw new InternalError({ details: { reason: 'second_sum_format' } });
  return money(Number(match[1]) * KOPECKS_PER_RUBLE + Number(match[2]));
}

export function toSecondSum(m: Money): string {
  const rubles = Math.trunc(m.kopecks / KOPECKS_PER_RUBLE);
  return `${rubles}.${String(m.kopecks % KOPECKS_PER_RUBLE).padStart(2, '0')}`;
}

export function fromSecondDate(text: string): string {
  const iso = parseDateRu(text);
  if (iso === null) throw new InternalError({ details: { reason: 'second_date_format' } });
  return iso;
}

export const toSecondDate = formatDateRu;

//"23.11.2026 14:05:03" по Минску → "2026-11-23T14:05:03+03:00"
export function fromSecondTime(text: string): string {
  const [date = '', time = ''] = text.split(' ');
  return `${fromSecondDate(date)}T${time}${MINSK_OFFSET}`;
}

export function toSecondTime(timestamp: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(timestamp);
  if (!match || match[1] === undefined)
    throw new InternalError({ details: { reason: 'timestamp_format' } });
  return `${formatDateRu(match[1])} ${match[2]}`;
}

//числа Второго банка и идентификаторы Веры: 31 ↔ cp_31. В имитации числа совпадают с сидом Демобанка
export function withPrefix(prefix: string, id: number): string {
  return `${prefix}${id}`;
}

export function numericId(prefix: string, id: string): number {
  const match = new RegExp(`^${prefix}(\\d+)$`).exec(id);
  if (!match) throw new ValidationFailedError({ details: { reason: 'second_id_format', prefix } });
  return Number(match[1]);
}

export const partyStatus = (type: 'IP' | 'UL') => (type === 'IP' ? 'ip' : 'legal');
export const toPartyType = (status: 'ip' | 'legal') => (status === 'ip' ? 'IP' : 'UL');

export function bankInfo(bic: string, name: string): BankInfo {
  return { bic, name, demo: bic === DEMO_BIC };
}

//три поля кода назначения один к одному. Без КНП кода нет: его выбирает человек, а не модель
export function fromSecondPurposeCode(
  kind: string | null,
  sign: '0' | '1' | null,
  knp: string | null,
): PurposeCode | null {
  return sign === null || knp === null ? null : { paymentKind: kind, sign, knp };
}

export function toSecondPurposeCode(code: PurposeCode) {
  return { pay_kind: code.paymentKind, pay_sign: code.sign, knp: code.knp };
}

//банковский день в ответе на /v2/accounts не приходит (вопрос в отчете С16). Адаптер считает его
//по часам банка из /v2/balances, BANK_DAY_END и выходным субботе и воскресенью (bank-api.md, раздел 5.1)
export function bankDayAt(bankTime: string, dayEnd: string): BankDay {
  const [date = '', time = ''] = bankTime.split('T');
  const isOpen = isBankDate(date) && time.slice(0, 5) < dayEnd;
  return { date, end: dayEnd, isOpen, next: nextBankDate(date) };
}

//статусы документа, раздел 2.8
export const STATE_TO_STATUS = {
  NEW: 'draft',
  SIGNED: 'signed',
  IN_BANK: 'sent',
  ACCEPTED: 'accepted',
  DONE: 'executed',
  DECLINED: 'rejected',
  RECALLED: 'revoked',
} as const satisfies Record<string, DocumentStatus>;

export const STATUS_TO_STATE = Object.fromEntries(
  Object.entries(STATE_TO_STATUS).map(([state, status]) => [status, state]),
) as Record<DocumentStatus, keyof typeof STATE_TO_STATUS>;

//имена правил, раздел 2.7. BANK_DAY в таблице контракта нет, имя взято по образцу (вопрос в отчете С16)
const RULES: Record<string, RuleName> = {
  IBAN: 'check_iban',
  BIC: 'check_bic',
  UNP: 'check_unp',
  DETAILS_LEN: 'check_purpose_length',
  KNP: 'check_payment_code',
  BUDGET: 'check_budget_fields',
  FUNDS: 'check_balance',
  DUPLICATE: 'check_duplicate',
  TAX_RESERVE: 'check_tax_reserve',
  BANK_DAY: 'check_bank_day',
  NEW_PARTNER: 'check_new_counterparty',
  AGE: 'check_draft_age',
};
const LEVELS = { INFO: 'ok', WARN: 'warn', ERROR: 'block' } as const;

//vars – строки. Известные имена и типы из раздела 2.7: lines, line_len, days. Остальные имена в контракте
//не названы (вопрос в отчете С16), их приводим по тому же образцу
type VarRule = { key: string; kind: 'int' | 'money' | 'date' | 'taxIds' | 'string' };
const VARS: Record<string, VarRule> = {
  lines: { key: 'maxLines', kind: 'int' },
  line_len: { key: 'maxLineLength', kind: 'int' },
  days: { key: 'duplicateDays', kind: 'int' },
  shortage: { key: 'shortage', kind: 'money' },
  tax_items: { key: 'taxItemIds', kind: 'taxIds' },
  tax_due: { key: 'taxDueDate', kind: 'date' },
  next_bank_day: { key: 'nextBankDay', kind: 'date' },
};

function convertVar(rule: VarRule, value: string): RuleParam {
  switch (rule.kind) {
    case 'int':
      if (!/^\d+$/.test(value))
        throw new InternalError({ details: { reason: 'second_var_format' } });
      return Number(value);
    case 'money':
      return fromSecondSum(value);
    case 'date':
      return fromSecondDate(value);
    case 'taxIds':
      return value.split(',').map((id) => withPrefix('tax_', Number(id.trim())));
    case 'string':
      return value;
  }
}

const camel = (key: string) => key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

export function fromSecondValidation(v: z.infer<typeof SecondValidation>): RuleCheck {
  const rule = RULES[v.rule];
  if (rule === undefined)
    throw new InternalError({ details: { reason: 'second_rule_unknown', rule: v.rule } });
  //коды совпадают с reason Демобанка, только в верхнем регистре: AFTER_PAYMENT_BELOW_TAX
  const reason = v.code === null ? null : v.code.toLowerCase();
  const params: Record<string, RuleParam> = {};
  for (const [name, value] of Object.entries(v.vars)) {
    const varRule = VARS[name] ?? { key: camel(name), kind: 'string' };
    params[varRule.key] = convertVar(varRule, value);
  }
  //ruleRef Второй банк не присылает: источник – свойство правила, а не банка (раздел 2.7)
  return { rule, result: LEVELS[v.level], reason, ruleRef: ruleRefFor(rule, reason), params };
}

//причины отказа, раздел 5. Любой другой номер – unknown
const DECLINES: Record<number, RejectCode> = {
  11: 'account_closed',
  12: 'insufficient_funds',
  13: 'format_invalid',
  14: 'security_check_failed',
  15: 'expired',
  16: 'payer_unp_mismatch',
  17: 'unpaid_obligations',
  18: 'aml_info_missing',
  19: 'budget_code_unknown',
  20: 'technical_failure',
};

export function fromDeclineNo(no: number): RejectCode {
  return DECLINES[no] ?? 'unknown';
}

export const DECLINE_NOS = Object.fromEntries(
  Object.entries(DECLINES).map(([no, code]) => [code, Number(no)]),
) as Partial<Record<RejectCode, number>>;

//поле отказа – путь Второго банка по номерам полей СПР, раздел 2.8: f59.acc → beneficiary.iban
const DECLINE_FIELDS: Record<string, string> = {
  'f59.acc': 'beneficiary.iban',
  'f59.inn': 'beneficiary.unp',
  'f59.name': 'beneficiary.name',
  'f59.fio': 'beneficiary.fullName',
  'f57d.bic': 'beneficiary.bank.bic',
  'f50k.acc': 'payer.iban',
  'f50k.unp': 'payer.unp',
  'f52d.bic': 'payer.bank.bic',
  'f32b.sum': 'amount',
  f70: 'purpose',
  f26t: 'budget.operationTypeCode',
  'f77b.kpb': 'budget.budgetPaymentCode',
};

export function fromDecline(decline: { no: number; field: string | null }) {
  const code = fromDeclineNo(decline.no);
  const field = decline.field === null ? null : (DECLINE_FIELDS[decline.field] ?? null);
  return { code, ruleRef: rejectRefFor(code), field };
}

//коды ошибок, раздел 6. 2201 здесь нет: для выписки это не ошибка, его разбирает сам адаптер
const ERRORS: Record<number, BankErrorCode> = {
  1001: 'validation_failed',
  1002: 'period_in_future',
  1003: 'idempotency_conflict',
  2001: 'not_found',
  3101: 'not_draft',
  3103: 'hash_mismatch',
  3104: 'revoke_too_late',
  3105: 'already_executed',
  3106: 'already_revoked',
  3107: 'not_sent',
  3201: 'rule_blocked',
  4101: 'wrong_code',
  4102: 'code_expired',
  4103: 'attempts_exceeded',
  5001: 'bank_unavailable',
};
//номер ошибки «период раньше открытия счета», раздел 2.3
export const ERR_BEFORE_OPENED = 2201;

export function secondErrorNo(body: unknown): number | null {
  const parsed = SecondError.safeParse(body);
  return parsed.success ? parsed.data.err.no : null;
}

//ошибка у Второго банка приходит и с HTTP 200, поэтому поле err проверяем до схемы ответа (раздел 1)
export function secondError(res: HttpResponse): Error | null {
  //сбой самого банка – HTTP 502 или 503, тело может быть пустым
  if (res.status === 502 || res.status === 503) return bankErrorFromCode('bank_unavailable');
  const parsed = SecondError.safeParse(res.body);
  if (parsed.success) {
    const { no, tries } = parsed.data.err;
    const code = ERRORS[no] ?? 'internal';
    const details: ErrorDetails =
      code === 'wrong_code' && tries !== undefined ? { attemptsLeft: tries } : { no };
    return bankErrorFromCode(code, { details });
  }
  return res.status === 200
    ? null
    : bankErrorFromCode('internal', { details: { status: res.status } });
}
