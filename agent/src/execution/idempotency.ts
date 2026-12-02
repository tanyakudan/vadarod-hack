//баг 8: слой идемпотентности с атомарной блокировкой и TTL 24 часа
import { createHash } from 'node:crypto';

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

interface StoredEntry<T> {
  result: T;
  timestamp: number;
  expiresAt: number;
}

export function makeIdempotencyKey(actionId: string, toolName: string, step: string): string {
  return createHash('sha256').update(`${actionId}:${toolName}:${step}`).digest('hex');
}

export class IdempotencyLayer {
  private readonly completed = new Map<string, StoredEntry<unknown>>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly ttlMs: number;
  private readonly nowFn: () => number;

  constructor(ttlMs: number = IDEMPOTENCY_TTL_MS, nowFn: () => number = () => Date.now()) {
    this.ttlMs = ttlMs;
    this.nowFn = nowFn;
  }

  async executeWithIdempotency<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const now = this.nowFn();
    const cached = this.completed.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.result as T;
    }

    const running = this.inflight.get(key);
    if (running) {
      return running as Promise<T>;
    }

    //регистрируем promise синхронно до первого await, чтобы параллельные вызовы не запустили fn дважды
    const promise = (async () => {
      try {
        const result = await fn();
        const ts = this.nowFn();
        this.completed.set(key, {
          result,
          timestamp: ts,
          expiresAt: ts + this.ttlMs,
        });
        return result;
      } finally {
        this.inflight.delete(key);
      }
    })();

    this.inflight.set(key, promise);
    return promise;
  }
}
