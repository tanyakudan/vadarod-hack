//схемы запросов и ответов HTTP API Демобанка, contracts/bank-api.md, разделы 1 и 4. Банк и шлюз
//берут их отсюда, поэтому формат на обоих концах один. Типы данных – из @vera/domain
import { z } from 'zod';
import {
  AccountSchema,
  BalanceSchema,
  CounterpartySchema,
  DocumentId,
  DraftResultSchema,
  InvoiceSchema,
  PaymentDocumentSchema,
  PaymentDraftSchema,
  RevokeResultSchema,
  ScheduleDraftSchema,
  ScheduleSchema,
  SignActionSchema,
  SignRequestSchema,
  SignResultSchema,
  StatementSchema,
  TaxItemSchema,
} from '@vera/domain';

//у всех ошибок одна форма, раздел 1, «Ответ с ошибкой». Код проверяет шлюз: неизвестный код – сбой банка
export const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string().optional(),
    ruleRef: z.string().optional(),
    details: z.record(z.string(), z.json()).optional(),
  }),
});

const itemsOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });

export const DemoResponses = {
  account: AccountSchema,
  balance: BalanceSchema,
  statement: StatementSchema,
  counterparties: itemsOf(CounterpartySchema),
  invoices: itemsOf(InvoiceSchema),
  taxCalendar: itemsOf(TaxItemSchema),
  draft: DraftResultSchema,
  document: PaymentDocumentSchema,
  documents: itemsOf(PaymentDocumentSchema),
  signRequest: SignRequestSchema,
  signResult: SignResultSchema,
  revokeResult: RevokeResultSchema,
  schedule: ScheduleSchema,
  schedules: itemsOf(ScheduleSchema),
};

export const DemoRequests = {
  draft: PaymentDraftSchema,
  //раздел 4.11: хеши фиксируются в момент, когда человек нажал «Подписать»
  signRequest: z.object({
    action: SignActionSchema,
    documents: z.array(z.object({ id: DocumentId, hash: z.string().min(1) })).min(1),
  }),
  //раздел 4.12, длина кода – решение продукта (В-19), поэтому здесь только «цифры»
  confirm: z.object({ code: z.string().regex(/^\d+$/) }),
  schedule: ScheduleDraftSchema,
};

//заголовки Демобанка, раздел 1, «Заголовки»
export const DEMO_HEADERS = {
  requestId: 'X-Request-Id',
  idempotencyKey: 'Idempotency-Key',
  sandboxId: 'X-Sandbox-Id',
} as const;
