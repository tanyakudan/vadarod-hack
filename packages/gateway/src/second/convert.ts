//перевод значений между API v1 (Хакатон.rar) и типами @vera/domain:
//строки сумм без float, даты ДД.ММ.ГГГГ и ISO, статусы 17001-17060, проверки и ошибки
import {
  AlreadyExecutedError,
  AlreadyRevokedError,
  AttemptsExceededError,
  BankUnavailableError,
  CodeExpiredError,
  HashMismatchError,
  IdempotencyConflictError,
  InternalError,
  NotDraftError,
  NotFoundError,
  NotSentError,
  PeriodInFutureError,
  RevokeTooLateError,
  RuleBlockedError,
  SandboxRequiredError,
  UnsupportedCurrencyError,
  ValidationFailedError,
  WrongCodeError,
  formatDateRu,
  parseDateRu,
  rejectRefFor,
  ruleRefFor,
  type BankError,
  type DocumentStatus,
  type ErrorDetails,
  type Money,
  type RejectCode,
  type RejectReason,
  type RuleCheck,
  type RuleName,
  type RuleParam,
} from '@vera/domain';
import type { HttpResponse } from '../http.ts';

const DECIMAL_SUM = /^(\d+)\.(\d{2})$/;
const RU_TIME = /^(\d{2}\.\d{2}\.\d{4}) (\d{2}:\d{2}:\d{2})$/;
const INTEGER = /^\d+$/;
const INT_LIST = /^\d+(,\d+)*$/;

//строка с точкой в целые копейки без float (AGENTS.md, правило 9)
export function fromSecondSum(value: string, ccy = '933'): Money {
  if (ccy !== '933' && ccy !== 'BYN') {
    throw new UnsupportedCurrencyError({ details: { ccy } });
  }
  const match = DECIMAL_SUM.exec(value);
  if (!match) throw new InternalError({ details: { reason: 'second_bad_sum' } });
  const kopecks = Number(match[1]) * 100 + Number(match[2]);
  if (!Number.isSafeInteger(kopecks)) {
    throw new InternalError({ details: { reason: 'second_bad_sum' } });
  }
  return { kopecks, currency: 'BYN' };
}

export function toSecondSum(money: Money): string {
  const rub = Math.floor(money.kopecks / 100);
  const kop = String(money.kopecks % 100).padStart(2, '0');
  return `${rub}.${kop}`;
}

export function fromSecondDate(ru: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(ru)) return ru;
  const iso = parseDateRu(ru);
  if (!iso) throw new InternalError({ details: { reason: 'second_bad_date' } });
  return iso;
}

export function toSecondDate(iso: string): string {
  return formatDateRu(iso);
}

export function fromSecondTime(ru: string): string {
  if (/^\d{4}-\d{2}-\d{2}T/.test(ru)) return ru;
  const match = RU_TIME.exec(ru);
  if (!match) throw new InternalError({ details: { reason: 'second_bad_time' } });
  const isoDate = fromSecondDate(match[1] ?? '');
  const time = match[2] ?? '';
  const [h = 99, m = 99, s = 99] = time.split(':').map(Number);
  if (h > 23 || m > 59 || s > 59) {
    throw new InternalError({ details: { reason: 'second_bad_time' } });
  }
  return `${isoDate}T${time}+03:00`;
}

export function toSecondTime(iso: string): string {
  return `${formatDateRu(iso.slice(0, 10))} ${iso.slice(11, 19)}`;
}

export function numericId(prefix: string, id: string): number {
  if (!id.startsWith(prefix)) throw new InternalError({ details: { reason: 'second_bad_id' } });
  const rest = id.slice(prefix.length);
  if (!INTEGER.test(rest)) throw new InternalError({ details: { reason: 'second_bad_id' } });
  return Number(rest);
}

export function withPrefix(prefix: string, id: number): string {
  return `${prefix}${id}`;
}

export function fromCounterpartyId(raw: string): string {
  const m = /^CP-0*(\d+)$/i.exec(raw);
  if (m?.[1]) return `cp_${Number(m[1])}`;
  if (INTEGER.test(raw)) return `cp_${Number(raw)}`;
  return `cp_${raw}`;
}

export function toCounterpartyId(id: string): string {
  return `CP-${String(numericId('cp_', id)).padStart(3, '0')}`;
}

//статусы документов из API v1 (Хакатон.rar)
export const STATUS_ID_TO_DOMAIN: Record<number, DocumentStatus> = {
  17001: 'draft',
  17010: 'draft',
  17015: 'signed',
  17020: 'sent',
  17025: 'accepted',
  17041: 'executed',
  17050: 'rejected',
  17060: 'revoked',
};

export const DOMAIN_TO_STATUS_ID: Record<DocumentStatus, number> = {
  draft: 17010,
  signed: 17015,
  sent: 17020,
  accepted: 17025,
  executed: 17041,
  rejected: 17050,
  revoked: 17060,
};

const RULE_MAP: Record<string, RuleName> = {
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

const LEVEL_MAP = { INFO: 'ok', WARN: 'warn', ERROR: 'block' } as const;

function parseVar(name: string, value: string): [string, RuleParam] {
  if (name === 'lines' || name === 'line_len' || name === 'days') {
    if (!INTEGER.test(value)) throw new InternalError({ details: { reason: 'second_bad_var' } });
    const key =
      name === 'lines' ? 'maxLines' : name === 'line_len' ? 'maxLineLength' : 'duplicateDays';
    return [key, Number(value)];
  }
  if (name === 'shortage') return ['shortage', fromSecondSum(value)];
  if (name === 'tax_items') {
    if (!INT_LIST.test(value)) throw new InternalError({ details: { reason: 'second_bad_var' } });
    return ['taxItemIds', value.split(',').map((n) => `tax_${n}`)];
  }
  if (name === 'tax_due') return ['taxDueDate', fromSecondDate(value)];
  if (name === 'next_bank_day') return ['nextBankDay', fromSecondDate(value)];
  throw new InternalError({ details: { reason: 'second_unknown_var', name } });
}

export type RawValidation = {
  rule: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  code: string | null;
  vars: Record<string, string>;
};

export function fromSecondValidation(raw: RawValidation): RuleCheck {
  const rule = RULE_MAP[raw.rule];
  if (!rule) throw new InternalError({ details: { reason: 'second_unknown_rule' } });
  const params: Record<string, RuleParam> = {};
  for (const [k, v] of Object.entries(raw.vars)) {
    const [mappedKey, mappedValue] = parseVar(k, v);
    params[mappedKey] = mappedValue;
  }
  const reason = raw.code === null ? null : raw.code.toLowerCase();
  return {
    rule,
    result: LEVEL_MAP[raw.level],
    reason,
    ruleRef: ruleRefFor(rule, reason),
    params,
  };
}

const DECLINE_MAP: Record<number, RejectCode> = {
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

const ATTR_TO_FIELD: Record<string, string> = {
  COMMON_COLUMNS_CONTRAGENT_ACCOUNT: 'beneficiary.iban',
  COMMON_COLUMNS_CONTRAGENT_IDENTIFICATION_NUMBER: 'beneficiary.unp',
  COMMON_COLUMNS_CONTRAGENT: 'beneficiary.name',
  COMMON_COLUMNS_CONTRAGENT_BANK_BIC: 'beneficiary.bank.bic',
  COMMON_COLUMNS_CUSTOMER_ACCOUNT: 'payer.iban',
  COMMON_COLUMNS_CUSTOMER_UNP: 'payer.unp',
  COMMON_COLUMNS_AMOUNT: 'amount',
  PAYMENT_PURPOSE: 'purpose',
};

export function fromDecline(raw: {
  no: number;
  field: string | null;
  rawField?: string | null;
}): RejectReason {
  const code = DECLINE_MAP[raw.no] ?? 'unknown';
  const mappedField =
    raw.rawField ?? (raw.field === null ? null : (ATTR_TO_FIELD[raw.field] ?? null));
  return {
    code,
    ruleRef: rejectRefFor(code),
    field: mappedField,
  };
}

//разбор ошибок API v1: поддерживает оба формата из архива (error: { code, message } и { status, error, message })
export function secondError(res: HttpResponse): BankError | null {
  if (res.status >= 200 && res.status < 300) return null;
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    return new BankUnavailableError({ details: { status: res.status } });
  }
  const body =
    res.body && typeof res.body === 'object' ? (res.body as Record<string, unknown>) : null;
  const errObj =
    body?.error && typeof body.error === 'object' ? (body.error as Record<string, unknown>) : null;
  const rawCode =
    (typeof errObj?.code === 'string' ? errObj.code : null) ??
    (typeof body?.code === 'string' ? body.code : null) ??
    '';
  const code = rawCode.toLowerCase();
  const details: ErrorDetails =
    errObj?.details && typeof errObj.details === 'object' ? (errObj.details as ErrorDetails) : {};

  switch (code) {
    case 'validation_failed':
      return new ValidationFailedError({ details });
    case 'period_in_future':
      return new PeriodInFutureError({ details });
    case 'idempotency_conflict':
      return new IdempotencyConflictError({ details });
    case 'sandbox_required':
      return new SandboxRequiredError({ details });
    case 'not_found':
    case 'account_not_found':
    case 'client_not_found':
      return new NotFoundError({ details });
    case 'not_draft':
      return new NotDraftError({ details });
    case 'hash_mismatch':
      return new HashMismatchError({ details });
    case 'revoke_too_late':
      return new RevokeTooLateError({ details });
    case 'already_executed':
      return new AlreadyExecutedError({ details });
    case 'already_revoked':
      return new AlreadyRevokedError({ details });
    case 'not_sent':
      return new NotSentError({ details });
    case 'rule_blocked':
      return new RuleBlockedError({ details });
    case 'wrong_code':
      return new WrongCodeError({ details });
    case 'code_expired':
      return new CodeExpiredError({ details });
    case 'attempts_exceeded':
      return new AttemptsExceededError({ details });
    case 'bank_unavailable':
      return new BankUnavailableError({ details });
    default:
      if (res.status === 404) return new NotFoundError({ details });
      if (res.status === 400) return new ValidationFailedError({ details });
      return new InternalError({ details: { status: res.status, code: rawCode || 'unknown' } });
  }
}
