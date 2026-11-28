//npm run seed пересоздает базу данных имитации по contracts/bank-api.md, раздел 12
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_DB_PATH, readRuntimeConfig } from '../config.ts';
import { openDatabase, seedDatabase } from './schema.ts';

export function recreateSeedDatabase(dbPath = DEFAULT_DB_PATH, bankDayEnd = '16:00'): void {
  if (dbPath !== ':memory:') {
    for (const suffix of ['', '-wal', '-shm']) {
      rmSync(`${dbPath}${suffix}`, { force: true });
    }
  }
  const db = openDatabase(dbPath);
  try {
    seedDatabase(db, bankDayEnd);
  } finally {
    db.close();
  }
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];

if (isMain) {
  const cfg = readRuntimeConfig();
  recreateSeedDatabase(cfg.dbPath, cfg.bankDayEnd);
  process.stdout.write(`Сид банка создан: ${cfg.dbPath}\n`);
}
