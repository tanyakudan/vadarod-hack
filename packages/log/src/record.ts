//запись журнала: поля, исполнители, итоги и закрытый список действий – contracts/log-format.md, разделы 1-3.
//Схема строгая: опечатка в action или лишнее поле ломает запись сразу, а не экран «Как получен ответ»
import { z } from 'zod';
import { RULE_NAMES, SOURCE_NOT_FOUND } from '@vera/domain';

//на экране: «Вы», «Модель», «Алгоритм», «Банк», «Интерфейс» (templates.json, log.actors)
export const LOG_ACTORS = ['user', 'llm', 'rules', 'bank', 'ui'] as const;
export type LogActor = (typeof LOG_ACTORS)[number];

//log-format.md, раздел 2, подписи – templates.json, log.results
export const LOG_RESULTS = [
  'ok',
  'warn',
  'block',
  'retry',
  'fail',
  'reject',
  'match',
  'mismatch',
  'rebuild',
  'empty',
  'error',
  'wrong_code',
  'hash_mismatch',
  'too_late',
] as const;
export type LogResult = (typeof LOG_RESULTS)[number];

//log-format.md, раздел 3. Новое действие добавляется сюда вместе с подписью в templates.json, log.actions
export const LOG_ACTIONS = [
  //общая часть каждого запроса
  'request_received',
  'anonymize',
  'parse_plan',
  'check_schema',
  'check_labels',
  'check_verbatim',
  'check_numbers',
  'parse_plan_second',
  'compare_parses',
  'check_injection',
  'llm_tampered',
  //шаги команд
  'resolve_period',
  'get_account',
  'get_balance',
  'get_statement',
  'aggregate_categories',
  'find_counterparties',
  'list_invoices',
  'get_tax_calendar',
  'select_batch',
  'create_draft',
  'delete_draft',
  'find_last_payment',
  'list_documents',
  'get_document',
  'check_revocable',
  'explain_reject',
  'balance_checked',
  'create_schedule',
  'stop_schedule',
  'list_schedules',
  'reminder_set',
  'rag_knp',
  'rag_norm',
  'explain_decision',
  'service_json',
  //проверки правил банка
  ...RULE_NAMES,
  //ответ человеку
  'clarify_shown',
  'clarify_answered',
  'choice_made',
  'render_answer',
  'verify_answer',
  'answer_shown',
  'stopped',
  //подпись и статусы
  'sign_requested',
  'code_sent',
  'code_entered',
  'sign_verified',
  'revoke_document',
  'status_changed',
  'bank_retry',
  //панель демо
  'bank_switched',
  'llm_mode_switched',
  'demo_clock_set',
  'demo_reject_next',
  'demo_reset',
  'demo_state_set',
] as const;
export type LogAction = (typeof LOG_ACTIONS)[number];

//проверки правил банка обязаны назвать источник, остальные шаги – нет
const CHECK_ACTIONS: ReadonlySet<string> = new Set(RULE_NAMES);

//у первой записи файла prevHash – 64 нуля (log-format.md, раздел 4)
export const GENESIS_HASH = '0'.repeat(64);

//r_ и 8 знаков, sb_ и 16 знаков: log-format.md, раздел 1, и bank-api.md, раздел 10.1
export const REQUEST_ID = /^r_[0-9a-f]{8}$/;
export const SANDBOX_ID = /^sb_[0-9a-f]{16}$/;
const HASH = /^[0-9a-f]{64}$/;
const SNAKE_CASE = /^[a-z][a-z0-9_]*$/;

//источник – путь в docs/sources/ или честная пометка, что его нет (AGENTS.md, правило 5)
const RuleRefSchema = z
  .string()
  .refine((v) => v.startsWith('docs/sources/') || v === SOURCE_NOT_FOUND, 'bad ruleRef');

const JsonObjectSchema = z.record(z.string(), z.json());

const fields = {
  ts: z.iso.datetime({ precision: 3 }),
  requestId: z.string().regex(REQUEST_ID),
  step: z.int().min(1),
  actor: z.enum(LOG_ACTORS),
  action: z.enum(LOG_ACTIONS),
  input: JsonObjectSchema,
  output: JsonObjectSchema.optional(),
  result: z.enum(LOG_RESULTS),
  reason: z.string().regex(SNAKE_CASE).optional(),
  ruleRef: RuleRefSchema.optional(),
  sandboxId: z.string().regex(SANDBOX_ID).optional(),
  bank: z.enum(['demo', 'second']).optional(),
  durationMs: z.int().nonnegative(),
  prevHash: z.string().regex(HASH),
};

//bank стоит только у шагов банка и обязателен у них, ruleRef – только у проверок и обязателен у них
function checkPairs(record: { actor: string; action: string; bank?: string; ruleRef?: string }) {
  const bankOk = (record.actor === 'bank') === (record.bank !== undefined);
  const refOk = CHECK_ACTIONS.has(record.action) === (record.ruleRef !== undefined);
  return bankOk && refOk;
}

export const UnsealedRecordSchema = z
  .strictObject(fields)
  .refine(checkPairs, 'bank only for actor bank, ruleRef only for checks');
export const LogRecordSchema = z
  .strictObject({ ...fields, hash: z.string().regex(HASH) })
  .refine(checkPairs, 'bank only for actor bank, ruleRef only for checks');

export type UnsealedRecord = z.infer<typeof UnsealedRecordSchema>;
export type LogRecord = z.infer<typeof LogRecordSchema>;

//что передает код шага: номер, время, запрос и хеши ставит журнал сам
export type StepInput = Omit<
  UnsealedRecord,
  'ts' | 'requestId' | 'step' | 'sandboxId' | 'prevHash'
>;

//куда шлюз и другие части пишут свои шаги, не зная, как устроен журнал запроса
export interface StepSink {
  write(step: StepInput): unknown;
}
