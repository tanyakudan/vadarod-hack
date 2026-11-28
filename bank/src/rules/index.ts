//правила банка: чистые функции по contracts/bank-api.md, раздел 7, и AGENTS.md, правила 4 и 5.
//У каждого правила свой источник из packages/domain/src/rules.ts (ruleRefFor) и тест
import {
  addDays,
  checkIban,
  checkUnp,
  endOfMonth,
  money,
  ruleRefFor,
  sumMoney,
  type BankDay,
  type DocumentBudget,
  type Invoice,
  type Money,
  type Party,
  type PaymentDocument,
  type PurposeCode,
  type RuleCheck,
  type RuleName,
  type RuleParam,
  type RuleResult,
  type TaxItem,
} from '@vera/domain';
import { ACTIVE_BICS, BUDGET_PAYMENT_KINDS, CLOSED_BICS, KNP_CODES } from './catalogs.ts';

//источник: СПР 2.02-2-2018, поле 70, формат 35x [3*35x]. Берем 3 строки, а не 4, пока не сверим на лекции (В-2)
export const PURPOSE_MAX_LINES = 3;
export const PURPOSE_MAX_LINE_LENGTH = 35;
//источник: Инструкция № 66, п. 9: документ представляют в банк не позднее 10 дней после оформления
export const DRAFT_MAX_AGE_DAYS = 10;
//источник не найден, сверить на лекции: окно для проверки дублей (В-18)
export const DUPLICATE_WINDOW_DAYS = 30;

function makeRuleCheck(
  rule: RuleName,
  result: RuleResult,
  reason: string | null = null,
  params: Record<string, RuleParam> = {},
): RuleCheck {
  return {
    rule,
    result,
    reason,
    ruleRef: ruleRefFor(rule, reason),
    params,
  };
}

//источник: docs/sources/01-platezhi/06, поле 59, и docs/sources/01-platezhi/03, раздел 4 (модуль 97, В-10)
export function checkIbanRule(iban: string): RuleCheck {
  const res = checkIban(iban);
  return res.ok
    ? makeRuleCheck('check_iban', 'ok')
    : makeRuleCheck('check_iban', 'block', res.reason);
}

//источник: docs/sources/01-platezhi/08, Справочник БИК банков Беларуси + DEMOBY2X как демо
export function checkBicRule(bic: string): RuleCheck {
  if (CLOSED_BICS.has(bic)) return makeRuleCheck('check_bic', 'block', 'bic_closed');
  if (!ACTIVE_BICS.has(bic)) return makeRuleCheck('check_bic', 'block', 'bic_unknown');
  return makeRuleCheck('check_bic', 'ok');
}

//источник: docs/sources/01-platezhi/06, поле 59, формат 9c (В-11)
export function checkUnpRule(unp: string): RuleCheck {
  const res = checkUnp(unp);
  return res.ok
    ? makeRuleCheck('check_unp', 'ok')
    : makeRuleCheck('check_unp', 'block', res.reason);
}

//источник: docs/sources/01-platezhi/06, поле 70, формат 35x [3*35x] (В-2)
export function checkPurposeLengthRule(purpose: readonly string[]): RuleCheck {
  const params = { maxLines: PURPOSE_MAX_LINES, maxLineLength: PURPOSE_MAX_LINE_LENGTH };
  const tooManyLines = purpose.length === 0 || purpose.length > PURPOSE_MAX_LINES;
  const lineTooLong = purpose.some((line) => [...line].length > PURPOSE_MAX_LINE_LENGTH);
  return tooManyLines || lineTooLong
    ? makeRuleCheck('check_purpose_length', 'block', 'purpose_too_long', params)
    : makeRuleCheck('check_purpose_length', 'ok', null, params);
}

//источник: docs/sources/01-platezhi/07, разделы 3-4 и приложение к Кодификатору назначения платежа
export function checkPaymentCodeRule(code: PurposeCode | null, isBudget = false): RuleCheck {
  if (!code || !code.knp || (code.sign !== '0' && code.sign !== '1')) {
    return makeRuleCheck('check_payment_code', 'block', 'code_missing');
  }
  if (isBudget) {
    //у платежа в бюджет вид платежа пуст до ответа на В-16 или один из TAXS, VATX, WHLD, TREA, GOVT
    if (code.paymentKind !== null && !BUDGET_PAYMENT_KINDS.has(code.paymentKind)) {
      return makeRuleCheck('check_payment_code', 'block', 'payment_kind_not_allowed');
    }
  } else {
    if (code.paymentKind === null) {
      return makeRuleCheck('check_payment_code', 'block', 'code_missing');
    }
    if (code.paymentKind !== 'OTHR') {
      return makeRuleCheck('check_payment_code', 'block', 'payment_kind_not_allowed');
    }
  }
  if (!KNP_CODES.has(code.knp)) {
    return makeRuleCheck('check_payment_code', 'block', 'knp_unknown');
  }
  return makeRuleCheck('check_payment_code', 'ok');
}

//источник: docs/sources/01-platezhi/02, п. 9 и 14 (бенефициар и код платежа в бюджет, В-14),
//и docs/sources/01-platezhi/06, поле 26T (код типа операции, В-15)
export function checkBudgetFieldsRule(
  beneficiary: Pick<Party, 'name' | 'iban' | 'unp'> | null,
  budget: DocumentBudget | null,
): RuleCheck {
  if (
    !beneficiary ||
    !beneficiary.name.trim() ||
    !checkIban(beneficiary.iban).ok ||
    !checkUnp(beneficiary.unp).ok
  ) {
    return makeRuleCheck('check_budget_fields', 'block', 'budget_beneficiary_missing');
  }
  if (!budget || !budget.budgetPaymentCode || !/^\d{5}$/.test(budget.budgetPaymentCode)) {
    return makeRuleCheck('check_budget_fields', 'block', 'budget_code_missing');
  }
  if (!budget.operationTypeCode || budget.operationTypeCode.length !== 3) {
    return makeRuleCheck('check_budget_fields', 'warn', 'operation_type_missing');
  }
  return makeRuleCheck('check_budget_fields', 'ok');
}

//источник: docs/sources/01-platezhi/01, п. 12 и 22. Платеж в бюджет при нехватке денег дает warn
export function checkBalanceRule(input: {
  balance: Money;
  pending: Money;
  earlierBatchAmount?: Money;
  amount: Money;
  isBudget?: boolean;
}): RuleCheck {
  const earlier = input.earlierBatchAmount?.kopecks ?? 0;
  const available = input.balance.kopecks - input.pending.kopecks - earlier;
  if (available < input.amount.kopecks) {
    return makeRuleCheck('check_balance', input.isBudget ? 'warn' : 'block', 'insufficient_funds');
  }
  return makeRuleCheck('check_balance', 'ok');
}

//источник не найден, сверить на лекции (В-18): тот же получатель и сумма за 30 дней или счет уже оплачен
export function checkDuplicateRule(input: {
  today: string;
  beneficiaryIban: string;
  amount: Money;
  invoice?: Pick<Invoice, 'status'> | null;
  executedDocuments: readonly Pick<PaymentDocument, 'date' | 'amount' | 'beneficiary'>[];
}): RuleCheck {
  const params = { duplicateDays: DUPLICATE_WINDOW_DAYS };
  if (input.invoice && (input.invoice.status === 'paid' || input.invoice.status === 'in_payment')) {
    return makeRuleCheck('check_duplicate', 'warn', 'invoice_already_paid', params);
  }
  const windowStart = addDays(input.today, -DUPLICATE_WINDOW_DAYS);
  const hasRecentSame = input.executedDocuments.some(
    (doc) =>
      doc.beneficiary.iban === input.beneficiaryIban &&
      doc.amount.kopecks === input.amount.kopecks &&
      doc.date >= windowStart &&
      doc.date <= input.today,
  );
  return hasRecentSame
    ? makeRuleCheck('check_duplicate', 'warn', 'same_amount_recently', params)
    : makeRuleCheck('check_duplicate', 'ok', null, params);
}

//источник: docs/sources/03-nalogi/03 (календарь бухгалтера, сроки с переносом с выходного)
export function checkTaxReserveRule(input: {
  today: string;
  balance: Money;
  pending: Money;
  earlierBatchAmount?: Money;
  amount: Money;
  taxes: readonly TaxItem[];
  excludeTaxItemId?: string | null;
}): RuleCheck {
  const monthEnd = endOfMonth(input.today);
  const dueTaxes = input.taxes
    .filter(
      (t) =>
        t.status === 'due' &&
        t.dueDate <= monthEnd &&
        (input.excludeTaxItemId === undefined || t.id !== input.excludeTaxItemId),
    )
    .sort(
      (a, b) =>
        a.dueDate.localeCompare(b.dueDate) ||
        Number(a.id.replace(/^tax_/, '')) - Number(b.id.replace(/^tax_/, '')),
    );
  if (dueTaxes.length === 0) return makeRuleCheck('check_tax_reserve', 'ok');
  const reserve = sumMoney(dueTaxes.map((t) => t.amount)).kopecks;
  const earlier = input.earlierBatchAmount?.kopecks ?? 0;
  const free = input.balance.kopecks - input.pending.kopecks - earlier;
  const after = free - input.amount.kopecks;
  if (free >= input.amount.kopecks && after < reserve) {
    const shortage = money(reserve - Math.max(after, 0));
    return makeRuleCheck('check_tax_reserve', 'warn', 'after_payment_below_tax', {
      shortage,
      taxItemIds: dueTaxes.map((t) => t.id),
      taxDueDate: dueTaxes[0]?.dueDate ?? input.today,
    });
  }
  return makeRuleCheck('check_tax_reserve', 'ok');
}

//источник: docs/sources/02-sdbo/13, п. 4.11 (исполнение документов после окончания банковского дня, В-21)
export function checkBankDayRule(input: {
  bankDay: BankDay;
  taxDueDate?: string | null;
}): RuleCheck {
  if (input.bankDay.isOpen) return makeRuleCheck('check_bank_day', 'ok');
  if (input.taxDueDate && input.bankDay.next > input.taxDueDate) {
    return makeRuleCheck('check_bank_day', 'warn', 'after_due_date', {
      nextBankDay: input.bankDay.next,
      taxDueDate: input.taxDueDate,
    });
  }
  return makeRuleCheck('check_bank_day', 'warn', 'after_bank_day', {
    nextBankDay: input.bankDay.next,
    ...(input.taxDueDate ? { taxDueDate: input.taxDueDate } : {}),
  });
}

//источник: docs/sources/03-nalogi/04, памятка о проверке контрагента перед первым платежом
export function checkNewCounterpartyRule(executedPaymentCount: number): RuleCheck {
  return executedPaymentCount === 0
    ? makeRuleCheck('check_new_counterparty', 'warn', 'first_payment')
    : makeRuleCheck('check_new_counterparty', 'ok');
}

//источник: docs/sources/01-platezhi/01, п. 9 и 12: срок представления документа в банк – до 10 дней
export function checkDraftAgeRule(documentDate: string, today: string): RuleCheck {
  const maxDate = addDays(documentDate, DRAFT_MAX_AGE_DAYS);
  return today > maxDate
    ? makeRuleCheck('check_draft_age', 'block', 'draft_expired')
    : makeRuleCheck('check_draft_age', 'ok');
}

export type DraftRuleContext = {
  doc: PaymentDocument;
  today: string;
  bankDay: BankDay;
  balance: Money;
  pending: Money;
  earlierBatchAmount: Money;
  invoice: Pick<Invoice, 'status'> | null;
  taxDueDate: string | null;
  taxes: readonly TaxItem[];
  executedDocuments: readonly Pick<PaymentDocument, 'date' | 'amount' | 'beneficiary'>[];
  counterpartyExecutedCount: number;
  includeDraftAge?: boolean;
};

//полный прогон правил при создании черновика и повторно при запросе кода подписи
export function evaluateDocumentRules(ctx: DraftRuleContext): RuleCheck[] {
  const isBudget = ctx.doc.type === 'budget' || ctx.doc.budget !== null;
  const checks: RuleCheck[] = [
    checkIbanRule(ctx.doc.beneficiary.iban),
    checkBicRule(ctx.doc.beneficiary.bank.bic),
    checkUnpRule(ctx.doc.beneficiary.unp),
    checkPurposeLengthRule(ctx.doc.purpose),
    checkPaymentCodeRule(ctx.doc.purposeCode, isBudget),
  ];
  if (isBudget) {
    checks.push(checkBudgetFieldsRule(ctx.doc.beneficiary, ctx.doc.budget));
  }
  checks.push(
    checkBalanceRule({
      balance: ctx.balance,
      pending: ctx.pending,
      earlierBatchAmount: ctx.earlierBatchAmount,
      amount: ctx.doc.amount,
      isBudget,
    }),
    checkDuplicateRule({
      today: ctx.today,
      beneficiaryIban: ctx.doc.beneficiary.iban,
      amount: ctx.doc.amount,
      invoice: ctx.invoice,
      executedDocuments: ctx.executedDocuments,
    }),
    checkTaxReserveRule({
      today: ctx.today,
      balance: ctx.balance,
      pending: ctx.pending,
      earlierBatchAmount: ctx.earlierBatchAmount,
      amount: ctx.doc.amount,
      taxes: ctx.taxes,
      excludeTaxItemId: ctx.doc.taxItemId,
    }),
  );
  if (!ctx.bankDay.isOpen) {
    checks.push(checkBankDayRule({ bankDay: ctx.bankDay, taxDueDate: ctx.taxDueDate }));
  }
  checks.push(checkNewCounterpartyRule(ctx.counterpartyExecutedCount));
  if (ctx.includeDraftAge) {
    checks.push(checkDraftAgeRule(ctx.doc.date, ctx.today));
  }
  return checks;
}
