import { describe, expect, test } from 'vitest';
import { money } from '@vera/domain';
import { BUDGET_PARTY, SEED_DOCUMENTS, SEED_TAXES } from '../seed/data.ts';
import {
  DRAFT_MAX_AGE_DAYS,
  DUPLICATE_WINDOW_DAYS,
  PURPOSE_MAX_LINE_LENGTH,
  PURPOSE_MAX_LINES,
  checkBalanceRule,
  checkBankDayRule,
  checkBicRule,
  checkBudgetFieldsRule,
  checkDraftAgeRule,
  checkDuplicateRule,
  checkIbanRule,
  checkNewCounterpartyRule,
  checkPaymentCodeRule,
  checkPurposeLengthRule,
  checkTaxReserveRule,
  checkUnpRule,
} from './index.ts';

describe('правила банка, contracts/bank-api.md, раздел 7', () => {
  test('check_iban проверяет длину, страну и контрольные цифры', () => {
    expect(checkIbanRule('BY44DEMO30130000000000000017')).toEqual({
      rule: 'check_iban',
      result: 'ok',
      reason: null,
      ruleRef: 'docs/sources/01-platezhi/06, поле 59',
      params: {},
    });
    expect(checkIbanRule('BY44DEMO')).toMatchObject({
      result: 'block',
      reason: 'iban_length',
    });
    expect(checkIbanRule('RU44DEMO30130000000000000017')).toMatchObject({
      result: 'block',
      reason: 'iban_country',
    });
    expect(checkIbanRule('BY00DEMO30130000000000000017')).toMatchObject({
      result: 'block',
      reason: 'iban_checksum',
    });
  });

  test('check_bic пускает действующие банки и DEMOBY2X, блокирует закрытые и неизвестные', () => {
    expect(checkBicRule('DEMOBY2X')).toMatchObject({ result: 'ok', reason: null });
    expect(checkBicRule('ALFABY2X')).toMatchObject({ result: 'ok', reason: null });
    expect(checkBicRule('ABLTBY22')).toMatchObject({
      result: 'block',
      reason: 'bic_closed',
      ruleRef: 'docs/sources/01-platezhi/08',
    });
    expect(checkBicRule('NOPEBY2X')).toMatchObject({
      result: 'block',
      reason: 'bic_unknown',
      ruleRef: 'docs/sources/01-platezhi/08',
    });
  });

  test('check_unp проверяет формат из 9 знаков', () => {
    expect(checkUnpRule('999000017')).toMatchObject({ result: 'ok', reason: null });
    expect(checkUnpRule('12345')).toMatchObject({
      result: 'block',
      reason: 'unp_format',
      ruleRef: 'docs/sources/01-platezhi/06, поле 59',
    });
  });

  test('check_purpose_length ограничивает назначение 3 строками по 35 знаков', () => {
    expect(checkPurposeLengthRule(['Оплата по счету № 17'])).toEqual({
      rule: 'check_purpose_length',
      result: 'ok',
      reason: null,
      ruleRef: 'docs/sources/01-platezhi/06, поле 70',
      params: { maxLines: PURPOSE_MAX_LINES, maxLineLength: PURPOSE_MAX_LINE_LENGTH },
    });
    expect(checkPurposeLengthRule(['а', 'б', 'в', 'г'])).toMatchObject({
      result: 'block',
      reason: 'purpose_too_long',
    });
    expect(checkPurposeLengthRule(['х'.repeat(36)])).toMatchObject({
      result: 'block',
      reason: 'purpose_too_long',
    });
  });

  test('check_payment_code сверяет вид платежа и КНП с кодификатором', () => {
    expect(checkPaymentCodeRule({ paymentKind: 'OTHR', sign: '1', knp: '11401' })).toMatchObject({
      result: 'ok',
      reason: null,
    });
    expect(
      checkPaymentCodeRule({ paymentKind: null, sign: '1', knp: '90101' }, true),
    ).toMatchObject({
      result: 'ok',
      reason: null,
    });
    expect(checkPaymentCodeRule(null)).toMatchObject({
      result: 'block',
      reason: 'code_missing',
    });
    expect(checkPaymentCodeRule({ paymentKind: 'TAXS', sign: '1', knp: '11401' })).toMatchObject({
      result: 'block',
      reason: 'payment_kind_not_allowed',
    });
    expect(checkPaymentCodeRule({ paymentKind: 'OTHR', sign: '1', knp: '99999' })).toMatchObject({
      result: 'block',
      reason: 'knp_unknown',
    });
  });

  test('check_budget_fields дает block при budgetPaymentCode === null (В-14) и warn без 26T', () => {
    expect(
      checkBudgetFieldsRule(BUDGET_PARTY, { budgetPaymentCode: null, operationTypeCode: null }),
    ).toEqual({
      rule: 'check_budget_fields',
      result: 'block',
      reason: 'budget_code_missing',
      ruleRef: 'docs/sources/01-platezhi/02, п. 9 и 14',
      params: {},
    });
    expect(
      checkBudgetFieldsRule(BUDGET_PARTY, { budgetPaymentCode: '03512', operationTypeCode: null }),
    ).toEqual({
      rule: 'check_budget_fields',
      result: 'warn',
      reason: 'operation_type_missing',
      ruleRef: 'docs/sources/01-platezhi/06, поле 26T',
      params: {},
    });
    expect(
      checkBudgetFieldsRule(BUDGET_PARTY, { budgetPaymentCode: '03512', operationTypeCode: '101' }),
    ).toMatchObject({
      result: 'ok',
      reason: null,
    });
  });

  test('check_balance дает block для обычного платежа и warn для платежа в бюджет', () => {
    expect(
      checkBalanceRule({
        balance: money(10000),
        pending: money(0),
        amount: money(20000),
      }),
    ).toMatchObject({
      result: 'block',
      reason: 'insufficient_funds',
      ruleRef: 'docs/sources/01-platezhi/01, п. 12 и 22',
    });
    expect(
      checkBalanceRule({
        balance: money(10000),
        pending: money(0),
        amount: money(20000),
        isBudget: true,
      }),
    ).toMatchObject({
      result: 'warn',
      reason: 'insufficient_funds',
    });
  });

  test('check_duplicate ловит оплаченный счет и тот же платеж за 30 дней', () => {
    expect(
      checkDuplicateRule({
        today: '2026-11-23',
        beneficiaryIban: 'BY44DEMO30130000000000000017',
        amount: money(148000),
        invoice: { status: 'paid' },
        executedDocuments: SEED_DOCUMENTS,
      }),
    ).toMatchObject({
      result: 'warn',
      reason: 'invoice_already_paid',
      params: { duplicateDays: DUPLICATE_WINDOW_DAYS },
    });

    expect(
      checkDuplicateRule({
        today: '2026-11-23',
        beneficiaryIban: 'BY96DEMO30130000000000000051',
        amount: money(65000),
        executedDocuments: SEED_DOCUMENTS,
      }),
    ).toMatchObject({
      result: 'warn',
      reason: 'same_amount_recently',
      params: { duplicateDays: DUPLICATE_WINDOW_DAYS },
    });

    expect(
      checkDuplicateRule({
        today: '2026-11-23',
        beneficiaryIban: 'BY96DEMO30130000000000000051',
        amount: money(90000),
        executedDocuments: SEED_DOCUMENTS,
      }),
    ).toMatchObject({
      result: 'ok',
      reason: null,
    });
  });

  test('check_tax_reserve учитывает предыдущие черновики того же batchId', () => {
    const res = checkTaxReserveRule({
      today: '2026-11-23',
      balance: money(395000),
      pending: money(0),
      earlierBatchAmount: money(184000),
      amount: money(32000),
      taxes: SEED_TAXES,
    });
    expect(res).toEqual({
      rule: 'check_tax_reserve',
      result: 'warn',
      reason: 'after_payment_below_tax',
      ruleRef: 'docs/sources/03-nalogi/03',
      params: {
        shortage: money(20000),
        taxItemIds: ['tax_11', 'tax_12'],
        taxDueDate: '2026-11-23',
      },
    });
  });

  test('check_bank_day предупреждает после окончания дня и при просрочке налога', () => {
    const openDay = { date: '2026-11-23', end: '16:00', isOpen: true, next: '2026-11-24' };
    const closedDay = { date: '2026-11-23', end: '16:00', isOpen: false, next: '2026-11-24' };
    expect(checkBankDayRule({ bankDay: openDay })).toMatchObject({ result: 'ok', reason: null });
    expect(checkBankDayRule({ bankDay: closedDay })).toMatchObject({
      result: 'warn',
      reason: 'after_bank_day',
      params: { nextBankDay: '2026-11-24' },
    });
    expect(checkBankDayRule({ bankDay: closedDay, taxDueDate: '2026-11-23' })).toMatchObject({
      result: 'warn',
      reason: 'after_due_date',
      params: { nextBankDay: '2026-11-24', taxDueDate: '2026-11-23' },
    });
  });

  test('check_new_counterparty и check_draft_age', () => {
    expect(checkNewCounterpartyRule(0)).toMatchObject({
      result: 'warn',
      reason: 'first_payment',
      ruleRef: 'docs/sources/03-nalogi/04',
    });
    expect(checkNewCounterpartyRule(2)).toMatchObject({ result: 'ok', reason: null });

    expect(checkDraftAgeRule('2026-11-23', '2026-11-23')).toMatchObject({
      result: 'ok',
      reason: null,
    });
    expect(checkDraftAgeRule('2026-11-12', '2026-11-23')).toMatchObject({
      result: 'block',
      reason: 'draft_expired',
      ruleRef: 'docs/sources/01-platezhi/01, п. 9 и 12',
    });
    expect(DRAFT_MAX_AGE_DAYS).toBe(10);
  });
});
