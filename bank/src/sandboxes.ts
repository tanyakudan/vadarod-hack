//песочницы устройств для демо-режима и общий журнал банка, contracts/bank-api.md, раздел 10.1,
//и contracts/log-format.md, раздел 4. Вне демо-режима база одна, в демо-режиме у каждого X-Sandbox-Id своя
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { SandboxRequiredError } from '@vera/domain';
import {
  DEFAULT_LOG_DIR,
  Journal,
  REQUEST_ID,
  SANDBOX_ID,
  newRequestId,
  type StepInput,
} from '@vera/log';
import { BankStore, type BankStoreOptions } from './store.ts';

//песочница живет 24 часа с последнего запроса, не больше DEMO_MAX_SANDBOXES (по умолчанию 50)
const SANDBOX_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_SANDBOXES = 50;

export type BankContextOptions = BankStoreOptions & {
  demoMode?: boolean;
  maxSandboxes?: number;
  dataDir?: string;
  logDir?: string;
};

type SandboxEntry = {
  store: BankStore;
  dbPath: string;
  lastUsedMs: number;
};

export class BankContext {
  readonly demoMode: boolean;
  readonly maxSandboxes: number;
  readonly dataDir: string | null;
  readonly journal: Journal;
  private readonly storeOptions: BankStoreOptions;
  private readonly defaultStore: BankStore;
  private readonly sandboxes = new Map<string, SandboxEntry>();
  private readonly requestSteps = new Map<string, number>();

  constructor(options: BankContextOptions = {}) {
    this.demoMode = options.demoMode ?? false;
    this.maxSandboxes = options.maxSandboxes ?? DEFAULT_MAX_SANDBOXES;
    this.dataDir = options.dataDir ?? null;
    this.journal = new Journal('bank', options.logDir ?? DEFAULT_LOG_DIR);
    this.storeOptions = options;
    const defaultDbPath =
      options.dbPath ?? (this.dataDir ? join(this.dataDir, 'bank.sqlite') : ':memory:');
    this.defaultStore = new BankStore({ ...options, dbPath: defaultDbPath });
  }

  //для тестов без демо-режима прямой доступ к основному хранилищу
  get store(): BankStore {
    return this.defaultStore;
  }

  resolveSandboxId(headerValue: string | string[] | undefined): string | undefined {
    const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
    if (!this.demoMode) {
      return raw && SANDBOX_ID.test(raw) ? raw : undefined;
    }
    if (!raw || !SANDBOX_ID.test(raw)) {
      throw new SandboxRequiredError();
    }
    return raw;
  }

  resolveRequestId(headerValue: string | string[] | undefined): string {
    const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
    return raw && REQUEST_ID.test(raw) ? raw : newRequestId();
  }

  getStore(sandboxId?: string): BankStore {
    if (!sandboxId) return this.defaultStore;
    this.evictExpired();
    const existing = this.sandboxes.get(sandboxId);
    if (existing) {
      existing.lastUsedMs = Date.now();
      return existing.store;
    }
    if (this.sandboxes.size >= this.maxSandboxes) {
      this.evictOldest();
    }
    const dbPath = this.dataDir
      ? join(this.dataDir, 'sandboxes', `${sandboxId}.sqlite`)
      : ':memory:';
    const store = new BankStore({ ...this.storeOptions, dbPath, seedOnOpen: true });
    this.sandboxes.set(sandboxId, { store, dbPath, lastUsedMs: Date.now() });
    return store;
  }

  logStep(requestId: string, sandboxId: string | undefined, step: StepInput): void {
    const key = `${sandboxId ?? 'default'}:${requestId}`;
    const nextStep = this.requestSteps.get(key) ?? 1;
    const reqLog = this.journal.request(requestId, { sandboxId, nextStep });
    reqLog.write(step);
    this.requestSteps.set(key, reqLog.nextStep);
  }

  private evictExpired(nowMs = Date.now()): void {
    for (const [id, entry] of this.sandboxes.entries()) {
      if (nowMs - entry.lastUsedMs > SANDBOX_TTL_MS) {
        this.removeSandbox(id, entry);
      }
    }
  }

  private evictOldest(): void {
    let oldestId: string | null = null;
    let oldestMs = Number.POSITIVE_INFINITY;
    for (const [id, entry] of this.sandboxes.entries()) {
      if (entry.lastUsedMs < oldestMs) {
        oldestMs = entry.lastUsedMs;
        oldestId = id;
      }
    }
    if (oldestId) {
      const entry = this.sandboxes.get(oldestId);
      if (entry) this.removeSandbox(oldestId, entry);
    }
  }

  private removeSandbox(id: string, entry: SandboxEntry): void {
    entry.store.close();
    this.sandboxes.delete(id);
    if (entry.dbPath !== ':memory:') {
      try {
        rmSync(entry.dbPath, { force: true });
      } catch {
        //игнорируем ошибку удаления временного файла песочницы
      }
    }
  }

  close(): void {
    this.defaultStore.close();
    for (const [id, entry] of this.sandboxes.entries()) {
      this.removeSandbox(id, entry);
    }
  }
}
