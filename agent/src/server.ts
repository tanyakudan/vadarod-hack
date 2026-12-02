//сервер Веры. Интерфейс ходит сюда за всем: /api/vera – чат с Верой, /api/bank – экраны банка через шлюз.
//Экраны банка идут через Веру, а не в bank/ напрямую, иначе при смене банка на защите главная
//показывала бы Демобанк, а Вера – Второй банк (contracts/README.md, «Где что работает»)
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  endOfMonth,
  isBankError,
  PaymentDraftSchema,
  ScheduleDraftSchema,
  SignActionSchema,
  type BankError,
} from '@vera/domain';
import { BANKS, createGateway, type BankGateway, type BankName } from '@vera/gateway';
import {
  DEFAULT_LOG_DIR,
  Journal,
  newRequestId,
  readRequest,
  requestTimeline,
  resumeStep,
  verifyFile,
  type StepSink,
} from '@vera/log';
import templatesJson from './answers/templates.json' with { type: 'json' };
import {
  LLM_MODES,
  readRuntimeConfig,
  type LlmMode,
  type VeraConfig,
  type VeraRuntimeConfig,
} from './config.ts';
import {
  AdversarialProvider,
  LlmUnavailableError,
  OllamaProvider,
  ReplayProvider,
  type LlmProvider,
} from './llm/index.ts';
import {
  executeRequest,
  type LastDecisionActionType,
  type LastDecisionContext,
  type StepProgressEvent,
} from './plan/index.ts';
import { lookupNormByRuleRef, PersonalRagStore } from './rag/index.ts';

const IBAN_ACC_1 = 'BY88DEMO30130000000000000001';

export type ServerOptions = {
  runtime?: Partial<VeraRuntimeConfig>;
  logDir?: string;
  llmProvider?: LlmProvider;
  rateLimitPerMin?: number;
  gatewayFactory?: (params: {
    bank: BankName;
    sandboxId?: string;
    requestId?: string;
    log?: StepSink;
  }) => BankGateway;
};

const ChatBodySchema = z.object({
  text: z.string().min(1),
  requestId: z.string().optional(),
  choices: z.array(z.string()).optional(),
  section: z.string().optional(),
  replaceDraftIds: z.array(z.string()).optional(),
});

const SignRequestBodySchema = z.object({
  action: SignActionSchema,
  documents: z
    .array(
      z.object({
        id: z.string().min(1),
        hash: z.string().min(1),
      }),
    )
    .min(1),
  requestId: z.string().optional(),
});

const ConfirmSignBodySchema = z.object({
  code: z.string().min(1),
  action: SignActionSchema.optional(),
  documentId: z.string().optional(),
  requestId: z.string().optional(),
});

const ModeSwitchBodySchema = z.object({
  bank: z.enum(BANKS).optional(),
  llmMode: z.enum(LLM_MODES).optional(),
  llmAvailable: z.boolean().optional(),
});

function extractSandboxId(req: FastifyRequest): string | undefined {
  const header = req.headers['x-sandbox-id'];
  if (typeof header === 'string' && header.trim() !== '') return header.trim();
  const query = req.query as Record<string, unknown> | undefined;
  if (query && typeof query.sandboxId === 'string' && query.sandboxId.trim() !== '') {
    return query.sandboxId.trim();
  }
  return undefined;
}

function sendBankError(reply: FastifyReply, err: BankError): FastifyReply {
  const status = err.httpStatus ?? 500;
  return reply.code(status).send({
    error: {
      code: err.code,
      details: err.details,
      ...(err.ruleRef ? { ruleRef: err.ruleRef } : {}),
    },
  });
}

function unavailableLlm(model: string): LlmProvider {
  return {
    mode: 'ollama',
    model,
    warmup: async () => false,
    parsePlan: async () => {
      throw new LlmUnavailableError();
    },
    parseSecond: async () => {
      throw new LlmUnavailableError();
    },
    parseField: async () => {
      throw new LlmUnavailableError();
    },
  };
}

export function buildServer(config: VeraConfig, options?: ServerOptions): FastifyInstance {
  //шаги пишет packages/log, у Fastify свой логгер выключен, чтобы не было второго журнала
  const app = Fastify({ logger: false });
  const defaultRt = readRuntimeConfig({});
  const rt: VeraRuntimeConfig = {
    ...defaultRt,
    ...config,
    ...(options?.runtime ?? {}),
  };

  //режим банка и модели храним отдельно на каждую песочницу: переключатель на одном телефоне
  //не должен менять банк или модель у жюри и на ноутбуке показа
  type SandboxMode = {
    bank: BankName;
    llmMode: LlmMode;
    llmAvailable: boolean;
  };
  const sandboxModes = new Map<string, SandboxMode>();
  const modeKey = (sandboxId?: string) => sandboxId ?? 'default';
  const getMode = (sandboxId?: string): SandboxMode =>
    sandboxModes.get(modeKey(sandboxId)) ?? {
      bank: rt.bank,
      llmMode: rt.llmMode,
      llmAvailable: true,
    };

  const journal = new Journal('agent', options?.logDir ?? DEFAULT_LOG_DIR);
  const activeControllers = new Map<string, AbortController>();

  //последний запрос или действие по каждой песочнице – для вопроса «Почему ты так решила?»
  type StoredDecision = {
    requestId: string | null;
    kind: string;
    template: string | null;
    actionType: LastDecisionActionType;
    bank: BankName;
  };
  const lastDecisions = new Map<string, StoredDecision>();
  //личный RAG каждого пользователя (песочницы): последние сообщения чата для удержания контекста
  const personalRag = new PersonalRagStore();

  const rememberPersonalTurn = (
    sandboxId: string | undefined,
    userText: string,
    result: {
      template: string | null;
      answer: { text: string }[] | null;
      clarify: { template: string }[];
      resolvedContext?: {
        lastCounterpartyId?: string | null;
        lastCounterpartyName?: string | null;
        lastCounterpartyQuery?: string | null;
        lastCommand?: string | null;
      };
    },
  ): void => {
    if (result.template === 'explain.last_decision' || result.template === 'explain.no_history') {
      return;
    }
    if (result.resolvedContext) {
      personalRag.updateContext(sandboxId, result.resolvedContext);
    }
    const answerText = (result.answer ?? [])
      .map((c) => c.text)
      .filter(Boolean)
      .join(' ');
    const summary =
      answerText ||
      (result.clarify[0] ? `Запросила уточнение (${result.clarify[0].template}).` : '');
    if (summary) personalRag.recordTurn(sandboxId, userText, summary);
  };

  const loadLastDecision = (sandboxId?: string): LastDecisionContext | null => {
    const stored = lastDecisions.get(modeKey(sandboxId));
    if (!stored) return null;
    const logPath = journal.path(sandboxId);
    const records = stored.requestId ? readRequest(logPath, stored.requestId, sandboxId) : [];
    const chain = verifyFile(logPath);
    return {
      requestId: stored.requestId,
      kind: stored.kind,
      template: stored.template,
      actionType: stored.actionType,
      bank: stored.bank,
      records,
      chainOk: chain.ok,
    };
  };

  const rememberChatDecision = (
    sandboxId: string | undefined,
    reqId: string,
    bank: BankName,
    result: { kind: string; template: string | null },
  ): void => {
    if (result.template === 'explain.last_decision' || result.template === 'explain.no_history') {
      return;
    }
    lastDecisions.set(modeKey(sandboxId), {
      requestId: reqId,
      kind: result.kind,
      template: result.template,
      actionType: 'chat',
      bank,
    });
  };

  const rememberActionDecision = (
    sandboxId: string | undefined,
    actionType: LastDecisionActionType,
    reqId?: string,
  ): void => {
    const prev = lastDecisions.get(modeKey(sandboxId));
    lastDecisions.set(modeKey(sandboxId), {
      requestId: reqId ?? prev?.requestId ?? null,
      kind: 'commands',
      template: null,
      actionType,
      bank: getMode(sandboxId).bank,
    });
  };

  const makeGateway = (params?: {
    sandboxId?: string;
    requestId?: string;
    log?: StepSink;
  }): BankGateway => {
    const { bank } = getMode(params?.sandboxId);
    if (options?.gatewayFactory) {
      return options.gatewayFactory({
        bank,
        sandboxId: params?.sandboxId,
        requestId: params?.requestId,
        log: params?.log,
      });
    }
    if (bank === 'second') {
      return createGateway('second', {
        baseUrl: rt.secondBankUrl,
        sandboxId: params?.sandboxId,
        requestId: params?.requestId,
        log: params?.log,
        accounts: { acc_1: IBAN_ACC_1 },
      });
    }
    return createGateway('demo', {
      baseUrl: rt.bankUrl,
      sandboxId: params?.sandboxId,
      requestId: params?.requestId,
      log: params?.log,
    });
  };

  const makeLlmProvider = (sandboxId?: string): LlmProvider => {
    const { llmMode, llmAvailable } = getMode(sandboxId);
    if (!llmAvailable) return unavailableLlm(rt.llmModel);
    if (options?.llmProvider) {
      if (llmMode === 'adversarial') {
        return new AdversarialProvider(options.llmProvider);
      }
      return options.llmProvider;
    }
    const base = new OllamaProvider({
      baseUrl: rt.ollamaUrl,
      model: rt.llmModel,
      timeoutMs: rt.llmTimeoutMs,
    });
    //запроса нет в записи – идем в живую модель: свои фразы жюри не должны превращаться
    //в «модель недоступна» (docs/plan/app-build.md, «Режимы для показа»)
    if (llmMode === 'replay') {
      return new ReplayProvider(rt.llmModel, base);
    }
    if (llmMode === 'adversarial') {
      return new AdversarialProvider(base);
    }
    return base;
  };

  const startedAtMs = Date.now();
  const rateLimitPerMin = options?.rateLimitPerMin ?? 60;
  const chatHitsBySandbox = new Map<string, number[]>();
  const checkRateLimit = (sandboxId?: string): boolean => {
    if (rateLimitPerMin <= 0) return true;
    const now = Date.now();
    const windowStart = now - 60_000;
    const key = modeKey(sandboxId);
    const hits = (chatHitsBySandbox.get(key) ?? []).filter((ts) => ts > windowStart);
    if (hits.length >= rateLimitPerMin) {
      chatHitsBySandbox.set(key, hits);
      return false;
    }
    hits.push(now);
    chatHitsBySandbox.set(key, hits);
    return true;
  };

  app.get('/health', async () => ({ status: 'ok', service: 'vera' }));

  app.get('/ready', async (req) => {
    const mode = getMode(extractSandboxId(req));
    return {
      ready: true,
      service: 'vera',
      bank: mode.bank,
      llmMode: mode.llmMode,
      uptimeSec: Math.round((Date.now() - startedAtMs) / 1000),
    };
  });

  app.get('/api/vera/ready', async (req) => {
    const mode = getMode(extractSandboxId(req));
    return {
      ready: true,
      service: 'vera',
      bank: mode.bank,
      llmMode: mode.llmMode,
      uptimeSec: Math.round((Date.now() - startedAtMs) / 1000),
    };
  });

  app.get('/api/vera/health', async (req) => {
    const mode = getMode(extractSandboxId(req));
    return {
      status: 'ok',
      service: 'vera',
      demoMode: rt.demoMode,
      llmMode: mode.llmMode,
      llmModel: rt.llmModel,
      llmAvailable: mode.llmAvailable,
      bank: mode.bank,
    };
  });

  app.get('/api/bank/health', async (req) => ({
    status: 'ok',
    service: 'gateway',
    bank: getMode(extractSandboxId(req)).bank,
  }));

  //прогрев модели при старте показа, чтобы первый запрос жюри не ждал загрузки весов в память
  app.post('/api/vera/warmup', async (req) => {
    const sandboxId = extractSandboxId(req);
    const mode = getMode(sandboxId);
    const ok = await makeLlmProvider(sandboxId).warmup();
    return { ok, model: rt.llmModel, llmMode: mode.llmMode };
  });

  //запрос к Вере: JSON или поток SSE (при заголовке Accept: text/event-stream или ?stream=1)
  app.post('/api/vera/chat', async (req, reply) => {
    const parsed = ChatBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'validation_failed', details: { reason: 'bad_chat_body' } },
      });
    }

    const sandboxId = extractSandboxId(req);
    if (!checkRateLimit(sandboxId)) {
      reply.header('Retry-After', '60');
      return reply.code(429).send({
        error: { code: 'rate_limited', details: { limitPerMin: rateLimitPerMin } },
      });
    }
    const mode = getMode(sandboxId);
    const requestId =
      parsed.data.requestId && /^r_[0-9a-f]{8}$/.test(parsed.data.requestId)
        ? parsed.data.requestId
        : newRequestId();
    const logPath = journal.path(sandboxId);
    const nextStep = resumeStep(logPath, requestId);
    const requestLog = journal.request(requestId, { sandboxId, nextStep });

    const controller = new AbortController();
    activeControllers.set(requestId, controller);

    const wantsSse =
      req.headers.accept?.includes('text/event-stream') ||
      (req.query as Record<string, unknown> | undefined)?.stream === '1';

    if (wantsSse) {
      reply.raw.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      reply.raw.on('close', () => {
        if (!reply.raw.writableEnded) controller.abort();
      });
      const sendEvent = (event: string, data: unknown) => {
        if (reply.raw.writableEnded) return;
        reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };
      sendEvent('started', { requestId, bank: mode.bank, llmMode: mode.llmMode });

      try {
        const result = await executeRequest({
          text: parsed.data.text,
          gateway: makeGateway({ sandboxId, requestId }),
          gatewayFactory: (sink) => makeGateway({ sandboxId, requestId, log: sink }),
          llm: makeLlmProvider(sandboxId),
          choices: parsed.data.choices,
          section: parsed.data.section,
          replaceDraftIds: parsed.data.replaceDraftIds,
          lastDecision: loadLastDecision(sandboxId),
          personalHistory: personalRag.getHistory(sandboxId),
          personalContext: personalRag.getContext(sandboxId),
          sink: requestLog,
          signal: controller.signal,
          onProgress: (ev: StepProgressEvent) => {
            sendEvent('step', ev);
          },
        });
        rememberChatDecision(sandboxId, requestId, mode.bank, result);
        rememberPersonalTurn(sandboxId, parsed.data.text, result);
        sendEvent('result', {
          requestId,
          bank: mode.bank,
          ...result,
        });
      } catch (err) {
        if (isBankError(err)) {
          sendEvent('error', { code: err.code, details: err.details });
        } else {
          sendEvent('error', { code: 'internal' });
        }
      } finally {
        activeControllers.delete(requestId);
        reply.raw.end();
      }
      return reply;
    }

    try {
      const result = await executeRequest({
        text: parsed.data.text,
        gateway: makeGateway({ sandboxId, requestId }),
        gatewayFactory: (sink) => makeGateway({ sandboxId, requestId, log: sink }),
        llm: makeLlmProvider(sandboxId),
        choices: parsed.data.choices,
        section: parsed.data.section,
        replaceDraftIds: parsed.data.replaceDraftIds,
        lastDecision: loadLastDecision(sandboxId),
        personalHistory: personalRag.getHistory(sandboxId),
        personalContext: personalRag.getContext(sandboxId),
        sink: requestLog,
        signal: controller.signal,
      });
      rememberChatDecision(sandboxId, requestId, mode.bank, result);
      rememberPersonalTurn(sandboxId, parsed.data.text, result);
      return {
        requestId,
        bank: mode.bank,
        ...result,
      };
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    } finally {
      activeControllers.delete(requestId);
    }
  });

  //кнопка «Остановить» во время работы плана
  app.post('/api/vera/stop', async (req, reply) => {
    const body = (req.body ?? {}) as { requestId?: string };
    if (!body.requestId) {
      return reply.code(400).send({ error: { code: 'validation_failed' } });
    }
    const ctrl = activeControllers.get(body.requestId);
    if (ctrl) {
      ctrl.abort();
      activeControllers.delete(body.requestId);
    }
    return { requestId: body.requestId, stopped: true };
  });

  //экран «Как получен ответ»: записи журнала по requestId с подписями и проверкой цепочки хешей
  app.get('/api/vera/log/:requestId', async (req, reply) => {
    const { requestId } = req.params as { requestId: string };
    if (!/^r_[0-9a-f]{8}$/.test(requestId)) {
      return reply.code(400).send({ error: { code: 'validation_failed' } });
    }
    const sandboxId = extractSandboxId(req);
    const logPath = journal.path(sandboxId);
    const records = readRequest(logPath, requestId, sandboxId);
    const timeline = requestTimeline(records);
    const chain = verifyFile(logPath);
    const logMeta = templatesJson.log;

    return {
      requestId,
      records: timeline.map(({ record, offsetMs }) => {
        const citation = lookupNormByRuleRef(record.ruleRef);
        return {
          ...record,
          offsetMs,
          actorLabel: logMeta.actors[record.actor] ?? record.actor,
          actionLabel: logMeta.actions[record.action] ?? record.action,
          resultLabel: logMeta.results[record.result] ?? record.result,
          shortHash: record.hash.slice(0, 8),
          ...(citation ? { citation } : {}),
        };
      }),
      chain,
    };
  });

  //переключение банка и режима модели на панели демо: храним на уровне песочницы устройства
  app.post('/api/vera/demo/mode', async (req, reply) => {
    if (!rt.demoMode) return reply.code(404).send({ error: { code: 'not_found' } });
    const parsed = ModeSwitchBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: { code: 'validation_failed' } });
    }
    const sandboxId = extractSandboxId(req);
    const key = modeKey(sandboxId);
    const current = { ...getMode(sandboxId) };
    const requestId = newRequestId();
    const requestLog = journal.request(requestId, { sandboxId });

    if (parsed.data.bank && parsed.data.bank !== current.bank) {
      const from = current.bank;
      current.bank = parsed.data.bank;
      requestLog.write({
        actor: 'ui',
        action: 'bank_switched',
        input: { from, to: current.bank },
        result: 'ok',
        durationMs: 0,
      });
    }
    if (parsed.data.llmMode && parsed.data.llmMode !== current.llmMode) {
      const from = current.llmMode;
      current.llmMode = parsed.data.llmMode;
      requestLog.write({
        actor: 'ui',
        action: 'llm_mode_switched',
        input: { from, to: current.llmMode },
        result: 'ok',
        durationMs: 0,
      });
    }
    if (parsed.data.llmAvailable !== undefined) {
      current.llmAvailable = parsed.data.llmAvailable;
      requestLog.write({
        actor: 'ui',
        action: 'llm_mode_switched',
        input: { available: current.llmAvailable },
        result: 'ok',
        durationMs: 0,
      });
    }

    sandboxModes.set(key, current);

    return {
      bank: current.bank,
      llmMode: current.llmMode,
      llmAvailable: current.llmAvailable,
    };
  });

  //код подписи в демо-режиме для шторки подписи (contracts/bank-api.md, раздел 10)
  app.get('/api/vera/demo/sign-code', async (req, reply) => {
    if (!rt.demoMode) return reply.code(404).send({ error: { code: 'not_found' } });
    const sandboxId = extractSandboxId(req);
    const headers: Record<string, string> = {};
    if (sandboxId) headers['x-sandbox-id'] = sandboxId;
    const res = await fetch(`${rt.bankUrl}/demo/sign-code`, { headers });
    const data = await res.json();
    return reply.code(res.status).send(data);
  });

  //прокси управления демо-состоянием банка (POST /demo/state, /demo/clock, /demo/reset, /demo/reject-next, /demo/unavailable)
  app.post('/api/vera/demo/:action', async (req, reply) => {
    const { action } = req.params as { action: string };
    //вне демо-режима человек не может переставить дату банка или сбросить данные
    if (
      !rt.demoMode ||
      !['state', 'clock', 'reset', 'reject-next', 'unavailable'].includes(action)
    ) {
      return reply.code(404).send({ error: { code: 'not_found' } });
    }
    const sandboxId = extractSandboxId(req);
    if (action === 'reset') {
      sandboxModes.delete(modeKey(sandboxId));
      lastDecisions.delete(modeKey(sandboxId));
      personalRag.clear(sandboxId);
    }
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (sandboxId) headers['x-sandbox-id'] = sandboxId;
    const res = await fetch(`${rt.bankUrl}/demo/${action}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(req.body ?? {}),
    });
    const data = await res.json();
    return reply.code(res.status).send(data);
  });

  //экраны банка через BankGateway (contracts/README.md, «Где что работает»)
  app.get('/api/bank/accounts/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const sandboxId = extractSandboxId(req);
    try {
      return await makeGateway({ sandboxId }).getAccount(id);
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  app.get('/api/bank/accounts/:id/balance', async (req, reply) => {
    const { id } = req.params as { id: string };
    const sandboxId = extractSandboxId(req);
    try {
      return await makeGateway({ sandboxId }).getBalance(id);
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  app.get('/api/bank/accounts/:id/statement', async (req, reply) => {
    const { id } = req.params as { id: string };
    const query = req.query as {
      from?: string;
      to?: string;
      counterpartyId?: string;
      direction?: 'incoming' | 'outgoing';
    };
    const sandboxId = extractSandboxId(req);
    try {
      const gw = makeGateway({ sandboxId });
      const acc = await gw.getAccount(id);
      const from = query.from ?? `${acc.bankDay.date.slice(0, 7)}-01`;
      const to = query.to ?? acc.bankDay.date;
      return await gw.getStatement({
        accountId: id,
        from,
        to,
        ...(query.counterpartyId ? { counterpartyId: query.counterpartyId } : {}),
        ...(query.direction ? { direction: query.direction } : {}),
      });
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  app.get('/api/bank/counterparties', async (req, reply) => {
    const query = req.query as { query?: string };
    const sandboxId = extractSandboxId(req);
    try {
      const items = await makeGateway({ sandboxId }).findCounterparties(query.query ?? '');
      return { items };
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  app.get('/api/bank/invoices', async (req, reply) => {
    const query = req.query as {
      direction?: 'payable' | 'receivable';
      status?: string;
      dueFrom?: string;
      dueTo?: string;
      counterpartyId?: string;
    };
    const sandboxId = extractSandboxId(req);
    try {
      const statuses = query.status
        ? (query.status.split(',').filter(Boolean) as (
            'unpaid' | 'in_payment' | 'paid' | 'expected' | 'received'
          )[])
        : undefined;
      const items = await makeGateway({ sandboxId }).listInvoices({
        ...(query.direction ? { direction: query.direction } : {}),
        ...(statuses && statuses.length > 0 ? { status: statuses } : {}),
        ...(query.dueFrom ? { dueFrom: query.dueFrom } : {}),
        ...(query.dueTo ? { dueTo: query.dueTo } : {}),
        ...(query.counterpartyId ? { counterpartyId: query.counterpartyId } : {}),
      });
      return { items };
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  app.get('/api/bank/tax-calendar', async (req, reply) => {
    const query = req.query as { from?: string; to?: string };
    const sandboxId = extractSandboxId(req);
    try {
      const gw = makeGateway({ sandboxId });
      const acc = await gw.getAccount('acc_1');
      const from = query.from ?? `${acc.bankDay.date.slice(0, 7)}-01`;
      const to = query.to ?? endOfMonth(acc.bankDay.date);
      const items = await gw.getTaxCalendar({ from, to });
      return { items };
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  app.post('/api/bank/drafts', async (req, reply) => {
    const parsed = PaymentDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: { code: 'validation_failed' } });
    }
    const sandboxId = extractSandboxId(req);
    try {
      const res = await makeGateway({ sandboxId }).createDraft(parsed.data);
      rememberActionDecision(sandboxId, 'draft_created');
      return reply.code(201).send(res);
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  app.get('/api/bank/documents', async (req, reply) => {
    const query = req.query as {
      status?: string;
      counterpartyId?: string;
      number?: string;
      from?: string;
      to?: string;
      scheduleId?: string;
      limit?: string;
    };
    const sandboxId = extractSandboxId(req);
    try {
      const statuses = query.status
        ? (query.status.split(',').filter(Boolean) as (
            'draft' | 'signed' | 'sent' | 'accepted' | 'executed' | 'rejected' | 'revoked'
          )[])
        : undefined;
      const items = await makeGateway({ sandboxId }).listDocuments({
        ...(statuses && statuses.length > 0 ? { status: statuses } : {}),
        ...(query.counterpartyId ? { counterpartyId: query.counterpartyId } : {}),
        ...(query.number ? { number: query.number } : {}),
        ...(query.from ? { from: query.from } : {}),
        ...(query.to ? { to: query.to } : {}),
        ...(query.scheduleId ? { scheduleId: query.scheduleId } : {}),
        ...(query.limit ? { limit: Number(query.limit) } : {}),
      });
      return { items };
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  app.get('/api/bank/documents/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const sandboxId = extractSandboxId(req);
    try {
      return await makeGateway({ sandboxId }).getDocument(id);
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  app.delete('/api/bank/documents/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const sandboxId = extractSandboxId(req);
    try {
      await makeGateway({ sandboxId }).deleteDraft(id);
      rememberActionDecision(sandboxId, 'document_deleted');
      return reply.code(204).send();
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  //запрос кода подписи или отзыва: вызывается только интерфейсом по явному действию человека
  app.post('/api/bank/sign-requests', async (req, reply) => {
    const parsed = SignRequestBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: { code: 'validation_failed' } });
    }
    const sandboxId = extractSandboxId(req);
    const requestId =
      parsed.data.requestId && /^r_[0-9a-f]{8}$/.test(parsed.data.requestId)
        ? parsed.data.requestId
        : newRequestId();
    const logPath = journal.path(sandboxId);
    const nextStep = resumeStep(logPath, requestId);
    const requestLog = journal.request(requestId, { sandboxId, nextStep });

    requestLog.write({
      actor: 'ui',
      action: 'sign_requested',
      input: {
        action: parsed.data.action,
        documentIds: parsed.data.documents.map((d) => d.id),
        hashes: parsed.data.documents.map((d) => d.hash),
      },
      result: 'ok',
      durationMs: 0,
    });

    try {
      const gw = makeGateway({ sandboxId, requestId, log: requestLog });
      const sr = await gw.requestSignCode(parsed.data.documents, parsed.data.action);
      return reply.code(201).send({ ...sr, requestId });
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  //подтверждение подписи или отзыва кодом из СМС
  app.post('/api/bank/sign-requests/:id/confirm', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = ConfirmSignBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: { code: 'validation_failed' } });
    }
    const sandboxId = extractSandboxId(req);
    const requestId =
      parsed.data.requestId && /^r_[0-9a-f]{8}$/.test(parsed.data.requestId)
        ? parsed.data.requestId
        : newRequestId();
    const logPath = journal.path(sandboxId);
    const nextStep = resumeStep(logPath, requestId);
    const requestLog = journal.request(requestId, { sandboxId, nextStep });

    requestLog.write({
      actor: 'user',
      action: 'code_entered',
      input: { signRequestId: id },
      result: 'ok',
      durationMs: 0,
    });

    try {
      const gw = makeGateway({ sandboxId, requestId, log: requestLog });
      if (parsed.data.action === 'revoke' && parsed.data.documentId) {
        const res = await gw.revokeDocument(parsed.data.documentId, id, parsed.data.code);
        rememberActionDecision(sandboxId, 'sign_confirmed', requestId);
        return res;
      }
      const res = await gw.signDrafts(id, parsed.data.code);
      rememberActionDecision(sandboxId, 'sign_confirmed', requestId);
      return res;
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  app.get('/api/bank/schedules', async (req, reply) => {
    const query = req.query as { accountId?: string };
    const sandboxId = extractSandboxId(req);
    try {
      const items = await makeGateway({ sandboxId }).listSchedules(query.accountId ?? 'acc_1');
      return { items };
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  app.post('/api/bank/schedules', async (req, reply) => {
    const parsed = ScheduleDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: { code: 'validation_failed' } });
    }
    const sandboxId = extractSandboxId(req);
    try {
      const s = await makeGateway({ sandboxId }).createSchedule(parsed.data);
      return reply.code(201).send(s);
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  app.post('/api/bank/schedules/:id/stop', async (req, reply) => {
    const { id } = req.params as { id: string };
    const sandboxId = extractSandboxId(req);
    try {
      const res = await makeGateway({ sandboxId }).stopSchedule(id);
      rememberActionDecision(sandboxId, 'schedule_stopped');
      return res;
    } catch (err) {
      if (isBankError(err)) return sendBankError(reply, err);
      throw err;
    }
  });

  return app;
}
