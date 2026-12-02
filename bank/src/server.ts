//HTTP API Демобанка по contracts/bank-api.md, разделы 4, 9 и 10.
//Запросы и ответы проходят схемы Zod из @vera/domain и @vera/gateway, шаги пишутся в журнал @vera/log
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  BankUnavailableError,
  ClockTimeSchema,
  DateRangeSchema,
  DocumentQuerySchema,
  InvoiceQuerySchema,
  IsoDateSchema,
  REJECT_CODES,
  StatementQuerySchema,
  ValidationFailedError,
  isBankError,
  sumMoney,
  type BankError,
  type PaymentDraft,
} from '@vera/domain';
import { DEMO_HEADERS, DemoRequests, DemoResponses } from '@vera/gateway';
import type { StepInput } from '@vera/log';
import { BankContext, type BankContextOptions } from './sandboxes.ts';
import { DEMO_STATES } from './seed/states.ts';
import type { BankStore, StatusTransitionEvent } from './store.ts';

const TaxStatusSchema = z.enum(['due', 'paid']);
const ScheduleStatusSchema = z.enum(['active', 'stopped']);

const TaxCalendarQuerySchema = DateRangeSchema.extend({
  status: z.array(TaxStatusSchema).min(1).optional(),
});

const ScheduleListQuerySchema = z.object({
  accountId: z.string().min(1),
  status: z.array(ScheduleStatusSchema).min(1).optional(),
});

function cleanInput(obj: Record<string, unknown>): StepInput['input'] {
  const out: StepInput['input'] = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v as StepInput['input'][string];
  }
  return out;
}

function draftLogInput(draft: PaymentDraft): StepInput['input'] {
  const ids: Record<string, unknown> = { type: draft.type };
  for (const key of [
    'counterpartyId',
    'invoiceId',
    'taxItemId',
    'repeatOf',
    'scheduleId',
    'batchId',
  ] as const) {
    const value = (draft as Partial<Record<typeof key, string>>)[key];
    if (value !== undefined) ids[key] = value;
  }
  if (draft.amount) ids.amountKopecks = draft.amount.kopecks;
  return cleanInput(ids);
}

const DemoClockBodySchema = z.object({
  date: IsoDateSchema,
  time: ClockTimeSchema,
});

const DemoRejectBodySchema = z.object({
  code: z.enum(REJECT_CODES).default('account_closed'),
});

const DemoUnavailableBodySchema = z.object({
  on: z.boolean(),
});

const DemoStateBodySchema = z.object({
  state: z.enum(DEMO_STATES),
});

function parseWith<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ValidationFailedError();
  return parsed.data;
}

function verifyOut<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  return schema.parse(value);
}

const splitCsv = (val: unknown): string[] | undefined =>
  typeof val === 'string' && val.length > 0 ? val.split(',') : undefined;

const optStr = (val: unknown): string | undefined =>
  typeof val === 'string' && val.length > 0 ? val : undefined;

function formatBankError(error: BankError) {
  return {
    status: error.httpStatus ?? 500,
    body: {
      error: {
        code: error.code,
        message: error.message || error.code,
        details: error.details,
        ...(error.ruleRef ? { ruleRef: error.ruleRef } : {}),
      },
    },
  };
}

function logTransitions(
  ctx: BankContext,
  requestId: string,
  sandboxId: string | undefined,
  events: StatusTransitionEvent[],
): void {
  for (const ev of events) {
    ctx.logStep(requestId, sandboxId, {
      actor: 'bank',
      bank: 'demo',
      action: 'status_changed',
      input: {
        documentId: ev.documentId,
        from: ev.from,
        to: ev.to,
        ...(ev.rejectCode ? { rejectCode: ev.rejectCode } : {}),
      },
      result: 'ok',
      durationMs: 0,
    });
  }
}

export type DemoBankInstance = FastifyInstance & {
  readonly context: BankContext;
  readonly store: BankStore;
};

export function buildDemoBank(options: BankContext | BankContextOptions = {}): DemoBankInstance {
  const ctx = options instanceof BankContext ? options : new BankContext(options);
  //встроенный логгер Fastify выключен, шаги пишет packages/log (AGENTS.md, раздел 9)
  const app = Fastify({ logger: false });

  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const text = typeof body === 'string' ? body.trim() : '';
    if (text === '') {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(text));
    } catch {
      done(new ValidationFailedError());
    }
  });

  app.get('/health', async () => ({ status: 'ok', service: 'demo-bank' }));

  const resolveCtx = (req: FastifyRequest, isDemoRoute = false) => {
    const sandboxId = ctx.resolveSandboxId(req.headers[DEMO_HEADERS.sandboxId.toLowerCase()]);
    const requestId = ctx.resolveRequestId(req.headers[DEMO_HEADERS.requestId.toLowerCase()]);
    const store = ctx.getStore(sandboxId);
    if (!isDemoRoute) {
      if (store.unavailableNext > 0) {
        store.unavailableNext -= 1;
        throw new BankUnavailableError();
      }
      if (store.isUnavailable()) {
        throw new BankUnavailableError();
      }
    }
    const transitions = store.tickAutoTransitions();
    logTransitions(ctx, requestId, sandboxId, transitions);
    return { sandboxId, requestId, store };
  };

  const runStep = <T>(
    req: FastifyRequest,
    reply: FastifyReply,
    action: StepInput['action'],
    input: StepInput['input'],
    statusCode: number,
    idempotent: boolean,
    fn: (
      store: BankStore,
      requestId: string,
      sandboxId: string | undefined,
    ) => {
      body: T;
      output?: StepInput['output'];
      result?: StepInput['result'];
      reason?: string;
    },
  ) => {
    const started = Date.now();
    const { sandboxId, requestId, store } = resolveCtx(req, false);
    const rawKey = req.headers[DEMO_HEADERS.idempotencyKey.toLowerCase()];
    const idemKey = idempotent && typeof rawKey === 'string' && rawKey.length > 0 ? rawKey : null;
    const scopeKey = idemKey ? `demo:${req.method}:${req.url.split('?')[0]}:${idemKey}` : null;

    if (scopeKey) {
      const cached = store.checkIdempotency(scopeKey, req.body);
      if (cached) {
        return reply.code(cached.statusCode).send(cached.body);
      }
    }

    const safeInput = cleanInput(input);
    try {
      const res = fn(store, requestId, sandboxId);
      if (scopeKey) {
        store.saveIdempotency(scopeKey, req.body, statusCode, res.body);
      }
      ctx.logStep(requestId, sandboxId, {
        actor: 'bank',
        bank: 'demo',
        action,
        input: safeInput,
        ...(res.output ? { output: cleanInput(res.output) } : {}),
        result: res.result ?? 'ok',
        ...(res.reason ? { reason: res.reason } : {}),
        durationMs: Date.now() - started,
      });
      if (statusCode === 204) return reply.code(204).send();
      return reply.code(statusCode).send(res.body);
    } catch (error) {
      const code = isBankError(error) ? error.code : 'internal';
      const resultMap: Partial<Record<string, StepInput['result']>> = {
        wrong_code: 'wrong_code',
        hash_mismatch: 'hash_mismatch',
        revoke_too_late: 'too_late',
        rule_blocked: 'block',
      };
      ctx.logStep(requestId, sandboxId, {
        actor: 'bank',
        bank: 'demo',
        action,
        input: safeInput,
        result: resultMap[code] ?? 'error',
        reason: code,
        durationMs: Date.now() - started,
      });
      throw error;
    }
  };

  app.get('/accounts/:accountId', async (req, reply) => {
    const { accountId } = req.params as { accountId: string };
    return runStep(req, reply, 'get_account', { accountId }, 200, false, (store) => {
      const body = verifyOut(DemoResponses.account, store.getAccount(accountId));
      return { body, output: { accountId: body.id, historyStart: body.historyStart } };
    });
  });

  app.get('/accounts/:accountId/balance', async (req, reply) => {
    const { accountId } = req.params as { accountId: string };
    return runStep(req, reply, 'get_balance', { accountId }, 200, false, (store) => {
      const body = verifyOut(DemoResponses.balance, store.getBalance(accountId));
      return {
        body,
        output: {
          balanceKopecks: body.balance.kopecks,
          pendingKopecks: body.pending.kopecks,
        },
      };
    });
  });

  app.get('/accounts/:accountId/statement', async (req, reply) => {
    const { accountId } = req.params as { accountId: string };
    const q = req.query as Record<string, unknown>;
    const parsed = parseWith(StatementQuerySchema, {
      accountId,
      from: q.from,
      to: q.to,
      counterpartyId: optStr(q.counterpartyId),
      direction: optStr(q.direction),
    });
    return runStep(req, reply, 'get_statement', { ...parsed }, 200, false, (store) => {
      const body = verifyOut(DemoResponses.statement, store.getStatement(parsed));
      const empty = body.openingBalance === null;
      return {
        body,
        output: {
          operations: body.operations.length,
          incomeKopecks: body.income.kopecks,
          expenseKopecks: body.expense.kopecks,
          historyStart: body.historyStart,
        },
        result: empty ? 'empty' : 'ok',
        ...(empty ? { reason: 'before_history_start' } : {}),
      };
    });
  });

  app.get('/counterparties', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    const queryText = typeof q.query === 'string' ? q.query : '';
    return runStep(
      req,
      reply,
      'find_counterparties',
      { queryLength: queryText.length },
      200,
      false,
      (store) => {
        const items = store.findCounterparties(queryText);
        const body = verifyOut(DemoResponses.counterparties, { items });
        return {
          body,
          output: { count: items.length, counterpartyIds: items.map((c) => c.id) },
          result: items.length === 0 ? 'empty' : 'ok',
        };
      },
    );
  });

  app.get('/invoices', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    const parsed = parseWith(InvoiceQuerySchema, {
      direction: optStr(q.direction),
      status: splitCsv(q.status),
      dueFrom: optStr(q.dueFrom),
      dueTo: optStr(q.dueTo),
      counterpartyId: optStr(q.counterpartyId),
    });
    return runStep(req, reply, 'list_invoices', { ...parsed }, 200, false, (store) => {
      const items = store.listInvoices(parsed);
      const body = verifyOut(DemoResponses.invoices, { items });
      return {
        body,
        output: {
          invoiceIds: items.map((i) => i.id),
          totalKopecks: sumMoney(items.map((i) => i.amount)).kopecks,
        },
        result: items.length === 0 ? 'empty' : 'ok',
      };
    });
  });

  app.get('/tax-calendar', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    const parsed = parseWith(TaxCalendarQuerySchema, {
      from: q.from,
      to: q.to,
      status: splitCsv(q.status),
    });
    return runStep(req, reply, 'get_tax_calendar', { ...parsed }, 200, false, (store) => {
      const items = store.getTaxCalendar(parsed);
      const body = verifyOut(DemoResponses.taxCalendar, { items });
      return {
        body,
        output: {
          taxItemIds: items.map((t) => t.id),
          totalKopecks: sumMoney(items.map((t) => t.amount)).kopecks,
        },
      };
    });
  });

  app.post('/drafts', async (req, reply) => {
    const draft = parseWith(DemoRequests.draft, req.body);
    return runStep(
      req,
      reply,
      'create_draft',
      draftLogInput(draft),
      201,
      true,
      (store, requestId, sandboxId) => {
        const body = verifyOut(DemoResponses.draft, store.createDraft(draft));
        for (const check of body.checks) {
          ctx.logStep(requestId, sandboxId, {
            actor: 'rules',
            action: check.rule,
            input: { documentId: body.document.id },
            result: check.result,
            ...(check.reason ? { reason: check.reason } : {}),
            ruleRef: check.ruleRef,
            durationMs: 0,
          });
        }
        const results = body.checks.map((c) => c.result);
        const worst = results.includes('block')
          ? 'block'
          : results.includes('warn')
            ? 'warn'
            : 'ok';
        return {
          body,
          output: {
            documentId: body.document.id,
            hash: body.hash,
            signable: body.signable,
          },
          result: worst,
        };
      },
    );
  });

  app.delete('/documents/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    return runStep(req, reply, 'delete_draft', { documentId: id }, 204, false, (store) => {
      store.deleteDraft(id);
      return { body: undefined };
    });
  });

  app.get('/documents/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    return runStep(req, reply, 'get_document', { documentId: id }, 200, false, (store) => {
      const body = verifyOut(DemoResponses.document, store.getDocument(id, true));
      return {
        body,
        output: { status: body.status, rejectCode: body.rejectReason?.code ?? null },
      };
    });
  });

  app.get('/documents', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    const parsed = parseWith(DocumentQuerySchema, {
      status: splitCsv(q.status),
      counterpartyId: optStr(q.counterpartyId),
      number: optStr(q.number),
      from: optStr(q.from),
      to: optStr(q.to),
      scheduleId: optStr(q.scheduleId),
      limit: typeof q.limit === 'string' ? Number(q.limit) : undefined,
    });
    return runStep(req, reply, 'list_documents', { ...parsed }, 200, false, (store) => {
      const items = store.listDocuments(parsed, false);
      const body = verifyOut(DemoResponses.documents, { items });
      return {
        body,
        output: { documentIds: items.map((d) => d.id) },
      };
    });
  });

  app.post('/sign-requests', async (req, reply) => {
    const parsed = parseWith(DemoRequests.signRequest, req.body);
    return runStep(
      req,
      reply,
      'code_sent',
      {
        action: parsed.action,
        documentIds: parsed.documents.map((d) => d.id),
        hashes: parsed.documents.map((d) => d.hash),
      },
      201,
      true,
      (store) => {
        const body = verifyOut(
          DemoResponses.signRequest,
          store.requestSignCode(parsed.action, parsed.documents),
        );
        return {
          body,
          output: {
            signRequestId: body.id,
            channel: body.channel,
            attemptsLeft: body.attemptsLeft,
          },
        };
      },
    );
  });

  app.post('/sign-requests/:id/confirm', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = parseWith(DemoRequests.confirm, req.body);
    //код подтверждения в журнал не пишем (contracts/log-format.md, раздел 5)
    return runStep(req, reply, 'sign_verified', { signRequestId: id }, 200, true, (store) => {
      const rawResult = store.confirm(id, parsed.code);
      const body =
        rawResult.action === 'sign'
          ? verifyOut(DemoResponses.signResult, rawResult)
          : verifyOut(DemoResponses.revokeResult, rawResult);
      return {
        body,
        output: {
          documents: body.documents.map((d) => ({ id: d.id, status: d.status })),
        },
      };
    });
  });

  app.post('/schedules', async (req, reply) => {
    const parsed = parseWith(DemoRequests.schedule, req.body);
    return runStep(
      req,
      reply,
      'create_schedule',
      {
        counterpartyId: parsed.counterpartyId,
        dayOfMonth: parsed.dayOfMonth,
        amountKopecks: parsed.amount.kopecks,
      },
      201,
      true,
      (store) => {
        const body = verifyOut(DemoResponses.schedule, store.createSchedule(parsed));
        return {
          body,
          output: { scheduleId: body.id, dayOfMonth: body.dayOfMonth },
        };
      },
    );
  });

  app.get('/schedules', async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    const parsed = parseWith(ScheduleListQuerySchema, {
      accountId: q.accountId,
      status: splitCsv(q.status),
    });
    return runStep(
      req,
      reply,
      'list_schedules',
      { accountId: parsed.accountId },
      200,
      false,
      (store) => {
        const items = store.listSchedules(parsed.accountId, parsed.status);
        const body = verifyOut(DemoResponses.schedules, { items });
        return {
          body,
          output: {
            scheduleIds: items.map((s) => s.id),
            statuses: items.map((s) => s.status),
          },
          result: items.length === 0 ? 'empty' : 'ok',
        };
      },
    );
  });

  app.post('/schedules/:id/stop', async (req, reply) => {
    const { id } = req.params as { id: string };
    return runStep(req, reply, 'stop_schedule', { scheduleId: id }, 200, false, (store) => {
      const body = verifyOut(DemoResponses.schedule, store.stopSchedule(id));
      return {
        body,
        output: { scheduleId: body.id, status: body.status },
      };
    });
  });

  //методы панели демо, contracts/bank-api.md, раздел 10, каждое переключение пишется с actor, ui
  app.post('/demo/reset', async (req) => {
    const { sandboxId, requestId, store } = resolveCtx(req, true);
    store.reset();
    ctx.logStep(requestId, sandboxId, {
      actor: 'ui',
      action: 'demo_reset',
      input: {},
      result: 'ok',
      durationMs: 0,
    });
    return { ok: true };
  });

  app.post('/demo/clock', async (req) => {
    const { sandboxId, requestId, store } = resolveCtx(req, true);
    const parsed = parseWith(DemoClockBodySchema, req.body);
    const events = store.setClock(parsed.date, parsed.time);
    ctx.logStep(requestId, sandboxId, {
      actor: 'ui',
      action: 'demo_clock_set',
      input: { date: parsed.date, time: parsed.time },
      result: 'ok',
      durationMs: 0,
    });
    logTransitions(ctx, requestId, sandboxId, events);
    return { ok: true, date: parsed.date, time: parsed.time };
  });

  app.post('/demo/reject-next', async (req) => {
    const { sandboxId, requestId, store } = resolveCtx(req, true);
    const parsed = parseWith(DemoRejectBodySchema, req.body ?? {});
    store.setRejectNext(parsed.code);
    ctx.logStep(requestId, sandboxId, {
      actor: 'ui',
      action: 'demo_reject_next',
      input: { code: parsed.code },
      result: 'ok',
      durationMs: 0,
    });
    return { ok: true, code: parsed.code };
  });

  app.post('/demo/unavailable', async (req) => {
    const { store } = resolveCtx(req, true);
    const parsed = parseWith(DemoUnavailableBodySchema, req.body);
    store.setUnavailable(parsed.on);
    return { ok: true, on: parsed.on };
  });

  app.get('/demo/sign-code', async (req) => {
    const { store } = resolveCtx(req, true);
    return store.getSignCodeForDemo();
  });

  app.post('/demo/state', async (req) => {
    const { sandboxId, requestId, store } = resolveCtx(req, true);
    const parsed = parseWith(DemoStateBodySchema, req.body);
    store.setState(parsed.state);
    ctx.logStep(requestId, sandboxId, {
      actor: 'ui',
      action: 'demo_state_set',
      input: { state: parsed.state },
      result: 'ok',
      durationMs: 0,
    });
    return { ok: true, state: parsed.state };
  });

  app.setErrorHandler((error, _req, reply) => {
    if (isBankError(error)) {
      const formatted = formatBankError(error);
      return reply.code(formatted.status).send(formatted.body);
    }
    return reply.code(500).send({
      error: { code: 'internal', message: 'internal' },
    });
  });

  return Object.assign(app, {
    context: ctx,
    get store() {
      return ctx.store;
    },
  });
}
