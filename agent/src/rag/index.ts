//публичный интерфейс локального RAG Веры, нормативка docs/sources/ и кодификатор КНП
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
  buildGroundedContext,
  verifyConversationalAnswer,
  verifyGroundedAnswer,
  type GroundedChunk,
  type GroundedContext,
} from './grounded.ts';
export { classifyRagGate, type RagGateDecision, type RagGateType } from './gate.ts';
export {
  isKnpAdviceQuestion,
  lookupNormByRuleRef,
  matchNormQuestion,
  NORM_CHUNKS,
  searchNorms,
  searchRegulatoryKnowledge,
  type NormChunk,
  type NormCitation,
} from './norms.ts';
export { PRODUCT_CHUNKS, searchProductKnowledge } from './products.ts';
export {
  buildPersonalKnowledgeChunks,
  DEFAULT_MAX_CHAT_TURNS,
  isChatMemoryQuestion,
  PersonalRagStore,
  searchPersonalKnowledge,
  type BuildPersonalChunksParams,
  type PersonalChatTurn,
  type PersonalDialogContext,
} from './personal.ts';
export {
  isChunkEffectiveOn,
  type KnowledgeChunk,
  type PersonalDocType,
  type PersonalMeta,
  type ProductDocType,
  type ProductMeta,
  type RagContour,
  type RegulatoryMeta,
} from './types.ts';
