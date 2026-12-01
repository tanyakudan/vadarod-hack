//векторный семантический роутер для 44 банковских функций:
//сравнивает косинусное сходство вектора обезличенного запроса с эталонными примерами каждой функции
//и выбирает JSON-укладчик ТОЛЬКО при высокой степени уверенности (иначе запрос уходит в RAG)
import { cosineSimilarity, stripPiiForRag } from '../rag/index.ts';
import { assembleServiceRequest, type BuiltServiceRequest } from './builder.ts';
import { BANK_SERVICES, type BankServiceSpec } from './catalog.ts';

export type BatchEmbedFn = (texts: string[]) => Promise<number[][] | null>;

export type SemanticServiceMatch = {
  spec: BankServiceSpec;
  similarity: number;
  secondSimilarity: number;
  matchedExample: string;
};

//высокий порог косинусного сходства: ниже порога JSON не берем, отдаем запрос в RAG
export const DEFAULT_MIN_SEMANTIC_CONFIDENCE = 0.68;

const PURE_THEORY_QUESTION_RE =
  /^(?:что такое|что значит|почему|зачем|как работает|чем отличается|в чем разница|по какому закону|какой закон|расскажи про|объясни)/i;

type ExampleEntry = {
  spec: BankServiceSpec;
  example: string;
};

const ALL_EXAMPLES: readonly ExampleEntry[] = BANK_SERVICES.flatMap((spec) =>
  spec.examples.map((example) => ({ spec, example })),
);

//клиент батч-эмбеддингов Ollama (/api/embed) с жесткой очисткой ПДн
export function createOllamaBatchEmbedder(
  baseUrl = 'http://127.0.0.1:11434',
  model = process.env.OLLAMA_EMBED_MODEL ?? 'qwen3-embedding:0.6b',
  timeoutMs = 15_000,
): BatchEmbedFn {
  const url = `${baseUrl.replace(/\/$/, '')}/api/embed`;
  return async (texts: string[]): Promise<number[][] | null> => {
    const cleaned = texts.map((t) => stripPiiForRag(t) || ' ');
    if (cleaned.length === 0) return [];
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, input: cleaned, keep_alive: -1 }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { embeddings?: number[][] };
      if (!Array.isArray(data.embeddings) || data.embeddings.length !== cleaned.length) {
        return null;
      }
      return data.embeddings;
    } catch {
      return null;
    }
  };
}

export class SemanticServiceRouter {
  private readonly embed: BatchEmbedFn;
  private readonly minConfidence: number;
  private vectors: number[][] | null = null;
  private initPromise: Promise<boolean> | null = null;

  constructor(embed: BatchEmbedFn, minConfidence = DEFAULT_MIN_SEMANTIC_CONFIDENCE) {
    this.embed = embed;
    this.minConfidence = minConfidence;
  }

  //индексирует все эталонные примеры одним батч-запросом и кэширует вектора в памяти
  async ensureReady(): Promise<boolean> {
    if (this.vectors !== null) return true;
    if (!this.initPromise) {
      this.initPromise = this.embed(ALL_EXAMPLES.map((e) => e.example)).then((vecs) => {
        if (vecs && vecs.length === ALL_EXAMPLES.length) {
          this.vectors = vecs;
          return true;
        }
        this.initPromise = null;
        return false;
      });
    }
    return this.initPromise;
  }

  //возвращает топ-совпадение только при высокой уверенности (>= minConfidence), иначе null -> уходим в RAG
  async match(
    anonymizedText: string,
    overrideMinConfidence?: number,
  ): Promise<SemanticServiceMatch | null> {
    const safe = stripPiiForRag(anonymizedText);
    if (!safe || safe.length > 220) return null;
    if (PURE_THEORY_QUESTION_RE.test(safe)) return null;

    const ready = await this.ensureReady();
    if (!ready || !this.vectors) return null;

    const qVecs = await this.embed([safe]);
    const qVec = qVecs?.[0];
    if (!qVec) return null;

    const bestByService = new Map<
      string,
      { spec: BankServiceSpec; sim: number; example: string }
    >();
    for (let i = 0; i < ALL_EXAMPLES.length; i += 1) {
      const entry = ALL_EXAMPLES[i];
      const vec = this.vectors[i];
      if (!entry || !vec) continue;
      const sim = cosineSimilarity(qVec, vec);
      const prev = bestByService.get(entry.spec.id);
      if (!prev || sim > prev.sim) {
        bestByService.set(entry.spec.id, { spec: entry.spec, sim, example: entry.example });
      }
    }

    const ranked = [...bestByService.values()].sort((a, b) => b.sim - a.sim);
    const top1 = ranked[0];
    const top2 = ranked[1];
    if (!top1) return null;

    const threshold = overrideMinConfidence ?? this.minConfidence;
    if (top1.sim < threshold) return null;

    return {
      spec: top1.spec,
      similarity: Math.round(top1.sim * 10000) / 10000,
      secondSimilarity: top2 ? Math.round(top2.sim * 10000) / 10000 : 0,
      matchedExample: top1.example,
    };
  }

  async buildRequest(
    anonymizedText: string,
    overrideMinConfidence?: number,
  ): Promise<BuiltServiceRequest | null> {
    const m = await this.match(anonymizedText, overrideMinConfidence);
    if (!m) return null;
    return assembleServiceRequest(
      m.spec,
      anonymizedText,
      'vector',
      m.similarity,
      null,
      m.matchedExample,
    );
  }
}
