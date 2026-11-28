//имена правил банка, их итоги и источники. Сами правила – функции в bank/src/rules/, а здесь то,
//что нужно и банку, и Вере, и адаптеру Второго банка: источник – свойство правила, а не банка
//(contracts/second-bank-api.md, раздел 2.7)

//contracts/bank-api.md, раздел 7, тот же список – действия журнала в contracts/log-format.md, раздел 3
export const RULE_NAMES = [
  'check_iban',
  'check_bic',
  'check_unp',
  'check_purpose_length',
  'check_payment_code',
  'check_budget_fields',
  'check_balance',
  'check_duplicate',
  'check_tax_reserve',
  'check_bank_day',
  'check_new_counterparty',
  'check_draft_age',
] as const;
export type RuleName = (typeof RULE_NAMES)[number];

//ok – можно, warn – можно с предупреждением, block – нельзя (AGENTS.md, раздел 6, шаг 10)
export const RULE_RESULTS = ['ok', 'warn', 'block'] as const;
export type RuleResult = (typeof RULE_RESULTS)[number];

//так пишется правило без источника: AGENTS.md, правило 5
export const SOURCE_NOT_FOUND = 'источник не найден, сверить на лекции';

//ruleRef в том виде, в каком его присылает Демобанк: contracts/bank-api.md, раздел 4.7, пример ответа.
//Где примера нет, взято из таблицы раздела 7
const RULE_REFS: Readonly<Record<RuleName, string>> = {
  check_iban: 'docs/sources/01-platezhi/06, поле 59',
  check_bic: 'docs/sources/01-platezhi/08',
  check_unp: 'docs/sources/01-platezhi/06, поле 59',
  check_purpose_length: 'docs/sources/01-platezhi/06, поле 70',
  check_payment_code: 'docs/sources/01-platezhi/07, разделы 3-4',
  check_budget_fields: 'docs/sources/01-platezhi/02, п. 9 и 14',
  check_balance: 'docs/sources/01-platezhi/01, п. 22',
  //В-18
  check_duplicate: SOURCE_NOT_FOUND,
  check_tax_reserve: 'docs/sources/03-nalogi/03',
  check_bank_day: 'docs/sources/02-sdbo/13, п. 4.11',
  check_new_counterparty: 'docs/sources/03-nalogi/04',
  check_draft_age: 'docs/sources/01-platezhi/01, п. 9 и 12',
};

//у одного правила разные части стоят на разных источниках: код типа операции – поле 26T СПР (В-15)
const REASON_REFS: Readonly<Partial<Record<string, string>>> = {
  operation_type_missing: 'docs/sources/01-platezhi/06, поле 26T',
};

export function ruleRefFor(rule: RuleName, reason: string | null = null): string {
  return (reason !== null && REASON_REFS[reason]) || RULE_REFS[rule];
}

//коды причин отказа банка, contracts/bank-api.md, раздел 8. Тексты для человека – agent/src/answers/
export const REJECT_CODES = [
  'account_closed',
  'insufficient_funds',
  'format_invalid',
  'security_check_failed',
  'expired',
  'payer_unp_mismatch',
  'unpaid_obligations',
  'aml_info_missing',
  'budget_code_unknown',
  'technical_failure',
  'unknown',
] as const;
export type RejectCode = (typeof REJECT_CODES)[number];

//источник каждой причины, contracts/bank-api.md, раздел 8. У unknown источника нет: банк причину не назвал
const REJECT_REFS: Readonly<Record<RejectCode, string | null>> = {
  account_closed: 'docs/sources/01-platezhi/07, раздел 3',
  insufficient_funds: 'docs/sources/01-platezhi/01, п. 12 и 22',
  format_invalid: 'docs/sources/01-platezhi/01, п. 12',
  security_check_failed: 'docs/sources/01-platezhi/01, п. 12',
  expired: 'docs/sources/01-platezhi/01, п. 9 и 12',
  payer_unp_mismatch: 'docs/sources/01-platezhi/01, п. 12',
  unpaid_obligations: 'docs/sources/01-platezhi/01, п. 12',
  aml_info_missing: 'docs/sources/01-platezhi/01, п. 12',
  budget_code_unknown: 'docs/sources/01-platezhi/02, п. 14',
  technical_failure: 'docs/sources/01-platezhi/01, п. 12',
  unknown: null,
};

export function rejectRefFor(code: RejectCode): string | null {
  return REJECT_REFS[code];
}
