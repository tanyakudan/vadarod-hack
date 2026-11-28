//схема SQLite и заполнение базы данными сида, contracts/bank-api.md, раздел 12.
//Контрагенты хранятся без paymentCount и lastPayment: они вычисляются из исполненных документов
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  DEMO_SIGN_CODE,
  INITIAL_NEXT_DOC_NUMBER,
  SEED_ACCOUNT_BASE,
  SEED_BALANCE_KOPECKS,
  SEED_COUNTERPARTIES,
  SEED_DATE,
  SEED_DOCUMENTS,
  SEED_INVOICES,
  SEED_OPERATIONS,
  SEED_TAXES,
  SEED_TIME,
} from './data.ts';
import type { DocumentWithHistory } from '../documents/status.ts';
import type { Invoice, Operation, TaxItem } from '@vera/domain';

export type SqliteDb = Database.Database;

const DDL = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  iban TEXT NOT NULL UNIQUE,
  currency TEXT NOT NULL,
  owner_status TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  owner_full_name TEXT,
  owner_unp TEXT NOT NULL,
  bank_bic TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  bank_demo INTEGER NOT NULL,
  history_start TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS counterparties (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  name TEXT NOT NULL,
  full_name TEXT,
  unp TEXT NOT NULL,
  iban TEXT NOT NULL,
  bank_bic TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  bank_demo INTEGER NOT NULL,
  default_purpose_code TEXT
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL,
  number TEXT,
  direction TEXT NOT NULL,
  counterparty_id TEXT NOT NULL,
  amount_kopecks INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL,
  purpose TEXT,
  purpose_code TEXT,
  document_ids TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS taxes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  amount_kopecks INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL,
  paid_date TEXT,
  document_id TEXT,
  budget_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  doc_order INTEGER NOT NULL,
  number TEXT NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL,
  counterparty_iban TEXT NOT NULL,
  batch_id TEXT,
  schedule_id TEXT,
  auto_paused INTEGER NOT NULL DEFAULT 0,
  sent_real_ms INTEGER,
  accepted_real_ms INTEGER,
  doc_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS operations (
  id TEXT PRIMARY KEY,
  op_order INTEGER NOT NULL,
  date TEXT NOT NULL,
  direction TEXT NOT NULL,
  amount_kopecks INTEGER NOT NULL,
  counterparty_id TEXT,
  purpose TEXT NOT NULL,
  category TEXT NOT NULL,
  document_id TEXT
);

CREATE TABLE IF NOT EXISTS sign_requests (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  attempts_left INTEGER NOT NULL,
  hashes_json TEXT NOT NULL,
  request_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  sch_order INTEGER NOT NULL,
  account_id TEXT NOT NULL,
  status TEXT NOT NULL,
  schedule_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS idempotency (
  scope_key TEXT PRIMARY KEY,
  body_hash TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
);
`;

export function openDatabase(dbPath: string): SqliteDb {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.exec(DDL);
  return db;
}

export function insertDocumentRow(
  db: SqliteDb,
  doc: DocumentWithHistory,
  order: number,
  autoPaused = false,
  sentRealMs: number | null = null,
  acceptedRealMs: number | null = null,
): void {
  db.prepare(
    `INSERT OR REPLACE INTO documents
      (id, doc_order, number, date, status, counterparty_iban, batch_id, schedule_id, auto_paused, sent_real_ms, accepted_real_ms, doc_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    doc.id,
    order,
    doc.number,
    doc.date,
    doc.status,
    doc.beneficiary.iban,
    doc.batchId,
    doc.scheduleId,
    autoPaused ? 1 : 0,
    sentRealMs,
    acceptedRealMs,
    JSON.stringify(doc),
  );
}

export function insertOperationRow(db: SqliteDb, op: Operation, order: number): void {
  db.prepare(
    `INSERT OR REPLACE INTO operations
      (id, op_order, date, direction, amount_kopecks, counterparty_id, purpose, category, document_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    op.id,
    order,
    op.date,
    op.direction,
    op.amount.kopecks,
    op.counterpartyId,
    op.purpose,
    op.category,
    op.documentId,
  );
}

export function upsertInvoiceRow(db: SqliteDb, inv: Invoice, order: number): void {
  db.prepare(
    `INSERT OR REPLACE INTO invoices
      (id, sort_order, number, direction, counterparty_id, amount_kopecks, due_date, status, purpose, purpose_code, document_ids)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    inv.id,
    order,
    inv.number,
    inv.direction,
    inv.counterpartyId,
    inv.amount.kopecks,
    inv.dueDate,
    inv.status,
    inv.purpose,
    inv.purposeCode ? JSON.stringify(inv.purposeCode) : null,
    JSON.stringify(inv.documentIds),
  );
}

export function upsertTaxRow(db: SqliteDb, tax: TaxItem): void {
  db.prepare(
    `INSERT OR REPLACE INTO taxes
      (id, name, amount_kopecks, due_date, status, paid_date, document_id, budget_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    tax.id,
    tax.name,
    tax.amount.kopecks,
    tax.dueDate,
    tax.status,
    tax.paidDate,
    tax.documentId,
    JSON.stringify(tax.budget),
  );
}

export function setMeta(db: SqliteDb, key: string, value: string): void {
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, value);
}

export function getMeta(db: SqliteDb, key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
    { value: string } | undefined;
  return row ? row.value : fallback;
}

//полный сброс и заполнение базы начальным сидом (состояние seed на 23.11.2026, 14:05:03)
export function seedDatabase(db: SqliteDb, bankDayEnd = '16:00'): void {
  const tx = db.transaction(() => {
    db.exec(`
      DELETE FROM meta;
      DELETE FROM accounts;
      DELETE FROM counterparties;
      DELETE FROM invoices;
      DELETE FROM taxes;
      DELETE FROM documents;
      DELETE FROM operations;
      DELETE FROM sign_requests;
      DELETE FROM schedules;
      DELETE FROM idempotency;
    `);

    const metaEntries: [string, string][] = [
      ['today', SEED_DATE],
      ['time', SEED_TIME],
      ['bank_day_end', bankDayEnd],
      ['balance_kopecks', String(SEED_BALANCE_KOPECKS)],
      ['next_doc_number', String(INITIAL_NEXT_DOC_NUMBER)],
      ['next_sign_request', '1'],
      ['next_schedule', '3'],
      ['next_operation', String(SEED_OPERATIONS.length + 1)],
      ['reject_next', ''],
      ['unavailable', '0'],
      ['last_sign_request_id', 'sr_1'],
      ['last_sign_code', DEMO_SIGN_CODE],
    ];
    for (const [k, v] of metaEntries) setMeta(db, k, v);

    db.prepare(
      `INSERT INTO accounts
        (id, iban, currency, owner_status, owner_name, owner_full_name, owner_unp, bank_bic, bank_name, bank_demo, history_start)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      SEED_ACCOUNT_BASE.id,
      SEED_ACCOUNT_BASE.iban,
      SEED_ACCOUNT_BASE.currency,
      SEED_ACCOUNT_BASE.owner.status,
      SEED_ACCOUNT_BASE.owner.name,
      SEED_ACCOUNT_BASE.owner.fullName,
      SEED_ACCOUNT_BASE.owner.unp,
      SEED_ACCOUNT_BASE.bank.bic,
      SEED_ACCOUNT_BASE.bank.name,
      SEED_ACCOUNT_BASE.bank.demo ? 1 : 0,
      SEED_ACCOUNT_BASE.historyStart,
    );

    const insertCp = db.prepare(
      `INSERT INTO counterparties
        (id, status, name, full_name, unp, iban, bank_bic, bank_name, bank_demo, default_purpose_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const cp of SEED_COUNTERPARTIES) {
      insertCp.run(
        cp.id,
        cp.status,
        cp.name,
        cp.fullName,
        cp.unp,
        cp.iban,
        cp.bank.bic,
        cp.bank.name,
        cp.bank.demo ? 1 : 0,
        cp.defaultPurposeCode ? JSON.stringify(cp.defaultPurposeCode) : null,
      );
    }

    SEED_INVOICES.forEach((inv, idx) => upsertInvoiceRow(db, inv, idx + 1));
    SEED_TAXES.forEach((tax) => upsertTaxRow(db, tax));
    SEED_DOCUMENTS.forEach((doc, idx) => insertDocumentRow(db, doc, idx + 1, false));
    SEED_OPERATIONS.forEach((op, idx) => insertOperationRow(db, op, idx + 1));
  });
  tx();
}
