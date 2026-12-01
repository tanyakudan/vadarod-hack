//общие типы API для интерфейса Демобанка и Веры
export type Money = { kopecks: number; currency: 'BYN' };

export type Account = {
  id: string;
  number: string;
  name: string;
  ownerName: string;
  unp: string;
  bankBic: string;
  bankName: string;
  historyStart: string;
  bankDay: { date: string; time: string; endTime: string };
};

export type Balance = {
  accountId: string;
  balance: Money;
  pending: Money;
  available: Money;
  taxReserve: Money;
  freeAfterTax: Money;
};

export type StatementOp = {
  id: string;
  date: string;
  amount: Money;
  direction: 'incoming' | 'outgoing';
  counterpartyId: string | null;
  counterpartyName: string | null;
  purpose: string;
  category: string;
  documentId: string | null;
};

export type Invoice = {
  id: string;
  number: string;
  date: string;
  dueDate: string;
  counterpartyId: string;
  counterpartyName: string;
  amount: Money;
  direction: 'payable' | 'receivable';
  status: string;
  purpose: string;
};

export type TaxItem = {
  id: string;
  title: string;
  periodLabel: string;
  dueDate: string;
  amount: Money;
  status: string;
};

export type PaymentDocument = {
  id: string;
  number: string;
  date: string;
  amount: Money;
  counterpartyId: string | null;
  counterpartyName: string;
  counterpartyIban: string;
  counterpartyUnp: string;
  purpose: string;
  status: 'draft' | 'signed' | 'sent' | 'accepted' | 'executed' | 'rejected' | 'revoked';
  hash: string;
  rejectReason?: string | null;
  rejectText?: string | null;
};

export type Counterparty = {
  id: string;
  name: string;
  unp: string;
  iban: string;
  bankBic: string;
  bankName: string;
  paymentCount: number;
};

export type VeraHealth = {
  status: string;
  demoMode: boolean;
  llmMode: 'ollama' | 'replay' | 'adversarial';
  llmModel: string;
  llmAvailable: boolean;
  bank: 'demo' | 'second';
};

export type DraftItem = {
  id: string;
  hash: string;
  document: PaymentDocument;
  checks?: { rule: string; result: string; reason?: string; ruleRef?: string }[];
};

export type AnswerCard = {
  template: string;
  text: string;
  title?: string;
  buttons?: string[];
  values?: Record<string, unknown>;
};

export type ClarifyStep = {
  template: string;
  text: string;
  options: { id: string; label: string }[] | null;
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
