//хранилище банка поверх SQLite (better-sqlite3), счета, выписка, контрагенты с расчетом
//paymentCount и lastPayment из исполненных документов, черновики, правила, подпись, расписания и демо
import {
  AttemptsExceededError,
  CodeExpiredError,
  HashMismatchError,
  IdempotencyConflictError,
  NotDraftError,
  NotFoundError,
  PeriodInFutureError,
  RuleBlockedError,
  ValidationFailedError,
  WrongCodeError,
  canonicalJson,
  isBankDate,
  isIsoDate,
  money,
  nextBankDate,
  sumMoney,
  type Account,
  type Balance,
  type BankDay,
  type Counterparty,
  type DateRange,
  type DocumentQuery,
  type DraftResult,
  type Invoice,
  type InvoiceQuery,
  type Money,
  type Operation,
  type Party,
  type PaymentDocument,
  type PaymentDraft,
  type PurposeCode,
  type RejectCode,
  type RevokeResult,
  type RuleCheck,
  type Schedule,
  type ScheduleDraft,
  type SignAction,
  type SignRequest,
  type SignResult,
  type Statement,
  type StatementQuery,
  type TaxItem,
} from '@vera/domain';
import {
  assertRevocable,
  buildRejectReason,
  transitionDocument,
  type DocumentWithHistory,
} from './documents/status.ts';
import { evaluateDocumentRules } from './rules/index.ts';
import {
  BUDGET_PARTY,
  DEMO_BANK_INFO,
  DEMO_SIGN_CODE,
  PAYER_PARTY,
  splitPurpose,
  syncDraftHash,
} from './seed/data.ts';
import {
  getMeta,
  insertDocumentRow,
  insertOperationRow,
  openDatabase,
  seedDatabase,
  setMeta,
  upsertInvoiceRow,
  upsertTaxRow,
  type SqliteDb,
} from './seed/schema.ts';
import { applyDemoState, type DemoStateName } from './seed/states.ts';
import { amountInWords } from './words-export.ts';

//источник не найден, решение продукта по макетам (В-19), 6 цифр, 3 попытки, 5 минут
const SIGN_CODE_LENGTH = 6;
const SIGN_MAX_ATTEMPTS = 3;
const SIGN_TTL_MINUTES = 5;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DOC_LIMIT = 20;

export type BankStoreOptions = {
  dbPath?: string;
  bankDayEnd?: string;
  acceptDelayMs?: number;
  executeDelayMs?: number;
  seedOnOpen?: boolean;
};

type DocRow = {
  id: string;
  doc_order: number;
  number: string;
  date: string;
  status: string;
  counterparty_iban: string;
  batch_id: string | null;
  schedule_id: string | null;
  auto_paused: number;
  sent_real_ms: number | null;
  accepted_real_ms: number | null;
  doc_json: string;
};

type CpRow = {
  id: string;
  status: 'ip' | 'legal';
  name: string;
  full_name: string | null;
  unp: string;
  iban: string;
  bank_bic: string;
  bank_name: string;
  bank_demo: number;
  default_purpose_code: string | null;
};

type InvRow = {
  id: string;
  sort_order: number;
  number: string | null;
  direction: 'payable' | 'receivable';
  counterparty_id: string;
  amount_kopecks: number;
  due_date: string;
  status: string;
  purpose: string | null;
  purpose_code: string | null;
  document_ids: string;
};

type TaxRow = {
  id: string;
  name: string;
  amount_kopecks: number;
  due_date: string;
  status: 'due' | 'paid';
  paid_date: string | null;
  document_id: string | null;
  budget_json: string;
};

type OpRow = {
  id: string;
  op_order: number;
  date: string;
  direction: 'incoming' | 'outgoing';
  amount_kopecks: number;
  counterparty_id: string | null;
  purpose: string;
  category: string;
  document_id: string | null;
};

export type StatusTransitionEvent = {
  documentId: string;
  from: string;
  to: string;
  rejectCode: string | null;
};

const notFound = (resource: string) => new NotFoundError({ details: { resource } });

function addMinutesToTime(date: string, time: string, minutesToAdd: number): string {
  const parts = time.split(':').map(Number);
  const hh = parts[0] ?? 0;
  const mm = parts[1] ?? 0;
  const ss = parts[2] ?? 0;
  const baseMs = Date.parse(`${date}T00:00:00Z`);
  const totalSec = hh * 3600 + mm * 60 + ss + minutesToAdd * 60;
  const d = new Date(baseMs + totalSec * 1000);
  const isoDate = d.toISOString().slice(0, 10);
  const isoTime = d.toISOString().slice(11, 19);
  return `${isoDate}T${isoTime}+03:00`;
}

function nextScheduleDate(currentIso: string, dayOfMonth: number): string {
  const [yStr = '2026', mStr = '11'] = currentIso.split('-');
  let year = Number(yStr);
  let month = Number(mStr) + 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  const daysInNextMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const clampedDay = Math.min(dayOfMonth, daysInNextMonth);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export class BankStore {
  readonly db: SqliteDb;
  readonly bankDayEnd: string;
  readonly acceptDelayMs: number;
  readonly executeDelayMs: number;
  //счетчики для тестов шлюза, имитация временного сбоя или молчания
  unavailableNext = 0;
  silentNext = 0;

  constructor(options: BankStoreOptions = {}) {
    this.db = openDatabase(options.dbPath ?? ':memory:');
    this.bankDayEnd = options.bankDayEnd ?? '16:00';
    this.acceptDelayMs = options.acceptDelayMs ?? 60_000;
    this.executeDelayMs = options.executeDelayMs ?? 30_000;
    const hasAccount = this.db.prepare('SELECT 1 FROM accounts LIMIT 1').get();
    if (options.seedOnOpen !== false && !hasAccount) {
      seedDatabase(this.db, this.bankDayEnd);
    }
  }

  close(): void {
    this.db.close();
  }

  reset(): void {
    seedDatabase(this.db, this.bankDayEnd);
  }

  setState(state: DemoStateName): void {
    applyDemoState(this.db, state, this.bankDayEnd);
  }

  isUnavailable(): boolean {
    return getMeta(this.db, 'unavailable', '0') === '1';
  }

  setUnavailable(on: boolean): void {
    setMeta(this.db, 'unavailable', on ? '1' : '0');
  }

  setRejectNext(code: RejectCode): void {
    setMeta(this.db, 'reject_next', code);
  }

  getSignCodeForDemo(): { signRequestId: string; code: string } {
    return {
      signRequestId: getMeta(this.db, 'last_sign_request_id', 'sr_1'),
      code: getMeta(this.db, 'last_sign_code', DEMO_SIGN_CODE),
    };
  }

  today(): string {
    return getMeta(this.db, 'today', '2026-11-23');
  }

  currentTime(): string {
    const raw = getMeta(this.db, 'time', '14:05:03');
    return raw.length === 5 ? `${raw}:00` : raw;
  }

  nowTimestamp(): string {
    return `${this.today()}T${this.currentTime()}+03:00`;
  }

  bankDay(): BankDay {
    const date = this.today();
    const end = getMeta(this.db, 'bank_day_end', this.bankDayEnd);
    const hhmm = this.currentTime().slice(0, 5);
    const isOpen = isBankDate(date) && hhmm < end;
    return { date, end, isOpen, next: nextBankDate(date) };
  }

  private balanceMoney(): Money {
    return money(Number(getMeta(this.db, 'balance_kopecks', '395000')));
  }

  private pendingMoney(): Money {
    const rows = this.db
      .prepare("SELECT doc_json FROM documents WHERE status IN ('sent', 'accepted')")
      .all() as { doc_json: string }[];
    return sumMoney(rows.map((r) => (JSON.parse(r.doc_json) as DocumentWithHistory).amount));
  }

  //автоматическое движение sent → accepted → executed по задержкам и sent → rejected при reject_next
  tickAutoTransitions(nowMs = Date.now()): StatusTransitionEvent[] {
    const events: StatusTransitionEvent[] = [];
    const rejectNext = getMeta(this.db, 'reject_next', '') as RejectCode | '';
    const sentRows = this.db
      .prepare(
        "SELECT * FROM documents WHERE status = 'sent' AND auto_paused = 0 ORDER BY doc_order ASC",
      )
      .all() as DocRow[];

    for (const row of sentRows) {
      if (rejectNext) {
        setMeta(this.db, 'reject_next', '');
        this.rejectDocument(row.id, rejectNext);
        events.push({
          documentId: row.id,
          from: 'sent',
          to: 'rejected',
          rejectCode: rejectNext,
        });
        continue;
      }
      if (row.sent_real_ms !== null && nowMs - row.sent_real_ms >= this.acceptDelayMs) {
        this.accept(row.id, nowMs);
        events.push({ documentId: row.id, from: 'sent', to: 'accepted', rejectCode: null });
      }
    }

    const acceptedRows = this.db
      .prepare(
        "SELECT * FROM documents WHERE status = 'accepted' AND auto_paused = 0 ORDER BY doc_order ASC",
      )
      .all() as DocRow[];

    for (const row of acceptedRows) {
      if (row.accepted_real_ms !== null && nowMs - row.accepted_real_ms >= this.executeDelayMs) {
        this.execute(row.id);
        events.push({ documentId: row.id, from: 'accepted', to: 'executed', rejectCode: null });
      }
    }
    return events;
  }

  getAccount(accountId: string): Account {
    const row = this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId) as
      | {
          id: string;
          iban: string;
          currency: 'BYN';
          owner_status: 'ip' | 'legal';
          owner_name: string;
          owner_full_name: string | null;
          owner_unp: string;
          bank_bic: string;
          bank_name: string;
          bank_demo: number;
          history_start: string;
        }
      | undefined;
    if (!row) throw notFound('account');
    return {
      id: row.id,
      iban: row.iban,
      currency: row.currency,
      owner: {
        status: row.owner_status,
        name: row.owner_name,
        fullName: row.owner_full_name,
        unp: row.owner_unp,
      },
      bank: { bic: row.bank_bic, name: row.bank_name, demo: row.bank_demo === 1 },
      historyStart: row.history_start,
      bankDay: this.bankDay(),
    };
  }

  getBalance(accountId: string): Balance {
    this.tickAutoTransitions();
    this.getAccount(accountId);
    return {
      accountId,
      balance: this.balanceMoney(),
      pending: this.pendingMoney(),
      asOf: this.nowTimestamp(),
    };
  }

  private allOperations(): Operation[] {
    const rows = this.db.prepare('SELECT * FROM operations ORDER BY op_order ASC').all() as OpRow[];
    return rows.map((r) => ({
      id: r.id,
      date: r.date,
      direction: r.direction,
      amount: money(r.amount_kopecks),
      counterpartyId: r.counterparty_id,
      purpose: r.purpose,
      category: r.category,
      documentId: r.document_id,
    }));
  }

  private balanceBefore(ops: readonly Operation[], date: string, inclusive = false): Money {
    const later = ops.filter((o) => (inclusive ? o.date > date : o.date >= date));
    const net = later.reduce(
      (acc, o) => acc + (o.direction === 'incoming' ? o.amount.kopecks : -o.amount.kopecks),
      0,
    );
    return money(this.balanceMoney().kopecks - net);
  }

  getStatement(q: StatementQuery): Statement {
    this.tickAutoTransitions();
    const account = this.getAccount(q.accountId);
    if (q.from > q.to) throw new ValidationFailedError();
    if (q.to > this.today()) throw new PeriodInFutureError();
    const start = account.historyStart;
    const zero = money(0);
    if (q.to < start) {
      return {
        accountId: q.accountId,
        from: q.from,
        to: q.to,
        historyStart: start,
        openingBalance: null,
        closingBalance: null,
        income: zero,
        expense: zero,
        operations: [],
      };
    }
    const from = q.from < start ? start : q.from;
    const allOps = this.allOperations();
    const ops = allOps
      .filter((o) => o.date >= from && o.date <= q.to)
      .filter((o) => !q.counterpartyId || o.counterpartyId === q.counterpartyId)
      .filter((o) => !q.direction || o.direction === q.direction);
    const sumDir = (dir: 'incoming' | 'outgoing') =>
      sumMoney(ops.filter((o) => o.direction === dir).map((o) => o.amount));
    return {
      accountId: q.accountId,
      from,
      to: q.to,
      historyStart: start,
      openingBalance: this.balanceBefore(allOps, from, false),
      closingBalance: this.balanceBefore(allOps, q.to, true),
      income: sumDir('incoming'),
      expense: sumDir('outgoing'),
      operations: ops,
    };
  }

  //paymentCount и lastPayment считаем из исполненных документов, а не храним в таблице counterparties
  private hydrateCounterparty(row: CpRow): Counterparty {
    const execRows = this.db
      .prepare(
        "SELECT doc_json FROM documents WHERE status = 'executed' AND counterparty_iban = ? ORDER BY doc_order ASC",
      )
      .all(row.iban) as { doc_json: string }[];
    const lastDoc =
      execRows.length > 0
        ? (JSON.parse(execRows[execRows.length - 1]?.doc_json ?? '{}') as DocumentWithHistory)
        : null;
    return {
      id: row.id,
      status: row.status,
      name: row.name,
      fullName: row.full_name,
      unp: row.unp,
      iban: row.iban,
      bank: { bic: row.bank_bic, name: row.bank_name, demo: row.bank_demo === 1 },
      defaultPurposeCode: row.default_purpose_code
        ? (JSON.parse(row.default_purpose_code) as PurposeCode)
        : null,
      paymentCount: execRows.length,
      lastPayment: lastDoc
        ? { date: lastDoc.date, amount: lastDoc.amount, documentId: lastDoc.id }
        : null,
    };
  }

  allCounterparties(): Counterparty[] {
    const rows = this.db.prepare('SELECT * FROM counterparties').all() as CpRow[];
    return rows.map((r) => this.hydrateCounterparty(r));
  }

  private getCounterpartyById(id: string): Counterparty {
    const row = this.db.prepare('SELECT * FROM counterparties WHERE id = ?').get(id) as
      CpRow | undefined;
    if (!row) throw notFound('counterparty');
    return this.hydrateCounterparty(row);
  }

  //поиск контрагентов по правилам bank-api.md, раздел 4.4, основа от 5 букв без двух последних,
  //отчество не участвует, сортировка по алфавиту
  findCounterparties(query: string): Counterparty[] {
    this.tickAutoTransitions();
    const clean = (s: string) => s.toLowerCase().replace(/[«»"'.]/g, ' ');
    const q = clean(query).trim();
    if (q.length < 2) throw new ValidationFailedError();
    const all = this.allCounterparties();
    if (/^\d{9}$/.test(q)) return all.filter((c) => c.unp === q);
    const queryWords = q.split(/\s+/).filter((w) => w.length >= 2);
    const stems = queryWords.map((w) => (w.length >= 5 ? w.slice(0, -2) : w));
    const words = (c: Counterparty) => [
      ...clean(c.name).split(/\s+/),
      ...(c.fullName ? clean(c.fullName).split(/\s+/).slice(0, 2) : []),
    ];
    return all
      .filter((c) => {
        const cWords = words(c);
        return stems.every((stem) => cWords.some((w) => w.startsWith(stem)));
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }

  private mapInvoiceRow(row: InvRow): Invoice {
    const base = {
      id: row.id,
      number: row.number,
      counterpartyId: row.counterparty_id,
      amount: money(row.amount_kopecks),
      dueDate: row.due_date,
      purpose: row.purpose,
      purposeCode: row.purpose_code ? (JSON.parse(row.purpose_code) as PurposeCode) : null,
      documentIds: JSON.parse(row.document_ids) as string[],
    };
    if (row.direction === 'payable') {
      return {
        ...base,
        direction: 'payable',
        status: row.status as 'unpaid' | 'in_payment' | 'paid',
      };
    }
    return {
      ...base,
      direction: 'receivable',
      status: row.status as 'expected' | 'received',
    };
  }

  listInvoices(q: InvoiceQuery): Invoice[] {
    this.tickAutoTransitions();
    const rows = this.db
      .prepare('SELECT * FROM invoices ORDER BY sort_order ASC')
      .all() as InvRow[];
    const dir = q.direction ?? 'payable';
    return rows
      .map((r) => this.mapInvoiceRow(r))
      .filter((i) => i.direction === dir)
      .filter((i) => !q.status || (q.status as string[]).includes(i.status))
      .filter((i) => !q.dueFrom || i.dueDate >= q.dueFrom)
      .filter((i) => !q.dueTo || i.dueDate <= q.dueTo)
      .filter((i) => !q.counterpartyId || i.counterpartyId === q.counterpartyId);
  }

  private mapTaxRow(row: TaxRow): TaxItem {
    return {
      id: row.id,
      name: row.name,
      amount: money(row.amount_kopecks),
      dueDate: row.due_date,
      status: row.status,
      paidDate: row.paid_date,
      documentId: row.document_id,
      budget: JSON.parse(row.budget_json) as TaxItem['budget'],
    };
  }

  private allTaxes(): TaxItem[] {
    const rows = this.db.prepare('SELECT * FROM taxes').all() as TaxRow[];
    const num = (t: TaxItem) => Number(t.id.replace(/^tax_/, ''));
    return rows
      .map((r) => this.mapTaxRow(r))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || num(a) - num(b));
  }

  //налоговый календарь по сроку, при равном сроке по числу в id (раздел 4.6)
  getTaxCalendar(range: DateRange & { status?: ('due' | 'paid')[] }): TaxItem[] {
    this.tickAutoTransitions();
    if (range.from > range.to) throw new ValidationFailedError();
    return this.allTaxes()
      .filter((t) => t.dueDate >= range.from && t.dueDate <= range.to)
      .filter((t) => !range.status || range.status.includes(t.status));
  }

  private getStoredDoc(id: string): { row: DocRow; doc: DocumentWithHistory } {
    const row = this.db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as
      DocRow | undefined;
    if (!row) throw notFound('document');
    return { row, doc: JSON.parse(row.doc_json) as DocumentWithHistory };
  }

  private stripHistory(doc: DocumentWithHistory, withHistory: boolean): PaymentDocument {
    const copy: Partial<DocumentWithHistory> = structuredClone(doc);
    if (!withHistory) delete copy.statusHistory;
    return copy as PaymentDocument;
  }

  private resolveDraftSource(draft: PaymentDraft): {
    beneficiary: Party;
    amount: Money;
    purpose: string[];
    purposeCode: PurposeCode | null;
    invoice: Invoice | null;
    taxDueDate: string | null;
  } {
    switch (draft.type) {
      case 'counterparty': {
        const cp = this.getCounterpartyById(draft.counterpartyId);
        return {
          beneficiary: {
            status: cp.status,
            name: cp.name,
            fullName: cp.fullName,
            unp: cp.unp,
            iban: cp.iban,
            bank: cp.bank,
          },
          amount: draft.amount,
          purpose: draft.purpose,
          purposeCode: draft.purposeCode ?? cp.defaultPurposeCode,
          invoice: null,
          taxDueDate: null,
        };
      }
      case 'invoice': {
        const invRow = this.db
          .prepare('SELECT * FROM invoices WHERE id = ?')
          .get(draft.invoiceId) as InvRow | undefined;
        if (!invRow) throw notFound('invoice');
        const inv = this.mapInvoiceRow(invRow);
        const cp = this.getCounterpartyById(inv.counterpartyId);
        return {
          beneficiary: {
            status: cp.status,
            name: cp.name,
            fullName: cp.fullName,
            unp: cp.unp,
            iban: cp.iban,
            bank: cp.bank,
          },
          amount: draft.amount ?? inv.amount,
          purpose: draft.purpose ?? [inv.purpose ?? ''],
          purposeCode: inv.purposeCode,
          invoice: inv,
          taxDueDate: null,
        };
      }
      case 'budget': {
        const taxRow = this.db.prepare('SELECT * FROM taxes WHERE id = ?').get(draft.taxItemId) as
          TaxRow | undefined;
        if (!taxRow) throw notFound('tax');
        const tax = this.mapTaxRow(taxRow);
        return {
          beneficiary: BUDGET_PARTY,
          amount: draft.amount ?? tax.amount,
          purpose: draft.purpose ?? splitPurpose(tax.budget.purpose),
          purposeCode: tax.budget.purposeCode,
          invoice: null,
          taxDueDate: tax.dueDate,
        };
      }
      case 'repeat': {
        const { doc } = this.getStoredDoc(draft.repeatOf);
        return {
          beneficiary: doc.beneficiary,
          amount: draft.amount ?? doc.amount,
          purpose: draft.purpose ?? doc.purpose,
          purposeCode: doc.purposeCode,
          invoice: null,
          taxDueDate: null,
        };
      }
    }
  }

  private evaluateForDoc(
    doc: DocumentWithHistory,
    docOrder: number,
    includeDraftAge = false,
  ): RuleCheck[] {
    const allDocs = (
      this.db.prepare('SELECT * FROM documents ORDER BY doc_order ASC').all() as DocRow[]
    ).map((r) => ({ order: r.doc_order, doc: JSON.parse(r.doc_json) as DocumentWithHistory }));

    const earlierBatch = allDocs
      .filter(
        (d) =>
          d.doc.batchId !== null &&
          d.doc.batchId === doc.batchId &&
          d.doc.status === 'draft' &&
          d.order < docOrder,
      )
      .map((d) => d.doc.amount);

    const executedDocs = allDocs.filter((d) => d.doc.status === 'executed').map((d) => d.doc);
    const cpExecCount = executedDocs.filter(
      (d) => d.beneficiary.iban === doc.beneficiary.iban,
    ).length;

    const invRow = doc.invoiceId
      ? (this.db.prepare('SELECT * FROM invoices WHERE id = ?').get(doc.invoiceId) as
          InvRow | undefined)
      : undefined;
    const taxRow = doc.taxItemId
      ? (this.db.prepare('SELECT * FROM taxes WHERE id = ?').get(doc.taxItemId) as
          TaxRow | undefined)
      : undefined;

    return evaluateDocumentRules({
      doc,
      today: this.today(),
      bankDay: this.bankDay(),
      balance: this.balanceMoney(),
      pending: this.pendingMoney(),
      earlierBatchAmount: sumMoney(earlierBatch),
      invoice: invRow ? this.mapInvoiceRow(invRow) : null,
      taxDueDate: taxRow ? taxRow.due_date : null,
      taxes: this.allTaxes(),
      executedDocuments: executedDocs,
      counterpartyExecutedCount: cpExecCount,
      includeDraftAge,
    });
  }

  createDraft(draft: PaymentDraft, customDate?: string): DraftResult {
    this.tickAutoTransitions();
    this.getAccount(draft.accountId);
    const src = this.resolveDraftSource(draft);
    const nextNum = Number(getMeta(this.db, 'next_doc_number', '214'));
    setMeta(this.db, 'next_doc_number', String(nextNum + 1));

    const maxOrderRow = this.db
      .prepare('SELECT COALESCE(MAX(doc_order), 0) AS max_order FROM documents')
      .get() as { max_order: number };
    const docOrder = maxOrderRow.max_order + 1;

    const id = `d_${nextNum}`;
    const number = String(nextNum).padStart(6, '0');
    const docDate = customDate ?? this.today();
    const now = this.nowTimestamp();

    const baseDoc = {
      id,
      number,
      date: docDate,
      title: 'Платежное поручение',
      type: draft.type,
      status: 'draft' as const,
      invoiceId: draft.type === 'invoice' ? draft.invoiceId : null,
      taxItemId: draft.type === 'budget' ? draft.taxItemId : null,
      repeatOf: draft.type === 'repeat' ? draft.repeatOf : null,
      scheduleId: draft.scheduleId ?? null,
      batchId: draft.batchId ?? null,
      urgency: 'non_urgent' as const,
      amount: src.amount,
      amountInWords: amountInWords(src.amount),
      payer: PAYER_PARTY,
      beneficiary: src.beneficiary,
      purpose: src.purpose,
      purposeCode: src.purposeCode,
      priority: null,
      charges: null,
      valueDate: null,
      budget: draft.type === 'budget' ? { budgetPaymentCode: null, operationTypeCode: null } : null,
      bankReference: null,
      createdAt: now,
      signedAt: null,
      sentAt: null,
      acceptedAt: null,
      executedAt: null,
      rejectedAt: null,
      revokedAt: null,
      rejectReason: null,
      statusHistory: [{ from: null, to: 'draft' as const, at: now }],
    };
    const doc: DocumentWithHistory = { ...baseDoc, hash: syncDraftHash(baseDoc) };
    insertDocumentRow(this.db, doc, docOrder, false);
    const checks = this.evaluateForDoc(doc, docOrder, false);
    return {
      document: this.stripHistory(doc, false),
      hash: doc.hash,
      signable: !checks.some((c) => c.result === 'block'),
      checks,
    };
  }

  deleteDraft(id: string): void {
    this.tickAutoTransitions();
    const { doc } = this.getStoredDoc(id);
    if (doc.status !== 'draft') throw new NotDraftError({ details: { documentId: id } });
    this.db.prepare('DELETE FROM documents WHERE id = ?').run(id);
  }

  getDocument(id: string, withHistory = true): PaymentDocument {
    this.tickAutoTransitions();
    const { doc } = this.getStoredDoc(id);
    return this.stripHistory(doc, withHistory);
  }

  listDocuments(q: DocumentQuery, withHistory = false): PaymentDocument[] {
    this.tickAutoTransitions();
    const rows = this.db
      .prepare('SELECT * FROM documents ORDER BY doc_order DESC')
      .all() as DocRow[];
    const cpIban = q.counterpartyId ? this.getCounterpartyById(q.counterpartyId).iban : null;
    return rows
      .map((r) => JSON.parse(r.doc_json) as DocumentWithHistory)
      .filter((d) => !q.status || q.status.includes(d.status))
      .filter((d) => !cpIban || d.beneficiary.iban === cpIban)
      .filter((d) => !q.number || d.number === q.number)
      .filter((d) => !q.from || d.date >= q.from)
      .filter((d) => !q.to || d.date <= q.to)
      .filter((d) => !q.scheduleId || d.scheduleId === q.scheduleId)
      .slice(0, q.limit ?? DEFAULT_DOC_LIMIT)
      .map((d) => this.stripHistory(d, withHistory));
  }

  requestSignCode(action: SignAction, items: { id: string; hash: string }[]): SignRequest {
    this.tickAutoTransitions();
    if (items.length === 0) throw new ValidationFailedError();
    const storedDocs = items.map((item) => this.getStoredDoc(item.id));

    if (action === 'revoke') {
      if (storedDocs.length !== 1) throw new ValidationFailedError();
      for (const { doc } of storedDocs) assertRevocable(doc);
    } else {
      for (const { doc } of storedDocs) {
        if (doc.status !== 'draft') throw new NotDraftError({ details: { documentId: doc.id } });
      }
    }

    for (const [idx, { doc }] of storedDocs.entries()) {
      const currentHash = syncDraftHash(doc);
      if (currentHash !== doc.hash || doc.hash !== items[idx]?.hash) {
        throw new HashMismatchError({ details: { documentId: doc.id } });
      }
    }

    if (action === 'sign') {
      for (const { row, doc } of storedDocs) {
        const checks = this.evaluateForDoc(doc, row.doc_order, true);
        const blocking = checks.filter((c) => c.result === 'block');
        if (blocking.length > 0) {
          throw new RuleBlockedError({
            ruleRef: blocking[0]?.ruleRef ?? null,
            details: { documentId: doc.id, rules: blocking.map((c) => c.rule) },
          });
        }
      }
    }

    const nextSr = Number(getMeta(this.db, 'next_sign_request', '1'));
    setMeta(this.db, 'next_sign_request', String(nextSr + 1));
    const id = `sr_${nextSr}`;
    const expiresAt = addMinutesToTime(this.today(), this.currentTime(), SIGN_TTL_MINUTES);
    const request: SignRequest = {
      id,
      action,
      documentIds: storedDocs.map((s) => s.doc.id),
      total: sumMoney(storedDocs.map((s) => s.doc.amount)),
      channel: 'sms',
      codeLength: SIGN_CODE_LENGTH,
      attemptsLeft: SIGN_MAX_ATTEMPTS,
      expiresAt,
    };
    const hashes = Object.fromEntries(storedDocs.map((s) => [s.doc.id, s.doc.hash]));
    this.db
      .prepare(
        'INSERT INTO sign_requests (id, code, attempts_left, hashes_json, request_json) VALUES (?, ?, ?, ?, ?)',
      )
      .run(id, DEMO_SIGN_CODE, SIGN_MAX_ATTEMPTS, JSON.stringify(hashes), JSON.stringify(request));
    setMeta(this.db, 'last_sign_request_id', id);
    setMeta(this.db, 'last_sign_code', DEMO_SIGN_CODE);
    return request;
  }

  confirm(signRequestId: string, code: string): SignResult | RevokeResult {
    this.tickAutoTransitions();
    const row = this.db.prepare('SELECT * FROM sign_requests WHERE id = ?').get(signRequestId) as
      | {
          id: string;
          code: string;
          attempts_left: number;
          hashes_json: string;
          request_json: string;
        }
      | undefined;
    if (!row) throw notFound('sign_request');
    const request = JSON.parse(row.request_json) as SignRequest;
    const hashes = JSON.parse(row.hashes_json) as Record<string, string>;

    if (this.nowTimestamp() > request.expiresAt) {
      throw new CodeExpiredError({ details: { signRequestId } });
    }
    if (row.attempts_left <= 0) {
      throw new AttemptsExceededError({ details: { signRequestId } });
    }
    if (code !== row.code) {
      const left = row.attempts_left - 1;
      this.db
        .prepare('UPDATE sign_requests SET attempts_left = ? WHERE id = ?')
        .run(left, signRequestId);
      if (left <= 0) throw new AttemptsExceededError({ details: { signRequestId } });
      throw new WrongCodeError({ details: { attemptsLeft: left } });
    }

    const storedDocs = request.documentIds.map((docId) => this.getStoredDoc(docId));
    for (const { doc } of storedDocs) {
      const currentHash = syncDraftHash(doc);
      if (currentHash !== doc.hash || doc.hash !== hashes[doc.id]) {
        throw new HashMismatchError({ details: { documentId: doc.id } });
      }
    }

    const now = this.nowTimestamp();
    const nowMs = Date.now();
    const dayOpen = this.bankDay().isOpen;

    if (request.action === 'revoke') {
      for (const { doc } of storedDocs) assertRevocable(doc);
      const updated: DocumentWithHistory[] = [];
      for (const { row: dRow, doc } of storedDocs) {
        const revoked = transitionDocument(doc, 'revoked', now);
        insertDocumentRow(this.db, revoked, dRow.doc_order, false, null, null);
        if (revoked.invoiceId) this.updateInvoiceOnRevokeOrReject(revoked.invoiceId, revoked.id);
        updated.push(revoked);
      }
      this.db.prepare('DELETE FROM sign_requests WHERE id = ?').run(signRequestId);
      return {
        signRequestId,
        action: 'revoke',
        result: 'ok',
        documents: updated.map((d) => ({ id: d.id, status: d.status, hash: d.hash })),
      };
    }

    for (const { row: dRow, doc } of storedDocs) {
      if (doc.status !== 'draft') throw new NotDraftError({ details: { documentId: doc.id } });
      const checks = this.evaluateForDoc(doc, dRow.doc_order, true);
      const blocking = checks.filter((c) => c.result === 'block');
      if (blocking.length > 0) {
        throw new RuleBlockedError({
          ruleRef: blocking[0]?.ruleRef ?? null,
          details: { documentId: doc.id, rules: blocking.map((c) => c.rule) },
        });
      }
    }

    const updated: DocumentWithHistory[] = [];
    for (const { row: dRow, doc } of storedDocs) {
      const signed = transitionDocument(doc, 'signed', now);
      const sent = transitionDocument(signed, 'sent', now);
      //после окончания банковского дня документ остается sent до следующего дня (POST /demo/clock)
      insertDocumentRow(this.db, sent, dRow.doc_order, !dayOpen, dayOpen ? nowMs : null, null);
      if (sent.invoiceId) this.updateInvoiceOnSent(sent.invoiceId, sent.id);
      updated.push(sent);
    }
    this.db.prepare('DELETE FROM sign_requests WHERE id = ?').run(signRequestId);
    return {
      signRequestId,
      action: 'sign',
      result: 'ok',
      documents: updated.map((d) => ({ id: d.id, status: d.status, hash: d.hash })),
    };
  }

  private updateInvoiceOnSent(invoiceId: string, docId: string): void {
    const row = this.db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) as
      InvRow | undefined;
    if (!row) return;
    const inv = this.mapInvoiceRow(row);
    if (inv.direction !== 'payable') return;
    const docIds = inv.documentIds.includes(docId) ? inv.documentIds : [...inv.documentIds, docId];
    upsertInvoiceRow(
      this.db,
      { ...inv, status: inv.status === 'paid' ? 'paid' : 'in_payment', documentIds: docIds },
      row.sort_order,
    );
  }

  private updateInvoiceOnRevokeOrReject(invoiceId: string, docId: string): void {
    const row = this.db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) as
      InvRow | undefined;
    if (!row) return;
    const inv = this.mapInvoiceRow(row);
    if (inv.direction !== 'payable' || inv.status === 'paid') return;
    const docIds = inv.documentIds.filter((id) => id !== docId);
    upsertInvoiceRow(this.db, { ...inv, status: 'unpaid', documentIds: docIds }, row.sort_order);
  }

  accept(id: string, nowMs = Date.now()): DocumentWithHistory {
    const { row, doc } = this.getStoredDoc(id);
    const accepted = transitionDocument(doc, 'accepted', this.nowTimestamp());
    insertDocumentRow(
      this.db,
      accepted,
      row.doc_order,
      row.auto_paused === 1,
      row.sent_real_ms,
      nowMs,
    );
    return accepted;
  }

  rejectDocument(id: string, code: RejectCode): DocumentWithHistory {
    const { row, doc } = this.getStoredDoc(id);
    const rejected = transitionDocument(
      doc,
      'rejected',
      this.nowTimestamp(),
      buildRejectReason(code),
    );
    insertDocumentRow(this.db, rejected, row.doc_order, false, null, null);
    if (rejected.invoiceId) this.updateInvoiceOnRevokeOrReject(rejected.invoiceId, rejected.id);
    return rejected;
  }

  execute(id: string): DocumentWithHistory {
    const { row, doc } = this.getStoredDoc(id);
    const now = this.nowTimestamp();
    const current = doc.status === 'sent' ? transitionDocument(doc, 'accepted', now) : doc;
    const executed = transitionDocument(current, 'executed', now);
    insertDocumentRow(this.db, executed, row.doc_order, false, null, null);

    const newBalance = Math.max(0, this.balanceMoney().kopecks - executed.amount.kopecks);
    setMeta(this.db, 'balance_kopecks', String(newBalance));

    if (executed.invoiceId) {
      const invRow = this.db
        .prepare('SELECT * FROM invoices WHERE id = ?')
        .get(executed.invoiceId) as InvRow | undefined;
      if (invRow) {
        const inv = this.mapInvoiceRow(invRow);
        if (inv.direction === 'payable') {
          const docIds = inv.documentIds.includes(executed.id)
            ? inv.documentIds
            : [...inv.documentIds, executed.id];
          upsertInvoiceRow(
            this.db,
            { ...inv, status: 'paid', documentIds: docIds },
            invRow.sort_order,
          );
        }
      }
    }

    if (executed.taxItemId) {
      const taxRow = this.db.prepare('SELECT * FROM taxes WHERE id = ?').get(executed.taxItemId) as
        TaxRow | undefined;
      if (taxRow) {
        const tax = this.mapTaxRow(taxRow);
        upsertTaxRow(this.db, {
          ...tax,
          status: 'paid',
          paidDate: this.today(),
          documentId: executed.id,
        });
      }
    }

    const cpRow = this.db
      .prepare('SELECT id FROM counterparties WHERE iban = ?')
      .get(executed.beneficiary.iban) as { id: string } | undefined;
    const nextOp = Number(getMeta(this.db, 'next_operation', '30'));
    setMeta(this.db, 'next_operation', String(nextOp + 1));
    const category =
      executed.type === 'budget'
        ? 'taxes'
        : executed.beneficiary.iban.endsWith('51')
          ? 'rent'
          : executed.beneficiary.iban.endsWith('31') || executed.beneficiary.iban.endsWith('32')
            ? 'delivery'
            : 'goods';
    insertOperationRow(
      this.db,
      {
        id: `op_${nextOp}`,
        date: this.today(),
        direction: 'outgoing',
        amount: executed.amount,
        counterpartyId: cpRow ? cpRow.id : null,
        purpose: executed.purpose.join(' '),
        category,
        documentId: executed.id,
      },
      nextOp,
    );
    return executed;
  }

  createSchedule(draft: ScheduleDraft): Schedule {
    this.tickAutoTransitions();
    this.getAccount(draft.accountId);
    this.getCounterpartyById(draft.counterpartyId);
    const nextSch = Number(getMeta(this.db, 'next_schedule', '3'));
    setMeta(this.db, 'next_schedule', String(nextSch + 1));
    const schedule: Schedule = {
      id: `sch_${nextSch}`,
      status: 'active',
      accountId: draft.accountId,
      counterpartyId: draft.counterpartyId,
      amount: draft.amount,
      purpose: draft.purpose,
      purposeCode: draft.purposeCode,
      dayOfMonth: draft.dayOfMonth,
      nextDate: draft.firstDate,
      createdAt: this.nowTimestamp(),
    };
    this.db
      .prepare(
        'INSERT INTO schedules (id, sch_order, account_id, status, schedule_json) VALUES (?, ?, ?, ?, ?)',
      )
      .run(schedule.id, nextSch, schedule.accountId, schedule.status, JSON.stringify(schedule));
    return schedule;
  }

  listSchedules(accountId: string, statuses?: ('active' | 'stopped')[]): Schedule[] {
    this.tickAutoTransitions();
    const rows = this.db
      .prepare('SELECT * FROM schedules WHERE account_id = ? ORDER BY sch_order DESC')
      .all(accountId) as { status: 'active' | 'stopped'; schedule_json: string }[];
    return rows
      .filter((r) => !statuses || statuses.includes(r.status))
      .map((r) => JSON.parse(r.schedule_json) as Schedule);
  }

  stopSchedule(id: string): Schedule {
    this.tickAutoTransitions();
    const row = this.db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as
      { sch_order: number; account_id: string; schedule_json: string } | undefined;
    if (!row) throw notFound('schedule');
    const schedule = { ...(JSON.parse(row.schedule_json) as Schedule), status: 'stopped' as const };
    this.db
      .prepare('UPDATE schedules SET status = ?, schedule_json = ? WHERE id = ?')
      .run('stopped', JSON.stringify(schedule), id);
    return schedule;
  }

  //POST /demo/clock, двигает часы банка, проводит ожидающие документы, принимает ожидаемые поступления
  //и создает черновики по расписаниям (contracts/bank-api.md, разделы 4.13, 5.1, 10 и 12.6)
  setClock(date: string, time: string): StatusTransitionEvent[] {
    if (!isIsoDate(date)) throw new ValidationFailedError();
    const normTime = time.length === 5 ? `${time}:00` : time;
    setMeta(this.db, 'today', date);
    setMeta(this.db, 'time', normTime);

    const events: StatusTransitionEvent[] = [];
    const rejectNext = getMeta(this.db, 'reject_next', '') as RejectCode | '';
    const pendingDocs = this.db
      .prepare(
        "SELECT * FROM documents WHERE status IN ('sent', 'accepted') ORDER BY doc_order ASC",
      )
      .all() as DocRow[];

    for (const row of pendingDocs) {
      if (row.status === 'sent' && rejectNext) {
        setMeta(this.db, 'reject_next', '');
        this.rejectDocument(row.id, rejectNext);
        events.push({
          documentId: row.id,
          from: 'sent',
          to: 'rejected',
          rejectCode: rejectNext,
        });
        continue;
      }
      if (row.status === 'sent') {
        this.accept(row.id);
        events.push({ documentId: row.id, from: 'sent', to: 'accepted', rejectCode: null });
      }
      this.execute(row.id);
      events.push({ documentId: row.id, from: 'accepted', to: 'executed', rejectCode: null });
    }

    //приходят ожидаемые поступления (direction, receivable, status, expected) со сроком <= date
    const expectedInvoices = this.db
      .prepare(
        "SELECT * FROM invoices WHERE direction = 'receivable' AND status = 'expected' AND due_date <= ? ORDER BY sort_order ASC",
      )
      .all(date) as InvRow[];
    for (const invRow of expectedInvoices) {
      const inv = this.mapInvoiceRow(invRow);
      if (inv.direction !== 'receivable') continue;
      upsertInvoiceRow(this.db, { ...inv, status: 'received' }, invRow.sort_order);
      const nextBal = this.balanceMoney().kopecks + inv.amount.kopecks;
      setMeta(this.db, 'balance_kopecks', String(nextBal));
      const nextOp = Number(getMeta(this.db, 'next_operation', '30'));
      setMeta(this.db, 'next_operation', String(nextOp + 1));
      insertOperationRow(
        this.db,
        {
          id: `op_${nextOp}`,
          date: inv.dueDate,
          direction: 'incoming',
          amount: inv.amount,
          counterpartyId: inv.counterpartyId,
          purpose: inv.purpose ?? 'Оплата по договору № 14',
          category: 'income',
          documentId: null,
        },
        nextOp,
      );
    }

    //создаются черновики по активным расписаниям со сроком nextDate <= date
    const scheduleRows = this.db
      .prepare("SELECT * FROM schedules WHERE status = 'active' ORDER BY sch_order ASC")
      .all() as { id: string; schedule_json: string }[];
    for (const sRow of scheduleRows) {
      let schedule = JSON.parse(sRow.schedule_json) as Schedule;
      while (schedule.nextDate <= date) {
        this.createDraft(
          {
            accountId: schedule.accountId,
            type: 'counterparty',
            counterpartyId: schedule.counterpartyId,
            amount: schedule.amount,
            purpose: schedule.purpose,
            purposeCode: schedule.purposeCode,
            scheduleId: schedule.id,
          },
          schedule.nextDate,
        );
        schedule = {
          ...schedule,
          nextDate: nextScheduleDate(schedule.nextDate, schedule.dayOfMonth),
        };
        this.db
          .prepare('UPDATE schedules SET schedule_json = ? WHERE id = ?')
          .run(JSON.stringify(schedule), schedule.id);
      }
    }
    return events;
  }

  //проверка и сохранение ответа по ключу идемпотентности (живет 24 часа)
  checkIdempotency(scopeKey: string, body: unknown): { statusCode: number; body: unknown } | null {
    const bodyHash = canonicalJson((body ?? null) as Parameters<typeof canonicalJson>[0]);
    const row = this.db.prepare('SELECT * FROM idempotency WHERE scope_key = ?').get(scopeKey) as
      | {
          body_hash: string;
          status_code: number;
          response_json: string;
          created_at_ms: number;
        }
      | undefined;
    if (!row) return null;
    if (Date.now() - row.created_at_ms > IDEMPOTENCY_TTL_MS) {
      this.db.prepare('DELETE FROM idempotency WHERE scope_key = ?').run(scopeKey);
      return null;
    }
    if (row.body_hash !== bodyHash) {
      throw new IdempotencyConflictError();
    }
    return { statusCode: row.status_code, body: JSON.parse(row.response_json) };
  }

  saveIdempotency(
    scopeKey: string,
    body: unknown,
    statusCode: number,
    responseBody: unknown,
  ): void {
    const bodyHash = canonicalJson((body ?? null) as Parameters<typeof canonicalJson>[0]);
    this.db
      .prepare(
        'INSERT OR REPLACE INTO idempotency (scope_key, body_hash, status_code, response_json, created_at_ms) VALUES (?, ?, ?, ?, ?)',
      )
      .run(scopeKey, bodyHash, statusCode, JSON.stringify(responseBody), Date.now());
  }
}

export { BUDGET_PARTY, DEMO_BANK_INFO, PAYER_PARTY };
