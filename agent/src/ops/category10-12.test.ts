//тесты для Категорий 10-12 (баги 77-90)
import { describe, expect, it } from 'vitest';
import {
  AlertRouter,
  calcPostMortemClosureRate,
  CanaryController,
  checkOutputDlp,
  CostTracker,
  IncidentKillSwitch,
  MultiProviderLlmRouter,
  PipelineTracer,
  QualityMetricsTracker,
  runShadowEvaluation,
  TenantAdapterRegistry,
  TenantNamespacedCache,
  TenantQuotaLimiter,
} from './platform-ops.js';

describe('Categories 10-12: Bugs 77-90 (Multi-tenancy, Observability, Incident Response)', () => {
  it('Bugs 78, 79, 80: tenant cache isolation, quotas, and per-tenant LoRA adapters', () => {
    let now = 1000;
    const cache = new TenantNamespacedCache<string>(() => now);
    cache.set('tenant-A', 'user', 'v1', 'тарифы', 'ответ A', 5000);
    expect(cache.get('tenant-A', 'user', 'v1', 'тарифы')).toBe('ответ A');
    expect(cache.get('tenant-B', 'user', 'v1', 'тарифы')).toBeNull();
    now += 6000;
    expect(cache.get('tenant-A', 'user', 'v1', 'тарифы')).toBeNull();

    const limiter = new TenantQuotaLimiter();
    expect(limiter.checkAndConsume('tenant-A', 1).allowed).toBe(true);
    expect(limiter.checkAndConsume('tenant-A', 1).allowed).toBe(false);
    expect(limiter.checkAndConsume('tenant-B', 1).allowed).toBe(true);

    const adapters = new TenantAdapterRegistry();
    adapters.register('tenant-A', 'lora-A');
    expect(adapters.getForTenant('tenant-A')).toBe('lora-A');
    expect(adapters.getForTenant('tenant-B')).toBeNull();
  });

  it('Bugs 81-86: quality alerts, tracing spans, cost anomaly, shadow mode, canary rollback, alert routing', async () => {
    const quality = new QualityMetricsTracker();
    for (let i = 0; i < 5; i += 1) quality.recordJudgeScore(0.95);
    expect(quality.recordJudgeScore(0.4).alertDrop).toBe(true);

    const tracer = new PipelineTracer();
    tracer.addSpan('guardrail', 2, { ok: true });
    tracer.addSpan('router', 5, { intent: 'RAG' });
    expect(tracer.spans).toHaveLength(2);

    const cost = new CostTracker();
    expect(cost.record('u1', 6, 5).anomaly).toBe(true);

    const shadow = await runShadowEvaluation(true, async (ctx) => ctx.sideEffectsAllowed);
    expect(shadow.executed).toBe(true);
    expect(shadow.result).toBe(false);

    const canary = new CanaryController();
    expect(canary.percentage).toBe(1);
    expect(canary.evaluateStep({ errorRate: 0.01, judgeScore: 0.9 })).toBe('PROMOTE');
    expect(canary.percentage).toBe(10);
    expect(canary.evaluateStep({ errorRate: 0.2, judgeScore: 0.5 })).toBe('ROLLBACK');
    expect(canary.percentage).toBe(1);

    const router = new AlertRouter();
    const a1 = router.route({ key: 'k1', severity: 'P0', runbookUrl: 'https://rb' });
    const a2 = router.route({ key: 'k1', severity: 'P0', runbookUrl: 'https://rb' });
    expect(a1.channel).toBe('pager_now');
    expect(a1.deduplicated).toBe(false);
    expect(a2.deduplicated).toBe(true);
  });

  it('Bugs 87-90: kill switch reversal batch, output DLP, multi-provider failover, post-mortem closure rate', async () => {
    const ks = new IncidentKillSwitch();
    ks.enabled = true;
    const rev = ks.buildReversalBatch(
      [
        { txId: 't1', userId: 'u1', agentVersion: 'v2-bad' },
        { txId: 't2', userId: 'u2', agentVersion: 'v1-good' },
      ],
      'v2-bad',
    );
    expect(rev).toEqual(['t1']);

    expect(checkOutputDlp('Чужая карта 4276 1234 5678 9010').verdict).toBe('BLOCK');
    expect(
      checkOutputDlp('Ваша карта 4276 1234 5678 9010', new Set(['4276 1234 5678 9010'])).verdict,
    ).toBe('PASS');

    const mp = new MultiProviderLlmRouter(
      async () => {
        throw new Error('primary compromised');
      },
      async () => 'secondary-ok',
    );
    expect(await mp.invoke()).toBe('secondary-ok');

    expect(
      calcPostMortemClosureRate([
        { id: '1', owner: 'dev', deadline: '2026-12-10', done: true },
        { id: '2', owner: 'ops', deadline: '2026-12-12', done: false },
      ]),
    ).toBe(0.5);
  });
});
