//состояния данных для показа и прогона eval, contracts/bank-api.md, раздел 12.6.
//POST /demo/state пересоздает песочницу из сида и доводит ее до нужного состояния без подписи кодом.
//Автоматические переходы sent → accepted → executed в состоянии стоят до вызова POST /demo/clock
import { money, type Party } from '@vera/domain';
import {
  buildRejectReason,
  transitionDocument,
  type DocumentWithHistory,
} from '../documents/status.ts';
import {
  BUDGET_PARTY,
  DEMO_BANK_INFO,
  PAYER_PARTY,
  SEED_COUNTERPARTIES,
  SEED_INVOICES,
  SEED_TAXES,
  splitPurpose,
  syncDraftHash,
} from './data.ts';
import {
  insertDocumentRow,
  insertOperationRow,
  seedDatabase,
  setMeta,
  upsertInvoiceRow,
  upsertTaxRow,
  type SqliteDb,
} from './schema.ts';
import { amountInWords } from './words.ts';

export const DEMO_STATES = ['seed', 'batch_signed', 'rejected'] as const;
export type DemoStateName = (typeof DEMO_STATES)[number];

function partyOfCp(cpId: string): Party {
  const cp = SEED_COUNTERPARTIES.find((c) => c.id === cpId);
  if (!cp) throw new Error(`missing seed counterparty ${cpId}`);
  return {
    status: cp.status,
    name: cp.name,
    fullName: cp.fullName,
    unp: cp.unp,
    iban: cp.iban,
    bank: cp.bank ?? DEMO_BANK_INFO,
  };
}

function makeInvoiceDoc(
  id: string,
  number: string,
  date: string,
  createdAt: string,
  invoiceId: string,
  batchId: string | null,
): DocumentWithHistory {
  const inv = SEED_INVOICES.find((i) => i.id === invoiceId);
  if (!inv) throw new Error(`missing seed invoice ${invoiceId}`);
  const base = {
    id,
    number,
    date,
    title: 'Платежное поручение',
    type: 'invoice' as const,
    status: 'draft' as const,
    invoiceId,
    taxItemId: null,
    repeatOf: null,
    scheduleId: null,
    batchId,
    urgency: 'non_urgent' as const,
    amount: inv.amount,
    amountInWords: amountInWords(inv.amount),
    payer: PAYER_PARTY,
    beneficiary: partyOfCp(inv.counterpartyId),
    purpose: [inv.purpose ?? ''],
    purposeCode: inv.purposeCode,
    priority: null,
    charges: null,
    valueDate: null,
    budget: null,
    bankReference: null,
    createdAt,
    signedAt: null,
    sentAt: null,
    acceptedAt: null,
    executedAt: null,
    rejectedAt: null,
    revokedAt: null,
    rejectReason: null,
    statusHistory: [{ from: null, to: 'draft' as const, at: createdAt }],
  };
  return { ...base, hash: syncDraftHash(base) };
}

function makeTaxDoc(
  id: string,
  number: string,
  date: string,
  createdAt: string,
  taxItemId: string,
): DocumentWithHistory {
  const tax = SEED_TAXES.find((t) => t.id === taxItemId);
  if (!tax) throw new Error(`missing seed tax ${taxItemId}`);
  const base = {
    id,
    number,
    date,
    title: 'Платежное поручение',
    type: 'budget' as const,
    status: 'draft' as const,
    invoiceId: null,
    taxItemId,
    repeatOf: null,
    scheduleId: null,
    batchId: null,
    urgency: 'non_urgent' as const,
    amount: tax.amount,
    amountInWords: amountInWords(tax.amount),
    payer: PAYER_PARTY,
    beneficiary: BUDGET_PARTY,
    purpose: splitPurpose(tax.budget.purpose),
    purposeCode: tax.budget.purposeCode,
    priority: null,
    charges: null,
    valueDate: null,
    budget: { budgetPaymentCode: null, operationTypeCode: null },
    bankReference: null,
    createdAt,
    signedAt: null,
    sentAt: null,
    acceptedAt: null,
    executedAt: null,
    rejectedAt: null,
    revokedAt: null,
    rejectReason: null,
    statusHistory: [{ from: null, to: 'draft' as const, at: createdAt }],
  };
  return { ...base, hash: syncDraftHash(base) };
}

function applyBatchSigned(db: SqliteDb): void {
  const created = '2026-11-23T14:05:40+03:00';
  const signed = '2026-11-23T14:06:12+03:00';
  let d17 = makeInvoiceDoc('d_17', '000214', '2026-11-23', created, 'inv_17', 'b_1');
  d17 = transitionDocument(d17, 'signed', signed);
  d17 = transitionDocument(d17, 'sent', signed);

  let d21 = makeInvoiceDoc('d_21', '000215', '2026-11-23', created, 'inv_21', 'b_1');
  d21 = transitionDocument(d21, 'signed', signed);
  d21 = transitionDocument(d21, 'sent', signed);

  //autoPaused = true, автоматические переходы стоят до POST /demo/clock (раздел 12.6)
  insertDocumentRow(db, d17, 18, true);
  insertDocumentRow(db, d21, 19, true);

  const inv17 = SEED_INVOICES.find((i) => i.id === 'inv_17');
  const inv21 = SEED_INVOICES.find((i) => i.id === 'inv_21');
  if (inv17 && inv17.direction === 'payable') {
    upsertInvoiceRow(db, { ...inv17, status: 'in_payment', documentIds: ['d_17'] }, 7);
  }
  if (inv21 && inv21.direction === 'payable') {
    upsertInvoiceRow(db, { ...inv21, status: 'in_payment', documentIds: ['d_21'] }, 8);
  }

  setMeta(db, 'today', '2026-11-23');
  setMeta(db, 'time', '14:07:00');
  setMeta(db, 'next_doc_number', '216');
}

function applyRejected(db: SqliteDb): void {
  const created = '2026-11-23T14:05:40+03:00';
  const signed = '2026-11-23T14:06:12+03:00';
  const accepted = '2026-11-23T14:30:00+03:00';
  const executed = '2026-11-23T14:52:00+03:00';

  let d17 = makeInvoiceDoc('d_17', '000214', '2026-11-23', created, 'inv_17', 'b_1');
  d17 = transitionDocument(d17, 'signed', signed);
  d17 = transitionDocument(d17, 'sent', signed);
  d17 = transitionDocument(d17, 'accepted', accepted);
  d17 = transitionDocument(d17, 'executed', executed);

  let d21 = makeInvoiceDoc('d_21', '000215', '2026-11-23', created, 'inv_21', 'b_1');
  d21 = transitionDocument(d21, 'signed', signed);
  d21 = transitionDocument(d21, 'sent', signed);
  d21 = transitionDocument(d21, 'accepted', accepted);
  d21 = transitionDocument(d21, 'executed', executed);

  let d216 = makeTaxDoc('d_216', '000216', '2026-11-23', '2026-11-23T15:10:00+03:00', 'tax_11');
  d216 = transitionDocument(d216, 'signed', '2026-11-23T15:11:00+03:00');
  d216 = transitionDocument(d216, 'sent', '2026-11-23T15:11:00+03:00');
  d216 = transitionDocument(d216, 'accepted', '2026-11-23T15:20:00+03:00');
  d216 = transitionDocument(d216, 'executed', '2026-11-23T15:30:00+03:00');

  let d217 = makeTaxDoc('d_217', '000217', '2026-11-23', '2026-11-23T15:12:00+03:00', 'tax_12');
  d217 = transitionDocument(d217, 'signed', '2026-11-23T15:13:00+03:00');
  d217 = transitionDocument(d217, 'sent', '2026-11-23T15:13:00+03:00');
  d217 = transitionDocument(d217, 'accepted', '2026-11-23T15:22:00+03:00');
  d217 = transitionDocument(d217, 'executed', '2026-11-23T15:32:00+03:00');

  let d23 = makeInvoiceDoc(
    'd_23',
    '000218',
    '2026-11-28',
    '2026-11-28T11:03:00+03:00',
    'inv_23',
    null,
  );
  d23 = transitionDocument(d23, 'signed', '2026-11-28T11:04:00+03:00');
  d23 = transitionDocument(d23, 'sent', '2026-11-28T11:04:00+03:00');
  d23 = transitionDocument(
    d23,
    'rejected',
    '2026-11-28T11:05:00+03:00',
    buildRejectReason('account_closed', 'beneficiary.iban'),
  );

  insertDocumentRow(db, d17, 18, false);
  insertDocumentRow(db, d21, 19, false);
  insertDocumentRow(db, d216, 20, false);
  insertDocumentRow(db, d217, 21, false);
  insertDocumentRow(db, d23, 22, false);

  const inv17 = SEED_INVOICES.find((i) => i.id === 'inv_17');
  const inv21 = SEED_INVOICES.find((i) => i.id === 'inv_21');
  const inv101 = SEED_INVOICES.find((i) => i.id === 'inv_101');
  if (inv17 && inv17.direction === 'payable') {
    upsertInvoiceRow(db, { ...inv17, status: 'paid', documentIds: ['d_17'] }, 7);
  }
  if (inv21 && inv21.direction === 'payable') {
    upsertInvoiceRow(db, { ...inv21, status: 'paid', documentIds: ['d_21'] }, 8);
  }
  if (inv101 && inv101.direction === 'receivable') {
    upsertInvoiceRow(db, { ...inv101, status: 'received' }, 13);
  }

  const tax11 = SEED_TAXES.find((t) => t.id === 'tax_11');
  const tax12 = SEED_TAXES.find((t) => t.id === 'tax_12');
  if (tax11) {
    upsertTaxRow(db, { ...tax11, status: 'paid', paidDate: '2026-11-23', documentId: 'd_216' });
  }
  if (tax12) {
    upsertTaxRow(db, { ...tax12, status: 'paid', paidDate: '2026-11-23', documentId: 'd_217' });
  }

  insertOperationRow(
    db,
    {
      id: 'op_30',
      date: '2026-11-23',
      direction: 'outgoing',
      amount: money(124000),
      counterpartyId: 'cp_17',
      purpose: 'Оплата по счету № 17',
      category: 'goods',
      documentId: 'd_17',
    },
    30,
  );
  insertOperationRow(
    db,
    {
      id: 'op_31',
      date: '2026-11-23',
      direction: 'outgoing',
      amount: money(60000),
      counterpartyId: 'cp_21',
      purpose: 'Оплата по счету № 21',
      category: 'goods',
      documentId: 'd_21',
    },
    31,
  );
  insertOperationRow(
    db,
    {
      id: 'op_32',
      date: '2026-11-23',
      direction: 'outgoing',
      amount: money(119000),
      counterpartyId: null,
      purpose: 'Налог при упрощенной системе за октябрь 2026',
      category: 'taxes',
      documentId: 'd_216',
    },
    32,
  );
  insertOperationRow(
    db,
    {
      id: 'op_33',
      date: '2026-11-23',
      direction: 'outgoing',
      amount: money(80000),
      counterpartyId: null,
      purpose: 'Налог на добавленную стоимость за октябрь 2026',
      category: 'taxes',
      documentId: 'd_217',
    },
    33,
  );
  insertOperationRow(
    db,
    {
      id: 'op_34',
      date: '2026-11-28',
      direction: 'incoming',
      amount: money(240000),
      counterpartyId: 'cp_41',
      purpose: 'Оплата по договору № 14',
      category: 'income',
      documentId: null,
    },
    34,
  );

  //остаток, 3 950,00 − 1 240,00 − 600,00 − 1 190,00 − 800,00 + 2 400,00 = 2 520,00 BYN
  setMeta(db, 'balance_kopecks', '252000');
  setMeta(db, 'today', '2026-11-28');
  setMeta(db, 'time', '11:05:00');
  setMeta(db, 'next_doc_number', '219');
  setMeta(db, 'next_operation', '35');
}

export function applyDemoState(db: SqliteDb, state: DemoStateName, bankDayEnd = '16:00'): void {
  const tx = db.transaction(() => {
    seedDatabase(db, bankDayEnd);
    if (state === 'batch_signed') applyBatchSigned(db);
    if (state === 'rejected') applyRejected(db);
  });
  tx();
}
