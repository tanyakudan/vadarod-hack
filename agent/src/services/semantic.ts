//векторный + лексический гибридный роутер для 44 банковских функций:
//сначала проверяет косинусное сходство вектора обезличенного запроса с эталонными примерами каждой функции
//(отсекая теорию и оффтоп в RAG), а среди близких кандидатов-функций уточняет выбор по BM25-анкорам
import { checkComplianceBlock } from '../guards/index.ts';
import { cosineSimilarity, HybridRagIndex, stripPiiForRag } from '../rag/index.ts';
import { assembleServiceRequest, type BuiltServiceRequest } from './builder.ts';
import { BANK_SERVICES, type BankServiceSpec } from './catalog.ts';

export type BatchEmbedFn = (texts: string[]) => Promise<number[][] | null>;

export type SemanticServiceMatch = {
  spec: BankServiceSpec;
  similarity: number;
  secondSimilarity: number;
  matchedExample: string;
};

//порог косинусного сходства: оффтоп и RAG-вопросы дают 0.32-0.50, а реальные запросы функций >= 0.56
export const DEFAULT_MIN_SEMANTIC_CONFIDENCE = 0.56;

const PURE_THEORY_QUESTION_RE =
  /(?:^|[^а-я])(?:что такое|что значит|кто ты|ты кто|почему|зачем|как\s+(?:работа[а-я]*|устроен[а-я]*|проверить|провести|открыть|дистанционно|настроить|разделяются|проходит|учитываются|заполнять|выбрать|оформить|подключить|подать|защищен)|чем отличается|в чем разница|по какому закону|какой закон|какие\s+(?:тариф|способ|правил|функци|вид|услови)|сколько\s+(?:дней|строк|стоит)|расскажи(?:$|[^а-я])|объясни(?:$|[^а-я]))/i;

//небанковский перевод слов на иностранные языки не относится к банковским переводам
const NON_BANKING_TRANSLATE_RE =
  /(?:^переведи\s+(?:слово|текст|фразу)(?:$|[^а-я])|на\s+(?:английск|испанск|немецк|французск|итальянск|польск|китайск)[а-я]*\s+язык)/i;

//валютные операции (конверсия, SWIFT, валютный счет) требуют упоминания иностранной валюты или обмена
const FX_SIGNAL_RE =
  /(?:конверт|обмен|поменя|курс|доллар|бакс|евро|юан|тенге|(?<![а-я])русск|российск|usd|eur|rub|cny|kzt|валют|за\s+границ|за\s+рубеж|зарубежн|иностранн|трансгранич|внешнеэконом|swift|свифт)/i;
const FX_ONLY_SERVICE_IDS = new Set([
  'ved.fx_conversion',
  'ved.fx_transfer',
  'rko.open_fx_account',
]);

//эмоциональный, разговорный и срочный «шум» (наречия, состояния, обращения), который размывает эмбеддинг запроса
const CONVERSATIONAL_NOISE_RE =
  /(?:^|[^а-яa-z0-9])(?:быстро|быстренько|побыстрее|поскорее|срочно|немедленно|моментально|живо|прямо\s+сейчас|пожалуйста|плиз|по-братски|слушай|короче|блин|капец|устал[аи]?|сил\s+нет|я\s+в\s+панике|в\s+панике|паника|я\s+в\s+шоке|в\s+шоке|горит|некогда|очень\s+надо|очень\s+прошу|если\s+не\s+сложно|заранее\s+спасибо|добрый\s+(?:день|вечер)|доброе\s+утро|ужасно|злой|злая|бесит|достало|умоляю|нервничаю|переживаю|боюсь\s+опоздать|боюсь|выручай|дружище|родной|маленький|давай|ну|типа|как\s+бы|вообще|просто)(?=$|[^а-яa-z0-9])/gi;

export function stripConversationalNoise(text: string): string {
  return text.replace(CONVERSATIONAL_NOISE_RE, ' ').replace(/\s+/g, ' ').trim();
}

//лексический индекс по каталогу 44 функций для точного переранжирования близких векторных кандидатов
const serviceLexIndex = new HybridRagIndex<BankServiceSpec>(
  BANK_SERVICES.map((spec) => ({
    id: spec.id,
    text: `${spec.title} ${spec.keywords} ${spec.examples.join(' ')}`,
    meta: spec,
  })),
);

type ExampleEntry = {
  spec: BankServiceSpec;
  example: string;
};

const ALL_EXAMPLES: readonly ExampleEntry[] = BANK_SERVICES.flatMap((spec) =>
  spec.examples.map((example) => ({ spec, example })),
);

//общий кэш предрасчитанных векторов эталонных примеров на весь процесс (чтобы не пересчитывать 132 вектора на каждом запросе)
const sharedVectorCache = new Map<string, number[][]>();
const sharedInitPromises = new Map<string, Promise<boolean>>();

//клиент батч-эмбеддингов Ollama (/api/embed) с жесткой очисткой ПДн
export function createOllamaBatchEmbedder(
  baseUrl = 'http://127.0.0.1:11434',
  model = process.env.OLLAMA_EMBED_MODEL ?? 'qwen3-embedding:0.6b',
  timeoutMs = 30_000,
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
  private readonly cacheKey: string | null;
  private vectors: number[][] | null = null;
  private initPromise: Promise<boolean> | null = null;

  constructor(
    embed: BatchEmbedFn,
    minConfidence = DEFAULT_MIN_SEMANTIC_CONFIDENCE,
    cacheKey: string | null = null,
  ) {
    this.embed = embed;
    this.minConfidence = minConfidence;
    this.cacheKey = cacheKey;
  }

  //индексирует все эталонные примеры одним батч-запросом и кэширует вектора в памяти на весь процесс
  async ensureReady(): Promise<boolean> {
    if (this.vectors !== null) return true;
    if (this.cacheKey) {
      const cached = sharedVectorCache.get(this.cacheKey);
      if (cached) {
        this.vectors = cached;
        return true;
      }
      const inFlight = sharedInitPromises.get(this.cacheKey);
      if (inFlight) {
        const ok = await inFlight;
        if (ok) this.vectors = sharedVectorCache.get(this.cacheKey) ?? null;
        return ok;
      }
    }
    if (!this.initPromise) {
      const key = this.cacheKey;
      this.initPromise = this.embed(ALL_EXAMPLES.map((e) => e.example)).then((vecs) => {
        if (vecs && vecs.length === ALL_EXAMPLES.length) {
          this.vectors = vecs;
          if (key) {
            sharedVectorCache.set(key, vecs);
            sharedInitPromises.delete(key);
          }
          return true;
        }
        this.initPromise = null;
        if (key) sharedInitPromises.delete(key);
        return false;
      });
      if (key) sharedInitPromises.set(key, this.initPromise);
    }
    return this.initPromise;
  }

  //возвращает топ-совпадение только при высокой векторной уверенности (>= minConfidence), иначе null -> уходим в RAG
  async match(
    anonymizedText: string,
    overrideMinConfidence?: number,
  ): Promise<SemanticServiceMatch | null> {
    const safe = stripPiiForRag(anonymizedText);
    if (!safe) return null;
    const denoised = stripConversationalNoise(safe);
    const effective = denoised || safe;
    if (effective.length > 400) return null;
    if (checkComplianceBlock(safe).blocked) return null;
    if (PURE_THEORY_QUESTION_RE.test(safe)) return null;
    if (NON_BANKING_TRANSLATE_RE.test(safe)) return null;

    const ready = await this.ensureReady();
    if (!ready || !this.vectors) return null;

    const inputs = denoised.length >= 3 && denoised !== safe ? [safe, denoised] : [safe];
    const qVecs = await this.embed(inputs);
    if (!qVecs || qVecs.length === 0 || !qVecs[0]) return null;

    const bestByService = new Map<
      string,
      { spec: BankServiceSpec; sim: number; example: string }
    >();
    for (let i = 0; i < ALL_EXAMPLES.length; i += 1) {
      const entry = ALL_EXAMPLES[i];
      const vec = this.vectors[i];
      if (!entry || !vec) continue;
      let sim = -1;
      for (const qVec of qVecs) {
        const s = cosineSimilarity(qVec, vec);
        if (s > sim) sim = s;
      }
      const prev = bestByService.get(entry.spec.id);
      if (!prev || sim > prev.sim) {
        bestByService.set(entry.spec.id, { spec: entry.spec, sim, example: entry.example });
      }
    }

    const hasFxSignal = FX_SIGNAL_RE.test(safe);
    const byVec = [...bestByService.values()]
      .filter((c) => hasFxSignal || !FX_ONLY_SERVICE_IDS.has(c.spec.id))
      .sort((a, b) => b.sim - a.sim);
    const vecTop1 = byVec[0];
    if (!vecTop1) return null;

    const threshold = overrideMinConfidence ?? this.minConfidence;
    if (vecTop1.sim < threshold) return null;

    //гибридное переранжирование среди векторно-близких кандидатов с помощью BM25-анкоров каталога:
    //сохраняет синонимы эмбеддингов («скинь», «тачка», «баксы»), но устраняет путаницу между соседними услугами
    const lexHits = serviceLexIndex.search(denoised.length >= 3 ? denoised : safe, 8);
    const lexById = new Map<string, number>(lexHits.map((h) => [h.id, h.score]));
    const minCandidateVec = Math.max(threshold - 0.06, vecTop1.sim - 0.16);
    const candidates = byVec
      .filter((c) => c.sim >= minCandidateVec)
      .slice(0, 8)
      .map((c) => {
        const lexRaw = lexById.get(c.spec.id) ?? 0;
        const lexBoost = Math.min(1, lexRaw / 10) * 0.24;
        return { ...c, combined: c.sim + lexBoost };
      })
      .sort((a, b) => b.combined - a.combined);

    const winner = candidates[0] ?? vecTop1;
    const runnerUp = candidates[1] ?? byVec[1];

    return {
      spec: winner.spec,
      similarity: Math.round(winner.sim * 10000) / 10000,
      secondSimilarity: runnerUp ? Math.round(runnerUp.sim * 10000) / 10000 : 0,
      matchedExample: winner.example,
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
