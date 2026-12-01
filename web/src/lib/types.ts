//типы API для интерфейса Демобанка и Веры. Банковские типы берем из packages/domain, а не пишем заново:
//иначе интерфейс ждет поля, которых банк не отдает, и главная падает (contracts/bank-api.md, раздел 4)
import type {
  Account,
  Balance,
  Counterparty,
  Invoice,
  Operation,
  PaymentDocument,
  TaxItem,
} from '../../../packages/domain/src/schemas.ts';
import type { Money } from '../../../packages/domain/src/money.ts';

export type { Account, Balance, Counterparty, Invoice, Money, Operation, PaymentDocument, TaxItem };

export type DocumentStatus = PaymentDocument['status'];

export type VeraHealth = {
  status: string;
  demoMode: boolean;
  llmMode: 'ollama' | 'replay' | 'adversarial';
  llmModel: string;
  llmAvailable: boolean;
  bank: 'demo' | 'second';
};

//черновик из ответа Веры: документ банка и хеш версии, которую увидел человек
export type DraftItem = {
  document: PaymentDocument;
  hash: string;
  signable: boolean;
};

//вариант уточнения: id уходит обратно в Веру как выбор, подписи собирает сервер по шаблонам options.*
export type ClarifyOption = {
  id: string;
  title: string;
  details: string | null;
};

export type ClarifyView = {
  template: string;
  kind: string;
  text: string;
  actions: string[];
  options: ClarifyOption[];
};

export type TraceRecord = {
  ts: string;
  requestId: string;
  step: number;
  actor: string;
  action: string;
  result: string;
  reason?: string;
  ruleRef?: string;
  bank?: string;
  offsetMs: number;
  actorLabel: string;
  actionLabel: string;
  resultLabel: string;
  shortHash: string;
  input?: unknown;
  output?: unknown;
};

export type TraceResponse = {
  requestId: string | null;
  records: TraceRecord[];
  chain: { ok: boolean; count: number; lastHash?: string };
};
