//адаптер Второго банка, contracts/second-bank-api.md. Это и есть путь внедрения: для настоящего банка
//пишется такой же класс, а Вера не меняется (AGENTS.md, раздел 8)
import { z } from 'zod';
import {
  InternalError,
  NotFoundError,
  isBankError,
  sumMoney,
  type DateRange,
  type DocumentQuery,
  type InvoiceQuery,
  type PaymentDocument,
  type PaymentDraft,
  type ScheduleDraft,
  type SignAction,
  type StatementQuery,
} from '@vera/domain';
import type { StepSink } from '@vera/log';
import { BankHttp, type HttpRequest, type HttpResponse } from '../http.ts';
import { bankStep } from '../steps.ts';
import type { BankGateway, GatewayOptions } from '../gateway.ts';
import { draftInput } from '../demo/mock-gateway.ts';
import { documentSummary, draftSummary, invoiceSummary, statementSummary } from '../summaries.ts';
import {
  ERR_BEFORE_OPENED,
  STATE_TO_STATUS,
  STATUS_TO_STATE,
  bankDayAt,
  fromSecondDate,
  fromSecondSum,
  fromSecondTime,
  fromSecondValidation,
  numericId,
  secondError,
  secondErrorNo,
  toSecondDate,
  toSecondPurposeCode,
  toSecondSum,
  withPrefix,
} from './convert.ts';
import {
  MAX_PAGE_SIZE,
  SECOND_HEADERS,
  SecondAccount,
  SecondBalance,
  SecondBill,
  SecondBudgetItem,
  SecondCreatedPayment,
  SecondDeleted,
  SecondOtp,
  SecondOtpDone,
  SecondPartner,
  SecondPayment,
  SecondStanding,
  SecondStandingCreated,
  SecondStatement,
  pageOf,
} from './schemas.ts';
import {
  checked,
  emptyStatement,
  mapAccount,
  mapBalance,
  mapBill,
  mapBudgetItem,
  mapPartner,
  mapPayment,
  mapStanding,
  mapStatement,
} from './map.ts';

export type SecondGatewayOptions = GatewayOptions & {
  //счет у Второго банка задается номером IBAN, а не идентификатором: acc_1 → BY88… (раздел 2.1)
  accounts: Record<string, string>;
  //BANK_DAY_END из .env: окончание банковского дня по часам банка (bank-api.md, раздел 5.1, В-21)
  bankDayEnd?: string;
};

//BANK_DAY_END в .env.example: 16:00 – решение для демо
const DEFAULT_BANK_DAY_END = '16:00';
//сколько документов отдает список по умолчанию, как у Демобанка (bank-api.md, раздел 4.10)
const DEFAULT_DOCUMENT_LIMIT = 20;

const BILL_KIND = { payable: 'TO_PAY', receivable: 'TO_RECEIVE' } as const;
const BILL_STATE = {
  unpaid: 'OPEN',
  in_payment: 'IN_PAYMENT',
  paid: 'PAID',
  expected: 'EXPECTED',
  received: 'RECEIVED',
} as const;
const DRAFT_KIND = {
  counterparty: 'PARTNER',
  invoice: 'BILL',
  budget: 'BUDGET',
  repeat: 'COPY',
} as const;
const OTP_OP = { sign: 'SIGN', revoke: 'RECALL' } as const;

function decodeWith<T extends z.ZodType>(schema: T) {
  return (res: HttpResponse): z.infer<T> => {
    const error = secondError(res);
    if (error) throw error;
    return checked(schema, res.body);
  };
}

const commaList = <T extends string>(values: readonly T[] | undefined, map: Record<T, string>) =>
  values?.map((v) => map[v]).join(',');

export class HttpBankGateway implements BankGateway {
  readonly bank = 'second' as const;
  private readonly http: BankHttp;
  private readonly log: StepSink | undefined;
  private readonly accounts: Record<string, string>;
  private readonly bankDayEnd: string;

  constructor(options: SecondGatewayOptions) {
    this.http = new BankHttp(this.bank, options, SECOND_HEADERS);
    this.log = options.log;
    this.accounts = options.accounts;
    this.bankDayEnd = options.bankDayEnd ?? DEFAULT_BANK_DAY_END;
  }

  private iban(accountId: string): string {
    const iban = this.accounts[accountId];
    if (iban === undefined) throw new NotFoundError({ details: { resource: 'account' } });
    return iban;
  }

  private accountIdOf(iban: string): string {
    const found = Object.entries(this.accounts).find(([, value]) => value === iban);
    if (!found) throw new InternalError({ details: { reason: 'second_unknown_account' } });
    return found[0];
  }

  private get<T extends z.ZodType>(path: string, schema: T, query?: HttpRequest['query']) {
    return this.http.call({ method: 'GET', path, query }, decodeWith(schema));
  }

  private post<T extends z.ZodType>(path: string, body: unknown, schema: T, idempotent = true) {
    return this.http.call({ method: 'POST', path, body, idempotent }, decodeWith(schema));
  }

  //списки по страницам: читаем по порядку, пока page не равна pages (раздел 1, «Списки»)
  private async pages<T extends z.ZodType>(
    path: string,
    row: T,
    query: HttpRequest['query'] = {},
    limit = Number.POSITIVE_INFINITY,
  ): Promise<z.infer<T>[]> {
    const size = Math.min(MAX_PAGE_SIZE, limit);
    const rows: z.infer<T>[] = [];
    for (let page = 1; ; page += 1) {
      const res = await this.get(path, pageOf(row), { ...query, page, size });
      rows.push(...res.rows);
      if (res.page >= res.pages || rows.length >= limit) return rows.slice(0, limit);
    }
  }

  async getAccount(accountId: string) {
    const iban = this.iban(accountId);
    const [account, balance] = await Promise.all([
      this.get('/v2/accounts', SecondAccount, { iban }),
      this.get('/v2/balances', SecondBalance, { iban }),
    ]);
    return mapAccount(account, accountId, bankDayAt(fromSecondTime(balance.date), this.bankDayEnd));
  }

  getBalance(accountId: string) {
    return bankStep(
      this.log,
      this.bank,
      'get_balance',
      { accountId },
      async () =>
        mapBalance(
          await this.get('/v2/balances', SecondBalance, { iban: this.iban(accountId) }),
          accountId,
        ),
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
      () => this.statement(query),
      statementSummary,
    );
  }

  private async statement(query: StatementQuery) {
    const iban = this.iban(query.accountId);
    const params = {
      iban,
      date_from: toSecondDate(query.from),
      date_to: toSecondDate(query.to),
      partner_id:
        query.counterpartyId === undefined ? undefined : numericId('cp_', query.counterpartyId),
      dc: query.direction === undefined ? undefined : query.direction === 'outgoing' ? 'D' : 'C',
    };
    const pages: z.infer<typeof SecondStatement>[] = [];
    try {
      for (let page = 1; ; page += 1) {
        const res = await this.http.call(
          { method: 'GET', path: '/v2/statement', query: { ...params, page, size: MAX_PAGE_SIZE } },
          (r) =>
            secondErrorNo(r.body) === ERR_BEFORE_OPENED ? null : decodeWith(SecondStatement)(r),
        );
        if (res === null) return this.beforeOpened(query);
        pages.push(res);
        if (res.page >= res.pages) return mapStatement(pages, query.accountId);
      }
    } catch (error) {
      if (isBankError(error)) throw error;
      throw new InternalError({ details: { reason: 'second_statement' } });
    }
  }

  //ошибка 2201 – не ошибка для Веры: пустая выписка и дата открытия счета как начало истории
  private async beforeOpened(query: StatementQuery) {
    const account = await this.get('/v2/accounts', SecondAccount, {
      iban: this.iban(query.accountId),
    });
    const historyStart = fromSecondDate(account.opened);
    return emptyStatement(query.accountId, query.from, query.to, historyStart);
  }

  findCounterparties(query: string) {
    return bankStep(
      this.log,
      this.bank,
      'find_counterparties',
      { queryLength: query.length },
      async () =>
        (await this.pages('/v2/partners', SecondPartner, { search: query })).map(mapPartner),
      (items) => ({
        output: { count: items.length, counterpartyIds: items.map((c) => c.id) },
        result: items.length === 0 ? 'empty' : 'ok',
      }),
    );
  }

  listInvoices(query: InvoiceQuery) {
    const params = {
      kind: BILL_KIND[query.direction ?? 'payable'],
      state: commaList(query.status, BILL_STATE),
      pay_till_from: query.dueFrom === undefined ? undefined : toSecondDate(query.dueFrom),
      pay_till_to: query.dueTo === undefined ? undefined : toSecondDate(query.dueTo),
      partner_id:
        query.counterpartyId === undefined ? undefined : numericId('cp_', query.counterpartyId),
    };
    return bankStep(
      this.log,
      this.bank,
      'list_invoices',
      { ...query },
      async () => (await this.pages('/v2/bills', SecondBill, params)).map(mapBill),
      invoiceSummary,
    );
  }

  getTaxCalendar(range: DateRange) {
    const params = { from: toSecondDate(range.from), to: toSecondDate(range.to) };
    return bankStep(
      this.log,
      this.bank,
      'get_tax_calendar',
      { ...range },
      async () =>
        (await this.pages('/v2/budget-calendar', SecondBudgetItem, params)).map(mapBudgetItem),
      (items) => ({
        output: {
          taxItemIds: items.map((t) => t.id),
          totalKopecks: sumMoney(items.map((t) => t.amount)).kopecks,
        },
      }),
    );
  }

  //тело черновика в формате Второго банка, раздел 2.7
  private draftBody(draft: PaymentDraft) {
    const body: Record<string, unknown> = {
      iban_from: this.iban(draft.accountId),
      kind: DRAFT_KIND[draft.type],
    };
    if (draft.type === 'counterparty') {
      body.partner_id = numericId('cp_', draft.counterpartyId);
      if (draft.purposeCode) Object.assign(body, toSecondPurposeCode(draft.purposeCode));
    }
    if (draft.type === 'invoice') body.bill_id = numericId('inv_', draft.invoiceId);
    if (draft.type === 'budget') body.item_id = numericId('tax_', draft.taxItemId);
    if (draft.type === 'repeat') body.copy_of = numericId('d_', draft.repeatOf);
    if (draft.amount) body.sum = toSecondSum(draft.amount);
    if (draft.purpose) body.details = draft.purpose.join('\n');
    if (draft.scheduleId) body.standing_id = numericId('sch_', draft.scheduleId);
    if (draft.batchId) body.group = draft.batchId;
    return body;
  }

  createDraft(draft: PaymentDraft) {
    return bankStep(
      this.log,
      this.bank,
      'create_draft',
      draftInput(draft),
      async () => {
        const created = await this.post(
          '/v2/payments',
          this.draftBody(draft),
          SecondCreatedPayment,
        );
        //документ целиком адаптер дочитывает отдельным запросом (раздел 2.7)
        const document = await this.document(created.doc_id, false);
        return {
          document,
          hash: created.checksum,
          signable: created.can_sign,
          checks: created.validation.map(fromSecondValidation),
        };
      },
      draftSummary,
    );
  }

  deleteDraft(id: string) {
    return bankStep(
      this.log,
      this.bank,
      'delete_draft',
      { documentId: id },
      async () => {
        const res = await this.http.call(
          { method: 'DELETE', path: `/v2/payments/${numericId('d_', id)}` },
          decodeWith(SecondDeleted),
        );
        if (!res.deleted) throw new InternalError({ details: { reason: 'second_not_deleted' } });
      },
      () => ({}),
    );
  }

  //история статусов есть только у одного документа, как у Демобанка (bank-api.md, раздел 4.9)
  private async document(docId: number, withHistory: boolean): Promise<PaymentDocument> {
    const doc = mapPayment(await this.get(`/v2/payments/${docId}`, SecondPayment));
    return withHistory ? doc : withoutHistory(doc);
  }

  getDocument(id: string) {
    return bankStep(
      this.log,
      this.bank,
      'get_document',
      { documentId: id },
      () => this.document(numericId('d_', id), true),
      documentSummary,
    );
  }

  listDocuments(query: DocumentQuery) {
    const params = {
      partner_id:
        query.counterpartyId === undefined ? undefined : numericId('cp_', query.counterpartyId),
      state: query.status?.map((s) => STATUS_TO_STATE[s]).join(','),
      doc_no: query.number,
      date_from: query.from === undefined ? undefined : toSecondDate(query.from),
      date_to: query.to === undefined ? undefined : toSecondDate(query.to),
      standing_id: query.scheduleId === undefined ? undefined : numericId('sch_', query.scheduleId),
    };
    const limit = query.limit ?? DEFAULT_DOCUMENT_LIMIT;
    return bankStep(
      this.log,
      this.bank,
      'list_documents',
      { ...query },
      async () =>
        (await this.pages('/v2/payments', SecondPayment, params, limit)).map((row) =>
          withoutHistory(mapPayment(row)),
        ),
      (items) => ({ output: { documentIds: items.map((d) => d.id) } }),
    );
  }

  requestSignCode(documents: { id: string; hash: string }[], action: SignAction) {
    const body = {
      op: OTP_OP[action],
      docs: documents.map((d) => ({ doc_id: numericId('d_', d.id), checksum: d.hash })),
    };
    return bankStep(
      this.log,
      this.bank,
      'code_sent',
      { action, documentIds: documents.map((d) => d.id), hashes: documents.map((d) => d.hash) },
      async () => {
        const otp = await this.post('/v2/otp', body, SecondOtp);
        return {
          id: withPrefix('sr_', otp.otp_id),
          action: otp.op === 'SIGN' ? ('sign' as const) : ('revoke' as const),
          documentIds: documents.map((d) => d.id),
          total: fromSecondSum(otp.total, otp.ccy),
          //канала Второй банк не называет, другого в имитации нет: код приходит в СМС
          channel: 'sms' as const,
          codeLength: otp.len,
          attemptsLeft: otp.tries,
          expiresAt: fromSecondTime(otp.valid_till),
        };
      },
      (sr) => ({
        output: { signRequestId: sr.id, channel: sr.channel, attemptsLeft: sr.attemptsLeft },
      }),
    );
  }

  //действия в ответе нет: адаптер знает его сам, потому что подпись и отзыв – разные методы
  private async confirm(signRequestId: string, code: string) {
    const done = await this.post(
      `/v2/otp/${numericId('sr_', signRequestId)}`,
      { otp: code },
      SecondOtpDone,
    );
    if (!done.done) throw new InternalError({ details: { reason: 'second_otp_not_done' } });
    return done.docs.map((d) => ({
      id: withPrefix('d_', d.doc_id),
      status: STATE_TO_STATUS[d.state],
      hash: d.checksum,
    }));
  }

  signDrafts(signRequestId: string, code: string) {
    return bankStep(
      this.log,
      this.bank,
      'sign_verified',
      { signRequestId },
      async () => ({
        signRequestId,
        action: 'sign' as const,
        result: 'ok' as const,
        documents: await this.confirm(signRequestId, code),
      }),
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
        const documents = await this.confirm(signRequestId, code);
        if (documents.length !== 1 || documents[0]?.id !== id) {
          throw new InternalError({ details: { reason: 'revoke_document_mismatch' } });
        }
        return { signRequestId, action: 'revoke' as const, result: 'ok' as const, documents };
      },
      (r) => ({ output: { status: r.documents[0]?.status ?? null } }),
    );
  }

  createSchedule(schedule: ScheduleDraft) {
    const body = {
      iban_from: this.iban(schedule.accountId),
      partner_id: numericId('cp_', schedule.counterpartyId),
      sum: toSecondSum(schedule.amount),
      details: schedule.purpose.join('\n'),
      ...toSecondPurposeCode(schedule.purposeCode),
      day: schedule.dayOfMonth,
      start: toSecondDate(schedule.firstDate),
    };
    return bankStep(
      this.log,
      this.bank,
      'create_schedule',
      {
        counterpartyId: schedule.counterpartyId,
        dayOfMonth: schedule.dayOfMonth,
        amountKopecks: schedule.amount.kopecks,
      },
      async () => {
        const created = await this.post('/v2/standing', body, SecondStandingCreated);
        return this.findSchedule(schedule.accountId, created.standing_id);
      },
      (s) => ({ output: { scheduleId: s.id, dayOfMonth: s.dayOfMonth } }),
    );
  }

  //ответ на создание и остановку короткий, расписание целиком адаптер берет из списка
  private async findSchedule(accountId: string, standingId: number) {
    const found = (await this.listSchedules(accountId)).find(
      (s) => s.id === withPrefix('sch_', standingId),
    );
    if (!found) throw new NotFoundError({ details: { resource: 'schedule' } });
    return found;
  }

  async listSchedules(accountId: string) {
    const rows = await this.pages('/v2/standing', SecondStanding, { iban: this.iban(accountId) });
    return rows.map((row) => mapStanding(row, this.accountIdOf(row.iban_from)));
  }

  stopSchedule(id: string) {
    const standingId = numericId('sch_', id);
    return bankStep(
      this.log,
      this.bank,
      'stop_schedule',
      { scheduleId: id },
      async () => {
        //формат ответа на остановку в контракте не описан, важно только, что ошибки нет
        await this.post(`/v2/standing/${standingId}/off`, {}, z.unknown(), false);
        //у расписания один счет-плательщик, ищем его по всем счетам адаптера
        for (const accountId of Object.keys(this.accounts)) {
          const found = (await this.listSchedules(accountId)).find((s) => s.id === id);
          if (found) return found;
        }
        throw new NotFoundError({ details: { resource: 'schedule' } });
      },
      (s) => ({ output: { scheduleId: s.id, status: s.status } }),
    );
  }
}

function withoutHistory(doc: PaymentDocument): PaymentDocument {
  const copy = { ...doc };
  delete copy.statusHistory;
  return copy;
}
