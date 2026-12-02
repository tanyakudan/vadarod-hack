//категории 13-16 (баги 91-115): data quality, performance/cost, product/governance, testing
import { z } from 'zod';
import { PIIService } from '../security/pii.js';

//баг 91: детектор data drift распределения интентов
export function detectIntentDrift(
  baseline: Record<string, number>,
  current: Record<string, number>,
  maxDelta = 0.15,
): { drifted: boolean; maxDiff: number } {
  const keys = new Set([...Object.keys(baseline), ...Object.keys(current)]);
  let maxDiff = 0;
  for (const k of keys) {
    const diff = Math.abs((baseline[k] ?? 0) - (current[k] ?? 0));
    if (diff > maxDiff) maxDiff = diff;
  }
  return { drifted: maxDiff > maxDelta, maxDiff };
}

//баг 92: Cohen's kappa для двойной разметки
export function computeCohensKappa(a: readonly string[], b: readonly string[]): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let agree = 0;
  const countA = new Map<string, number>();
  const countB = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    const va = a[i] ?? '';
    const vb = b[i] ?? '';
    if (va === vb) agree += 1;
    countA.set(va, (countA.get(va) ?? 0) + 1);
    countB.set(vb, (countB.get(vb) ?? 0) + 1);
  }
  const po = agree / n;
  let pe = 0;
  for (const label of new Set([...countA.keys(), ...countB.keys()])) {
    pe += ((countA.get(label) ?? 0) / n) * ((countB.get(label) ?? 0) / n);
  }
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}

//баг 93: per-class precision и recall
export function computePerClassMetrics(
  pairs: readonly { expected: string; predicted: string }[],
): Record<string, { precision: number; recall: number }> {
  const labels = new Set(pairs.flatMap((p) => [p.expected, p.predicted]));
  const out: Record<string, { precision: number; recall: number }> = {};
  for (const label of labels) {
    const tp = pairs.filter((p) => p.expected === label && p.predicted === label).length;
    const fp = pairs.filter((p) => p.expected !== label && p.predicted === label).length;
    const fn = pairs.filter((p) => p.expected === label && p.predicted !== label).length;
    out[label] = {
      precision: tp + fp === 0 ? 1 : tp / (tp + fp),
      recall: tp + fn === 0 ? 1 : tp / (tp + fn),
    };
  }
  return out;
}

//баг 94: дедупликация train/test split против data leakage
export function dedupTestAgainstTrain(train: readonly string[], test: readonly string[]): string[] {
  const trainSet = new Set(train.map((s) => s.trim().toLowerCase()));
  return test.filter((s) => !trainSet.has(s.trim().toLowerCase()));
}

//баг 95: проверка eval-датасета на наличие реальных PII
const evalPii = new PIIService();
export function scanEvalForPii(samples: readonly string[]): number {
  return samples.filter((s) => evalPii.mask(s).entities.length > 0).length;
}

//баг 96: backward-compatible schema evolution (schema_version + только optional новые поля)
export const VersionedActionResponseSchema = z.object({
  schema_version: z.literal('1.1').default('1.1'),
  action_id: z.string(),
  summary: z.string(),
  optional_hint: z.string().optional(),
});

//баги 97-102: performance & cost
export function enforceTokenBudget(inputTokens: number, maxInputTokens = 4000): boolean {
  return inputTokens <= maxInputTokens;
}

export class PriorityRequestQueue {
  private readonly items: Array<{ priority: 'finance' | 'rag'; id: string }> = [];

  enqueue(id: string, priority: 'finance' | 'rag'): void {
    this.items.push({ id, priority });
    this.items.sort((a, b) => (a.priority === b.priority ? 0 : a.priority === 'finance' ? -1 : 1));
  }

  dequeue(): string | null {
    return this.items.shift()?.id ?? null;
  }
}

export function getUiProgressLabel(branch: 'ACTION' | 'RAG' | 'CHITCHAT'): string {
  return branch === 'ACTION' ? 'Формирую черновик...' : 'Думаю...';
}

//баг 103: запрет overpromise-формулировок
const OVERPROMISE_RE =
  /(?:^|[^а-яa-z0-9])(?:гарантирую|100%|всегда\s+бесплатно|мгновенно\s+без\s+задержек)(?=$|[^а-яa-z0-9])/i;

export function checkOverpromiseGuard(answer: string): { ok: boolean; reason?: string } {
  if (OVERPROMISE_RE.test(answer)) {
    return { ok: false, reason: 'overpromise_phrase' };
  }
  return { ok: true };
}

//баги 104-105: false positive appeal + 24/7 асинхронная эскалация
export function createEscalationTicket(input: {
  userId: string;
  isBusinessHours: boolean;
  reason: 'false_positive_appeal' | 'complex_query';
}): { ticketId: string; mode: 'live_operator' | 'async_callback'; message: string } {
  const ticketId = `TKT-${input.userId}-${Date.now()}`;
  if (input.isBusinessHours) {
    return {
      ticketId,
      mode: 'live_operator',
      message: 'Не могу провести автоматически, перевожу на оператора.',
    };
  }
  return {
    ticketId,
    mode: 'async_callback',
    message: 'Операторы работают с 9:00 до 18:00. Создала заявку на обратный звонок.',
  };
}

//баг 106 & 110: EU AI Act model card & RACI
export const EU_AI_ACT_MODEL_CARD = {
  systemName: 'Vera Banking AI Assistant',
  riskTier: 'high-risk',
  humanOversight: 'mandatory_confirm_for_mutating_actions',
  disclosureEnabled: true,
  owner: 'ai-banking-platform',
  onCall: 'sre-banking-ai',
} as const;

//баг 107: сканер секретов в промптах
const SECRET_IN_PROMPT_RE =
  /(?:sk-[A-Za-z0-9]{16,}|https?:\/\/internal\.|api_key\s*=\s*['"][^'"]+['"])/i;
export function hasSecretInPrompt(promptText: string): boolean {
  return SECRET_IN_PROMPT_RE.test(promptText);
}

//баг 108: проверка pinned зависимостей (никаких latest/*)
export function hasUnpinnedDependency(deps: Record<string, string>): boolean {
  return Object.values(deps).some((v) => v === 'latest' || v === '*');
}

//баг 109: детектор model extraction (повторяющиеся однотипные пробы)
export class ModelExtractionDetector {
  private readonly counts = new Map<string, number>();

  recordProbe(userId: string, maxProbes = 50): { blocked: boolean } {
    const next = (this.counts.get(userId) ?? 0) + 1;
    this.counts.set(userId, next);
    return { blocked: next > maxProbes };
  }
}

//баги 113-115: chaos fault injection + load percentiles (p95/p99) + weekly masked log sampling
export async function withChaosGracefulDegradation<T>(
  primaryFn: () => Promise<T>,
  fallbackValue: T,
): Promise<{ degraded: boolean; value: T }> {
  try {
    return { degraded: false, value: await primaryFn() };
  } catch {
    return { degraded: true, value: fallbackValue };
  }
}

export function computeLoadPercentiles(latenciesMs: readonly number[]): {
  p95: number;
  p99: number;
} {
  if (latenciesMs.length === 0) return { p95: 0, p99: 0 };
  const sorted = [...latenciesMs].sort((a, b) => a - b);
  const pick = (p: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
  return { p95: pick(0.95), p99: pick(0.99) };
}

export function sampleWeeklyMaskedLogs(rawLogs: readonly string[], limit = 50): string[] {
  return rawLogs.slice(0, limit).map((l) => evalPii.mask(l).masked_text);
}
