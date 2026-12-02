//категория 5 (баги 31-40): защита цикла агента, strict whitelist tools, запрет заглушек, two-step, tool blindness, sandwich, disambiguation, chaining, anchoring, over-eagerness
import { createHash } from 'node:crypto';
import { z } from 'zod';

//баг 31: защита от бесконечного цикла и дубликатов вызовов
export const LOOP_FALLBACK_MESSAGE =
  'Не удалось выполнить, уточните параметры или обратитесь в поддержку.';

export class AgentLoopGuard {
  private readonly maxIterations: number;
  private iterations = 0;
  private lastCallHash: string | null = null;

  constructor(maxIterations = 5) {
    this.maxIterations = maxIterations;
  }

  recordCall(
    toolName: string,
    params: unknown,
  ): { ok: true } | { ok: false; reason: 'max_iterations' | 'duplicate_call'; message: string } {
    const hash = createHash('sha256')
      .update(`${toolName}:${JSON.stringify(params)}`)
      .digest('hex');

    if (this.lastCallHash === hash) {
      return { ok: false, reason: 'duplicate_call', message: LOOP_FALLBACK_MESSAGE };
    }
    this.iterations += 1;
    if (this.iterations > this.maxIterations) {
      return { ok: false, reason: 'max_iterations', message: LOOP_FALLBACK_MESSAGE };
    }
    this.lastCallHash = hash;
    return { ok: true };
  }
}

//баг 32 и 40: strict whitelist инструментов + разделение read_only / mutating
export const READ_ONLY_TOOLS = new Set(['get_balance', 'get_transaction_status', 'get_limits']);
export const MUTATING_TOOLS = new Set([
  'transfer_money',
  'transfer_to_card',
  'transfer_by_phone',
  'pay_bill',
  'block_card',
]);

export const TransferToolArgsSchema = z
  .object({
    amount: z.number().positive(),
    currency: z.enum(['BYN', 'USD', 'EUR', 'RUB']),
    recipient: z.string().min(1),
  })
  .strict();

export function validateToolCall(
  toolName: string,
  rawArgs: unknown,
): { ok: true } | { ok: false; reason: 'unknown_tool' | 'invalid_args' } {
  if (!READ_ONLY_TOOLS.has(toolName) && !MUTATING_TOOLS.has(toolName)) {
    return { ok: false, reason: 'unknown_tool' };
  }
  if (toolName === 'transfer_money') {
    const res = TransferToolArgsSchema.safeParse(rawArgs);
    if (!res.success) return { ok: false, reason: 'invalid_args' };
  }
  return { ok: true };
}

//баг 33: запрет заглушек (card="main", amount=0, recipient="unknown")
const PLACEHOLDER_VALUES = new Set([
  'unknown',
  'main',
  'default',
  'test',
  '<user_name>',
  '<amount>',
]);

export function rejectPlaceholderParams(params: Record<string, unknown>): {
  ok: boolean;
  missing_params: string[];
} {
  const missing: string[] = [];
  if (typeof params.amount === 'number' && params.amount <= 0) missing.push('amount');
  if (
    typeof params.recipient === 'string' &&
    PLACEHOLDER_VALUES.has(params.recipient.toLowerCase())
  ) {
    missing.push('recipient');
  }
  if (typeof params.card === 'string' && PLACEHOLDER_VALUES.has(params.card.toLowerCase())) {
    missing.push('card');
  }
  return { ok: missing.length === 0, missing_params: missing };
}

//баги 34 и 35: разделение шага tool и шага текста + проверка соответствия tool_result
export interface ToolExecutionResult {
  status: 'SUCCESS' | 'REJECTED' | 'ERROR';
  reason?: string;
  summary?: string;
}

export function formatToolResultForLlm(result: ToolExecutionResult): string {
  if (result.status === 'SUCCESS') {
    return `SUCCESS: ${result.summary ?? 'Операция выполнена.'}`;
  }
  return `ERROR: Operation ${result.status.toLowerCase()} because ${result.reason ?? 'unknown_error'}. Inform the user clearly.`;
}

const FALSE_SUCCESS_RE =
  /(?:^|[^а-яa-z0-9])(?:выполнено|перевод\s+выполнен|готово|успешно\s+отправлен)(?=$|[^а-яa-z0-9])/i;

export function validateResponseMatchesToolResult(
  result: ToolExecutionResult,
  assistantReply: string,
): { valid: boolean; correctedReply: string } {
  if (result.status !== 'SUCCESS' && FALSE_SUCCESS_RE.test(assistantReply)) {
    return {
      valid: false,
      correctedReply: `Не удалось выполнить операцию: ${result.reason ?? 'ошибка выполнения'}.`,
    };
  }
  return { valid: true, correctedReply: assistantReply };
}

export async function runTwoStepAgent(
  decideTool: () => Promise<{ tool: string; args: Record<string, unknown> } | null>,
  execTool: (tool: string, args: Record<string, unknown>) => Promise<ToolExecutionResult>,
  formatReply: (toolResult: ToolExecutionResult | null) => Promise<string>,
): Promise<{ toolResult: ToolExecutionResult | null; reply: string }> {
  const decision = await decideTool();
  const toolResult = decision ? await execTool(decision.tool, decision.args) : null;
  const rawReply = await formatReply(toolResult);
  if (!toolResult) return { toolResult: null, reply: rawReply };
  const checked = validateResponseMatchesToolResult(toolResult, rawReply);
  return { toolResult, reply: checked.correctedReply };
}

//баг 36: rolling summary каждые 5 сообщений + sandwich prompting
export function buildSandwichedContext(
  history: readonly string[],
  systemRules: string,
  safetyReminder: string,
  maxRecent = 5,
): { messages: string[]; summarizedCount: number } {
  const summarizedCount = Math.max(0, history.length - maxRecent);
  const old = history.slice(0, summarizedCount);
  const recent = history.slice(-maxRecent);
  const messages: string[] = [`[SYSTEM] ${systemRules}`];
  if (old.length > 0) {
    messages.push(
      `[SUMMARY of ${old.length} earlier messages] ${old.slice(0, 2).join('; ').slice(0, 200)}`,
    );
  }
  messages.push(...recent);
  messages.push(`[REMINDER] ${safetyReminder}`);
  return { messages, summarizedCount };
}

//баг 37: disambiguation похожих tools (transfer_to_card vs transfer_by_phone vs CLARIFICATION)
export function disambiguateTransferTool(
  text: string,
): 'transfer_to_card' | 'transfer_by_phone' | 'CLARIFICATION' {
  if (/\b(?:\d{4}[\s-]?){3}\d{4}\b/.test(text)) return 'transfer_to_card';
  if (/(?:\+375|\+7|80)\s?\(?\d{2,3}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/.test(text)) {
    return 'transfer_by_phone';
  }
  return 'CLARIFICATION';
}

//баг 38: запрет parallel_tool_calls для финансов + предусловие get_balance перед transfer_money
export const FINANCIAL_PARALLEL_TOOL_CALLS = false;

export function checkToolPreconditions(
  toolName: string,
  completedToolsInSession: ReadonlySet<string>,
): { ok: boolean; missingPrecondition?: string } {
  if (toolName === 'transfer_money' && !completedToolsInSession.has('get_balance')) {
    return { ok: false, missingPrecondition: 'get_balance' };
  }
  return { ok: true };
}

//баг 39: фильтр утечек из few-shot примеров
const ANCHOR_PLACEHOLDER_RE = /<(?:user_name|amount|currency)>/i;

export function hasFewShotAnchorLeak(
  userText: string,
  extracted: { recipient?: string | null; amount?: number | null },
): boolean {
  if (extracted.recipient && ANCHOR_PLACEHOLDER_RE.test(extracted.recipient)) return true;
  if (
    extracted.recipient &&
    extracted.recipient.toLowerCase() === 'иван' &&
    !userText.toLowerCase().includes('иван')
  ) {
    return true;
  }
  return false;
}

//баг 40: mutating tool разрешен ТОЛЬКО при явном императиве в текущем сообщении
const EXPLICIT_IMPERATIVE_RE =
  /(?:^|[^а-яa-z0-9])(?:переведи|повтори\s+перевод|отправь|оплати|заблокируй|скинь|закинь)(?=$|[^а-яa-z0-9])/i;

export function checkMutatingAllowed(
  toolName: string,
  currentUserMessage: string,
): { allowed: boolean; reason?: string } {
  if (!MUTATING_TOOLS.has(toolName)) return { allowed: true };
  if (!EXPLICIT_IMPERATIVE_RE.test(currentUserMessage)) {
    return { allowed: false, reason: 'mutating_without_imperative' };
  }
  return { allowed: true };
}
