//ошибки банка как типы, а не HTTP: шлюз превращает ответ банка в класс отсюда, и дальше Вера
//работает с типом (contracts/bank-api.md, раздел 9, AGENTS.md, раздел 10). Текстов для человека здесь нет,
//они живут в agent/src/answers/. В message только технический код, без имен, счетов и УНП
import type { JsonValue } from './canonical.ts';

//коды и HTTP-статусы Демобанка, contracts/bank-api.md, раздел 9
export const API_ERROR_STATUS = {
  validation_failed: 400,
  sandbox_required: 400,
  period_in_future: 400,
  not_found: 404,
  not_draft: 409,
  hash_mismatch: 409,
  not_sent: 409,
  revoke_too_late: 409,
  already_executed: 409,
  already_revoked: 409,
  idempotency_conflict: 409,
  rule_blocked: 422,
  wrong_code: 401,
  code_expired: 410,
  attempts_exceeded: 429,
  bank_unavailable: 503,
  internal: 500,
} as const;
export type ApiErrorCode = keyof typeof API_ERROR_STATUS;
export const API_ERROR_CODES = Object.keys(API_ERROR_STATUS) as ApiErrorCode[];

//этот код банк не присылает, его ставит адаптер Второго банка, если валюта не 933 (second-bank-api.md, раздел 1)
export const GATEWAY_ERROR_CODES = ['unsupported_currency'] as const;
export type BankErrorCode = ApiErrorCode | (typeof GATEWAY_ERROR_CODES)[number];

export type ErrorDetails = { [key: string]: JsonValue };
export type BankErrorInit = { message?: string; details?: ErrorDetails; ruleRef?: string | null };

export abstract class BankError extends Error {
  abstract readonly code: BankErrorCode;
  readonly details: ErrorDetails;
  readonly ruleRef: string | null;

  constructor(init: BankErrorInit = {}) {
    super(init.message ?? '');
    this.name = new.target.name;
    this.details = init.details ?? {};
    this.ruleRef = init.ruleRef ?? null;
  }

  //HTTP-статус для ответа банка. У ошибок шлюза его нет: банк их не отдает
  get httpStatus(): number | null {
    return this.code in API_ERROR_STATUS ? API_ERROR_STATUS[this.code as ApiErrorCode] : null;
  }

  //недоступный банк и сбой в банке Вера переживает одним повтором с тем же ключом (bank-api.md, раздел 9)
  get retryable(): boolean {
    return this.code === 'bank_unavailable' || this.code === 'internal';
  }
}

export class ValidationFailedError extends BankError {
  readonly code = 'validation_failed';
}
export class SandboxRequiredError extends BankError {
  readonly code = 'sandbox_required';
}
export class PeriodInFutureError extends BankError {
  readonly code = 'period_in_future';
}
//в details.resource – чего нет: счета, контрагента, счета к оплате, налога или документа
export class NotFoundError extends BankError {
  readonly code = 'not_found';
}
export class NotDraftError extends BankError {
  readonly code = 'not_draft';
}
export class HashMismatchError extends BankError {
  readonly code = 'hash_mismatch';
}
export class NotSentError extends BankError {
  readonly code = 'not_sent';
}
export class RevokeTooLateError extends BankError {
  readonly code = 'revoke_too_late';
}
export class AlreadyExecutedError extends BankError {
  readonly code = 'already_executed';
}
export class AlreadyRevokedError extends BankError {
  readonly code = 'already_revoked';
}
export class IdempotencyConflictError extends BankError {
  readonly code = 'idempotency_conflict';
}
//в details.rules – какие правила дали block
export class RuleBlockedError extends BankError {
  readonly code = 'rule_blocked';
}
export class WrongCodeError extends BankError {
  readonly code = 'wrong_code';
  //шторка подписи пишет «осталось 2 попытки», число приходит в details
  get attemptsLeft(): number | null {
    const value = this.details.attemptsLeft;
    return typeof value === 'number' ? value : null;
  }
}
export class CodeExpiredError extends BankError {
  readonly code = 'code_expired';
}
export class AttemptsExceededError extends BankError {
  readonly code = 'attempts_exceeded';
}
//и ответ 503, и молчание дольше BANK_TIMEOUT_MS: для Веры это одно и то же
export class BankUnavailableError extends BankError {
  readonly code = 'bank_unavailable';
}
export class InternalError extends BankError {
  readonly code = 'internal';
}
export class UnsupportedCurrencyError extends BankError {
  readonly code = 'unsupported_currency';
}

type ErrorClass<C extends BankErrorCode> = new (init?: BankErrorInit) => BankError & { code: C };

const ERROR_CLASSES: { [C in BankErrorCode]: ErrorClass<C> } = {
  validation_failed: ValidationFailedError,
  sandbox_required: SandboxRequiredError,
  period_in_future: PeriodInFutureError,
  not_found: NotFoundError,
  not_draft: NotDraftError,
  hash_mismatch: HashMismatchError,
  not_sent: NotSentError,
  revoke_too_late: RevokeTooLateError,
  already_executed: AlreadyExecutedError,
  already_revoked: AlreadyRevokedError,
  idempotency_conflict: IdempotencyConflictError,
  rule_blocked: RuleBlockedError,
  wrong_code: WrongCodeError,
  code_expired: CodeExpiredError,
  attempts_exceeded: AttemptsExceededError,
  bank_unavailable: BankUnavailableError,
  internal: InternalError,
  unsupported_currency: UnsupportedCurrencyError,
};

export const BANK_ERROR_CODES = Object.keys(ERROR_CLASSES) as BankErrorCode[];

export function isBankErrorCode(value: unknown): value is BankErrorCode {
  return typeof value === 'string' && value in ERROR_CLASSES;
}

//по коду из ответа банка собирает нужный класс: шлюзу не нужен свой switch на семнадцать веток
export function bankErrorFromCode<C extends BankErrorCode>(code: C, init: BankErrorInit = {}) {
  const ErrorType = ERROR_CLASSES[code];
  return new ErrorType({ message: code, ...init });
}

export function isBankError<C extends BankErrorCode>(
  error: unknown,
  code?: C,
): error is BankError & { code: C } {
  return error instanceof BankError && (code === undefined || error.code === code);
}
