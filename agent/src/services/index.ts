//публичный интерфейс реестра 44 банковских функций и LLM/fallback-сборщика JSON-заявок
export {
  BANK_SERVICES,
  type BankServiceSpec,
  type ServiceCategoryId,
  type ServiceParamName,
} from './catalog.ts';
export {
  assembleServiceRequest,
  buildServiceCatalogPrompt,
  buildServiceClassificationJsonSchema,
  buildServiceRequestFromClassification,
  buildServiceRequestJson,
  formatMissingServiceParams,
  formatServiceParamsSummary,
  matchBankService,
  ServiceClassificationSchema,
  type BuiltServiceRequest,
  type ServiceClassification,
  type ServiceRequestJson,
} from './builder.ts';
export {
  createOllamaBatchEmbedder,
  DEFAULT_MIN_SEMANTIC_CONFIDENCE,
  SemanticServiceRouter,
  type BatchEmbedFn,
  type SemanticServiceMatch,
} from './semantic.ts';
