//тестовый Демобанк: HTTP API по contracts/bank-api.md поверх FakeBank. Запросы проверяются теми же
//схемами, что возьмет настоящий банк (packages/gateway/src/demo/schemas.ts)
import {
  DateRangeSchema,
  DocumentQuerySchema,
  InvoiceQuerySchema,
  StatementQuerySchema,
  ValidationFailedError,
  type BankError,
} from '@vera/domain';
import type { z } from 'zod';
import { DemoRequests } from '../../src/demo/schemas.ts';
import type { FakeBank } from './core.ts';
import { startServer, type Route } from './http-server.ts';

function valid<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ValidationFailedError();
  return parsed.data;
}

const list = (value: string | null) => (value === null ? undefined : value.split(','));
const opt = (value: string | null) => value ?? undefined;
const ok = (body: unknown, status = 200) => ({ status, body });

function errorReply(error: BankError) {
  const body = {
    error: {
      code: error.code,
      message: error.code,
      details: error.details,
      ...(error.ruleRef ? { ruleRef: error.ruleRef } : {}),
    },
  };
  return { status: error.httpStatus ?? 500, body };
}

function routes(bank: FakeBank): Route[] {
  return [
    {
      method: 'GET',
      path: /^\/accounts\/([^/]+)$/,
      handle: ({ params }) => ok(bank.getAccount(params[0] ?? '')),
    },
    {
      method: 'GET',
      path: /^\/accounts\/([^/]+)\/balance$/,
      handle: ({ params }) => ok(bank.getBalance(params[0] ?? '')),
    },
    {
      method: 'GET',
      path: /^\/accounts\/([^/]+)\/statement$/,
      handle: ({ params, query }) =>
        ok(
          bank.getStatement(
            valid(StatementQuerySchema, {
              accountId: params[0],
              from: query.get('from'),
              to: query.get('to'),
              counterpartyId: opt(query.get('counterpartyId')),
              direction: opt(query.get('direction')),
            }),
          ),
        ),
    },
    {
      method: 'GET',
      path: /^\/counterparties$/,
      handle: ({ query }) => ok({ items: bank.findCounterparties(query.get('query') ?? '') }),
    },
    {
      method: 'GET',
      path: /^\/invoices$/,
      handle: ({ query }) =>
        ok({
          items: bank.listInvoices(
            valid(InvoiceQuerySchema, {
              direction: opt(query.get('direction')),
              status: list(query.get('status')),
              dueFrom: opt(query.get('dueFrom')),
              dueTo: opt(query.get('dueTo')),
              counterpartyId: opt(query.get('counterpartyId')),
            }),
          ),
        }),
    },
    {
      method: 'GET',
      path: /^\/tax-calendar$/,
      handle: ({ query }) =>
        ok({
          items: bank.getTaxCalendar(
            valid(DateRangeSchema, { from: query.get('from'), to: query.get('to') }),
          ),
        }),
    },
    {
      method: 'POST',
      path: /^\/drafts$/,
      handle: async ({ body }) => ok(await bank.createDraft(valid(DemoRequests.draft, body)), 201),
    },
    {
      method: 'DELETE',
      path: /^\/documents\/([^/]+)$/,
      handle: ({ params }) => {
        bank.deleteDraft(params[0] ?? '');
        return { status: 204 };
      },
    },
    {
      method: 'GET',
      path: /^\/documents\/([^/]+)$/,
      handle: ({ params }) => ok(bank.getDocument(params[0] ?? '')),
    },
    {
      method: 'GET',
      path: /^\/documents$/,
      handle: ({ query }) => {
        const limit = query.get('limit');
        return ok({
          items: bank.listDocuments(
            valid(DocumentQuerySchema, {
              status: list(query.get('status')),
              counterpartyId: opt(query.get('counterpartyId')),
              number: opt(query.get('number')),
              scheduleId: opt(query.get('scheduleId')),
              limit: limit === null ? undefined : Number(limit),
            }),
          ),
        });
      },
    },
    {
      method: 'POST',
      path: /^\/sign-requests$/,
      handle: ({ body }) => {
        const req = valid(DemoRequests.signRequest, body);
        return ok(bank.requestSignCode(req.action, req.documents), 201);
      },
    },
    {
      method: 'POST',
      path: /^\/sign-requests\/([^/]+)\/confirm$/,
      handle: ({ params, body }) =>
        ok(bank.confirm(params[0] ?? '', valid(DemoRequests.confirm, body).code)),
    },
    {
      method: 'POST',
      path: /^\/schedules$/,
      handle: ({ body }) => ok(bank.createSchedule(valid(DemoRequests.schedule, body)), 201),
    },
    {
      method: 'GET',
      path: /^\/schedules$/,
      handle: ({ query }) => {
        const statuses = list(query.get('status'));
        const items = bank.listSchedules(query.get('accountId') ?? '');
        return ok({ items: items.filter((s) => !statuses || statuses.includes(s.status)) });
      },
    },
    {
      method: 'POST',
      path: /^\/schedules\/([^/]+)\/stop$/,
      handle: ({ params }) => ok(bank.stopSchedule(params[0] ?? '')),
    },
  ];
}

export function startDemoBank(bank: FakeBank, options: { demoMode?: boolean } = {}) {
  return startServer({
    bank,
    routes: routes(bank),
    idempotencyHeader: 'Idempotency-Key',
    unavailable: () => ({
      status: 503,
      body: { error: { code: 'bank_unavailable', message: 'bank_unavailable' } },
    }),
    error: errorReply,
    ...(options.demoMode
      ? {
          requireSandbox: () => ({
            status: 400,
            body: { error: { code: 'sandbox_required', message: 'sandbox_required' } },
          }),
        }
      : {}),
  });
}
