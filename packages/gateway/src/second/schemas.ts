//формат Второго банка, contracts/second-bank-api.md: другие имена полей, суммы строкой, даты по-русски,
//свои статусы, ошибки числами и списки по страницам. Схемы проверяют ответ до того, как адаптер
//переведет его в типы Веры
import { z } from 'zod';

//сумма строкой с точкой и двумя знаками: "3950.00" (раздел 1, «Как адаптер приводит значения»)
export const SecondAmount = z.string().regex(/^\d+\.\d{2}$/);
export const SecondDate = z.string().regex(/^\d{2}\.\d{2}\.\d{4}$/);
export const SecondTime = z.string().regex(/^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}:\d{2}$/);
//валюту проверяет адаптер, а не схема: не 933 – это unsupported_currency, а не сломанный ответ
const Ccy = z.string();
const Num = z.int().nonnegative();

export const SecondError = z.object({
  err: z.object({ no: z.int(), text: z.string().optional(), tries: z.int().optional() }),
});

export const pageOf = <T extends z.ZodType>(row: T) =>
  z.object({ rows: z.array(row), page: z.int().min(1), pages: z.int().min(0) });

const purposeCode = {
  pay_kind: z.string().nullable(),
  pay_sign: z.enum(['0', '1']),
  knp: z.string(),
};

export const SecondAccount = z.object({
  iban: z.string(),
  ccy: Ccy,
  owner_type: z.enum(['IP', 'UL']),
  owner_name: z.string(),
  owner_fio: z.string().nullable(),
  owner_unp: z.string(),
  bic: z.string(),
  bank_name: z.string(),
  opened: SecondDate,
  //операционный день по часам банка (раздел 2.1)
  op_day: SecondDate,
  op_day_end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  op_day_open: z.boolean(),
  op_day_next: SecondDate,
});

export const SecondBalance = z.object({
  iban: z.string(),
  amount: SecondAmount,
  hold: SecondAmount,
  ccy: Ccy,
  date: SecondTime,
});

export const SecondStatementRow = z.object({
  op_id: Num,
  op_date: SecondDate,
  dc: z.enum(['D', 'C']),
  amount: SecondAmount,
  //без контрагента – null, как у Демобанка (bank-api.md, раздел 12.3)
  partner_id: Num.nullable(),
  details: z.string(),
  category: z.string(),
  doc_id: Num.nullable(),
});

export const SecondStatement = pageOf(SecondStatementRow).extend({
  iban: z.string(),
  date_from: SecondDate,
  date_to: SecondDate,
  opened: SecondDate,
  saldo_in: SecondAmount,
  saldo_out: SecondAmount,
  turnover_dt: SecondAmount,
  turnover_ct: SecondAmount,
  ccy: Ccy,
});

export const SecondPartner = z.object({
  partner_id: Num,
  type: z.enum(['IP', 'UL']),
  name: z.string(),
  fio: z.string().nullable(),
  unp: z.string(),
  iban: z.string(),
  bic: z.string(),
  bank_name: z.string(),
  pay_kind: z.string().nullable(),
  pay_sign: z.enum(['0', '1']).nullable(),
  knp: z.string().nullable(),
  pay_count: Num,
  last_pay_date: SecondDate.nullable(),
  last_pay_amount: SecondAmount.nullable(),
  last_pay_doc: Num.nullable(),
});

export const BILL_KINDS = ['TO_PAY', 'TO_RECEIVE'] as const;
export const BILL_STATES = ['OPEN', 'IN_PAYMENT', 'PAID', 'EXPECTED', 'RECEIVED'] as const;
export const SecondBill = z.object({
  bill_id: Num,
  bill_no: z.string().nullable(),
  kind: z.enum(BILL_KINDS),
  partner_id: Num,
  sum: SecondAmount,
  ccy: Ccy,
  pay_till: SecondDate,
  state: z.enum(BILL_STATES),
  details: z.string().nullable(),
  pay_kind: z.string().nullable(),
  pay_sign: z.enum(['0', '1']).nullable(),
  knp: z.string().nullable(),
  doc_ids: z.array(Num),
});

export const SecondBudgetItem = z.object({
  item_id: Num,
  title: z.string(),
  sum: SecondAmount,
  ccy: Ccy,
  pay_till: SecondDate,
  state: z.enum(['TO_PAY', 'PAID']),
  paid_on: SecondDate.nullable(),
  doc_id: Num.nullable(),
  recipient_name: z.string(),
  recipient_unp: z.string(),
  recipient_iban: z.string(),
  recipient_bic: z.string(),
  recipient_bank_name: z.string(),
  kpb: z.string().nullable(),
  op_type: z.string().nullable(),
  ...purposeCode,
  details: z.string(),
});

export const SecondValidation = z.object({
  rule: z.string(),
  level: z.enum(['INFO', 'WARN', 'ERROR']),
  code: z.string().nullable(),
  vars: z.record(z.string(), z.string()),
});

export const SecondCreatedPayment = z.object({
  doc_id: Num,
  doc_no: z.string(),
  doc_date: SecondDate,
  state: z.string(),
  checksum: z.string(),
  can_sign: z.boolean(),
  validation: z.array(SecondValidation),
});

export const PAYMENT_STATES = [
  'NEW',
  'SIGNED',
  'IN_BANK',
  'ACCEPTED',
  'DONE',
  'DECLINED',
  'RECALLED',
] as const;
export const PAYMENT_KINDS = ['PARTNER', 'BILL', 'BUDGET', 'COPY'] as const;

export const SecondPayment = z.object({
  doc_id: Num,
  doc_no: z.string(),
  doc_date: SecondDate,
  doc_title: z.string(),
  state: z.enum(PAYMENT_STATES),
  kind: z.enum(PAYMENT_KINDS),
  bill_id: Num.nullable(),
  item_id: Num.nullable(),
  copy_of: Num.nullable(),
  standing_id: Num.nullable(),
  //ссылки на источник документа есть у каждого, лишние – null (раздел 2.8)
  group: z.string().nullable(),
  urgency: z.enum(['N', 'U', 'I']),
  f20: z.string().nullable(),
  f21: z.string(),
  f32b: z.object({ ccy: Ccy, sum: SecondAmount }),
  sum_words: z.string(),
  f50k: z.object({
    acc: z.string(),
    status: z.enum(['IP', 'UL']),
    unp: z.string(),
    name: z.string(),
    fio: z.string().nullable(),
  }),
  f52d: z.object({ bic: z.string(), name: z.string() }),
  f57d: z.object({ bic: z.string(), name: z.string() }),
  f59: z.object({ acc: z.string(), inn: z.string(), name: z.string(), fio: z.string().nullable() }),
  f70: z.array(z.string()),
  pay_kind: z.string().nullable(),
  pay_sign: z.enum(['0', '1']).nullable(),
  knp: z.string().nullable(),
  queue: z.string().nullable(),
  f71a: z.string().nullable(),
  f32a_date: SecondDate.nullable(),
  f26t: z.string().nullable(),
  f77b: z
    .object({
      uno: z.string().nullable(),
      kpb: z.string().nullable(),
      unb: z.string().nullable(),
      unn: z.string().nullable(),
    })
    .nullable(),
  checksum: z.string(),
  decline: z.object({ no: z.int(), field: z.string().nullable() }).nullable(),
  log: z.array(z.object({ state: z.enum(PAYMENT_STATES), at: SecondTime })).min(1),
});

export const SecondOtp = z.object({
  otp_id: Num,
  op: z.enum(['SIGN', 'RECALL']),
  len: z.int().positive(),
  tries: z.int().nonnegative(),
  valid_till: SecondTime,
  total: SecondAmount,
  ccy: Ccy,
});

export const SecondOtpDone = z.object({
  done: z.boolean(),
  docs: z.array(z.object({ doc_id: Num, state: z.enum(PAYMENT_STATES), checksum: z.string() })),
});

//строка расписания в списке GET /v2/standing, раздел 2.11
export const SecondStanding = z.object({
  standing_id: Num,
  state: z.enum(['ON', 'OFF']),
  iban_from: z.string(),
  partner_id: Num,
  sum: SecondAmount,
  ccy: Ccy,
  details: z.string(),
  ...purposeCode,
  day: z.int().min(1).max(31),
  next: SecondDate,
  created: SecondTime,
});

export const SecondDeleted = z.object({ deleted: z.boolean() });
export const SecondStandingCreated = z.object({
  standing_id: Num,
  state: z.enum(['ON', 'OFF']),
  next: SecondDate,
});

//заголовки Второго банка, раздел 1. Песочницы у банков общие, поэтому X-Sandbox-Id тот же, что у Демобанка
export const SECOND_HEADERS = {
  requestId: 'X-Trace',
  idempotencyKey: 'Request-Key',
  sandboxId: 'X-Sandbox-Id',
} as const;

//размер страницы не больше 50 (раздел 1, «Списки»)
export const MAX_PAGE_SIZE = 50;
