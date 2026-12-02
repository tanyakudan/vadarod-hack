//баги 25, 26, 27, 28: parent-child chunking с overlap, hybrid RRF (k=60), reranker (top-20 -> top-3, порог 0.3), multi-hop (max 3 шага)

export interface ParentChildChunk {
  chunk_id: string;
  parent_id: string;
  prev_chunk_id: string | null;
  next_chunk_id: string | null;
  text: string;
  parent_text: string;
}

//баг 25: семантическое разбиение с overlap и parent-child связями
export function chunkParentChild(
  docId: string,
  fullText: string,
  opts: { childSize?: number; overlap?: number; parentSize?: number } = {},
): ParentChildChunk[] {
  const childSize = opts.childSize ?? 200;
  const overlap = opts.overlap ?? 40;
  const parentSize = opts.parentSize ?? 1000;
  const clean = fullText.replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const parents: Array<{ id: string; text: string }> = [];
  for (let i = 0, pIdx = 0; i < clean.length; i += parentSize, pIdx += 1) {
    parents.push({ id: `${docId}:p${pIdx}`, text: clean.slice(i, i + parentSize) });
  }

  const chunks: ParentChildChunk[] = [];
  const step = Math.max(1, childSize - overlap);
  let cIdx = 0;

  for (const parent of parents) {
    for (let start = 0; start < parent.text.length; start += step) {
      const slice = parent.text.slice(start, start + childSize).trim();
      if (!slice) break;
      chunks.push({
        chunk_id: `${docId}:c${cIdx}`,
        parent_id: parent.id,
        prev_chunk_id: cIdx > 0 ? `${docId}:c${cIdx - 1}` : null,
        next_chunk_id: null,
        text: slice,
        parent_text: parent.text,
      });
      cIdx += 1;
      if (start + childSize >= parent.text.length) break;
    }
  }

  for (let i = 0; i < chunks.length - 1; i += 1) {
    const cur = chunks[i];
    const next = chunks[i + 1];
    if (cur && next) cur.next_chunk_id = next.chunk_id;
  }

  return chunks;
}

export interface RankedDoc {
  id: string;
  text: string;
  score: number;
}

//баг 26: Reciprocal Rank Fusion (k=60) для объединения dense + sparse (BM25)
export function fuseRrf(
  denseRanked: readonly RankedDoc[],
  sparseRanked: readonly RankedDoc[],
  k = 60,
): RankedDoc[] {
  const scores = new Map<string, { text: string; score: number }>();

  denseRanked.forEach((doc, idx) => {
    const prev = scores.get(doc.id);
    scores.set(doc.id, {
      text: doc.text,
      score: (prev?.score ?? 0) + 1 / (k + idx + 1),
    });
  });

  sparseRanked.forEach((doc, idx) => {
    const prev = scores.get(doc.id);
    scores.set(doc.id, {
      text: doc.text,
      score: (prev?.score ?? 0) + 1 / (k + idx + 1),
    });
  });

  return [...scores.entries()]
    .map(([id, val]) => ({ id, text: val.text, score: val.score }))
    .sort((a, b) => b.score - a.score);
}

//баг 27: reranker top-20 -> top-3 с порогом 0.3 и замером latency
export interface RerankResult {
  results: RankedDoc[];
  notFound: boolean;
  latencyMs: number;
}

export function rerankTopK(
  query: string,
  candidates: readonly RankedDoc[],
  opts: {
    topN?: number;
    minScore?: number;
    scorer?: (query: string, text: string) => number;
  } = {},
): RerankResult {
  const started = Date.now();
  const topN = opts.topN ?? 3;
  const minScore = opts.minScore ?? 0.3;
  const scoreFn =
    opts.scorer ??
    ((q: string, text: string) => {
      const tokens = q
        .toLowerCase()
        .split(/[^а-яa-z0-9]+/i)
        .filter((t) => t.length >= 2);
      if (tokens.length === 0) return 0;
      const lower = text.toLowerCase();
      let hits = 0;
      for (const t of tokens) {
        if (lower.includes(t)) hits += 1;
      }
      return hits / tokens.length;
    });

  const scored = candidates
    .slice(0, 20)
    .map((c) => ({ ...c, score: scoreFn(query, c.text) }))
    .sort((a, b) => b.score - a.score);

  const topScore = scored[0]?.score ?? 0;
  const latencyMs = Date.now() - started;

  if (topScore < minScore) {
    return { results: [], notFound: true, latencyMs };
  }

  return {
    results: scored.slice(0, topN),
    notFound: false,
    latencyMs,
  };
}

//баг 28: multi-hop декомпозиция сложного вопроса (max 3 шага) + дедупликация
export function decomposeMultiHopQuery(query: string, maxSteps = 3): string[] {
  const parts: string[] = [];
  const q = query.trim();

  if (/\b(?:eur|usd|rub|валют)/i.test(q)) parts.push(`комиссия за перевод в валюте (${q})`);
  if (/(?:турци|китай|росси|за\s+границ|международ)/i.test(q))
    parts.push(`страновые ограничения по переводам (${q})`);
  if (/(?:vip|премиум|ип|бизнес)/i.test(q)) parts.push(`условия сегмента клиента (${q})`);

  if (parts.length <= 1) return [q];
  return parts.slice(0, maxSteps);
}

export async function runMultiHopRetrieval(
  query: string,
  retrieveFn: (subQuery: string) => Promise<RankedDoc[]>,
  maxSteps = 3,
): Promise<{ steps: number; chunks: RankedDoc[]; notFound: boolean }> {
  const subQueries = decomposeMultiHopQuery(query, maxSteps);
  const seen = new Map<string, RankedDoc>();

  for (const sq of subQueries) {
    const found = await retrieveFn(sq);
    for (const doc of found) {
      const existing = seen.get(doc.id);
      if (!existing || doc.score > existing.score) {
        seen.set(doc.id, doc);
      }
    }
  }

  const chunks = [...seen.values()].sort((a, b) => b.score - a.score);
  return {
    steps: subQueries.length,
    chunks,
    notFound: chunks.length === 0,
  };
}
