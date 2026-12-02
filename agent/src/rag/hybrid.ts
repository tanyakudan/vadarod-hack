//гибридный локальный RAG-поиск (BM25 + триграммы + опциональные эмбеддинги Ollama через RRF)
//с жесткой очисткой персональных данных до индексации и поиска (Закон № 99-З)

export type RagDoc<TMeta> = {
  id: string;
  text: string;
  meta: TMeta;
};

export type RagHit<TMeta> = {
  id: string;
  score: number;
  meta: TMeta;
};

export type EmbedFn = (text: string) => Promise<number[] | null>;

//убираем любые метки, IBAN, УНП и телефоны до попадания строки в индекс или запрос к эмбеддингам
export function stripPiiForRag(raw: string): string {
  return raw
    .replace(/\{\{(?:CP|ACC|UNP|PHONE)_\d+\}\}/g, ' ')
    .replace(/\bBY\d{2}[A-Z0-9]{4}\d{20}\b/gi, ' ')
    .replace(/\+?\d[\d\s()-]{7,}\d/g, ' ')
    .replace(/\b\d{9}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const RU_STOPWORDS = new Set([
  'и',
  'в',
  'во',
  'на',
  'по',
  'за',
  'с',
  'со',
  'к',
  'от',
  'из',
  'для',
  'о',
  'об',
  'не',
  'но',
  'а',
  'или',
  'что',
  'кто',
  'как',
  'где',
  'когда',
  'почему',
  'зачем',
  'какой',
  'какая',
  'какие',
  'какое',
  'сколько',
  'это',
  'этот',
  'эта',
  'эти',
  'при',
  'без',
  'до',
  'после',
  'через',
  'под',
  'над',
  'ли',
  'же',
  'бы',
  'мне',
  'мой',
  'моя',
  'мои',
  'у',
  'вы',
  'мы',
  'он',
  'она',
  'они',
  'можно',
  'нужно',
  'надо',
  'лучше',
  'один',
  'одна',
  'одно',
  'два',
  'три',
  'день',
  'дня',
  'днем',
  'дней',
  'год',
  'года',
  'году',
  'лет',
  'месяц',
  'завтра',
  'сегодня',
  'вчера',
  'напиши',
  'расскажи',
  'посоветуй',
  'помоги',
  'назови',
  'выбрать',
  'выбери',
  'слово',
  'условия',
  'курс',
]);

export function stemRuWord(word: string): string {
  const clean = word.toLowerCase().replace(/\u0451/g, 'е');
  if (clean.length <= 3) return clean;
  return clean.replace(
    /(?:ость|ение|ание|иями|ями|ами|ого|его|ому|ему|ыми|ими|овь|евь|ией|ой|ей|ий|ый|ая|яя|ое|ее|ые|ие|ов|ев|ей|ам|ям|ах|ях|ом|ем|ую|юю|ит|ет|ут|ют|ат|ят|ал|ял|ил|а|я|о|е|ы|и|у|ю|ь)$/,
    '',
  );
}

export function tokenizeForRag(text: string): string[] {
  const clean = stripPiiForRag(text)
    .toLowerCase()
    .replace(/\u0451/g, 'е')
    .replace(/[^a-zа-я0-9]+/g, ' ')
    .trim();
  if (!clean) return [];
  const raw = clean.split(/\s+/).filter((w) => w.length >= 2 && !RU_STOPWORDS.has(w));
  return raw.map(stemRuWord).filter((w) => w.length >= 2);
}

function buildTrigrams(text: string): Set<string> {
  const clean = stripPiiForRag(text)
    .toLowerCase()
    .replace(/\u0451/g, 'е')
    .replace(/[^a-zа-я0-9]+/g, ' ')
    .trim();
  const out = new Set<string>();
  for (const word of clean.split(/\s+/)) {
    if (word.length < 3) continue;
    for (let i = 0; i <= word.length - 3; i += 1) {
      out.add(word.slice(i, i + 3));
    }
  }
  return out;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

type IndexedDoc<TMeta> = {
  id: string;
  meta: TMeta;
  tf: Map<string, number>;
  len: number;
  trigrams: Set<string>;
};

export class HybridRagIndex<TMeta> {
  private readonly docs: IndexedDoc<TMeta>[];
  private readonly df = new Map<string, number>();
  private readonly avgLen: number;
  private readonly vectors = new Map<string, number[]>();

  constructor(items: readonly RagDoc<TMeta>[]) {
    let totalLen = 0;
    this.docs = items.map((item) => {
      const tokens = tokenizeForRag(item.text);
      const tf = new Map<string, number>();
      for (const tok of tokens) {
        tf.set(tok, (tf.get(tok) ?? 0) + 1);
      }
      for (const tok of tf.keys()) {
        this.df.set(tok, (this.df.get(tok) ?? 0) + 1);
      }
      totalLen += tokens.length;
      return {
        id: item.id,
        meta: item.meta,
        tf,
        len: tokens.length,
        trigrams: buildTrigrams(item.text),
      };
    });
    this.avgLen = this.docs.length > 0 ? totalLen / this.docs.length : 1;
  }

  //синхронный гибридный поиск (BM25 + триграммное сходство): выполняется за < 2 мс без сети
  search(query: string, topK = 3): RagHit<TMeta>[] {
    const qTokens = tokenizeForRag(query);
    const qTrigrams = buildTrigrams(query);
    if (qTokens.length === 0 && qTrigrams.size === 0) return [];

    const k1 = 1.5;
    const b = 0.75;
    const n = this.docs.length;
    const scored: RagHit<TMeta>[] = [];

    for (const doc of this.docs) {
      let bm25 = 0;
      for (const tok of qTokens) {
        const tf = doc.tf.get(tok) ?? 0;
        if (tf === 0) continue;
        const df = this.df.get(tok) ?? 0;
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
        bm25 += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * doc.len) / this.avgLen)));
      }

      let triOverlap = 0;
      if (qTrigrams.size > 0 && doc.trigrams.size > 0) {
        for (const tri of qTrigrams) {
          if (doc.trigrams.has(tri)) triOverlap += 1;
        }
        triOverlap /= qTrigrams.size;
      }

      //если ни один смысловой токен не совпал, ослабляем триграммы, чтобы случайные слоги оффтопа не пробивали порог RAG
      const triWeight = bm25 > 0 ? 1.2 : 0.45;
      const score = bm25 + triOverlap * triWeight;
      if (score > 0.25) {
        scored.push({ id: doc.id, score: Math.round(score * 1000) / 1000, meta: doc.meta });
      }
    }

    scored.sort((a, bHit) => bHit.score - a.score);
    return scored.slice(0, topK);
  }

  //опциональный векторный слой: объединяет BM25 и косинусное сходство эмбеддингов через RRF
  setVector(id: string, vector: number[]): void {
    this.vectors.set(id, vector);
  }

  async searchHybrid(query: string, embed: EmbedFn | null, topK = 3): Promise<RagHit<TMeta>[]> {
    const lexical = this.search(query, Math.max(topK * 2, 6));
    if (!embed || this.vectors.size === 0) return lexical.slice(0, topK);

    const safeQuery = stripPiiForRag(query);
    if (!safeQuery) return lexical.slice(0, topK);
    const qVec = await embed(safeQuery);
    if (!qVec) return lexical.slice(0, topK);

    const semantic: RagHit<TMeta>[] = [];
    for (const doc of this.docs) {
      const vec = this.vectors.get(doc.id);
      if (!vec) continue;
      const sim = cosineSimilarity(qVec, vec);
      if (sim > 0.2) semantic.push({ id: doc.id, score: sim, meta: doc.meta });
    }
    semantic.sort((a, bHit) => bHit.score - a.score);

    const rrf = new Map<string, { score: number; meta: TMeta }>();
    const k = 60;
    lexical.forEach((hit, rank) => {
      const cur = rrf.get(hit.id) ?? { score: 0, meta: hit.meta };
      cur.score += 1 / (k + rank + 1);
      rrf.set(hit.id, cur);
    });
    semantic.slice(0, Math.max(topK * 2, 6)).forEach((hit, rank) => {
      const cur = rrf.get(hit.id) ?? { score: 0, meta: hit.meta };
      cur.score += 1 / (k + rank + 1);
      rrf.set(hit.id, cur);
    });

    return [...rrf.entries()]
      .map(([id, v]) => ({ id, score: Math.round(v.score * 10000) / 10000, meta: v.meta }))
      .sort((a, bHit) => bHit.score - a.score)
      .slice(0, topK);
  }
}

//клиент локальных эмбеддингов Ollama (/api/embed) – используется опционально, без падений при отсутствии модели
export function createOllamaEmbedder(
  baseUrl = 'http://127.0.0.1:11434',
  model = 'nomic-embed-text',
  timeoutMs = 2000,
): EmbedFn {
  const url = `${baseUrl.replace(/\/$/, '')}/api/embed`;
  return async (text: string): Promise<number[] | null> => {
    const clean = stripPiiForRag(text);
    if (!clean) return null;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, input: clean }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { embeddings?: number[][] };
      return data.embeddings?.[0] ?? null;
    } catch {
      return null;
    }
  };
}
