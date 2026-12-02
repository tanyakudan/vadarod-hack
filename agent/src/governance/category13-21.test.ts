//тесты для Категорий 13-21 (баги 91-127)
import { describe, expect, it } from 'vitest';
import {
  checkOverpromiseGuard,
  computeCohensKappa,
  computeLoadPercentiles,
  computePerClassMetrics,
  createEscalationTicket,
  dedupTestAgainstTrain,
  detectIntentDrift,
  enforceTokenBudget,
  EU_AI_ACT_MODEL_CARD,
  getUiProgressLabel,
  hasSecretInPrompt,
  hasUnpinnedDependency,
  ModelExtractionDetector,
  PriorityRequestQueue,
  sampleWeeklyMaskedLogs,
  scanEvalForPii,
  VersionedActionResponseSchema,
  withChaosGracefulDegradation,
} from './quality-perf-gov.js';
import {
  AgentPipeline,
  checkReadinessDependencies,
  cleanupExpiredDrafts,
  EndpointIdempotencyCache,
  executeGdprErasure,
  exportDisputeHistory,
  ImmutableAuditLog,
  RETENTION_DAYS,
  signSimpleJwt,
  SlidingWindowLimiter,
  verifySimpleJwt,
} from './audit-api-pipeline.js';

describe('Categories 13-16: Bugs 91-115 (Data Quality, Perf, Governance, Testing)', () => {
  it('Bugs 91-96: drift, kappa, per-class metrics, dedup split, eval PII scan, schema evolution', () => {
    expect(detectIntentDrift({ ACTION: 0.5 }, { ACTION: 0.8 }).drifted).toBe(true);
    expect(computeCohensKappa(['A', 'B', 'A'], ['A', 'B', 'A'])).toBe(1);
    const m = computePerClassMetrics([
      { expected: 'ACTION', predicted: 'ACTION' },
      { expected: 'CHITCHAT', predicted: 'CHITCHAT' },
    ]);
    expect(m.CHITCHAT?.recall).toBe(1);
    expect(dedupTestAgainstTrain(['Привет'], ['Привет', 'Новый кейс'])).toEqual(['Новый кейс']);
    expect(scanEvalForPii(['Переведи 500 на 4276 1234 5678 9010', 'Обычный тест'])).toBe(1);
    expect(
      VersionedActionResponseSchema.parse({ action_id: 'a1', summary: 'ok' }).schema_version,
    ).toBe('1.1');
  });

  it('Bugs 97-115: token budget, priority queue, overpromise, escalation, secrets, supply chain, chaos, load', async () => {
    expect(enforceTokenBudget(3000, 4000)).toBe(true);
    const q = new PriorityRequestQueue();
    q.enqueue('rag-1', 'rag');
    q.enqueue('fin-1', 'finance');
    expect(q.dequeue()).toBe('fin-1');
    expect(getUiProgressLabel('ACTION')).toContain('черновик');

    expect(checkOverpromiseGuard('Гарантирую 100% перевод').ok).toBe(false);
    expect(
      createEscalationTicket({
        userId: 'u1',
        isBusinessHours: false,
        reason: 'false_positive_appeal',
      }).mode,
    ).toBe('async_callback');
    expect(EU_AI_ACT_MODEL_CARD.riskTier).toBe('high-risk');
    expect(hasSecretInPrompt('Use key sk-1234567890abcdef1234')).toBe(true);
    expect(hasUnpinnedDependency({ zod: '3.23.8', bad: 'latest' })).toBe(true);

    const ext = new ModelExtractionDetector();
    expect(ext.recordProbe('u1', 1).blocked).toBe(false);
    expect(ext.recordProbe('u1', 1).blocked).toBe(true);

    const chaos = await withChaosGracefulDegradation(async () => {
      throw new Error('RAG down');
    }, 'fallback');
    expect(chaos.degraded).toBe(true);
    expect(computeLoadPercentiles([10, 20, 30, 40, 100]).p95).toBe(100);
    expect(sampleWeeklyMaskedLogs(['Карта 4276 1234 5678 9010'])[0]).toContain('<CARD_1>');
  });
});

describe('Categories 17-20: Bugs 116-126 (Audit, Dispute, GDPR, API, Cleanup, Ready, Pipeline)', () => {
  it('Bugs 116-120: immutable audit log, dispute export, retention, GDPR erasure', async () => {
    const audit = new ImmutableAuditLog();
    audit.append({
      timestamp: '2026-12-02T10:00:00Z',
      user_id: 'u1',
      session_id: 's1',
      action_id: 'a1',
      prompt_version: 'v1',
      model_version: 'qwen3',
      step: 'confirm',
      input_hash: 'h1',
      output_summary: 'done',
      tool_calls: ['transfer'],
      retrieval_chunk_ids: [],
      latency_ms: 12,
      cost_usd: 0,
      success: true,
      error_code: null,
    });
    expect(() => audit.update()).toThrow('AUDIT_IMMUTABLE');
    expect(() => audit.delete()).toThrow('AUDIT_IMMUTABLE');

    const exp = exportDisputeHistory('s1', audit);
    expect(exp.report).toContain('action=a1');
    expect(RETENTION_DAYS.audit_log).toBe(365 * 5);

    const erased = await executeGdprErasure('u1', [
      { name: 'db', eraseUser: async () => undefined },
      { name: 'rag', eraseUser: async () => undefined },
    ]);
    expect(erased.erasedStores).toEqual(['db', 'rag']);
  });

  it('Bugs 121-126: JWT auth, endpoint idempotency, rate limit, draft cleanup, /ready, AgentPipeline', async () => {
    const secret = 'test-secret';
    const token = signSimpleJwt({ user_id: 'u1', exp: Math.floor(Date.now() / 1000) + 60 }, secret);
    expect(verifySimpleJwt(`Bearer ${token}`, secret).ok).toBe(true);
    expect(verifySimpleJwt(undefined, secret).ok).toBe(false);

    const idem = new EndpointIdempotencyCache<string>();
    let calls = 0;
    expect(await idem.handle('k1', async () => `r-${++calls}`)).toBe('r-1');
    expect(await idem.handle('k1', async () => `r-${++calls}`)).toBe('r-1');

    const lim = new SlidingWindowLimiter();
    expect(lim.check('u1', 1)).toBe(true);
    expect(lim.check('u1', 1)).toBe(false);
    expect(lim.requiresCaptchaForNewRecipients(3)).toBe(true);

    const drafts = new Map([
      ['d1', { status: 'PENDING', expiresAtMs: 100 }],
      ['d2', { status: 'PENDING', expiresAtMs: 5000 }],
    ]);
    expect(cleanupExpiredDrafts(drafts, 1000).deletedCount).toBe(1);

    const ready = await checkReadinessDependencies({ db: async () => true, llm: async () => true });
    expect(ready.ready).toBe(true);

    const audit = new ImmutableAuditLog();
    const pipeline = new AgentPipeline({
      audit,
      routeFn: async () => 'RAG',
      answerFn: async () => 'Ответ',
      confirmFn: async () => ({ ok: true }),
    });
    await pipeline.handleMessage('u1', 's1', 'Тарифы');
    await pipeline.confirmAction('u1', 's1', 'a1');
    expect(audit.getBySession('s1')).toHaveLength(2);
  });
});
