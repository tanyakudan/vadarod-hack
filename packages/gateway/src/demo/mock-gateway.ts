//шлюз к HTTP API Демобанка, contracts/bank-api.md. Вера ходит в банк только через него (AGENTS.md, раздел 8)
import type { z } from 'zod';
import {
  InternalError,
  bankErrorFromCode,
  isBankErrorCode,
  sumMoney,
  type DateRange,
  type DocumentQuery,
  type InvoiceQuery,
  type PaymentDraft,
  type ScheduleDraft,
  type SignAction,
  type StatementQuery,
} from '@vera/domain';
import type { StepSink } from '@vera/log';
import { BankHttp, type HttpRequest, type HttpResponse } from '../http.ts';
import { bankStep } from '../steps.ts';
import type { BankGateway, GatewayOptions } from '../gateway.ts';
import { DEMO_HEADERS, DemoResponses, ErrorEnvelopeSchema } from './schemas.ts';
import {
  accountSummary,
  documentSummary,
  draftSummary,
  invoiceSummary,
  scheduleListSummary,
  statementSummary,
} from '../summaries.ts';

//ответ банка с ошибкой превращается в тип из @vera/domain. Непонятный ответ – сбой в банке
export function demoError(res: HttpResponse): Error {
  const parsed = ErrorEnvelopeSchema.safeParse(res.body);
  if (parsed.success && isBankErrorCode(parsed.data.error.code)) {
    const { code, details, ruleRef } = parsed.data.error;
    return bankErrorFromCode(code, { details: details ?? {}, ruleRef: ruleRef ?? null });
  }
  //503 без тела тоже значит «банк недоступен»: раздел 9
  return bankErrorFromCode(res.status === 503 ? 'bank_unavailable' : 'internal', {
    details: { status: res.status },
  });
}

function decodeWith<T extends z.ZodType>(schema: T, okStatus: number) {
  return (res: HttpResponse): z.infer<T> => {
    if (res.status !== okStatus) throw demoError(res);
    const parsed = schema.safeParse(res.body);
    //ответ не по контракту – ошибка банка, а не данные: Вера не должна строить на нем ответ
    if (!parsed.success) throw new InternalError({ details: { reason: 'response_schema' } });
    return parsed.data;
  };
}

const list = (values: readonly string[] | undefined) => values?.join(',');
const enc = encodeURIComponent;

export class MockBankGateway implements BankGateway {
  readonly bank = 'demo' as const;
  private readonly http: BankHttp;
  private readonly log: StepSink | undefined;

  constructor(options: GatewayOptions) {
    this.http = new BankHttp(this.bank, options, DEMO_HEADERS);
    this.log = options.log;
  }

  private get<T extends z.ZodType>(path: string, schema: T, query?: HttpRequest['query']) {
    return this.http.call({ method: 'GET', path, query }, decodeWith(schema, 200));
  }

  private post<T extends z.ZodType>(path: string, body: unknown, schema: T, status = 201) {
    return this.http.call(
      { method: 'POST', path, body, idempotent: true },
      decodeWith(schema, status),
    );
  }

  //реквизиты счета в журнал не идут, только идентификатор и начало истории (log-format.md, раздел 3)
  getAccount(accountId: string) {
    return bankStep(
      this.log,
      this.bank,
      'get_account',
      { accountId },
      () => this.get(`/accounts/${enc(accountId)}`, DemoResponses.account),
      accountSummary,
    );
  }

  getBalance(accountId: string) {
    return bankStep(
      this.log,
      this.bank,
      'get_balance',
      { accountId },
      () => this.get(`/accounts/${enc(accountId)}/balance`, DemoResponses.balance),
      (b) => ({ output: { balanceKopecks: b.balance.kopecks, pendingKopecks: b.pending.kopecks } }),
    );
  }

  getStatement(query: StatementQuery) {
    const { accountId, ...filter } = query;
    return bankStep(
      this.log,
      this.bank,
      'get_statement',
      { accountId, ...filter },
      () => this.get(`/accounts/${enc(accountId)}/statement`, DemoResponses.statement, filter),
      statementSummary,
    );
  }

  //сам запрос – имя человека, в журнал идет только его длина (log-format.md, раздел 5)
  findCounterparties(query: string) {
    return bankStep(
      this.log,
      this.bank,
      'find_counterparties',
      { queryLength: query.length },
      async () =>
        (await this.get('/counterparties', DemoResponses.counterparties, { query })).items,
      (items) => ({
        output: { count: items.length, counterpartyIds: items.map((c) => c.id) },
        result: items.length === 0 ? 'empty' : 'ok',
      }),
    );
  }

  listInvoices(query: InvoiceQuery) {
    const params = { ...query, status: list(query.status) };
    return bankStep(
      this.log,
      this.bank,
      'list_invoices',
      { ...query },
      async () => (await this.get('/invoices', DemoResponses.invoices, params)).items,
      invoiceSummary,
    );
  }

  getTaxCalendar(range: DateRange) {
    return bankStep(
      this.log,
      this.bank,
      'get_tax_calendar',
      { ...range },
      async () => (await this.get('/tax-calendar', DemoResponses.taxCalendar, range)).items,
      (items) => ({
        output: {
          taxItemIds: items.map((t) => t.id),
          totalKopecks: sumMoney(items.map((t) => t.amount)).kopecks,
        },
      }),
    );
  }

  createDraft(draft: PaymentDraft) {
    return bankStep(
      this.log,
      this.bank,
      'create_draft',
      draftInput(draft),
      () => this.post('/drafts', draft, DemoResponses.draft),
      draftSummary,
    );
  }

  deleteDraft(id: string) {
    return bankStep(
      this.log,
      this.bank,
      'delete_draft',
      { documentId: id },
      () =>
        this.http.call({ method: 'DELETE', path: `/documents/${enc(id)}` }, (res) => {
          if (res.status !== 204) throw demoError(res);
        }),
      () => ({}),
    );
  }

  getDocument(id: string) {
    return bankStep(
      this.log,
      this.bank,
      'get_document',
      { documentId: id },
      () => this.get(`/documents/${enc(id)}`, DemoResponses.document),
      documentSummary,
    );
  }

  listDocuments(query: DocumentQuery) {
    const params = { ...query, status: list(query.status) };
    return bankStep(
      this.log,
      this.bank,
      'list_documents',
      { ...query },
      async () => (await this.get('/documents', DemoResponses.documents, params)).items,
      (items) => ({ output: { documentIds: items.map((d) => d.id) } }),
    );
  }

  requestSignCode(documents: { id: string; hash: string }[], action: SignAction) {
    return bankStep(
      this.log,
      this.bank,
      'code_sent',
      { action, documentIds: documents.map((d) => d.id), hashes: documents.map((d) => d.hash) },
      () => this.post('/sign-requests', { action, documents }, DemoResponses.signRequest),
      (sr) => ({
        output: { signRequestId: sr.id, channel: sr.channel, attemptsLeft: sr.attemptsLeft },
      }),
    );
  }

  //код из СМС уходит в банк, но не в журнал: в записи только факт и итог (log-format.md, раздел 5)
  signDrafts(signRequestId: string, code: string) {
    return bankStep(
      this.log,
      this.bank,
      'sign_verified',
      { signRequestId },
      () =>
        this.post(
          `/sign-requests/${enc(signRequestId)}/confirm`,
          { code },
          DemoResponses.signResult,
          200,
        ),
      (r) => ({ output: { documents: r.documents.map((d) => ({ id: d.id, status: d.status })) } }),
    );
  }

  revokeDocument(id: string, signRequestId: string, code: string) {
    return bankStep(
      this.log,
      this.bank,
      'revoke_document',
      { documentId: id, signRequestId },
      async () => {
        const result = await this.post(
          `/sign-requests/${enc(signRequestId)}/confirm`,
          { code },
          DemoResponses.revokeResult,
          200,
        );
        //код подтверждает отзыв другого документа – значит, Вера перепутала запрос кода
        if (result.documents[0]?.id !== id)
          throw new InternalError({ details: { reason: 'revoke_document_mismatch' } });
        return result;
      },
      (r) => ({ output: { status: r.documents[0]?.status ?? null } }),
    );
  }

  createSchedule(schedule: ScheduleDraft) {
    return bankStep(
      this.log,
      this.bank,
      'create_schedule',
      {
        counterpartyId: schedule.counterpartyId,
        dayOfMonth: schedule.dayOfMonth,
        amountKopecks: schedule.amount.kopecks,
      },
      () => this.post('/schedules', schedule, DemoResponses.schedule),
      (s) => ({ output: { scheduleId: s.id, dayOfMonth: s.dayOfMonth } }),
    );
  }

  //все расписания счета, и действующие, и остановленные (bank-api.md, раздел 4.13)
  listSchedules(accountId: string) {
    return bankStep(
      this.log,
      this.bank,
      'list_schedules',
      { accountId },
      async () => (await this.get('/schedules', DemoResponses.schedules, { accountId })).items,
      scheduleListSummary,
    );
  }

  stopSchedule(id: string) {
    return bankStep(
      this.log,
      this.bank,
      'stop_schedule',
      { scheduleId: id },
      () =>
        this.http.call(
          { method: 'POST', path: `/schedules/${enc(id)}/stop` },
          decodeWith(DemoResponses.schedule, 200),
        ),
      (s) => ({ output: { scheduleId: s.id, status: s.status } }),
    );
  }
}

//в журнал из черновика идут тип, идентификаторы и сумма, назначение – нет: в нем бывают имена
export function draftInput(draft: PaymentDraft) {
  const ids: Record<string, string> = { type: draft.type };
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
  return draft.amount ? { ...ids, amountKopecks: draft.amount.kopecks } : ids;
}
