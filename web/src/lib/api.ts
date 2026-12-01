//все запросы интерфейса: /api/bank – экраны банка через BankGateway в сервере Веры, /api/vera – разговор с Верой.
//Банк напрямую интерфейс не зовет: при смене банка главная и Вера должны показывать один и тот же банк (contracts/README.md)
import {
  AccountSchema,
  BalanceSchema,
  CounterpartySchema,
  DraftResultSchema,
  InvoiceSchema,
  PaymentDocumentSchema,
  ScheduleSchema,
  SignRequestSchema,
  SignResultSchema,
  StatementSchema,
  TaxItemSchema,
  type Account,
  type Balance,
  type Counterparty,
  type DraftResult,
  type PaymentDraft,
  type Invoice,
  type PaymentDocument,
  type Schedule,
  type SignRequest,
  type SignResult,
  type Statement,
  type TaxItem,
} from '@vera/domain';
import { z } from 'zod';
import stub from '../stubs/bank.json';

//ошибка банка с кодом из contracts/bank-api.md, раздел 9. Текст для человека берем по коду из ui.json, а не отсюда
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown>;
  constructor(code: string, status: number, details: Record<string, unknown> = {}) {
    super(code);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const ErrorBodySchema = z.object({
  error: z.object({ code: z.string(), details: z.record(z.string(), z.unknown()).optional() }),
});

type Parser<T> = { parse: (data: unknown) => T };

//песочница устройства для демо-режима (contracts/bank-api.md, раздел 10): у каждого телефона своя копия данных.
//Без DEMO_MODE сервер заголовок не требует, а лишний заголовок ему не мешает
const SANDBOX_KEY = 'vera.sandbox';
function generateSandboxHex(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
}

function sandboxId(): string | null {
  try {
    let id = localStorage.getItem(SANDBOX_KEY);
    //формат банка: sb_ и 16 hex-знаков (packages/log, SANDBOX_ID). Старый номер из 12 знаков банк не примет
    if (!id || !/^sb_[0-9a-f]{16}$/.test(id)) {
      id = `sb_${generateSandboxHex()}`;
      localStorage.setItem(SANDBOX_KEY, id);
    }
    return id;
  } catch {
    return `sb_${generateSandboxHex()}`;
  }
}

let demoModeActive = import.meta.env.VITE_DEMO_MODE === '1';
export function setDemoModeActive(active: boolean): void {
  demoModeActive = active;
}

export function apiHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const id = demoModeActive ? sandboxId() : null;
  return { ...(id ? { 'x-sandbox-id': id } : {}), ...extra };
}

export async function request<T>(
  path: string,
  parser: Parser<T>,
  init: RequestInit = {},
): Promise<T> {
  const headers = apiHeaders(init.body ? { 'content-type': 'application/json' } : {});
  const res = await fetch(path, { ...init, headers: { ...headers, ...init.headers } });
  const data: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const body = ErrorBodySchema.safeParse(data);
    if (body.success) throw new ApiError(body.data.error.code, res.status, body.data.error.details);
    throw new ApiError(res.status >= 500 ? 'bank_unavailable' : 'internal', res.status);
  }
  return parser.parse(data);
}

const items = <T>(schema: Parser<T>): Parser<T[]> => ({
  parse: (data) =>
    z
      .object({ items: z.array(z.unknown()) })
      .parse(data)
      .items.map((x) => schema.parse(x)),
});

//банк не поднят или прокси Веры молчит: экраны берут снимок сида из stubs/bank.json, снятый с API по contracts/bank-api.md.
//Так интерфейс можно делать и показывать без банка, а ошибки банка по существу (код в ответе) заглушка не прячет
let usingStub = false;
export const isUsingStub = () => usingStub;

async function read<T>(path: string, parser: Parser<T>, fallback: () => T): Promise<T> {
  try {
    const value = await request(path, parser);
    usingStub = false;
    return value;
  } catch (err) {
    if (err instanceof ApiError && err.code !== 'bank_unavailable') throw err;
    usingStub = true;
    return fallback();
  }
}

const ACCOUNT_ID = 'acc_1';

export const bank = {
  account: (): Promise<Account> =>
    read(`/api/bank/accounts/${ACCOUNT_ID}`, AccountSchema, () =>
      AccountSchema.parse(stub.account),
    ),
  balance: (): Promise<Balance> =>
    read(`/api/bank/accounts/${ACCOUNT_ID}/balance`, BalanceSchema, () =>
      BalanceSchema.parse(stub.balance),
    ),
  statement: (from: string, to: string): Promise<Statement> =>
    read(`/api/bank/accounts/${ACCOUNT_ID}/statement?from=${from}&to=${to}`, StatementSchema, () =>
      stubStatement(from, to),
    ),
  invoices: (): Promise<Invoice[]> =>
    read('/api/bank/invoices', items(InvoiceSchema), () =>
      stub.invoices.map((x) => InvoiceSchema.parse(x)),
    ),
  taxes: (): Promise<TaxItem[]> =>
    read('/api/bank/tax-calendar', items(TaxItemSchema), () =>
      stub.taxes.map((x) => TaxItemSchema.parse(x)),
    ),
  //поиск у банка требует строку запроса (contracts/bank-api.md, 4.4). Весь список – это ООО и ИП вместе
  counterparties: async (): Promise<Counterparty[]> => {
    const parts = await Promise.all(
      ['ООО', 'ИП'].map((q) =>
        read(
          `/api/bank/counterparties?query=${encodeURIComponent(q)}`,
          items(CounterpartySchema),
          () =>
            stub.counterparties
              .map((x) => CounterpartySchema.parse(x))
              .filter((c) => c.name.startsWith(q)),
        ),
      ),
    );
    const byId = new Map(parts.flat().map((c) => [c.id, c]));
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  },
  documents: (): Promise<PaymentDocument[]> =>
    read('/api/bank/documents', items(PaymentDocumentSchema), () =>
      stub.documents.map((x) => PaymentDocumentSchema.parse(x)),
    ),
  document: (id: string): Promise<PaymentDocument> =>
    read(`/api/bank/documents/${id}`, PaymentDocumentSchema, () => {
      const doc = stub.documents.find((d) => d.id === id);
      if (!doc) throw new ApiError('not_found', 404);
      return PaymentDocumentSchema.parse(doc);
    }),
  schedules: (): Promise<Schedule[]> =>
    read('/api/bank/schedules', items(ScheduleSchema), () => []),
  //«Изменить» у регулярного платежа: расписание, которое Вера уже создала, останавливаем, новых черновиков по нему не будет
  stopSchedule: (id: string): Promise<Schedule> =>
    request(`/api/bank/schedules/${id}/stop`, ScheduleSchema, { method: 'POST' }),
  //черновик руками из «К оплате»: сумму, получателя и назначение банк берет из счета, интерфейс их не подставляет
  createDraft: (draft: PaymentDraft): Promise<DraftResult> =>
    request('/api/bank/drafts', DraftResultSchema, { method: 'POST', body: JSON.stringify(draft) }),
  deleteDraft: (id: string): Promise<null> =>
    request(`/api/bank/documents/${id}`, { parse: () => null }, { method: 'DELETE' }),
  //код подписи просит только интерфейс по явному нажатию человека: у модели и плана Веры такого пути нет
  requestSignCode: (
    documents: { id: string; hash: string }[],
    action: 'sign' | 'revoke',
    requestId?: string,
  ): Promise<SignRequest & { requestId?: string }> =>
    request(
      '/api/bank/sign-requests',
      SignRequestSchema.extend({ requestId: z.string().optional() }),
      { method: 'POST', body: JSON.stringify({ documents, action, requestId }) },
    ),
  confirmSign: (
    signRequestId: string,
    code: string,
    opts: { requestId?: string; action?: 'sign' | 'revoke'; documentId?: string } = {},
  ): Promise<SignResult | { documents: { id: string; status: string }[] }> =>
    request(
      `/api/bank/sign-requests/${signRequestId}/confirm`,
      opts.action === 'revoke'
        ? z.object({ documents: z.array(z.object({ id: z.string(), status: z.string() })) })
        : SignResultSchema,
      { method: 'POST', body: JSON.stringify({ code, ...opts }) },
    ),
};

//выписка из снимка: тот же отбор по датам, что делает банк, остатки на краях периода считаем по операциям
function stubStatement(from: string, to: string): Statement {
  const all = StatementSchema.parse(stub.statement);
  const signed = (o: Statement['operations'][number]) =>
    o.direction === 'incoming' ? o.amount.kopecks : -o.amount.kopecks;
  const before = all.operations.filter((o) => o.date < from).reduce((s, o) => s + signed(o), 0);
  const ops = all.operations.filter((o) => o.date >= from && o.date <= to);
  const sum = (dir: 'incoming' | 'outgoing') =>
    ops.filter((o) => o.direction === dir).reduce((s, o) => s + o.amount.kopecks, 0);
  const money = (kopecks: number) => ({ kopecks, currency: 'BYN' as const });
  const opening = (all.openingBalance?.kopecks ?? 0) + before;
  return {
    ...all,
    from,
    to,
    openingBalance: money(opening),
    closingBalance: money(opening + ops.reduce((s, o) => s + signed(o), 0)),
    income: money(sum('incoming')),
    expense: money(sum('outgoing')),
    operations: ops,
  };
}
