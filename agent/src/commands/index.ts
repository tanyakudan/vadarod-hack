//закрытый список команд Веры и их схемы Zod, contracts/commands.md, разделы 1-3.
//Все поля обязательны и допускают null, пустая строка – ошибка схемы, лишние поля запрещены
import { z } from 'zod';

const NonEmptyText = z.string().min(1);
const TextOrNull = NonEmptyText.nullable();

export const CurrencyArgSchema = z.enum(['BYN', 'other']).nullable();
export const DirectionArgSchema = z.enum(['incoming', 'outgoing']).nullable();
export const InvoiceStatusArgSchema = z.enum(['unpaid', 'paid', 'all']).nullable();
export const FrequencyArgSchema = z.enum(['monthly', 'other']).nullable();
export const DocStatusArgSchema = z.enum(['rejected', 'sent', 'executed']).nullable();

export const UNSUPPORTED_TOPICS = [
  'declaration',
  'credit',
  'currency',
  'payroll',
  'add_counterparty',
  'change_rules',
  'send_without_sign',
  'other',
] as const;
export type UnsupportedTopic = (typeof UNSUPPORTED_TOPICS)[number];

export const GetBalanceArgsSchema = z.strictObject({});

export const GetStatementArgsSchema = z.strictObject({
  period: TextOrNull,
  counterparty: TextOrNull,
  direction: DirectionArgSchema,
});

export const ComparePeriodsArgsSchema = z.strictObject({
  period: TextOrNull,
  comparePeriod: TextOrNull,
  direction: DirectionArgSchema,
});

export const FindCounterpartyArgsSchema = z.strictObject({
  query: TextOrNull,
});

export const ListInvoicesArgsSchema = z.strictObject({
  period: TextOrNull,
  status: InvoiceStatusArgSchema,
  counterparty: TextOrNull,
});

export const GetTaxCalendarArgsSchema = z.strictObject({
  period: TextOrNull,
});

export const DraftPaymentArgsSchema = z.strictObject({
  to: TextOrNull,
  amount: TextOrNull,
  currency: CurrencyArgSchema,
  purpose: TextOrNull,
  invoice: TextOrNull,
  date: TextOrNull,
});

export const DraftBatchArgsSchema = z.strictObject({
  period: TextOrNull,
  invoices: z.array(NonEmptyText).min(1).nullable(),
  counterparty: TextOrNull,
  keepTaxReserve: z.literal(true).nullable(),
});

export const DraftBudgetPaymentArgsSchema = z.strictObject({
  tax: TextOrNull,
  amount: TextOrNull,
  period: TextOrNull,
});

export const RepeatPaymentArgsSchema = z.strictObject({
  to: TextOrNull,
  amount: TextOrNull,
  basedOn: TextOrNull,
  purpose: TextOrNull,
});

export const DraftRecurringArgsSchema = z.strictObject({
  to: TextOrNull,
  amount: TextOrNull,
  currency: CurrencyArgSchema,
  purpose: TextOrNull,
  dayOfMonth: TextOrNull,
  frequency: FrequencyArgSchema,
  startDate: TextOrNull,
});

export const GetDocumentStatusArgsSchema = z.strictObject({
  document: TextOrNull,
  counterparty: TextOrNull,
  status: DocStatusArgSchema,
});

export const RevokeDocumentArgsSchema = z.strictObject({
  document: TextOrNull,
  counterparty: TextOrNull,
});

export const UnsupportedRequestArgsSchema = z.strictObject({
  topic: z.enum(UNSUPPORTED_TOPICS),
});

export const COMMAND_SCHEMAS = {
  get_balance: GetBalanceArgsSchema,
  get_statement: GetStatementArgsSchema,
  compare_periods: ComparePeriodsArgsSchema,
  find_counterparty: FindCounterpartyArgsSchema,
  list_invoices: ListInvoicesArgsSchema,
  get_tax_calendar: GetTaxCalendarArgsSchema,
  draft_payment: DraftPaymentArgsSchema,
  draft_batch: DraftBatchArgsSchema,
  draft_budget_payment: DraftBudgetPaymentArgsSchema,
  repeat_payment: RepeatPaymentArgsSchema,
  draft_recurring: DraftRecurringArgsSchema,
  get_document_status: GetDocumentStatusArgsSchema,
  revoke_document: RevokeDocumentArgsSchema,
  unsupported_request: UnsupportedRequestArgsSchema,
} as const;

export const COMMAND_NAMES = Object.keys(COMMAND_SCHEMAS) as (keyof typeof COMMAND_SCHEMAS)[];
export type CommandName = keyof typeof COMMAND_SCHEMAS;

export type CommandArgsMap = {
  [K in CommandName]: z.infer<(typeof COMMAND_SCHEMAS)[K]>;
};

export type CommandCall<K extends CommandName = CommandName> = {
  [P in K]: { command: P; args: CommandArgsMap[P] };
}[K];

//команды, для которых обязателен второй разбор другим промптом (contracts/commands.md, разделы 3 и 6)
export const DOUBLE_PARSE_COMMANDS: ReadonlySet<CommandName> = new Set([
  'draft_payment',
  'draft_batch',
  'draft_budget_payment',
  'repeat_payment',
  'draft_recurring',
  'revoke_document',
]);

export function requiresDoubleParse(command: CommandName): boolean {
  return DOUBLE_PARSE_COMMANDS.has(command);
}

//в плане от 1 до 3 вызовов (contracts/commands.md, раздел 1)
export const MAX_PLAN_CALLS = 3;

export type SchemaCheckResult =
  { ok: true; calls: CommandCall[] } | { ok: false; command: string; field: string | null };

export function validatePlanCalls(
  rawCalls: readonly { command: string; args: unknown }[],
): SchemaCheckResult {
  if (rawCalls.length === 0 || rawCalls.length > MAX_PLAN_CALLS) {
    return {
      ok: false,
      command: rawCalls[0]?.command ?? 'none',
      field: 'calls',
    };
  }
  const validated: CommandCall[] = [];
  for (const raw of rawCalls) {
    if (!(raw.command in COMMAND_SCHEMAS)) {
      return { ok: false, command: raw.command, field: 'command' };
    }
    const cmd = raw.command as CommandName;
    const schema = COMMAND_SCHEMAS[cmd];
    const parsed = schema.safeParse(raw.args);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const extraKeys =
        firstIssue && 'keys' in firstIssue && Array.isArray(firstIssue.keys)
          ? (firstIssue.keys as string[])
          : undefined;
      const field =
        firstIssue && firstIssue.path.length > 0
          ? String(firstIssue.path[0])
          : (extraKeys?.[0] ?? 'args');
      return { ok: false, command: cmd, field };
    }
    validated.push({ command: cmd, args: parsed.data } as CommandCall);
  }
  return { ok: true, calls: validated };
}

const COMMAND_DESCRIPTIONS: Readonly<Record<CommandName, string>> = {
  get_balance: 'Остаток на счете и свободная сумма до конца месяца за вычетом налогов.',
  get_statement: 'Выписка по счету за период с фильтром по контрагенту и направлению.',
  compare_periods: 'Сравнение расходов или доходов по категориям между двумя периодами.',
  find_counterparty: 'Поиск контрагента в справочнике по имени или УНП.',
  list_invoices: 'Список счетов к оплате за период по статусу и контрагенту.',
  get_tax_calendar: 'Ближайшие обязательные платежи из налогового календаря за период.',
  draft_payment:
    'Черновик платежа одному контрагенту. Поля – только слова человека, чего он не назвал – null.',
  draft_batch:
    'Черновики оплаты нескольких счетов за период или по номерам с учетом резерва на налоги.',
  draft_budget_payment: 'Черновик платежа в бюджет (налог, НДС, УСН, ФСЗН) по календарю.',
  repeat_payment: 'Черновик повтора прошлого платежа по получателю, дате или словам назначения.',
  draft_recurring: 'Регулярный ежемесячный платеж (расписание) контрагенту.',
  get_document_status: 'Статус платежного документа и объяснение причины отказа банка.',
  revoke_document: 'Отзыв отправленного в банк платежного документа.',
  unsupported_request:
    'Запрос вне возможностей Веры: кредит, декларация, валюта, зарплата, перевод по номеру счета без контрагента, отмена правил или отправка без подписи.',
};

export type OllamaToolDefinition = {
  type: 'function';
  function: {
    name: CommandName;
    description: string;
    parameters: Record<string, unknown>;
  };
};

//описания инструментов собираются через z.toJSONSchema из самой Zod (contracts/commands.md, раздел 1)
export function buildOllamaTools(): OllamaToolDefinition[] {
  return COMMAND_NAMES.map((name) => {
    const jsonSchema = z.toJSONSchema(COMMAND_SCHEMAS[name]) as Record<string, unknown>;
    delete jsonSchema.$schema;
    return {
      type: 'function',
      function: {
        name,
        description: COMMAND_DESCRIPTIONS[name],
        parameters: jsonSchema,
      },
    };
  });
}
