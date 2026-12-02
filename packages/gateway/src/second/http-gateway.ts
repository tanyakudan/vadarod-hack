//адаптер Второго банка по спецификации API v1 из архива организаторов (Хакатон.rar).
//Реализует BankGateway поверх /api/v1/clients/{id}, /api/v1/accounts/{iban}/balance,
//counterparties, EAV-документов PAYDOCBY и цикла POST -> PATCH -> /sign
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
import {
  accountSummary,
  documentSummary,
  draftSummary,
  invoiceSummary,
  scheduleListSummary,
  statementSummary,
} from '../summaries.ts';
import {
  DOMAIN_TO_STATUS_ID,
  STATUS_ID_TO_DOMAIN,
  fromSecondSum,
  fromSecondTime,
  fromSecondValidation,
  numericId,
  secondError,
  toCounterpartyId,
  toSecondSum,
  withPrefix,
} from './convert.ts';
import {
  DEFAULT_VADAROD_CLIENT_ID,
  DEFAULT_VADAROD_CREATOR_ID,
  MAX_PAGE_SIZE,
  VadarodBalance,
  VadarodClient,
  VadarodCounterparty,
  VadarodCreatedDoc,
  VadarodDeleted,
  VadarodDocument,
  VadarodInvoice,
  VadarodOtp,
  VadarodRevokeResponse,
  VadarodSchedule,
  VadarodSignResponse,
  VadarodStatement,
  VadarodTaxItem,
  vadarodHeaders,
} from './schemas.ts';
import {
  checked,
  mapBalance,
  mapClientToAccount,
  mapCounterparty,
  mapDocument,
  mapInvoice,
  mapSchedule,
  mapStatement,
  mapTaxItem,
} from './map.ts';

export type SecondGatewayOptions = GatewayOptions & {
  //соответствие внутреннего accountId и IBAN счета, acc_1 -> BY88...
  accounts: Record<string, string>;
  //идентификатор клиента в API v1 (по умолчанию 2000000001 для демо-сценария, для архива 2000000020+)
  clientId?: number;
  //идентификатор пользователя-инициатора (customerCreatorId / signerId)
  creatorId?: number;
  //JWT-токен для заголовка Authorization, Bearer <token>
  authToken?: string;
};

const DEFAULT_DOCUMENT_LIMIT = 20;

function decodeWith<T extends z.ZodType>(schema: T) {
  return (res: HttpResponse): z.infer<T> => {
    const error = secondError(res);
    if (error) throw error;
    return checked(schema, res.body);
  };
}

export class HttpBankGateway implements BankGateway {
  readonly bank = 'second' as const;
  private readonly http: BankHttp;
  private readonly log: StepSink | undefined;
  private readonly accounts: Record<string, string>;
  private readonly clientId: number;
  private readonly creatorId: number;
  //связь signRequestId -> список documentId для вызова POST /documents/{docId}/sign
  private readonly otpDocs = new Map<string, number[]>();

  constructor(options: SecondGatewayOptions) {
    this.http = new BankHttp(this.bank, options, vadarodHeaders(options.authToken));
    this.log = options.log;
    this.accounts = options.accounts;
    this.clientId = options.clientId ?? DEFAULT_VADAROD_CLIENT_ID;
    this.creatorId = options.creatorId ?? DEFAULT_VADAROD_CREATOR_ID;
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

  private patch<T extends z.ZodType>(path: string, body: unknown, schema: T) {
    return this.http.call({ method: 'PATCH', path, body }, decodeWith(schema));
  }

  //постраничное чтение списков API v1 через limit и offset
  private async listPages<T extends z.ZodType>(
    path: string,
    row: T,
    query: HttpRequest['query'] = {},
    limit = Number.POSITIVE_INFINITY,
  ): Promise<z.infer<T>[]> {
    const out: z.infer<T>[] = [];
    for (let offset = 0; out.length < limit;) {
      const want = Math.min(MAX_PAGE_SIZE, limit - out.length);
      const chunk = await this.get(path, z.array(row), { ...query, limit: want, offset });
      out.push(...chunk);
      if (chunk.length === 0 || out.length >= limit) break;
      offset += chunk.length;
    }
    return out.slice(0, limit);
  }

  getAccount(accountId: string) {
    return bankStep(
      this.log,
      this.bank,
      'get_account',
      { accountId },
      async () => {
        const expectedIban = this.iban(accountId);
        const client = await this.get(`/api/v1/clients/${this.clientId}`, VadarodClient);
        return mapClientToAccount(client, accountId, expectedIban);
      },
      accountSummary,
    );
  }

  getBalance(accountId: string) {
    return bankStep(
      this.log,
      this.bank,
      'get_balance',
      { accountId },
      async () =>
        mapBalance(
          await this.get(`/api/v1/accounts/${this.iban(accountId)}/balance`, VadarodBalance),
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
      dateFrom: query.from,
      dateTo: query.to,
      counterpartyId:
        query.counterpartyId === undefined ? undefined : toCounterpartyId(query.counterpartyId),
      direction: query.direction,
    };
    const pages: z.infer<typeof VadarodStatement>[] = [];
    try {
      for (let offset = 0; ;) {
        const page = await this.get(`/api/v1/accounts/${iban}/statement`, VadarodStatement, {
          ...params,
          limit: MAX_PAGE_SIZE,
          offset,
        });
        pages.push(page);
        offset += page.operations.length;
        if (page.beforeHistoryStart || page.operations.length === 0 || offset >= page.totalCount) {
          return mapStatement(pages, query.accountId);
        }
      }
    } catch (error) {
      if (isBankError(error)) throw error;
      throw new InternalError({ details: { reason: 'second_statement' } });
    }
  }

  findCounterparties(query: string) {
    return bankStep(
      this.log,
      this.bank,
      'find_counterparties',
      { queryLength: query.length },
      async () => {
        const trimmed = query.trim();
        const isUnp = /^\d{9}$/.test(trimmed);
        const params = trimmed ? (isUnp ? { unp: trimmed } : { name: trimmed }) : undefined;
        const rows = await this.get(
          `/api/v1/clients/${this.clientId}/counterparties`,
          z.array(VadarodCounterparty),
          params,
        );
        return rows.map(mapCounterparty);
      },
      (items) => ({
        output: { count: items.length, counterpartyIds: items.map((c) => c.id) },
        result: items.length === 0 ? 'empty' : 'ok',
      }),
    );
  }

  listInvoices(query: InvoiceQuery) {
    const params = {
      direction: query.direction ?? 'payable',
      status: query.status?.join(','),
      dueFrom: query.dueFrom,
      dueTo: query.dueTo,
      counterpartyId:
        query.counterpartyId === undefined ? undefined : toCounterpartyId(query.counterpartyId),
    };
    return bankStep(
      this.log,
      this.bank,
      'list_invoices',
      { ...query },
      async () =>
        (
          await this.listPages(`/api/v1/clients/${this.clientId}/invoices`, VadarodInvoice, params)
        ).map(mapInvoice),
      invoiceSummary,
    );
  }

  getTaxCalendar(range: DateRange) {
    const params = { dateFrom: range.from, dateTo: range.to };
    return bankStep(
      this.log,
      this.bank,
      'get_tax_calendar',
      { ...range },
      async () =>
        (
          await this.listPages(
            `/api/v1/clients/${this.clientId}/tax-calendar`,
            VadarodTaxItem,
            params,
          )
        ).map(mapTaxItem),
      (items) => ({
        output: {
          taxItemIds: items.map((t) => t.id),
          totalKopecks: sumMoney(items.map((t) => t.amount)).kopecks,
        },
      }),
    );
  }

  //двухшаговое создание черновика строго по архиву, POST /documents -> PATCH /documents/{id}
  createDraft(draft: PaymentDraft) {
    return bankStep(
      this.log,
      this.bank,
      'create_draft',
      draftInput(draft),
      async () => {
        const iban = this.iban(draft.accountId);
        //шаг 1, инициализация пустого черновика (API Создание документа.docx)
        const created = await this.post(
          `/api/v1/clients/${this.clientId}/documents`,
          {
            docType: 'PAYDOCBY',
            serviceType: 'INTERNET_CLIENT',
            customerCreatorId: this.creatorId,
          },
          VadarodCreatedDoc,
          true,
        );
        //шаг 2, заполнение EAV-атрибутов и валидация (API Заполнение документа.docx)
        const attributes: { enumName: string; value: string | null }[] = [
          { enumName: 'PAYMENT_TYPE', value: '1' },
          { enumName: 'PAYMENT_URGENCY', value: '21' },
          { enumName: 'CHARGES_TYPE', value: '1' },
          { enumName: 'COMMON_COLUMNS_CUSTOMER_ACCOUNT', value: iban },
          { enumName: 'COMMON_COLUMNS_CUSTOMER_CURRENCY_CODE', value: '933' },
        ];
        if (draft.amount) {
          attributes.push({ enumName: 'COMMON_COLUMNS_AMOUNT', value: toSecondSum(draft.amount) });
        }
        if (draft.purpose) {
          attributes.push({ enumName: 'PAYMENT_PURPOSE', value: draft.purpose.join('\n') });
        }

        const draftMeta: Record<string, unknown> = { type: draft.type };
        if (draft.type === 'counterparty') {
          draftMeta.counterpartyId = toCounterpartyId(draft.counterpartyId);
          if (draft.purposeCode) draftMeta.purposeCode = draft.purposeCode;
        }
        if (draft.type === 'invoice') draftMeta.invoiceId = numericId('inv_', draft.invoiceId);
        if (draft.type === 'budget') draftMeta.taxItemId = numericId('tax_', draft.taxItemId);
        if (draft.type === 'repeat') draftMeta.repeatOf = numericId('d_', draft.repeatOf);
        if (draft.scheduleId) draftMeta.scheduleId = numericId('sch_', draft.scheduleId);
        if (draft.batchId) draftMeta.batchId = draft.batchId;

        const patched = await this.patch(
          `/api/v1/clients/${this.clientId}/documents/${created.id}`,
          { isFavorite: false, attributes, draftMeta },
          VadarodDocument,
        );

        const document = withoutHistory(mapDocument(patched));
        return {
          document,
          hash: patched.checksum ?? document.hash,
          signable: patched.canSign ?? true,
          checks: (patched.validation ?? []).map(fromSecondValidation),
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
          {
            method: 'DELETE',
            path: `/api/v1/clients/${this.clientId}/documents/${numericId('d_', id)}`,
          },
          decodeWith(VadarodDeleted),
        );
        if (!res.deleted) throw new InternalError({ details: { reason: 'second_not_deleted' } });
      },
      () => ({}),
    );
  }

  getDocument(id: string) {
    return bankStep(
      this.log,
      this.bank,
      'get_document',
      { documentId: id },
      async () =>
        mapDocument(
          await this.get(
            `/api/v1/clients/${this.clientId}/documents/${numericId('d_', id)}`,
            VadarodDocument,
          ),
        ),
      documentSummary,
    );
  }

  listDocuments(query: DocumentQuery) {
    const params = {
      docType: 'PAYDOCBY',
      counterpartyId:
        query.counterpartyId === undefined ? undefined : toCounterpartyId(query.counterpartyId),
      statusId: query.status?.map((s) => DOMAIN_TO_STATUS_ID[s]).join(','),
      docNumber: query.number,
      dateFrom: query.from,
      dateTo: query.to,
      scheduleId: query.scheduleId === undefined ? undefined : numericId('sch_', query.scheduleId),
    };
    const limit = query.limit ?? DEFAULT_DOCUMENT_LIMIT;
    return bankStep(
      this.log,
      this.bank,
      'list_documents',
      { ...query },
      async () =>
        (
          await this.listPages(
            `/api/v1/clients/${this.clientId}/documents`,
            VadarodDocument,
            params,
            limit,
          )
        ).map((row) => withoutHistory(mapDocument(row))),
      (items) => ({ output: { documentIds: items.map((d) => d.id) } }),
    );
  }

  requestSignCode(documents: { id: string; hash: string }[], action: SignAction) {
    const body = {
      action,
      documents: documents.map((d) => ({ documentId: numericId('d_', d.id), checksum: d.hash })),
    };
    return bankStep(
      this.log,
      this.bank,
      'code_sent',
      { documentIds: documents.map((d) => d.id), action },
      async () => {
        const res = await this.post(`/api/v1/clients/${this.clientId}/otp`, body, VadarodOtp, true);
        const signRequestId = withPrefix('sr_', res.otpId);
        this.otpDocs.set(signRequestId, res.documentIds);
        return {
          id: signRequestId,
          action: res.action,
          documentIds: res.documentIds.map((id) => withPrefix('d_', id)),
          channel: 'sms' as const,
          codeLength: res.codeLength,
          attemptsLeft: res.attemptsLeft,
          expiresAt: fromSecondTime(res.expiresAt),
          total: fromSecondSum(res.total, res.currencyCode),
        };
      },
      (sr) => ({
        output: {
          signRequestId: sr.id,
          documentIds: sr.documentIds,
          totalKopecks: sr.total.kopecks,
        },
      }),
    );
  }

  signDrafts(signRequestId: string, code: string) {
    return bankStep(
      this.log,
      this.bank,
      'sign_verified',
      { signRequestId },
      async () => {
        const docIds = this.otpDocs.get(signRequestId) ?? [0];
        const firstDocId = docIds[0] ?? 0;
        const res = await this.post(
          `/api/v1/clients/${this.clientId}/documents/${firstDocId}/sign`,
          {
            signerId: this.creatorId,
            signType: 'OTP_SMS',
            signature: code,
            signRequestId: numericId('sr_', signRequestId),
          },
          VadarodSignResponse,
          true,
        );
        const signed = res.signedDocuments ?? [
          { id: res.id, statusId: res.status.id, checksum: res.checksum ?? res.meta?.hash ?? '' },
        ];
        return {
          signRequestId,
          action: 'sign' as const,
          result: 'ok' as const,
          documents: signed.map((d) => {
            const status = STATUS_ID_TO_DOMAIN[d.statusId];
            if (!status) throw new InternalError({ details: { reason: 'second_unknown_status' } });
            return { id: withPrefix('d_', d.id), status, hash: d.checksum };
          }),
        };
      },
      (res) => ({ output: { documentIds: res.documents.map((d) => d.id) } }),
    );
  }

  revokeDocument(id: string, signRequestId: string, code: string) {
    return bankStep(
      this.log,
      this.bank,
      'revoke_document',
      { documentId: id, signRequestId },
      async () => {
        const res = await this.post(
          `/api/v1/clients/${this.clientId}/documents/${numericId('d_', id)}/revoke`,
          {
            signerId: this.creatorId,
            signType: 'OTP_SMS',
            signature: code,
            signRequestId: numericId('sr_', signRequestId),
          },
          VadarodRevokeResponse,
          true,
        );
        const status = STATUS_ID_TO_DOMAIN[res.statusId];
        if (!status) throw new InternalError({ details: { reason: 'second_unknown_status' } });
        return {
          signRequestId,
          action: 'revoke' as const,
          result: 'ok' as const,
          documents: [{ id: withPrefix('d_', res.id), status, hash: res.checksum }],
        };
      },
      (res) => {
        const doc = res.documents[0];
        return doc ? { output: { documentId: doc.id, status: doc.status } } : {};
      },
    );
  }

  createSchedule(schedule: ScheduleDraft) {
    const body = {
      accountNumber: this.iban(schedule.accountId),
      counterpartyId: toCounterpartyId(schedule.counterpartyId),
      amount: toSecondSum(schedule.amount),
      purpose: schedule.purpose,
      purposeCode: schedule.purposeCode,
      dayOfMonth: schedule.dayOfMonth,
      firstDate: schedule.firstDate,
    };
    return bankStep(
      this.log,
      this.bank,
      'create_schedule',
      { accountId: schedule.accountId, counterpartyId: schedule.counterpartyId },
      async () =>
        mapSchedule(
          await this.post(
            `/api/v1/clients/${this.clientId}/schedules`,
            body,
            VadarodSchedule,
            true,
          ),
          schedule.accountId,
        ),
      (s) => ({ output: { scheduleId: s.id, dayOfMonth: s.dayOfMonth } }),
    );
  }

  listSchedules(accountId: string) {
    return bankStep(
      this.log,
      this.bank,
      'list_schedules',
      { accountId },
      async () =>
        (
          await this.listPages(`/api/v1/clients/${this.clientId}/schedules`, VadarodSchedule, {
            accountNumber: this.iban(accountId),
          })
        ).map((row) => mapSchedule(row, this.accountIdOf(row.accountNumber))),
      scheduleListSummary,
    );
  }

  stopSchedule(id: string) {
    return bankStep(
      this.log,
      this.bank,
      'stop_schedule',
      { scheduleId: id },
      async () => {
        const res = await this.post(
          `/api/v1/clients/${this.clientId}/schedules/${numericId('sch_', id)}/stop`,
          {},
          VadarodSchedule,
          false,
        );
        return mapSchedule(res, this.accountIdOf(res.accountNumber));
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
