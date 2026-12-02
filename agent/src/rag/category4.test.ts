//тесты для Категории 4 (баги 21-30): coreference rewrite, stale versions, ACL, aggregates, parent-child, RRF, reranker, multi-hop, full reindex, blue-green
import { describe, expect, it } from 'vitest';
import { QueryRewriterService } from './query-rewriter.js';
import { BlueGreenRagIndex, type IndexedChunk } from './versioned-store.js';
import { compareTariffs, countTariffs, isAggregateQuery, minPriceTariff } from './aggregate.js';
import {
  chunkParentChild,
  fuseRrf,
  rerankTopK,
  runMultiHopRetrieval,
  type RankedDoc,
} from './retrieval-pipeline.js';

describe('Category 4: Bug 21 (QueryRewriterService)', () => {
  const rewriter = new QueryRewriterService();

  it('resolves coreference follow-ups and keeps self-contained queries unchanged', () => {
    const r1 = rewriter.rewrite(
      [{ role: 'user', content: 'Какие лимиты на переводы?' }],
      'А за границу?',
    );
    expect(r1.rewritten_query).toContain('лимиты на переводы');
    expect(r1.rewritten_query).toContain('за границу');

    const r2 = rewriter.rewrite(
      [{ role: 'user', content: 'Сколько стоит обслуживание карты?' }],
      'А кредитной?',
    );
    expect(r2.rewritten_query).toContain('обслуживание карты');
    expect(r2.rewritten_query).toContain('кредитной');

    const r3 = rewriter.rewrite([], 'Какая комиссия за SWIFT перевод?');
    expect(r3.rewritten_query).toBe('Какая комиссия за SWIFT перевод?');
  });
});

describe('Category 4: Bugs 22, 23, 29, 30 (BlueGreenRagIndex)', () => {
  const makeChunk = (overrides: Partial<IndexedChunk>): IndexedChunk => ({
    chunk_id: 'c1',
    doc_id: 'doc-tariffs',
    text: 'Комиссия за перевод 0.5%',
    version: 1,
    updated_at: '2026-01-01T00:00:00Z',
    is_active: true,
    access_level: 'public',
    tenant_id: 'sber-by',
    ...overrides,
  });

  it('Bug 22 & 29: filters inactive versions, resolves conflicting versions to newest, and fully reindexes doc', () => {
    const idx = new BlueGreenRagIndex();
    idx.upsertDocumentFull('doc-tariffs', [
      makeChunk({
        chunk_id: 'c-2024',
        text: 'Комиссия 2% (2024)',
        version: 1,
        updated_at: '2024-01-01T00:00:00Z',
        is_active: true,
      }),
      makeChunk({
        chunk_id: 'c-2026',
        text: 'Комиссия 0.5% (2026)',
        version: 2,
        updated_at: '2026-06-01T00:00:00Z',
        is_active: true,
      }),
    ]);

    const res = idx.search('Комиссия', { allowedLevels: ['public'], tenantId: 'sber-by' });
    expect(res.conflicting_versions).toBe(true);
    expect(res.chunks[0]?.chunk_id).toBe('c-2026');

    //полная переиндексация удаляет все старые чанки doc-tariffs
    idx.upsertDocumentFull('doc-tariffs', [
      makeChunk({
        chunk_id: 'c-2026-only',
        text: 'Комиссия 0.4% новая',
        version: 3,
        updated_at: '2026-10-01T00:00:00Z',
      }),
    ]);
    const afterReindex = idx.search('Комиссия', { allowedLevels: ['public'], tenantId: 'sber-by' });
    expect(afterReindex.chunks).toHaveLength(1);
    expect(afterReindex.chunks[0]?.chunk_id).toBe('c-2026-only');
  });

  it('Bug 23: enforces ACL (public / vip / employee) and tenant isolation', () => {
    const idx = new BlueGreenRagIndex();
    idx.upsertDocumentFull('doc-1', [
      makeChunk({ chunk_id: 'pub', text: 'Тариф базовый для всех', access_level: 'public' }),
      makeChunk({ chunk_id: 'vip', text: 'Тариф VIP премиум условия', access_level: 'vip' }),
      makeChunk({
        chunk_id: 'emp',
        text: 'Тариф внутренний регламент сотрудника',
        access_level: 'employee',
      }),
      makeChunk({
        chunk_id: 'other-t',
        text: 'Тариф чужого тенанта',
        access_level: 'public',
        tenant_id: 'other-bank',
      }),
    ]);

    const userRes = idx.search('Тариф', {
      allowedLevels: ['public'],
      tenantId: 'sber-by',
      topK: 100,
    });
    expect(userRes.chunks.map((c) => c.chunk_id)).toEqual(['pub']);

    const vipRes = idx.search('Тариф', {
      allowedLevels: ['public', 'vip'],
      tenantId: 'sber-by',
      topK: 100,
    });
    expect(vipRes.chunks.map((c) => c.chunk_id).sort()).toEqual(['pub', 'vip']);

    const empRes = idx.search('Тариф', {
      allowedLevels: ['public', 'vip', 'employee'],
      tenantId: 'sber-by',
      topK: 100,
    });
    expect(empRes.chunks).toHaveLength(3);

    const crossTenant = idx.search('Тариф', {
      allowedLevels: ['public'],
      tenantId: 'unknown-tenant',
    });
    expect(crossTenant.chunks).toHaveLength(0);
  });

  it('Bug 30: blue-green reindex swaps alias with zero downtime and supports rollback', () => {
    const idx = new BlueGreenRagIndex();
    idx.upsertDocumentFull('doc-1', [makeChunk({ chunk_id: 'v1', text: 'Версия 1 тарифов' })]);
    expect(idx.activeCollectionName).toBe('blue');

    const swap = idx.reindexBlueGreen([makeChunk({ chunk_id: 'v2', text: 'Версия 2 тарифов' })]);
    expect(swap.active).toBe('green');
    expect(
      idx.search('Версия', { allowedLevels: ['public'], tenantId: 'sber-by' }).chunks[0]?.chunk_id,
    ).toBe('v2');

    expect(idx.rollbackAlias()).toBe(true);
    expect(idx.activeCollectionName).toBe('blue');
    expect(
      idx.search('Версия', { allowedLevels: ['public'], tenantId: 'sber-by' }).chunks[0]?.chunk_id,
    ).toBe('v1');
  });
});

describe('Category 4: Bug 24 (Aggregate queries)', () => {
  const catalog = [
    { id: 't1', name: 'Старт ИП', segment: 'ip' as const, monthlyFeeByn: 0, freeTransfersCount: 3 },
    {
      id: 't2',
      name: 'Бизнес Плюс',
      segment: 'ip' as const,
      monthlyFeeByn: 29,
      freeTransfersCount: 20,
    },
    {
      id: 't3',
      name: 'Корп',
      segment: 'corp' as const,
      monthlyFeeByn: 99,
      freeTransfersCount: 100,
    },
  ];

  it('detects aggregate queries and computes exact counts/min/compare', () => {
    expect(isAggregateQuery('Сколько всего тарифов для ИП?')).toBe(true);
    expect(isAggregateQuery('Какой самый дешевый тариф?')).toBe(true);
    expect(countTariffs(catalog, { segment: 'ip' })).toBe(2);
    expect(minPriceTariff(catalog)?.id).toBe('t1');
    expect(Object.keys(compareTariffs(catalog, ['t1', 't2']))).toEqual(['t1', 't2']);
  });
});

describe('Category 4: Bugs 25, 26, 27, 28 (Parent-Child, RRF, Reranker, Multi-Hop)', () => {
  it('Bug 25: overlapping parent-child chunks preserve boundary facts', () => {
    const text = `${'А'.repeat(170)} Лимит на перевод – 500 000 рублей в сутки. ${'Б'.repeat(200)}`;
    const chunks = chunkParentChild('doc-lim', text, {
      childSize: 200,
      overlap: 60,
      parentSize: 600,
    });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.some((c) => c.text.includes('500 000 рублей в сутки'))).toBe(true);
    expect(chunks[0]?.parent_text).toContain('500 000 рублей в сутки');
  });

  it('Bug 26 & 27: RRF fuses dense+sparse and reranker promotes position-15 doc into top-3', () => {
    const dense: RankedDoc[] = Array.from({ length: 16 }, (_, i) => ({
      id: `d${i}`,
      text:
        i === 14
          ? 'Chargeback – возврат денег обратно за покупку по карте'
          : `Нерелевантный текст ${i}`,
      score: 1 - i * 0.05,
    }));
    const sparse: RankedDoc[] = [
      { id: 'd14', text: 'Chargeback – возврат денег обратно за покупку по карте', score: 0.99 },
    ];
    const fused = fuseRrf(dense, sparse, 60);
    expect(fused.slice(0, 3).some((d) => d.id === 'd14')).toBe(true);

    const reranked = rerankTopK('chargeback возврат денег', dense, { topN: 3, minScore: 0.3 });
    expect(reranked.notFound).toBe(false);
    expect(reranked.results[0]?.id).toBe('d14');
    expect(reranked.latencyMs).toBeLessThan(300);
  });

  it('Bug 28: multi-hop decomposes complex query up to 3 steps and keeps simple query at 1 step', async () => {
    const complex = await runMultiHopRetrieval(
      'Какая комиссия за перевод в EUR в Турцию для VIP-клиента?',
      async (sq) => [{ id: sq, text: sq, score: 0.9 }],
      3,
    );
    expect(complex.steps).toBe(3);
    expect(complex.chunks).toHaveLength(3);

    const simple = await runMultiHopRetrieval(
      'График работы отделения',
      async (sq) => [{ id: sq, text: sq, score: 0.9 }],
      3,
    );
    expect(simple.steps).toBe(1);
  });
});
