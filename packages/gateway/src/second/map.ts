//строки Второго банка → типы Веры. Каждая функция отдает объект, который потом проходит схему
//из @vera/domain: у Веры одинаковые гарантии, из какого бы банка ни пришли данные
import { z } from 'zod';
import {
  AccountSchema,
  BalanceSchema,
  CounterpartySchema,
  InternalError,
  InvoiceSchema,
  PaymentDocumentSchema,
  ScheduleSchema,
  StatementSchema,
  TaxItemSchema,
  sumMoney,
  type Account,
  type BankDay,
  type Counterparty,
  type DocumentType,
  type Invoice,
  type Operation,
  type PaymentDocument,
  type Schedule,
  type Statement,
  type StatusHistoryEntry,
  type TaxItem,
} from '@vera/domain';
import {
  DEMO_BANK_NAME,
  STATE_TO_STATUS,
  bankInfo,
  fromDecline,
  fromSecondDate,
  fromSecondPurposeCode,
  fromSecondSum,
  fromSecondTime,
  partyStatus,
  withPrefix,
} from './convert.ts';
import type {
  SecondAccount,
  SecondBalance,
  SecondBill,
  SecondBudgetItem,
  SecondPartner,
  SecondPayment,
  SecondStanding,
  SecondStatement,
  SecondStatementRow,
} from './schemas.ts';

type Row<T extends z.ZodType> = z.infer<T>;

//результат перевода проходит ту же схему, что и ответ Демобанка. Не прошел – ответ банка неверен
export function checked<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new InternalError({ details: { reason: 'response_schema' } });
  return parsed.data;
}

export function mapAccount(
  row: Row<typeof SecondAccount>,
  accountId: string,
  bankDay: BankDay,
): Account {
  return checked(AccountSchema, {
    id: accountId,
    iban: row.iban,
    currency: fromSecondSum('0.00', row.ccy).currency,
    owner: {
      status: partyStatus(row.owner_type),
      name: row.owner_name,
      fullName: row.owner_fio,
      unp: row.owner_unp,
    },
    bank: bankInfo(row.bic, row.bank_name),
    historyStart: fromSecondDate(row.opened),
    bankDay,
  });
}

export function mapBalance(row: Row<typeof SecondBalance>, accountId: string) {
  return checked(BalanceSchema, {
    accountId,
    balance: fromSecondSum(row.amount, row.ccy),
    pending: fromSecondSum(row.hold, row.ccy),
    asOf: fromSecondTime(row.date),
  });
}

function mapOperation(row: Row<typeof SecondStatementRow>): Operation {
  return {
    id: withPrefix('op_', row.op_id),
    date: fromSecondDate(row.op_date),
    //D – дебет, деньги ушли; C – кредит, деньги пришли (раздел 1)
    direction: row.dc === 'D' ? 'outgoing' : 'incoming',
    amount: fromSecondSum(row.amount),
    counterpartyId: row.partner_id === null ? null : withPrefix('cp_', row.partner_id),
    purpose: row.details,
    category: row.category,
    documentId: row.doc_id === null ? null : withPrefix('d_', row.doc_id),
  };
}

//страницы уже прочитаны все: шапку берем с первой, строки – со всех (раздел 2.3)
export function mapStatement(pages: Row<typeof SecondStatement>[], accountId: string): Statement {
  const head = pages[0];
  if (!head) throw new InternalError({ details: { reason: 'second_statement_empty' } });
  return checked(StatementSchema, {
    accountId,
    from: fromSecondDate(head.date_from),
    to: fromSecondDate(head.date_to),
    historyStart: fromSecondDate(head.opened),
    openingBalance: fromSecondSum(head.saldo_in, head.ccy),
    closingBalance: fromSecondSum(head.saldo_out, head.ccy),
    //обороты по кредиту – деньги пришли, по дебету – ушли
    income: fromSecondSum(head.turnover_ct, head.ccy),
    expense: fromSecondSum(head.turnover_dt, head.ccy),
    operations: pages.flatMap((p) => p.rows).map(mapOperation),
  });
}

//период целиком раньше открытия счета: Второй банк отвечает ошибкой 2201, а Вера получает пустую
//выписку с датой начала истории, как у Демобанка (раздел 2.3, bank-api.md, раздел 4.3)
export function emptyStatement(
  accountId: string,
  from: string,
  to: string,
  historyStart: string,
): Statement {
  const zero = sumMoney([]);
  return checked(StatementSchema, {
    accountId,
    from,
    to,
    historyStart,
    openingBalance: null,
    closingBalance: null,
    income: zero,
    expense: zero,
    operations: [],
  });
}

export function mapPartner(row: Row<typeof SecondPartner>): Counterparty {
  const hasLast =
    row.last_pay_date !== null && row.last_pay_amount !== null && row.last_pay_doc !== null;
  return checked(CounterpartySchema, {
    id: withPrefix('cp_', row.partner_id),
    status: partyStatus(row.type),
    name: row.name,
    fullName: row.fio,
    unp: row.unp,
    iban: row.iban,
    bank: bankInfo(row.bic, row.bank_name),
    defaultPurposeCode: fromSecondPurposeCode(row.pay_kind, row.pay_sign, row.knp),
    paymentCount: row.pay_count,
    lastPayment: hasLast
      ? {
          date: fromSecondDate(row.last_pay_date ?? ''),
          amount: fromSecondSum(row.last_pay_amount ?? ''),
          documentId: withPrefix('d_', row.last_pay_doc ?? 0),
        }
      : null,
  });
}

//состояния счетов, раздел 2.5
const BILL_STATUS = {
  OPEN: 'unpaid',
  IN_PAYMENT: 'in_payment',
  PAID: 'paid',
  EXPECTED: 'expected',
  RECEIVED: 'received',
} as const;

export function mapBill(row: Row<typeof SecondBill>): Invoice {
  return checked(InvoiceSchema, {
    id: withPrefix('inv_', row.bill_id),
    number: row.bill_no,
    direction: row.kind === 'TO_PAY' ? 'payable' : 'receivable',
    counterpartyId: withPrefix('cp_', row.partner_id),
    amount: fromSecondSum(row.sum, row.ccy),
    dueDate: fromSecondDate(row.pay_till),
    status: BILL_STATUS[row.state],
    purpose: row.details,
    purposeCode: fromSecondPurposeCode(row.pay_kind, row.pay_sign, row.knp),
    documentIds: row.doc_ids.map((id) => withPrefix('d_', id)),
  });
}

//у получателя платежа в бюджет нет названия банка (вопрос в отчете С16). Знаем только демо-банк
function recipientBankName(bic: string): string {
  const bank = bankInfo(bic, DEMO_BANK_NAME);
  if (!bank.demo) throw new InternalError({ details: { reason: 'second_bank_name_missing' } });
  return bank.name;
}

export function mapBudgetItem(row: Row<typeof SecondBudgetItem>): TaxItem {
  return checked(TaxItemSchema, {
    id: withPrefix('tax_', row.item_id),
    name: row.title,
    amount: fromSecondSum(row.sum, row.ccy),
    dueDate: fromSecondDate(row.pay_till),
    status: row.state === 'TO_PAY' ? 'due' : 'paid',
    paidDate: row.paid_on === null ? null : fromSecondDate(row.paid_on),
    documentId: row.doc_id === null ? null : withPrefix('d_', row.doc_id),
    budget: {
      //получатель в бюджет – главное управление, юридическое лицо (01-platezhi/02, п. 9.1)
      beneficiary: {
        status: 'legal',
        name: row.recipient_name,
        unp: row.recipient_unp,
        iban: row.recipient_iban,
        bank: bankInfo(row.recipient_bic, recipientBankName(row.recipient_bic)),
      },
      budgetPaymentCode: row.kpb,
      operationTypeCode: row.op_type,
      purposeCode: fromSecondPurposeCode(row.pay_kind, row.pay_sign, row.knp),
      purpose: row.details,
    },
  });
}

const KIND_TO_TYPE: Record<Row<typeof SecondPayment>['kind'], DocumentType> = {
  PARTNER: 'counterparty',
  BILL: 'invoice',
  BUDGET: 'budget',
  COPY: 'repeat',
};
const URGENCY = { N: 'non_urgent', U: 'urgent', I: 'instant' } as const;

//log Второго банка – это и история статусов, и времена отметок банка (раздел 2.8)
function history(row: Row<typeof SecondPayment>) {
  const entries: StatusHistoryEntry[] = [];
  let from: StatusHistoryEntry['from'] = null;
  for (const item of row.log) {
    const to = STATE_TO_STATUS[item.state];
    entries.push({ from, to, at: fromSecondTime(item.at) });
    from = to;
  }
  const at = (status: StatusHistoryEntry['to']) => entries.find((e) => e.to === status)?.at ?? null;
  return { entries, at };
}

const optionalId = (prefix: string, id: number | null | undefined) =>
  id === null || id === undefined ? null : withPrefix(prefix, id);

export function mapPayment(row: Row<typeof SecondPayment>): PaymentDocument {
  const { entries, at } = history(row);
  return checked(PaymentDocumentSchema, {
    id: withPrefix('d_', row.doc_id),
    number: row.f21,
    date: fromSecondDate(row.doc_date),
    title: row.doc_title,
    type: KIND_TO_TYPE[row.kind],
    status: STATE_TO_STATUS[row.state],
    invoiceId: optionalId('inv_', row.bill_id),
    taxItemId: optionalId('tax_', row.item_id),
    repeatOf: optionalId('d_', row.copy_of),
    scheduleId: optionalId('sch_', row.standing_id),
    batchId: row.group ?? null,
    urgency: URGENCY[row.urgency],
    amount: fromSecondSum(row.f32b.sum, row.f32b.ccy),
    amountInWords: row.sum_words,
    payer: {
      status: partyStatus(row.f50k.status),
      name: row.f50k.name,
      fullName: row.f50k.fio,
      unp: row.f50k.unp,
      iban: row.f50k.acc,
      bank: bankInfo(row.f52d.bic, row.f52d.name),
    },
    beneficiary: {
      //статуса бенефициара в поле 59 нет (вопрос в отчете С16): у ИП есть ФИО, у юридического лица нет,
      //Инструкция № 66, прил. 1, п. 4.2
      status: row.f59.fio === null ? 'legal' : 'ip',
      name: row.f59.name,
      fullName: row.f59.fio,
      unp: row.f59.inn,
      iban: row.f59.acc,
      bank: bankInfo(row.f57d.bic, row.f57d.name),
    },
    purpose: row.f70,
    purposeCode: fromSecondPurposeCode(row.pay_kind, row.pay_sign, row.knp),
    priority: row.queue,
    charges: row.f71a,
    valueDate: row.f32a_date === null ? null : fromSecondDate(row.f32a_date),
    //поля 26T и 77B идут вместе и только у платежа в бюджет (СПР, описание поля 77B)
    budget:
      row.kind === 'BUDGET'
        ? { budgetPaymentCode: row.f77b?.kpb ?? null, operationTypeCode: row.f26t }
        : null,
    bankReference: row.f20,
    createdAt: at('draft'),
    signedAt: at('signed'),
    sentAt: at('sent'),
    acceptedAt: at('accepted'),
    executedAt: at('executed'),
    rejectedAt: at('rejected'),
    revokedAt: at('revoked'),
    rejectReason: row.decline === null ? null : fromDecline(row.decline),
    hash: row.checksum,
    statusHistory: entries,
  });
}

export function mapStanding(row: Row<typeof SecondStanding>, accountId: string): Schedule {
  return checked(ScheduleSchema, {
    id: withPrefix('sch_', row.standing_id),
    status: row.state === 'ON' ? 'active' : 'stopped',
    accountId,
    counterpartyId: withPrefix('cp_', row.partner_id),
    amount: fromSecondSum(row.sum, row.ccy),
    //строки назначения у Второго банка идут одной строкой через \n (раздел 2.7)
    purpose: row.details.split('\n'),
    purposeCode: fromSecondPurposeCode(row.pay_kind, row.pay_sign, row.knp),
    dayOfMonth: row.day,
    nextDate: fromSecondDate(row.next),
    createdAt: fromSecondTime(row.created),
  });
}
