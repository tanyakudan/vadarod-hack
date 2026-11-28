//схемы Zod для типов из contracts/bank-api.md, раздел 2-5. Типы выводятся из схем, поэтому
//то, что прошло проверку, и то, с чем работает код, не может разойтись. Внешние данные (HTTP банка,
//файлы) проходят эти схемы до того, как их увидит код Веры (AGENTS.md, раздел 12)
import { z } from 'zod';
import { CURRENCY } from './money.ts';
import { isIsoDate } from './dates.ts';
import { checkIban } from './iban.ts';
import { checkUnp } from './unp.ts';
import { KNP_FORMAT, PAYMENT_KIND_FORMAT, PURPOSE_SIGNS } from './purpose-code.ts';
import { DOCUMENT_STATUSES } from './status.ts';
import { REJECT_CODES, RULE_NAMES, RULE_RESULTS } from './rules.ts';

//идентификатор с префиксом типа: по нему видно, что это, а в журнал идет только он (contracts/README.md)
export const ID_PREFIXES = {
  account: 'acc_',
  counterparty: 'cp_',
  invoice: 'inv_',
  tax: 'tax_',
  document: 'd_',
  signRequest: 'sr_',
  schedule: 'sch_',
  request: 'r_',
  operation: 'op_',
  batch: 'b_',
} as const;

const idOf = (prefix: string) =>
  z.string().regex(new RegExp(`^${prefix}[0-9A-Za-z_-]+$`), `id must start with ${prefix}`);

export const AccountId = idOf(ID_PREFIXES.account);
export const CounterpartyId = idOf(ID_PREFIXES.counterparty);
export const InvoiceId = idOf(ID_PREFIXES.invoice);
export const TaxItemId = idOf(ID_PREFIXES.tax);
export const DocumentId = idOf(ID_PREFIXES.document);
export const SignRequestId = idOf(ID_PREFIXES.signRequest);
export const ScheduleId = idOf(ID_PREFIXES.schedule);
export const OperationId = idOf(ID_PREFIXES.operation);
export const BatchId = idOf(ID_PREFIXES.batch);

//дата 2026-11-23, время банка 2026-11-23T14:05:03+03:00: contracts/README.md, «Общие соглашения»
export const IsoDateSchema = z.string().refine(isIsoDate, 'date must be YYYY-MM-DD');
export const TimestampSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/, 'bad timestamp');
//время окончания банковского дня, 16:00 (contracts/bank-api.md, раздел 5.1)
export const ClockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'time must be HH:MM');

export const MoneySchema = z.object({
  kopecks: z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  currency: z.literal(CURRENCY),
});

export const IbanSchema = z.string().refine((v) => checkIban(v).ok, 'iban is not valid');
export const UnpSchema = z.string().refine((v) => checkUnp(v).ok, 'unp must be 9 characters');
//БИК до 11 знаков: СПР 2.02-2-2018, поля 52D и 57D, формат /11c
export const BicSchema = z.string().min(1).max(11);

//ip – индивидуальный предприниматель, legal – юридическое лицо: Инструкция № 66, прил. 1, п. 4.1 (В-4)
export const PartyStatusSchema = z.enum(['ip', 'legal']);

export const BankInfoSchema = z.object({
  bic: BicSchema,
  name: z.string().min(1),
  //вымышленный банк имитации помечен в справочнике БИК как демо (AGENTS.md, раздел 7)
  demo: z.boolean(),
});

export const PurposeCodeSchema = z.object({
  paymentKind: z.string().regex(PAYMENT_KIND_FORMAT).nullable(),
  sign: z.enum(PURPOSE_SIGNS),
  knp: z.string().regex(KNP_FORMAT),
});

export const BankDaySchema = z.object({
  date: IsoDateSchema,
  end: ClockTimeSchema,
  isOpen: z.boolean(),
  next: IsoDateSchema,
});

export const AccountSchema = z.object({
  id: AccountId,
  iban: IbanSchema,
  currency: z.literal(CURRENCY),
  owner: z.object({
    status: PartyStatusSchema,
    name: z.string().min(1),
    fullName: z.string().min(1).nullable(),
    unp: UnpSchema,
  }),
  bank: BankInfoSchema,
  historyStart: IsoDateSchema,
  bankDay: BankDaySchema,
});

export const BalanceSchema = z.object({
  accountId: AccountId,
  balance: MoneySchema,
  pending: MoneySchema,
  asOf: TimestampSchema,
});

export const DirectionSchema = z.enum(['incoming', 'outgoing']);

export const OperationSchema = z.object({
  id: OperationId,
  date: IsoDateSchema,
  direction: DirectionSchema,
  amount: MoneySchema,
  //у операций без контрагента (взнос, обслуживание счета, ЕРИП) null: bank-api.md, раздел 12.3
  counterpartyId: CounterpartyId.nullable(),
  purpose: z.string(),
  category: z.string().min(1),
  //у входящей оплаты нашего документа нет
  documentId: DocumentId.nullable(),
});

//остатки равны null, если период целиком раньше начала истории (contracts/bank-api.md, раздел 4.3)
export const StatementSchema = z.object({
  accountId: AccountId,
  from: IsoDateSchema,
  to: IsoDateSchema,
  historyStart: IsoDateSchema,
  openingBalance: MoneySchema.nullable(),
  closingBalance: MoneySchema.nullable(),
  income: MoneySchema,
  expense: MoneySchema,
  operations: z.array(OperationSchema),
});

export const CounterpartySchema = z.object({
  id: CounterpartyId,
  status: PartyStatusSchema,
  name: z.string().min(1),
  //ФИО ИП для поручения, у юридического лица null: Инструкция № 66, прил. 1, п. 4.2
  fullName: z.string().min(1).nullable(),
  unp: UnpSchema,
  iban: IbanSchema,
  bank: BankInfoSchema,
  defaultPurposeCode: PurposeCodeSchema.nullable(),
  paymentCount: z.int().nonnegative(),
  lastPayment: z
    .object({ date: IsoDateSchema, amount: MoneySchema, documentId: DocumentId })
    .nullable(),
});

const invoiceBase = {
  id: InvoiceId,
  number: z.string().min(1).nullable(),
  counterpartyId: CounterpartyId,
  amount: MoneySchema,
  dueDate: IsoDateSchema,
  purpose: z.string().nullable(),
  purposeCode: PurposeCodeSchema.nullable(),
  documentIds: z.array(DocumentId),
};

//статусы у счетов к оплате и у ожидаемых оплат разные, поэтому две ветки по direction
export const PAYABLE_STATUSES = ['unpaid', 'in_payment', 'paid'] as const;
export const RECEIVABLE_STATUSES = ['expected', 'received'] as const;
export const InvoiceSchema = z.discriminatedUnion('direction', [
  z.object({ ...invoiceBase, direction: z.literal('payable'), status: z.enum(PAYABLE_STATUSES) }),
  z.object({
    ...invoiceBase,
    direction: z.literal('receivable'),
    status: z.enum(RECEIVABLE_STATUSES),
  }),
]);
export const InvoiceDirectionSchema = z.enum(['payable', 'receivable']);
export const InvoiceStatusSchema = z.enum([...PAYABLE_STATUSES, ...RECEIVABLE_STATUSES]);

//код платежа в бюджет ХРРПП: 01-platezhi/02, п. 9.6, поле 77B, подполе KPB, формат 5n (В-14)
export const BudgetPaymentCodeSchema = z.string().regex(/^\d{5}$/);
//код типа операции: СПР, поле 26T, формат 3c (В-15)
export const OperationTypeCodeSchema = z.string().length(3);

export const TaxItemSchema = z.object({
  id: TaxItemId,
  name: z.string().min(1),
  amount: MoneySchema,
  dueDate: IsoDateSchema,
  status: z.enum(['due', 'paid']),
  paidDate: IsoDateSchema.nullable(),
  documentId: DocumentId.nullable(),
  budget: z.object({
    //бенефициар и его УНП – главное управление по области и г. Минску: 01-platezhi/02, п. 9.1 и 9.4 (В-17)
    beneficiary: z.object({
      status: PartyStatusSchema,
      name: z.string().min(1),
      unp: UnpSchema,
      iban: IbanSchema,
      bank: BankInfoSchema,
    }),
    budgetPaymentCode: BudgetPaymentCodeSchema.nullable(),
    operationTypeCode: OperationTypeCodeSchema.nullable(),
    purposeCode: PurposeCodeSchema,
    purpose: z.string().min(1),
  }),
});

//в params только суммы, даты, числа и идентификаторы: Вера пишет проверку в журнал целиком
export const RuleParamSchema = z.union([MoneySchema, z.string(), z.int(), z.array(z.string())]);

export const RuleCheckSchema = z.object({
  rule: z.enum(RULE_NAMES),
  result: z.enum(RULE_RESULTS),
  reason: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/)
    .nullable(),
  ruleRef: z.string().min(1),
  params: z.record(z.string(), RuleParamSchema),
});

export const DocumentStatusSchema = z.enum(DOCUMENT_STATUSES);
export const DocumentTypeSchema = z.enum(['counterparty', 'invoice', 'budget', 'repeat']);
//признак перевода: Инструкция № 66, прил. 1, п. 2. ИП по умолчанию non_urgent (В-6)
export const UrgencySchema = z.enum(['non_urgent', 'urgent', 'instant']);
//варианты расходов: СПР, поле 71A. В MVP поле не заполняется (В-7)
export const ChargesSchema = z.enum(['OUR', 'SHA', 'BEN', 'FRE']);

export const PartySchema = z.object({
  status: PartyStatusSchema,
  name: z.string().min(1),
  fullName: z.string().min(1).nullable(),
  unp: UnpSchema,
  iban: IbanSchema,
  bank: BankInfoSchema,
});

export const StatusHistoryEntrySchema = z.object({
  from: DocumentStatusSchema.nullable(),
  to: DocumentStatusSchema,
  at: TimestampSchema,
});

export const RejectReasonSchema = z.object({
  code: z.enum(REJECT_CODES),
  ruleRef: z.string().min(1).nullable(),
  //поле поручения, которое подсветить: beneficiary.iban
  field: z.string().min(1).nullable(),
});

//поля 26T и 77B идут вместе, одно без другого не используется (СПР, описание поля 77B)
export const DocumentBudgetSchema = z.object({
  budgetPaymentCode: BudgetPaymentCodeSchema.nullable(),
  operationTypeCode: OperationTypeCodeSchema.nullable(),
});

//номер документа до 16 знаков: СПР, поле 72, подполе NUM, формат 16x
const DOCUMENT_NUMBER_MAX = 16;
const timestampOrNull = TimestampSchema.nullable();

export const PaymentDocumentSchema = z.object({
  id: DocumentId,
  number: z.string().min(1).max(DOCUMENT_NUMBER_MAX),
  date: IsoDateSchema,
  title: z.string().min(1),
  type: DocumentTypeSchema,
  status: DocumentStatusSchema,
  invoiceId: InvoiceId.nullable(),
  taxItemId: TaxItemId.nullable(),
  repeatOf: DocumentId.nullable(),
  scheduleId: ScheduleId.nullable(),
  batchId: BatchId.nullable(),
  urgency: UrgencySchema,
  amount: MoneySchema,
  amountInWords: z.string().min(1),
  payer: PartySchema,
  beneficiary: PartySchema,
  //назначение – строки до 35 знаков, СПР, поле 70. Длину проверяет правило банка, а схема пропускает
  //и длинное назначение, иначе Вера не покажет черновик с block и его причину (bank-api.md, раздел 4.7)
  purpose: z.array(z.string()),
  purposeCode: PurposeCodeSchema.nullable(),
  priority: z.string().nullable(),
  charges: ChargesSchema.nullable(),
  valueDate: IsoDateSchema.nullable(),
  budget: DocumentBudgetSchema.nullable(),
  bankReference: z.string().nullable(),
  createdAt: TimestampSchema,
  signedAt: timestampOrNull,
  sentAt: timestampOrNull,
  acceptedAt: timestampOrNull,
  executedAt: timestampOrNull,
  rejectedAt: timestampOrNull,
  revokedAt: timestampOrNull,
  rejectReason: RejectReasonSchema.nullable(),
  hash: z.string().min(1),
  //история статусов есть только в ответе на запрос одного документа (bank-api.md, раздел 4.9)
  statusHistory: z.array(StatusHistoryEntrySchema).optional(),
});

export const DraftResultSchema = z.object({
  document: PaymentDocumentSchema,
  hash: z.string().min(1),
  signable: z.boolean(),
  checks: z.array(RuleCheckSchema),
});

export const SignActionSchema = z.enum(['sign', 'revoke']);

//длина кода, попытки и срок жизни – решение продукта по макетам (В-19)
export const SignRequestSchema = z.object({
  id: SignRequestId,
  action: SignActionSchema,
  documentIds: z.array(DocumentId).min(1),
  total: MoneySchema,
  channel: z.literal('sms'),
  codeLength: z.int().positive(),
  attemptsLeft: z.int().nonnegative(),
  expiresAt: TimestampSchema,
});

const signedDocument = z.object({ id: DocumentId, status: DocumentStatusSchema, hash: z.string() });
export const SignResultSchema = z.object({
  signRequestId: SignRequestId,
  action: z.literal('sign'),
  result: z.literal('ok'),
  documents: z.array(signedDocument).min(1),
});
export const RevokeResultSchema = z.object({
  signRequestId: SignRequestId,
  action: z.literal('revoke'),
  result: z.literal('ok'),
  documents: z.array(signedDocument).length(1),
});

//день месяца для регулярного платежа: в месяце не больше 31 дня
const DAY_OF_MONTH_MAX = 31;

export const ScheduleSchema = z.object({
  id: ScheduleId,
  status: z.enum(['active', 'stopped']),
  accountId: AccountId,
  counterpartyId: CounterpartyId,
  amount: MoneySchema,
  purpose: z.array(z.string()).min(1),
  purposeCode: PurposeCodeSchema,
  dayOfMonth: z.int().min(1).max(DAY_OF_MONTH_MAX),
  nextDate: IsoDateSchema,
  createdAt: TimestampSchema,
});

//запросы Веры к банку. Банк заполняет все, что знает сам, Вера присылает выбор человека
//и идентификаторы (contracts/bank-api.md, раздел 4.7)
const draftCommon = {
  accountId: AccountId,
  amount: MoneySchema.optional(),
  purpose: z.array(z.string()).min(1).optional(),
  scheduleId: ScheduleId.optional(),
  batchId: BatchId.optional(),
};

export const PaymentDraftSchema = z.discriminatedUnion('type', [
  z.object({
    ...draftCommon,
    type: z.literal('counterparty'),
    counterpartyId: CounterpartyId,
    //у платежа контрагенту без счета сумма и назначение обязательны
    amount: MoneySchema,
    purpose: z.array(z.string()).min(1),
    purposeCode: PurposeCodeSchema.optional(),
  }),
  z.object({ ...draftCommon, type: z.literal('invoice'), invoiceId: InvoiceId }),
  z.object({ ...draftCommon, type: z.literal('budget'), taxItemId: TaxItemId }),
  z.object({ ...draftCommon, type: z.literal('repeat'), repeatOf: DocumentId }),
]);

export const ScheduleDraftSchema = z.object({
  accountId: AccountId,
  counterpartyId: CounterpartyId,
  amount: MoneySchema,
  purpose: z.array(z.string()).min(1),
  purposeCode: PurposeCodeSchema,
  dayOfMonth: z.int().min(1).max(DAY_OF_MONTH_MAX),
  firstDate: IsoDateSchema,
});

export const DateRangeSchema = z.object({ from: IsoDateSchema, to: IsoDateSchema });

export const StatementQuerySchema = z.object({
  accountId: AccountId,
  from: IsoDateSchema,
  to: IsoDateSchema,
  counterpartyId: CounterpartyId.optional(),
  direction: DirectionSchema.optional(),
});

export const InvoiceQuerySchema = z.object({
  direction: InvoiceDirectionSchema.optional(),
  status: z.array(InvoiceStatusSchema).min(1).optional(),
  dueFrom: IsoDateSchema.optional(),
  dueTo: IsoDateSchema.optional(),
  counterpartyId: CounterpartyId.optional(),
});

//по умолчанию банк отдает 20 документов, новые первыми (bank-api.md, раздел 4.10)
export const DocumentQuerySchema = z.object({
  status: z.array(DocumentStatusSchema).min(1).optional(),
  counterpartyId: CounterpartyId.optional(),
  number: z.string().min(1).optional(),
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  scheduleId: ScheduleId.optional(),
  limit: z.int().positive().optional(),
});

export type PartyStatus = z.infer<typeof PartyStatusSchema>;
export type BankInfo = z.infer<typeof BankInfoSchema>;
export type BankDay = z.infer<typeof BankDaySchema>;
export type Account = z.infer<typeof AccountSchema>;
export type Balance = z.infer<typeof BalanceSchema>;
export type Direction = z.infer<typeof DirectionSchema>;
export type Operation = z.infer<typeof OperationSchema>;
export type Statement = z.infer<typeof StatementSchema>;
export type Counterparty = z.infer<typeof CounterpartySchema>;
export type Invoice = z.infer<typeof InvoiceSchema>;
export type InvoiceDirection = z.infer<typeof InvoiceDirectionSchema>;
export type InvoiceStatus = z.infer<typeof InvoiceStatusSchema>;
export type TaxItem = z.infer<typeof TaxItemSchema>;
export type RuleParam = z.infer<typeof RuleParamSchema>;
export type RuleCheck = z.infer<typeof RuleCheckSchema>;
export type DocumentType = z.infer<typeof DocumentTypeSchema>;
export type Urgency = z.infer<typeof UrgencySchema>;
export type Charges = z.infer<typeof ChargesSchema>;
export type Party = z.infer<typeof PartySchema>;
export type StatusHistoryEntry = z.infer<typeof StatusHistoryEntrySchema>;
export type RejectReason = z.infer<typeof RejectReasonSchema>;
export type DocumentBudget = z.infer<typeof DocumentBudgetSchema>;
export type PaymentDocument = z.infer<typeof PaymentDocumentSchema>;
export type DraftResult = z.infer<typeof DraftResultSchema>;
export type SignAction = z.infer<typeof SignActionSchema>;
export type SignRequest = z.infer<typeof SignRequestSchema>;
export type SignResult = z.infer<typeof SignResultSchema>;
export type RevokeResult = z.infer<typeof RevokeResultSchema>;
export type Schedule = z.infer<typeof ScheduleSchema>;
export type PaymentDraft = z.infer<typeof PaymentDraftSchema>;
export type ScheduleDraft = z.infer<typeof ScheduleDraftSchema>;
export type DateRange = z.infer<typeof DateRangeSchema>;
export type StatementQuery = z.infer<typeof StatementQuerySchema>;
export type InvoiceQuery = z.infer<typeof InvoiceQuerySchema>;
export type DocumentQuery = z.infer<typeof DocumentQuerySchema>;
