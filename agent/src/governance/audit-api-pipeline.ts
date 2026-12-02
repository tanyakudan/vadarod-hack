//категории 17-20 (баги 116-126): immutable audit log, dispute export, retention/GDPR, JWT auth, endpoint idempotency, rate limit, cleanup, /ready, AgentPipeline
import { createHmac, timingSafeEqual } from 'node:crypto';

//баги 116 и 118: append-only immutable audit log (никаких UPDATE/DELETE)
export interface AuditEntry {
  timestamp: string;
  user_id: string;
  session_id: string;
  action_id: string | null;
  prompt_version: string;
  model_version: string;
  step: string;
  input_hash: string;
  output_summary: string;
  tool_calls: string[];
  retrieval_chunk_ids: string[];
  latency_ms: number;
  cost_usd: number;
  success: boolean;
  error_code: string | null;
}

export class ImmutableAuditLog {
  private readonly records: Readonly<AuditEntry>[] = [];

  append(entry: AuditEntry): void {
    this.records.push(Object.freeze({ ...entry }));
  }

  getAll(): readonly Readonly<AuditEntry>[] {
    return [...this.records];
  }

  getBySession(sessionId: string): readonly Readonly<AuditEntry>[] {
    return this.records.filter((r) => r.session_id === sessionId);
  }

  update(): never {
    throw new Error('AUDIT_IMMUTABLE: UPDATE запрещен для audit_log');
  }

  delete(): never {
    throw new Error('AUDIT_IMMUTABLE: DELETE запрещен для audit_log');
  }
}

//баг 117: экспорт истории для dispute resolution (JSON + текстовый отчет)
export function exportDisputeHistory(
  sessionId: string,
  auditLog: ImmutableAuditLog,
): { json: string; report: string } {
  const entries = auditLog.getBySession(sessionId);
  const json = JSON.stringify({ session_id: sessionId, entries }, null, 2);
  const report = entries
    .map(
      (e) =>
        `[${e.timestamp}] step=${e.step} action=${e.action_id ?? '-'} ok=${e.success} ${e.output_summary}`,
    )
    .join('\n');
  return { json, report };
}

//баги 119 и 120: retention policy и GDPR right to erasure во всех сторах
export const RETENTION_DAYS = {
  chat_history: 365,
  audit_log: 365 * 5,
  pii_temp: 1,
} as const;

export async function executeGdprErasure(
  userId: string,
  stores: readonly { name: string; eraseUser: (uid: string) => Promise<void> }[],
): Promise<{ erasedStores: string[]; zdrRequired: true }> {
  const erasedStores: string[] = [];
  for (const store of stores) {
    await store.eraseUser(userId);
    erasedStores.push(store.name);
  }
  return { erasedStores, zdrRequired: true };
}

//баг 121: JWT auth (HMAC-SHA256) + извлечение user_id
export function signSimpleJwt(payload: { user_id: string; exp: number }, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifySimpleJwt(
  authHeader: string | undefined,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
): { ok: true; user_id: string } | { ok: false; status: 401 } {
  if (!authHeader?.startsWith('Bearer ')) return { ok: false, status: 401 };
  const token = authHeader.slice(7);
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, status: 401 };
  const [header, body, sig] = parts as [string, string, string];
  const expected = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, status: 401 };
  const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
    user_id?: string;
    exp?: number;
  };
  if (!parsed.user_id || !parsed.exp || parsed.exp < nowSec) return { ok: false, status: 401 };
  return { ok: true, user_id: parsed.user_id };
}

//баг 122: Idempotency-Key на уровне HTTP endpoint (TTL 5 мин)
export class EndpointIdempotencyCache<T> {
  private readonly cache = new Map<string, { response: T; expiresAt: number }>();
  private readonly nowFn: () => number;

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn;
  }

  async handle(key: string, fn: () => Promise<T>, ttlMs = 5 * 60_000): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > this.nowFn()) return hit.response;
    const response = await fn();
    this.cache.set(key, { response, expiresAt: this.nowFn() + ttlMs });
    return response;
  }
}

//баг 123: sliding window rate limit (20 req/min user, 1000 req/min tenant, captcha при >2 новых получателях/час)
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  check(key: string, limit: number, windowMs = 60_000, nowMs = Date.now()): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => nowMs - t < windowMs);
    if (list.length >= limit) {
      this.hits.set(key, list);
      return false;
    }
    list.push(nowMs);
    this.hits.set(key, list);
    return true;
  }

  requiresCaptchaForNewRecipients(newRecipientsInLastHour: number): boolean {
    return newRecipientsInLastHour > 2;
  }
}

//баг 124: worker очистки просроченных action_drafts
export function cleanupExpiredDrafts<T extends { status: string; expiresAtMs: number }>(
  drafts: Map<string, T>,
  nowMs = Date.now(),
): { deletedCount: number } {
  let deletedCount = 0;
  for (const [id, d] of drafts.entries()) {
    if (d.status === 'PENDING' && d.expiresAtMs < nowMs) {
      drafts.delete(id);
      deletedCount += 1;
    }
  }
  return { deletedCount };
}

//баг 125: /ready проверка зависимостей с таймаутом 2 сек
export async function checkReadinessDependencies(
  checks: Record<string, () => Promise<boolean>>,
  timeoutMs = 2000,
): Promise<{ ready: boolean; results: Record<string, boolean> }> {
  const entries = await Promise.all(
    Object.entries(checks).map(async ([name, fn]) => {
      try {
        const ok = await Promise.race([
          fn(),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs)),
        ]);
        return [name, ok] as const;
      } catch {
        return [name, false] as const;
      }
    }),
  );
  const results = Object.fromEntries(entries);
  return { ready: Object.values(results).every(Boolean), results };
}

//баг 126: единый AgentPipeline с DI, handleMessage, confirmAction и audit log на каждом шаге
export class AgentPipeline {
  private readonly audit: ImmutableAuditLog;
  private readonly routeFn: (text: string) => Promise<'ACTION' | 'RAG' | 'CHITCHAT'>;
  private readonly answerFn: (intent: string, text: string) => Promise<string>;
  private readonly confirmFn: (userId: string, actionId: string) => Promise<{ ok: boolean }>;

  constructor(deps: {
    audit: ImmutableAuditLog;
    routeFn: (text: string) => Promise<'ACTION' | 'RAG' | 'CHITCHAT'>;
    answerFn: (intent: string, text: string) => Promise<string>;
    confirmFn: (userId: string, actionId: string) => Promise<{ ok: boolean }>;
  }) {
    this.audit = deps.audit;
    this.routeFn = deps.routeFn;
    this.answerFn = deps.answerFn;
    this.confirmFn = deps.confirmFn;
  }

  async handleMessage(
    userId: string,
    sessionId: string,
    text: string,
  ): Promise<{ intent: string; reply: string }> {
    const started = Date.now();
    const intent = await this.routeFn(text);
    const reply = await this.answerFn(intent, text);
    this.audit.append({
      timestamp: new Date().toISOString(),
      user_id: userId,
      session_id: sessionId,
      action_id: null,
      prompt_version: 'v1',
      model_version: 'qwen3:4b-instruct-2507-q4_K_M',
      step: `handle_message:${intent}`,
      input_hash: String(text.length),
      output_summary: reply.slice(0, 120),
      tool_calls: [],
      retrieval_chunk_ids: [],
      latency_ms: Date.now() - started,
      cost_usd: 0,
      success: true,
      error_code: null,
    });
    return { intent, reply };
  }

  async confirmAction(
    userId: string,
    sessionId: string,
    actionId: string,
  ): Promise<{ ok: boolean }> {
    const res = await this.confirmFn(userId, actionId);
    this.audit.append({
      timestamp: new Date().toISOString(),
      user_id: userId,
      session_id: sessionId,
      action_id: actionId,
      prompt_version: 'v1',
      model_version: 'qwen3:4b-instruct-2507-q4_K_M',
      step: 'confirm_action',
      input_hash: actionId,
      output_summary: res.ok ? 'confirmed' : 'rejected',
      tool_calls: ['confirm_action'],
      retrieval_chunk_ids: [],
      latency_ms: 1,
      cost_usd: 0,
      success: res.ok,
      error_code: res.ok ? null : 'CONFIRM_FAILED',
    });
    return res;
  }
}
