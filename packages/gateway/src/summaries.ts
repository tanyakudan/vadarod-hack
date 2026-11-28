//что из ответа банка попадает в журнал, одинаково для обоих банков: иначе «Как получен ответ»
//у Демобанка и у Второго банка выглядел бы по-разному
import {
  sumMoney,
  type Account,
  type DraftResult,
  type Invoice,
  type PaymentDocument,
  type Schedule,
  type Statement,
} from '@vera/domain';
import type { StepSummary } from './steps.ts';

//пусто – когда период целиком раньше начала истории (log-format.md, раздел 3, get_statement)
export function statementSummary(s: Statement): StepSummary {
  const output = {
    operations: s.operations.length,
    incomeKopecks: s.income.kopecks,
    expenseKopecks: s.expense.kopecks,
    historyStart: s.historyStart,
  };
  return s.openingBalance === null
    ? { output, result: 'empty', reason: 'before_history_start' }
    : { output };
}

export function invoiceSummary(items: Invoice[]): StepSummary {
  return {
    output: {
      invoiceIds: items.map((i) => i.id),
      totalKopecks: sumMoney(items.map((i) => i.amount)).kopecks,
    },
    result: items.length === 0 ? 'empty' : 'ok',
  };
}

//итог черновика – худшее из правил: block важнее warn, warn важнее ok
export function draftSummary(d: DraftResult): StepSummary {
  const results = d.checks.map((c) => c.result);
  const result = results.includes('block') ? 'block' : results.includes('warn') ? 'warn' : 'ok';
  return {
    output: {
      documentId: d.document.id,
      hash: d.hash,
      signable: d.signable,
      checks: d.checks.map((c) => ({ rule: c.rule, result: c.result, reason: c.reason })),
    },
    result,
  };
}

export function accountSummary(a: Account): StepSummary {
  return { output: { accountId: a.id, historyStart: a.historyStart } };
}

export function scheduleListSummary(items: Schedule[]): StepSummary {
  return {
    output: { scheduleIds: items.map((s) => s.id), statuses: items.map((s) => s.status) },
    result: items.length === 0 ? 'empty' : 'ok',
  };
}

export function documentSummary(d: PaymentDocument): StepSummary {
  return { output: { status: d.status, rejectCode: d.rejectReason?.code ?? null } };
}
