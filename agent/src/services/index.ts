//публичный интерфейс реестра 44 банковских функций и сборщика JSON-заявок
export {
  BANK_SERVICES,
  type BankServiceSpec,
  type ServiceCategoryId,
  type ServiceParamName,
} from './catalog.ts';
export {
  buildServiceRequestJson,
  matchBankService,
  type BuiltServiceRequest,
  type ServiceRequestJson,
} from './builder.ts';
