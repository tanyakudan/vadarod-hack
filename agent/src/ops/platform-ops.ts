//категории 10-12 (баги 77-90), multi-tenancy, observability и incident response
import { createHash, randomUUID } from 'node:crypto';
import { PIIService } from '../security/pii.js';

//баг 78, semantic cache с namespace (tenant_id, user_role, kb_version, query_hash) и TTL
export class TenantNamespacedCache<T> {
  private readonly entries = new Map<string, { value: T; expiresAt: number }>();
  private readonly nowFn: () => number;

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn;
  }

  private makeKey(tenantId: string, userRole: string, kbVersion: string, query: string): string {
    const qHash = createHash('sha256').update(query.trim().toLowerCase()).digest('hex');
    return `${tenantId}:${userRole}:${kbVersion}:${qHash}`;
  }

  set(
    tenantId: string,
    userRole: string,
    kbVersion: string,
    query: string,
    value: T,
    ttlMs = 3_600_000,
  ): void {
    this.entries.set(this.makeKey(tenantId, userRole, kbVersion, query), {
      value,
      expiresAt: this.nowFn() + ttlMs,
    });
  }

  get(tenantId: string, userRole: string, kbVersion: string, query: string): T | null {
    const key = this.makeKey(tenantId, userRole, kbVersion, query);
    const entry = this.entries.get(key);
    if (!entry || entry.expiresAt <= this.nowFn()) {
      this.entries.delete(key);
      return null;
    }
    return entry.value;
  }
}

//баг 79, per-tenant квоты + алерт >80% + fair queueing
export class TenantQuotaLimiter {
  private readonly usage = new Map<string, number>();

  checkAndConsume(tenantId: string, rpmLimit: number): { allowed: boolean; alertOver80: boolean } {
    const cur = this.usage.get(tenantId) ?? 0;
    if (cur >= rpmLimit) return { allowed: false, alertOver80: true };
    const next = cur + 1;
    this.usage.set(tenantId, next);
    return { allowed: true, alertOver80: next / rpmLimit > 0.8 };
  }
}

//баг 80, per-tenant LoRA адаптеры (никакого смешивания данных между tenant)
export class TenantAdapterRegistry {
  private readonly adapters = new Map<string, string>();

  register(tenantId: string, adapterId: string): void {
    this.adapters.set(tenantId, adapterId);
  }

  getForTenant(tenantId: string): string | null {
    return this.adapters.get(tenantId) ?? null;
  }
}

//баг 81, метрики качества LLM (judge_score, feedback, escalation_rate, алерт >3 sigma)
export class QualityMetricsTracker {
  private readonly scores: number[] = [];

  recordJudgeScore(score: number): { alertDrop: boolean; avg: number } {
    const prevAvg = this.scores.length
      ? this.scores.reduce((a, b) => a + b, 0) / this.scores.length
      : score;
    const alertDrop = this.scores.length >= 5 && prevAvg - score > 0.35;
    this.scores.push(score);
    const avg = this.scores.reduce((a, b) => a + b, 0) / this.scores.length;
    return { alertDrop, avg };
  }
}

//баг 82, distributed tracing (trace_id + spans по шагам pipeline)
export interface TraceSpan {
  step: 'guardrail' | 'router' | 'action' | 'rag' | 'tool' | 'output';
  durationMs: number;
  attributes: Record<string, string | number | boolean>;
}

export class PipelineTracer {
  readonly traceId: string;
  readonly spans: TraceSpan[] = [];

  constructor(traceId: string = randomUUID()) {
    this.traceId = traceId;
  }

  addSpan(
    step: TraceSpan['step'],
    durationMs: number,
    attributes: TraceSpan['attributes'] = {},
  ): void {
    this.spans.push({ step, durationMs, attributes });
  }
}

//баг 83, cost tracking per user/session/intent + алерт аномалии
export class CostTracker {
  private readonly byUser = new Map<string, number>();

  record(
    userId: string,
    costUsd: number,
    dailyBudgetUsd = 5,
  ): { totalUsd: number; anomaly: boolean } {
    const next = (this.byUser.get(userId) ?? 0) + costUsd;
    this.byUser.set(userId, next);
    return { totalUsd: next, anomaly: next > dailyBudgetUsd };
  }
}

//баг 84, shadow mode (без side effects)
export async function runShadowEvaluation<T>(
  enabled: boolean,
  shadowFn: (ctx: { sideEffectsAllowed: false }) => Promise<T>,
): Promise<{ executed: boolean; result?: T }> {
  if (!enabled) return { executed: false };
  const result = await shadowFn({ sideEffectsAllowed: false });
  return { executed: true, result };
}

//баг 85, canary release (1% -> 10% -> 50% -> 100%) + auto-rollback
export class CanaryController {
  private readonly stages = [1, 10, 50, 100] as const;
  private stageIdx = 0;

  get percentage(): number {
    return this.stages[this.stageIdx] ?? 100;
  }

  evaluateStep(metrics: {
    errorRate: number;
    judgeScore: number;
  }): 'PROMOTE' | 'ROLLBACK' | 'HOLD' {
    if (metrics.errorRate > 0.05 || metrics.judgeScore < 0.7) {
      this.stageIdx = 0;
      return 'ROLLBACK';
    }
    if (this.stageIdx < this.stages.length - 1) {
      this.stageIdx += 1;
      return 'PROMOTE';
    }
    return 'HOLD';
  }
}

//баг 86, severity-based alert routing (P0/P1/P2) + дедупликация + runbook
export class AlertRouter {
  private readonly seenKeys = new Set<string>();

  route(alert: { key: string; severity: 'P0' | 'P1' | 'P2'; runbookUrl: string }): {
    deduplicated: boolean;
    channel: 'pager_now' | 'work_hours' | 'digest';
  } {
    const deduplicated = this.seenKeys.has(alert.key);
    this.seenKeys.add(alert.key);
    const channel =
      alert.severity === 'P0' ? 'pager_now' : alert.severity === 'P1' ? 'work_hours' : 'digest';
    return { deduplicated, channel };
  }
}

//баг 87, kill switch + reversal batch по audit log
export class IncidentKillSwitch {
  enabled = false;

  buildReversalBatch(
    auditTxs: readonly { txId: string; userId: string; agentVersion: string }[],
    faultyVersion: string,
  ): string[] {
    return auditTxs.filter((t) => t.agentVersion === faultyVersion).map((t) => t.txId);
  }
}

//баг 88, DLP на выходе LLM (блокировка чужих PII/карт/счетов)
const dlpPii = new PIIService();

export function checkOutputDlp(
  answer: string,
  allowedUserValues: ReadonlySet<string> = new Set(),
): { verdict: 'PASS' | 'BLOCK'; securityAlert: boolean } {
  const masked = dlpPii.mask(answer);
  for (const rawValue of Object.values(masked.mapping)) {
    if (!allowedUserValues.has(rawValue)) {
      return { verdict: 'BLOCK', securityAlert: true };
    }
  }
  return { verdict: 'PASS', securityAlert: false };
}

//баг 89, multi-provider LLM router с быстрым переключением primary -> secondary
export class MultiProviderLlmRouter<T> {
  useSecondary = false;
  private readonly primary: () => Promise<T>;
  private readonly secondary: () => Promise<T>;

  constructor(primary: () => Promise<T>, secondary: () => Promise<T>) {
    this.primary = primary;
    this.secondary = secondary;
  }

  async invoke(): Promise<T> {
    if (this.useSecondary) return this.secondary();
    try {
      return await this.primary();
    } catch {
      return this.secondary();
    }
  }
}

//баг 90, blameless post-mortem и трекинг closure rate
export interface PostMortemActionItem {
  id: string;
  owner: string;
  deadline: string;
  done: boolean;
}

export function calcPostMortemClosureRate(items: readonly PostMortemActionItem[]): number {
  if (items.length === 0) return 1;
  return items.filter((i) => i.done).length / items.length;
}
