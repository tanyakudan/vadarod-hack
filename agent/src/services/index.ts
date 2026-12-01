//публичный интерфейс реестра 44 банковских функций и LLM/fallback-сборщика JSON-заявок
export {
  BANK_SERVICES,
  type BankServiceSpec,
  type ServiceCategoryId,
  type ServiceParamName,
} from './catalog.ts';
export {
  buildServiceCatalogPrompt,
  buildServiceClassificationJsonSchema,
  buildServiceRequestFromClassification,
  buildServiceRequestJson,
  matchBankService,
  ServiceClassificationSchema,
  type BuiltServiceRequest,
  type ServiceClassification,
  type ServiceRequestJson,
} from './builder.ts';
