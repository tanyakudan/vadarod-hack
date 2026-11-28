//маленький банк в памяти для контрактных тестов шлюза: те же ответы и ошибки, что в
//contracts/bank-api.md, но без SQLite и без всех правил. Настоящий банк – С17, bank/
import {
  AlreadyExecutedError,
  AlreadyRevokedError,
  AttemptsExceededError,
  HashMismatchError,
  NotDraftError,
  NotFoundError,
  NotSentError,
  PeriodInFutureError,
  RevokeTooLateError,
  RULE_NAMES,
  RuleBlockedError,
  ValidationFailedError,
  WrongCodeError,
  canTransition,
  draftHash,
  endOfMonth,
  money,
  ruleRefFor,
  sumMoney,
  type Counterparty,
  type DocumentQuery,
  type DocumentStatus,
  type DraftResult,
  type InvoiceQuery,
  type Money,
  type Party,
  type PaymentDocument,
  type PaymentDraft,
  type PurposeCode,
  type RuleCheck,
  type Schedule,
  type ScheduleDraft,
  type SignAction,
  type SignRequest,
  type Statement,
  type StatementQuery,
  type TaxItem,
} from '@vera/domain';
import {
  ACCOUNT,
  BALANCE_KOPECKS,
  COUNTERPARTIES,
  DEMO_CODE,
  INVOICES,
  NOW,
  OPERATIONS,
  TAXES,
  TODAY,
} from './seed.ts';

type Stored = PaymentDocument & {
  statusHistory: NonNullable<PaymentDocument['statusHistory']>;
  order: number;
};
type StoredSignRequest = {
  request: SignRequest;
  hashes: Record<string, string>;
  attemptsLeft: number;
};

//в одной строке назначения до 35 знаков: СПР, поле 70
const LINE = 35;
const splitPurpose = (text: string) =>
  text.match(new RegExp(`.{1,${LINE}}(\\s|$)`, 'g'))?.map((s) => s.trim()) ?? [text];

const notFound = (resource: string) => new NotFoundError({ details: { resource } });

export class FakeBank {
  balance = money(BALANCE_KOPECKS);
  readonly counterparties = structuredClone(COUNTERPARTIES);
  readonly invoices = structuredClone(INVOICES);
  readonly taxes = structuredClone(TAXES);
  private readonly docs = new Map<string, Stored>();
  private readonly signRequests = new Map<string, StoredSignRequest>();
  private readonly schedules = new Map<string, Schedule>();
  //история сида кончается на № 000213, новые документы идут дальше (bank-api.md, раздел 12.2)
  private nextDoc = 214;
  private nextNumber = 214;
  private nextSignRequest = 1;
  private nextSchedule = 3;
  //переключатели для тестов шлюза: сколько ответов подряд банк недоступен или молчит
  unavailableNext = 0;
  silentNext = 0;

  getAccount(id: string) {
    if (id !== ACCOUNT.id) throw notFound('account');
    return structuredClone(ACCOUNT);
  }

  private pending(): Money {
    const sent = [...this.docs.values()].filter(
      (d) => d.status === 'sent' || d.status === 'accepted',
    );
    return sumMoney(sent.map((d) => d.amount));
  }

  getBalance(id: string) {
    this.getAccount(id);
    return { accountId: id, balance: this.balance, pending: this.pending(), asOf: NOW };
  }

  getStatement(q: StatementQuery): Statement {
    this.getAccount(q.accountId);
    if (q.from > q.to) throw new ValidationFailedError();
    if (q.to > TODAY) throw new PeriodInFutureError();
    const start = ACCOUNT.historyStart;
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
    const ops = OPERATIONS.filter((o) => o.date >= from && o.date <= q.to)
      .filter((o) => !q.counterpartyId || o.counterpartyId === q.counterpartyId)
      .filter((o) => !q.direction || o.direction === q.direction);
    const sum = (dir: string) =>
      sumMoney(ops.filter((o) => o.direction === dir).map((o) => o.amount));
    const opening = this.balanceBefore(from);
    const closing = this.balanceBefore(q.to, true);
    return {
      accountId: q.accountId,
      from,
      to: q.to,
      historyStart: start,
      openingBalance: opening,
      closingBalance: closing,
      income: sum('incoming'),
      expense: sum('outgoing'),
      operations: ops,
    };
  }

  //остаток на дату – текущий остаток минус движение после нее
  private balanceBefore(date: string, inclusive = false): Money {
    const later = OPERATIONS.filter((o) => (inclusive ? o.date > date : o.date >= date));
    const net = later.reduce(
      (acc, o) => acc + (o.direction === 'incoming' ? o.amount.kopecks : -o.amount.kopecks),
      0,
    );
    return money(this.balance.kopecks - net);
  }

  //поиск по правилам bank-api.md, раздел 4.4: основа слова в начале любого слова имени или фамилии и имени
  findCounterparties(query: string): Counterparty[] {
    const clean = (s: string) => s.toLowerCase().replace(/[«»"'.]/g, ' ');
    const q = clean(query).trim();
    if (q.length < 2) throw new ValidationFailedError();
    if (/^\d{9}$/.test(q)) return this.counterparties.filter((c) => c.unp === q);
    const stem = q.length >= 5 ? q.slice(0, -2) : q;
    const words = (c: Counterparty) => [
      ...clean(c.name).split(/\s+/),
      ...(c.fullName ? clean(c.fullName).split(/\s+/).slice(0, 2) : []),
    ];
    return this.counterparties
      .filter((c) => words(c).some((w) => w.startsWith(stem)))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }

  listInvoices(q: InvoiceQuery) {
    return this.invoices
      .filter((i) => i.direction === (q.direction ?? 'payable'))
      .filter((i) => !q.status || (q.status as string[]).includes(i.status))
      .filter((i) => !q.dueFrom || i.dueDate >= q.dueFrom)
      .filter((i) => !q.dueTo || i.dueDate <= q.dueTo)
      .filter((i) => !q.counterpartyId || i.counterpartyId === q.counterpartyId);
  }

  getTaxCalendar(range: { from: string; to: string }): TaxItem[] {
    //по сроку, при равном сроке по числу в id: tax_11 раньше tax_12 (bank-api.md, раздел 4.6)
    const n = (t: TaxItem) => Number(t.id.slice(4));
    return this.taxes
      .filter((t) => t.dueDate >= range.from && t.dueDate <= range.to)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || n(a) - n(b));
  }

  private counterparty(id: string) {
    const found = this.counterparties.find((c) => c.id === id);
    if (!found) throw notFound('counterparty');
    return found;
  }

  private party(c: {
    status: Party['status'];
    name: string;
    fullName?: string | null;
    unp: string;
    iban: string;
    bank: Party['bank'];
  }): Party {
    return {
      status: c.status,
      name: c.name,
      fullName: c.fullName ?? null,
      unp: c.unp,
      iban: c.iban,
      bank: c.bank,
    };
  }

  //что банк берет сам по типу черновика: получателя, сумму, назначение и код
  private source(draft: PaymentDraft): {
    beneficiary: Party;
    amount: Money;
    purpose: string[];
    code: PurposeCode | null;
  } {
    switch (draft.type) {
      case 'counterparty': {
        const cp = this.counterparty(draft.counterpartyId);
        return {
          beneficiary: this.party(cp),
          amount: draft.amount,
          purpose: draft.purpose,
          code: draft.purposeCode ?? cp.defaultPurposeCode,
        };
      }
      case 'invoice': {
        const inv = this.invoices.find((i) => i.id === draft.invoiceId);
        if (!inv) throw notFound('invoice');
        return {
          beneficiary: this.party(this.counterparty(inv.counterpartyId)),
          amount: draft.amount ?? inv.amount,
          purpose: draft.purpose ?? [inv.purpose ?? ''],
          code: inv.purposeCode,
        };
      }
      case 'budget': {
        const tax = this.taxes.find((t) => t.id === draft.taxItemId);
        if (!tax) throw notFound('tax');
        return {
          beneficiary: this.party(tax.budget.beneficiary),
          amount: draft.amount ?? tax.amount,
          purpose: draft.purpose ?? splitPurpose(tax.budget.purpose),
          code: tax.budget.purposeCode,
        };
      }
      case 'repeat': {
        const doc = this.stored(draft.repeatOf);
        return {
          beneficiary: doc.beneficiary,
          amount: draft.amount ?? doc.amount,
          purpose: draft.purpose ?? doc.purpose,
          code: doc.purposeCode,
        };
      }
    }
  }

  async createDraft(draft: PaymentDraft): Promise<DraftResult> {
    this.getAccount(draft.accountId);
    const src = this.source(draft);
    const id = `d_${this.nextDoc++}`;
    const doc: Stored = {
      id,
      number: String(this.nextNumber++).padStart(6, '0'),
      date: TODAY,
      title: 'Платежное поручение',
      type: draft.type,
      status: 'draft',
      invoiceId: draft.type === 'invoice' ? draft.invoiceId : null,
      taxItemId: draft.type === 'budget' ? draft.taxItemId : null,
      repeatOf: draft.type === 'repeat' ? draft.repeatOf : null,
      scheduleId: draft.scheduleId ?? null,
      batchId: draft.batchId ?? null,
      urgency: 'non_urgent',
      amount: src.amount,
      amountInWords: 'Сумма прописью',
      payer: this.party({ ...ACCOUNT.owner, iban: ACCOUNT.iban, bank: ACCOUNT.bank }),
      beneficiary: src.beneficiary,
      purpose: src.purpose,
      purposeCode: src.code,
      priority: null,
      charges: null,
      valueDate: null,
      budget: draft.type === 'budget' ? { budgetPaymentCode: null, operationTypeCode: null } : null,
      bankReference: null,
      createdAt: NOW,
      signedAt: null,
      sentAt: null,
      acceptedAt: null,
      executedAt: null,
      rejectedAt: null,
      revokedAt: null,
      rejectReason: null,
      hash: '',
      statusHistory: [{ from: null, to: 'draft', at: NOW }],
      order: this.nextDoc,
    };
    doc.hash = await draftHash(doc);
    this.docs.set(id, doc);
    const checks = this.checks(doc);
    return {
      document: this.view(doc, false),
      hash: doc.hash,
      signable: !checks.some((c) => c.result === 'block'),
      checks,
    };
  }

  //правила по-настоящему считают только остаток и резерв на налоги: их проверяют контрактные тесты
  private checks(doc: Stored): RuleCheck[] {
    const ok = (rule: RuleCheck['rule']): RuleCheck => ({
      rule,
      result: 'ok',
      reason: null,
      ruleRef: ruleRefFor(rule),
      params: {},
    });
    const earlier = [...this.docs.values()].filter(
      (d) =>
        d.batchId !== null &&
        d.batchId === doc.batchId &&
        d.status === 'draft' &&
        d.order < doc.order,
    );
    const free =
      this.balance.kopecks -
      this.pending().kopecks -
      sumMoney(earlier.map((d) => d.amount)).kopecks;
    const after = free - doc.amount.kopecks;
    const taxes = this.taxes.filter((t) => t.status === 'due' && t.dueDate <= endOfMonth(TODAY));
    const reserve = sumMoney(taxes.map((t) => t.amount)).kopecks;
    const checks = RULE_NAMES.filter(
      (r) => r !== 'check_draft_age' && r !== 'check_bank_day' && r !== 'check_budget_fields',
    ).map(ok);
    const set = (check: RuleCheck) =>
      checks.splice(
        checks.findIndex((c) => c.rule === check.rule),
        1,
        check,
      );
    if (free < doc.amount.kopecks)
      set({ ...ok('check_balance'), result: 'block', reason: 'insufficient_funds' });
    else if (after < reserve) {
      set({
        ...ok('check_tax_reserve'),
        result: 'warn',
        reason: 'after_payment_below_tax',
        params: {
          shortage: money(reserve - Math.max(after, 0)),
          taxItemIds: taxes.map((t) => t.id),
          taxDueDate: TODAY,
        },
      });
    }
    return checks;
  }

  private stored(id: string): Stored {
    const doc = this.docs.get(id);
    if (!doc) throw notFound('document');
    return doc;
  }

  private view(doc: Stored, withHistory: boolean): PaymentDocument {
    const copy: Partial<Stored> = structuredClone(doc);
    delete copy.order;
    if (!withHistory) delete copy.statusHistory;
    return copy as PaymentDocument;
  }

  deleteDraft(id: string) {
    if (this.stored(id).status !== 'draft') throw new NotDraftError();
    this.docs.delete(id);
  }

  getDocument(id: string) {
    return this.view(this.stored(id), true);
  }

  listDocuments(q: DocumentQuery) {
    return [...this.docs.values()]
      .filter((d) => !q.status || q.status.includes(d.status))
      .filter(
        (d) =>
          !q.counterpartyId ||
          this.counterparties.find((c) => c.id === q.counterpartyId)?.iban === d.beneficiary.iban,
      )
      .filter((d) => !q.number || d.number === q.number)
      .filter((d) => !q.scheduleId || d.scheduleId === q.scheduleId)
      .sort((a, b) => b.order - a.order)
      .slice(0, q.limit ?? 20)
      .map((d) => this.view(d, false));
  }

  private move(doc: Stored, to: DocumentStatus) {
    if (!canTransition(doc.status, to))
      throw new ValidationFailedError({ details: { reason: 'transition' } });
    doc.statusHistory.push({ from: doc.status, to, at: NOW });
    doc.status = to;
    const stamps: Partial<Record<DocumentStatus, keyof Stored>> = {
      signed: 'signedAt',
      sent: 'sentAt',
      accepted: 'acceptedAt',
      executed: 'executedAt',
      revoked: 'revokedAt',
    };
    const stamp = stamps[to];
    if (stamp) Object.assign(doc, { [stamp]: NOW });
  }

  private checkRevocable(doc: Stored) {
    if (doc.status === 'accepted')
      throw new RevokeTooLateError({ details: { documentId: doc.id, acceptedAt: NOW } });
    if (doc.status === 'executed') throw new AlreadyExecutedError();
    if (doc.status === 'revoked') throw new AlreadyRevokedError();
    if (doc.status !== 'sent') throw new NotSentError();
  }

  //проверки при запросе кода, bank-api.md, раздел 4.11
  requestSignCode(action: SignAction, items: { id: string; hash: string }[]): SignRequest {
    const docs = items.map((i) => this.stored(i.id));
    if (action === 'revoke') {
      if (docs.length !== 1) throw new ValidationFailedError();
      docs.forEach((d) => this.checkRevocable(d));
    } else {
      if (docs.some((d) => d.status !== 'draft')) throw new NotDraftError();
      if (docs.some((d) => this.checks(d).some((c) => c.result === 'block')))
        throw new RuleBlockedError();
    }
    for (const [i, doc] of docs.entries()) {
      if (doc.hash !== items[i]?.hash)
        throw new HashMismatchError({ details: { documentId: doc.id } });
    }
    const request: SignRequest = {
      id: `sr_${this.nextSignRequest++}`,
      action,
      documentIds: docs.map((d) => d.id),
      total: sumMoney(docs.map((d) => d.amount)),
      channel: 'sms',
      codeLength: 6,
      attemptsLeft: 3,
      expiresAt: '2026-11-23T14:11:03+03:00',
    };
    this.signRequests.set(request.id, {
      request,
      hashes: Object.fromEntries(docs.map((d) => [d.id, d.hash])),
      attemptsLeft: 3,
    });
    return request;
  }

  //подпись проверяется для всех документов вместе: не прошел один – не подписан ни один (раздел 4.12)
  confirm(signRequestId: string, code: string) {
    const stored = this.signRequests.get(signRequestId);
    if (!stored) throw notFound('sign_request');
    if (stored.attemptsLeft === 0) throw new AttemptsExceededError();
    if (code !== DEMO_CODE) {
      stored.attemptsLeft -= 1;
      if (stored.attemptsLeft === 0) throw new AttemptsExceededError();
      throw new WrongCodeError({ details: { attemptsLeft: stored.attemptsLeft } });
    }
    const docs = stored.request.documentIds.map((id) => this.stored(id));
    for (const doc of docs) {
      if (doc.hash !== stored.hashes[doc.id])
        throw new HashMismatchError({ details: { documentId: doc.id } });
    }
    if (stored.request.action === 'revoke') {
      docs.forEach((d) => this.checkRevocable(d));
      docs.forEach((d) => this.move(d, 'revoked'));
    } else {
      for (const doc of docs) {
        this.move(doc, 'signed');
        this.move(doc, 'sent');
      }
    }
    this.signRequests.delete(signRequestId);
    const action = stored.request.action;
    return {
      signRequestId,
      action,
      result: 'ok' as const,
      documents: docs.map((d) => ({ id: d.id, status: d.status, hash: d.hash })),
    };
  }

  //в тестах банк принимает документ сам, без задержки BANK_ACCEPT_DELAY_MS
  accept(id: string) {
    this.move(this.stored(id), 'accepted');
  }

  createSchedule(s: ScheduleDraft): Schedule {
    this.getAccount(s.accountId);
    this.counterparty(s.counterpartyId);
    const schedule: Schedule = {
      id: `sch_${this.nextSchedule++}`,
      status: 'active',
      accountId: s.accountId,
      counterpartyId: s.counterpartyId,
      amount: s.amount,
      purpose: s.purpose,
      purposeCode: s.purposeCode,
      dayOfMonth: s.dayOfMonth,
      nextDate: s.firstDate,
      createdAt: '2026-11-23T14:20:00+03:00',
    };
    this.schedules.set(schedule.id, schedule);
    return structuredClone(schedule);
  }

  listSchedules(accountId: string) {
    //новые первыми (bank-api.md, раздел 4.13)
    return [...this.schedules.values()]
      .sort((a, b) => Number(b.id.slice(4)) - Number(a.id.slice(4)))
      .filter((s) => s.accountId === accountId)
      .map((s) => structuredClone(s));
  }

  stopSchedule(id: string) {
    const schedule = this.schedules.get(id);
    if (!schedule) throw notFound('schedule');
    schedule.status = 'stopped';
    return structuredClone(schedule);
  }
}
