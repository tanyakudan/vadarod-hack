//публичный интерфейс локального RAG Веры: нормативка docs/sources/ и кодификатор КНП
export {
  cosineSimilarity,
  createOllamaEmbedder,
  HybridRagIndex,
  stemRuWord,
  stripPiiForRag,
  tokenizeForRag,
  type EmbedFn,
  type RagDoc,
  type RagHit,
} from './hybrid.ts';
export {
  KNP_CATALOG,
  matchKnpForPurpose,
  type KnpCandidate,
  type KnpEntry,
  type KnpMatchResult,
} from './knp.ts';
export {
  lookupNormByRuleRef,
  matchNormQuestion,
  NORM_CHUNKS,
  searchNorms,
  type NormChunk,
  type NormCitation,
} from './norms.ts';
