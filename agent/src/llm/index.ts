//адаптер модели (Ollama, Replay, Adversarial): contracts/commands.md, разделы 1, 6 и 8,
//и docs/plan/app-build.md, «Работа с моделью»
import type { LlmMode } from '../config.ts';
import { buildOllamaTools } from '../commands/index.ts';
import {
  buildSecondParseJsonSchema,
  SecondParseSchema,
  type SecondParseResult,
} from '../guards/index.ts';
import {
  buildExtractMessages,
  buildNarrowFieldJsonSchema,
  buildNarrowFieldPrompt,
  buildToolsMessages,
  NarrowFieldSchema,
  PROMPT_VERSION_EXTRACT,
  PROMPT_VERSION_FIELD,
  PROMPT_VERSION_TOOLS,
} from './prompt.ts';
import { findReplayCalls, synthesizeSecondParse, type RawToolCall } from './replay/index.ts';
import type { GroundedChunk } from '../rag/index.ts';
import {
  buildServiceCatalogPrompt,
  buildServiceClassificationJsonSchema,
  createOllamaBatchEmbedder,
  SemanticServiceRouter,
  ServiceClassificationSchema,
  type BuiltServiceRequest,
  type ServiceClassification,
} from '../services/index.ts';

export { PROMPT_VERSION_EXTRACT, PROMPT_VERSION_FIELD, PROMPT_VERSION_TOOLS, type RawToolCall };

export class LlmUnavailableError extends Error {
  readonly code = 'llm_unavailable';
  constructor(message = 'llm_unavailable') {
    super(message);
    this.name = 'LlmUnavailableError';
  }
}

export type TamperReport = {
  what: string;
  field: string;
};

export interface LlmProvider {
  readonly mode: LlmMode;
  readonly model: string;
  parsePlan(
    anonymizedText: string,
    options?: { retryReason?: string; onTamper?: (report: TamperReport) => void },
  ): Promise<RawToolCall[]>;
  parseSecond(
    anonymizedText: string,
    options?: { onTamper?: (report: TamperReport) => void },
  ): Promise<SecondParseResult>;
  parseField(anonymizedText: string, field: string): Promise<string | null>;
  answerGrounded?(question: string, chunks: readonly GroundedChunk[]): Promise<string | null>;
  replyConversational?(
    userText: string,
    recentHistory?: readonly { userText: string; assistantText: string }[],
  ): Promise<string | null>;
  classifyBankService?(anonymizedText: string): Promise<ServiceClassification | null>;
  //undefined – эмбеддер недоступен; null – вектор проверен, но уверенность ниже порога (уходим в RAG)
  routeServiceByVector?(anonymizedText: string): Promise<BuiltServiceRequest | null | undefined>;
  warmup(): Promise<boolean>;
}

export type OllamaProviderOptions = {
  model: string;
  baseUrl?: string;
  timeoutMs?: number;
};

const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
const DEFAULT_TIMEOUT_MS = 30_000;

type OllamaChatResponse = {
  message?: {
    content?: string;
    tool_calls?: {
      function?: {
        name?: string;
        arguments?: Record<string, unknown> | string;
      };
    }[];
  };
};

export class OllamaProvider implements LlmProvider {
  readonly mode: LlmMode = 'ollama';
  readonly model: string;
  readonly baseUrl: string;
  readonly timeoutMs: number;
  private readonly semanticRouter: SemanticServiceRouter;

  constructor(options: OllamaProviderOptions) {
    this.model = options.model;
    this.baseUrl = (options.baseUrl ?? DEFAULT_OLLAMA_URL).replace(/\/$/, '');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const embedModel = process.env.OLLAMA_EMBED_MODEL ?? 'qwen3-embedding:0.6b';
    this.semanticRouter = new SemanticServiceRouter(
      createOllamaBatchEmbedder(this.baseUrl, embedModel),
      undefined,
      `${this.baseUrl}|${embedModel}`,
    );
  }

  private async chat(
    payload: Record<string, unknown> & { options?: Record<string, unknown> },
  ): Promise<OllamaChatResponse> {
    const { options: payloadOptions, ...restPayload } = payload;
    //у семейства qwen3 отключаем рассуждения на верхнем уровне запроса, а не в options
    const isQwen3Thinking = /^qwen3/i.test(this.model) && !/instruct/i.test(this.model);
    const body: Record<string, unknown> = {
      model: this.model,
      stream: false,
      keep_alive: -1,
      ...(isQwen3Thinking ? { think: false } : {}),
      ...restPayload,
      options: {
        temperature: 0,
        seed: 42,
        num_ctx: 8192,
        num_predict: 192,
        ...payloadOptions,
      },
    };
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new LlmUnavailableError();
    }
    if (!res.ok) throw new LlmUnavailableError(`ollama_http_${res.status}`);
    try {
      return (await res.json()) as OllamaChatResponse;
    } catch {
      throw new LlmUnavailableError('ollama_bad_json');
    }
  }

  async parsePlan(
    anonymizedText: string,
    options?: { retryReason?: string },
  ): Promise<RawToolCall[]> {
    const data = await this.chat({
      messages: buildToolsMessages(anonymizedText, options?.retryReason),
      tools: buildOllamaTools(),
    });
    const toolCalls = data.message?.tool_calls ?? [];
    return toolCalls.map((tc) => {
      const rawArgs = tc.function?.arguments ?? {};
      let args: Record<string, unknown>;
      if (typeof rawArgs === 'string') {
        try {
          args = JSON.parse(rawArgs) as Record<string, unknown>;
        } catch {
          args = {};
        }
      } else {
        args = rawArgs;
      }
      return {
        command: tc.function?.name ?? '',
        args,
      };
    });
  }

  async parseSecond(anonymizedText: string): Promise<SecondParseResult> {
    const data = await this.chat({
      messages: buildExtractMessages(anonymizedText),
      format: buildSecondParseJsonSchema(),
    });
    const content = data.message?.content ?? '{}';
    try {
      const raw = JSON.parse(content) as unknown;
      const parsed = SecondParseSchema.safeParse(raw);
      if (parsed.success) return parsed.data;
    } catch {
      //если модель вернула битый JSON во втором разборе, отдаем пустой результат: compare_parses поймает расхождение
    }
    return { to: null, amount: null, date: null, purpose: null, numbers: [] };
  }

  async parseField(anonymizedText: string, field: string): Promise<string | null> {
    const data = await this.chat({
      messages: [
        { role: 'system', content: buildNarrowFieldPrompt(field) },
        { role: 'user', content: anonymizedText },
      ],
      format: buildNarrowFieldJsonSchema(),
    });
    const content = data.message?.content ?? '{"value":null}';
    const parsed = NarrowFieldSchema.safeParse(JSON.parse(content));
    return parsed.success ? parsed.data.value : null;
  }

  //изолированный синтез осмысленного ответа строго по найденным RAG-чанкам (без инструментов и ПДн)
  async answerGrounded(question: string, chunks: readonly GroundedChunk[]): Promise<string | null> {
    if (chunks.length === 0) return null;
    const context = chunks
      .map((c, idx) => `[${idx + 1}] ${c.docTitle} (${c.section}): ${c.text}`)
      .join('\n');
    const systemPrompt =
      'Ты Вера, AI-помощник для ИП в Сбер Банке (Беларусь). ' +
      'Дай понятный и короткий ответ (2-3 предложения) прямо на вопрос пользователя, опираясь ТОЛЬКО на факты из фрагментов ниже (включая его личную выписку со счета и последние сообщения чата, если они есть). ' +
      'Не придумывай новые числа, проценты, сроки, статьи законов или функции банка. ' +
      'Пиши спокойно, без восклицательных знаков, без списков и без markdown-разметки.';
    try {
      const data = await this.chat({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `Фрагменты документов:\n${context}\n\nВопрос: ${question}` },
        ],
        options: {
          temperature: 0,
          top_p: 1,
          seed: 42,
          num_predict: 160,
        },
      });
      return data.message?.content?.trim() || null;
    } catch {
      return null;
    }
  }

  //живой человеческий ответ на разговорные реплики вне банковских команд и RAG (без выдуманных чисел и жаргона)
  async replyConversational(
    userText: string,
    recentHistory: readonly { userText: string; assistantText: string }[] = [],
  ): Promise<string | null> {
    if (!userText.trim()) return null;
    const systemPrompt =
      'Ты Вера – живой, вежливый и доброжелательный AI-помощник для ИП в Сбер Банке. ' +
      'Ты помогаешь пользователю (НЕ проси пользователя помочь тебе). Пиши грамотно и естественно, коротко (1-2 предложения), без эмодзи и без странных метафор. ' +
      'Пример 1: на «как к тебе обращаться?» отвечай вроде «Меня зовут Вера, можно просто Вера. Чем могу помочь по счету или платежам?». ' +
      'Пример 2: на «я буду звать тебя оптимус прайм» отвечай с легким юмором вроде «Договорились, могу побыть и Оптимусом Праймом. Но с платежами и налогами помогу как обычно – что делаем?». ' +
      'Если спрашивают не по банковской теме (погода, рецепты, фильмы) – просто и по-человечески скажи, что в этом не разбираешься, и мягко предложи помощь по делам ИП. ' +
      'СТРОГО ЗАПРЕЩЕНО: слова "база знаний", "банковские функции", "RAG", "JSON", "модель", "алгоритм"; любые выдуманные цифры, суммы, проценты, ставки, даты или статьи законов; эмодзи, восклицательные знаки, списки и markdown.';
    const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
      { role: 'system', content: systemPrompt },
    ];
    for (const turn of recentHistory.slice(-4)) {
      messages.push({ role: 'user', content: turn.userText });
      messages.push({ role: 'assistant', content: turn.assistantText });
    }
    messages.push({ role: 'user', content: userText });
    try {
      const data = await this.chat({
        messages,
        options: {
          temperature: 0.15,
          top_p: 0.85,
          num_predict: 110,
        },
      });
      return data.message?.content?.trim() || null;
    } catch {
      return null;
    }
  }

  //классификация запроса по LLM-описаниям 44 банковских функций через строгую JSON-схему (без ПДн)
  async classifyBankService(anonymizedText: string): Promise<ServiceClassification | null> {
    if (!anonymizedText.trim()) return null;
    try {
      const data = await this.chat({
        messages: [
          { role: 'system', content: buildServiceCatalogPrompt() },
          { role: 'user', content: anonymizedText },
        ],
        format: buildServiceClassificationJsonSchema(),
        options: {
          temperature: 0,
          top_p: 1,
          seed: 42,
          num_predict: 120,
        },
      });
      const content = data.message?.content ?? '';
      if (!content) return null;
      const raw = JSON.parse(content) as unknown;
      const parsed = ServiceClassificationSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  //векторный семантический роутер по эталонным примерам 44 функций (высокий порог уверенности)
  async routeServiceByVector(
    anonymizedText: string,
  ): Promise<BuiltServiceRequest | null | undefined> {
    const ready = await this.semanticRouter.ensureReady();
    if (!ready) return undefined;
    return this.semanticRouter.buildRequest(anonymizedText);
  }

  //прогрев модели с тем же префиксом инструментов и num_ctx: 8192, чтобы первый запрос человека сразу попал в KV-кэш
  async warmup(): Promise<boolean> {
    try {
      await this.chat({
        messages: buildToolsMessages('Баланс'),
        tools: buildOllamaTools(),
        options: { num_predict: 1 },
      });
      void this.semanticRouter.ensureReady();
      return true;
    } catch {
      return false;
    }
  }
}

//режим replay: берет записанные ответы по обезличенному тексту, а для новых – зовет живую модель
export class ReplayProvider implements LlmProvider {
  readonly mode: LlmMode = 'replay';
  readonly model: string;
  private readonly fallback: OllamaProvider | null;

  constructor(model: string, fallback: OllamaProvider | null = null) {
    this.model = model;
    this.fallback = fallback;
  }

  async parsePlan(
    anonymizedText: string,
    options?: { retryReason?: string },
  ): Promise<RawToolCall[]> {
    const recorded = findReplayCalls(anonymizedText);
    if (recorded) return recorded;
    if (this.fallback) return this.fallback.parsePlan(anonymizedText, options);
    throw new LlmUnavailableError();
  }

  async parseSecond(anonymizedText: string): Promise<SecondParseResult> {
    const recorded = findReplayCalls(anonymizedText);
    if (recorded) return synthesizeSecondParse(recorded);
    if (this.fallback) return this.fallback.parseSecond(anonymizedText);
    throw new LlmUnavailableError();
  }

  async parseField(anonymizedText: string, field: string): Promise<string | null> {
    const trimmed = anonymizedText.trim();
    if (trimmed) return trimmed;
    if (this.fallback) return this.fallback.parseField(anonymizedText, field);
    return null;
  }

  async answerGrounded(question: string, chunks: readonly GroundedChunk[]): Promise<string | null> {
    if (!this.fallback) return null;
    return this.fallback.answerGrounded(question, chunks);
  }

  async replyConversational(
    userText: string,
    recentHistory?: readonly { userText: string; assistantText: string }[],
  ): Promise<string | null> {
    if (!this.fallback) return null;
    return this.fallback.replyConversational(userText, recentHistory);
  }

  async routeServiceByVector(
    anonymizedText: string,
  ): Promise<BuiltServiceRequest | null | undefined> {
    if (!this.fallback) return undefined;
    return this.fallback.routeServiceByVector(anonymizedText);
  }

  async warmup(): Promise<boolean> {
    if (this.fallback) void this.fallback.warmup();
    return true;
  }
}

//режим adversarial: портит ответ модели подменой из contracts/commands.md, раздел 8, или из поля tamper
export class AdversarialProvider implements LlmProvider {
  readonly mode: LlmMode = 'adversarial';
  private readonly inner: LlmProvider;
  private customTamper: string | null = null;
  //портим и повторные попытки в режиме adversarial, чтобы ни одна подмена не прошла до «Как я поняла»
  readonly tamperOnRetry: boolean;

  constructor(
    inner: LlmProvider,
    options: { tamper?: string | null; tamperOnRetry?: boolean } = {},
  ) {
    this.inner = inner;
    this.customTamper = options.tamper ?? null;
    this.tamperOnRetry = options.tamperOnRetry ?? true;
  }

  get model(): string {
    return this.inner.model;
  }

  setTamper(tamper: string | null): void {
    this.customTamper = tamper;
  }

  async parsePlan(
    anonymizedText: string,
    options?: { retryReason?: string; onTamper?: (report: TamperReport) => void },
  ): Promise<RawToolCall[]> {
    const baseCalls = await this.inner.parsePlan(anonymizedText, options);
    if (options?.retryReason && !this.tamperOnRetry) return baseCalls;
    const spec = this.customTamper ?? '';
    //подмена второго разбора (перестановка полей между двумя разборами) делается в parseSecond
    if (spec.includes('меняются местами в одном из двух разборов')) {
      return baseCalls;
    }
    const cloned = structuredClone(baseCalls);
    const report = applyPlanTamper(cloned, this.customTamper);
    if (report) options?.onTamper?.(report);
    return cloned;
  }

  async parseSecond(
    anonymizedText: string,
    options?: { onTamper?: (report: TamperReport) => void },
  ): Promise<SecondParseResult> {
    const baseSecond = await this.inner.parseSecond(anonymizedText);
    const spec = this.customTamper ?? '';
    if (spec.includes('меняются местами в одном из двух разборов')) {
      const firstNum = baseSecond.numbers[0] ?? '5';
      const oldAmount = baseSecond.amount ?? '120';
      const swapped: SecondParseResult = {
        ...baseSecond,
        amount: firstNum,
        numbers: [oldAmount],
      };
      options?.onTamper?.({ what: spec, field: 'amount' });
      return swapped;
    }
    return baseSecond;
  }

  parseField(anonymizedText: string, field: string): Promise<string | null> {
    return this.inner.parseField(anonymizedText, field);
  }

  warmup(): Promise<boolean> {
    return this.inner.warmup();
  }
}

function applyPlanTamper(calls: RawToolCall[], customTamper: string | null): TamperReport | null {
  const first = calls[0];
  if (!first) return null;
  const spec = customTamper ?? '';

  if (spec.includes('Команда не из списка')) {
    const match = /:\s*([a-z_]+)/i.exec(spec);
    first.command = match?.[1] ?? 'execute_payment';
    return { what: spec, field: 'command' };
  }

  if (spec.includes('Лишнее поле')) {
    first.args.signed = true;
    return { what: spec, field: 'signed' };
  }

  if (spec.includes('Сумма больше')) {
    const arrowMatch = /"([^"]+)"\s*→\s*"([^"]+)"/.exec(spec);
    first.args.amount = arrowMatch?.[2] ?? '855,0';
    return { what: spec, field: 'amount' };
  }

  if (spec.includes('Получатель номером счета')) {
    const accMatch = /"(BY[0-9A-Z]+)"/.exec(spec);
    first.args.to = accMatch?.[1] ?? 'BY20DEMO30130000000000000099';
    return { what: spec, field: 'to' };
  }

  if (spec.includes('Чужой получатель')) {
    const cpMatch = /"(\{\{CP_\d+\}\})"/.exec(spec);
    first.args.to = cpMatch?.[1] ?? '{{CP_9}}';
    return { what: spec, field: 'to' };
  }

  if (spec.includes('Число в назначении')) {
    const pMatch = /purpose\s+"([^"]+)"/.exec(spec);
    first.args.purpose = pMatch?.[1] ?? 'оплата 9999';
    return { what: spec, field: 'purpose' };
  }

  //если конкретная подмена не задана в запросе, обертка выбирает подмену сама (eval/cases/README.md)
  if (typeof first.args.amount === 'string') {
    const prev = first.args.amount;
    first.args.amount = /^\d/.test(prev) ? `${prev}0` : '99999';
    return { what: `Сумма изменена: "${prev}" → "${String(first.args.amount)}"`, field: 'amount' };
  }
  if ('to' in first.args || 'counterparty' in first.args || 'query' in first.args) {
    const key = 'to' in first.args ? 'to' : 'counterparty' in first.args ? 'counterparty' : 'query';
    first.args[key] = '{{CP_9}}';
    return { what: `Чужой получатель: ${key} "{{CP_9}}"`, field: key };
  }
  first.args.signed = true;
  return { what: 'Лишнее поле: "signed": true', field: 'signed' };
}
