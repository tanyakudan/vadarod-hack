//настройки имитации банка из .env. Переменные проходят схему, опечатка в порте должна ронять запуск,
//а не поднимать банк на случайном адресе
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ClockTimeSchema } from '@vera/domain';

const BANK_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(BANK_ROOT, '..');

export const DEFAULT_DATA_DIR = resolve(BANK_ROOT, 'data');
export const DEFAULT_DB_PATH = resolve(DEFAULT_DATA_DIR, 'bank.sqlite');
export const DEFAULT_REPO_LOG_DIR = resolve(REPO_ROOT, 'logs');

//адреса из contracts/README.md, «Где что работает». Банк смотрит только внутрь ноутбука
const schema = z.object({
  BANK_HOST: z.string().default('127.0.0.1'),
  BANK_PORT: z.coerce.number().int().positive().default(4010),
  SECOND_BANK_PORT: z.coerce.number().int().positive().default(4011),
});

const runtimeSchema = schema.extend({
  DEMO_MODE: z.enum(['0', '1']).default('0'),
  DEMO_MAX_SANDBOXES: z.coerce.number().int().positive().default(50),
  BANK_DAY_END: ClockTimeSchema.default('16:00'),
  BANK_ACCEPT_DELAY_MS: z.coerce.number().int().nonnegative().default(60000),
  BANK_EXECUTE_DELAY_MS: z.coerce.number().int().nonnegative().default(30000),
  BANK_DB_PATH: z.string().default(DEFAULT_DB_PATH),
  BANK_DATA_DIR: z.string().default(DEFAULT_DATA_DIR),
  BANK_LOG_DIR: z.string().default(DEFAULT_REPO_LOG_DIR),
});

export type BankConfig = { host: string; port: number; secondPort: number };

export type BankRuntimeConfig = BankConfig & {
  demoMode: boolean;
  maxSandboxes: number;
  bankDayEnd: string;
  acceptDelayMs: number;
  executeDelayMs: number;
  dbPath: string;
  dataDir: string;
  logDir: string;
};

export function readConfig(env: NodeJS.ProcessEnv = process.env): BankConfig {
  const result = schema.safeParse(env);
  //текст вместо трассы стека, человеку на защите нужно видеть, какая строка .env неверна
  if (!result.success)
    throw new Error(`Неверные настройки в .env:\n${z.prettifyError(result.error)}`);
  const parsed = result.data;
  return { host: parsed.BANK_HOST, port: parsed.BANK_PORT, secondPort: parsed.SECOND_BANK_PORT };
}

export function readRuntimeConfig(env: NodeJS.ProcessEnv = process.env): BankRuntimeConfig {
  const result = runtimeSchema.safeParse(env);
  if (!result.success)
    throw new Error(`Неверные настройки в .env:\n${z.prettifyError(result.error)}`);
  const p = result.data;
  return {
    host: p.BANK_HOST,
    port: p.BANK_PORT,
    secondPort: p.SECOND_BANK_PORT,
    demoMode: p.DEMO_MODE === '1',
    maxSandboxes: p.DEMO_MAX_SANDBOXES,
    bankDayEnd: p.BANK_DAY_END,
    acceptDelayMs: p.BANK_ACCEPT_DELAY_MS,
    executeDelayMs: p.BANK_EXECUTE_DELAY_MS,
    dbPath: p.BANK_DB_PATH,
    dataDir: p.BANK_DATA_DIR,
    logDir: p.BANK_LOG_DIR,
  };
}
