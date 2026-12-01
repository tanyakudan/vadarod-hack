//типы двухконтурного RAG Веры: нормативный контур (законы/постановления) и продуктовый (тарифы/инструкции/FAQ)

export type RagContour = 'regulatory' | 'product';

export type RegulatoryMeta = {
  contour: 'regulatory';
  authority: string;
  hierarchy: string;
  revisionDate: string;
  effectiveFrom: string;
  validUntil: string | null;
  actNumbers: readonly string[];
};

export type ProductDocType = 'tariff' | 'instruction' | 'contract' | 'faq';

export type ProductMeta = {
  contour: 'product';
  bank: string;
  product: string;
  docType: ProductDocType;
  effectiveFrom: string;
  validUntil: string | null;
  stepTitle?: string;
  monthlyFee?: string;
  currency?: string;
  limitInfo?: string;
};

export type KnowledgeChunk = {
  id: string;
  sourceRef: string;
  docTitle: string;
  section: string;
  summary: string;
  quote: string;
  keywords: string;
  ruleRefs: readonly string[];
  meta: RegulatoryMeta | ProductMeta;
};

export type NormCitation = {
  sourceRef: string;
  docTitle: string;
  section: string;
  quote: string;
  effectiveFrom?: string;
  revisionDate?: string;
  authority?: string;
  contour?: RagContour;
};

//проверка актуальности редакции на дату вопроса (исключает еще не вступившие и утратившие силу нормы)
export function isChunkEffectiveOn(chunk: KnowledgeChunk, asOfDate: string): boolean {
  if (chunk.meta.effectiveFrom > asOfDate) return false;
  if (chunk.meta.validUntil !== null && chunk.meta.validUntil < asOfDate) return false;
  return true;
}
