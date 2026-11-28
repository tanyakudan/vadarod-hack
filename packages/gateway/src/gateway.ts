//все, что Вера и интерфейс могут попросить у банка. Реализаций две: Демобанк и Второй банк с другим
//форматом. Методы – AGENTS.md, раздел 8, в редакции С8 (contracts/README.md, «Что изменилось»)
import type {
  Account,
  Balance,
  Counterparty,
  DateRange,
  DocumentQuery,
  DraftResult,
  Invoice,
  InvoiceQuery,
  PaymentDocument,
  PaymentDraft,
  RevokeResult,
  Schedule,
  ScheduleDraft,
  SignAction,
  SignRequest,
  SignResult,
  Statement,
  StatementQuery,
  TaxItem,
} from '@vera/domain';
import type { StepSink } from '@vera/log';

//два вымышленных банка имитации. Тем же словом банк подписан в журнале, поле bank в contracts/log-format.md
export const BANKS = ['demo', 'second'] as const;
export type BankName = (typeof BANKS)[number];

export interface BankGateway {
  readonly bank: BankName;
  getAccount(accountId: string): Promise<Account>;
  getBalance(accountId: string): Promise<Balance>;
  //выписка с остатками и датой начала истории, иначе не ответить «история начинается с 01.09.2026»
  getStatement(query: StatementQuery): Promise<Statement>;
  findCounterparties(query: string): Promise<Counterparty[]>;
  listInvoices(query: InvoiceQuery): Promise<Invoice[]>;
  getTaxCalendar(range: DateRange): Promise<TaxItem[]>;
  createDraft(draft: PaymentDraft): Promise<DraftResult>;
  deleteDraft(id: string): Promise<void>;
  getDocument(id: string): Promise<PaymentDocument>;
  listDocuments(query: DocumentQuery): Promise<PaymentDocument[]>;
  //код из СМС подтверждает именно те версии черновиков, хеши которых человек видел
  requestSignCode(
    documents: { id: string; hash: string }[],
    action: SignAction,
  ): Promise<SignRequest>;
  signDrafts(signRequestId: string, code: string): Promise<SignResult>;
  revokeDocument(id: string, signRequestId: string, code: string): Promise<RevokeResult>;
  //регулярный платеж – расписание, каждый черновик по нему подписывает человек
  createSchedule(schedule: ScheduleDraft): Promise<Schedule>;
  listSchedules(accountId: string): Promise<Schedule[]>;
  stopSchedule(id: string): Promise<Schedule>;
}

//настройки шлюза, общие для обоих банков. Песочница и запрос задаются при создании шлюза, а не в методах:
//интерфейс BankGateway от демо-режима не меняется (contracts/bank-api.md, раздел 10.1)
export type GatewayOptions = {
  baseUrl: string;
  //sb_ и 16 знаков, только при DEMO_MODE=1
  sandboxId?: string;
  //r_ и 8 знаков: банк пишет его в свой журнал, так шаги банка и Веры сводятся в одну историю
  requestId?: string;
  //BANK_TIMEOUT_MS из .env: дольше банк молчать не может, иначе он считается недоступным
  timeoutMs?: number;
  //куда писать шаги банка. Экран «Как получен ответ» читает журнал Веры, шаги банка пишет шлюз
  log?: StepSink;
  //ключ идемпотентности подменяется в тестах, в работе – случайный UUID
  newKey?: () => string;
};
