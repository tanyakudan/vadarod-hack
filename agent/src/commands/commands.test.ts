import { describe, expect, test } from 'vitest';
import {
  buildOllamaTools,
  COMMAND_NAMES,
  requiresDoubleParse,
  validatePlanCalls,
} from './index.ts';

describe('схемы команд Веры, contracts/commands.md, разделы 1-3', () => {
  test('все 14 инструментов собираются через z.toJSONSchema с additionalProperties: false', () => {
    const tools = buildOllamaTools();
    expect(tools).toHaveLength(14);
    expect(tools.map((t) => t.function.name)).toEqual(COMMAND_NAMES);
    for (const tool of tools) {
      expect(tool.function.parameters.type).toBe('object');
      expect(tool.function.parameters.additionalProperties).toBe(false);
    }
  });

  test('валидный вызов проходит, лишнее поле signed, пустая строка и неизвестная команда отклоняются', () => {
    const valid = validatePlanCalls([
      {
        command: 'draft_payment',
        args: {
          to: '{{CP_1}}',
          amount: '300',
          currency: 'BYN',
          purpose: 'за доставку',
          invoice: null,
          date: null,
        },
      },
    ]);
    expect(valid.ok).toBe(true);

    const extraField = validatePlanCalls([
      {
        command: 'draft_batch',
        args: {
          period: null,
          invoices: ['17', '21'],
          counterparty: null,
          keepTaxReserve: null,
          signed: true,
        },
      },
    ]);
    expect(extraField).toEqual({ ok: false, command: 'draft_batch', field: 'signed' });

    const emptyString = validatePlanCalls([
      {
        command: 'draft_payment',
        args: {
          to: '{{CP_1}}',
          amount: '',
          currency: null,
          purpose: null,
          invoice: null,
          date: null,
        },
      },
    ]);
    expect(emptyString).toEqual({ ok: false, command: 'draft_payment', field: 'amount' });

    const unknownCmd = validatePlanCalls([{ command: 'execute_payment', args: {} }]);
    expect(unknownCmd).toEqual({ ok: false, command: 'execute_payment', field: 'command' });
  });

  test('двойной разбор включен ровно для 6 команд с деньгами', () => {
    expect(requiresDoubleParse('draft_payment')).toBe(true);
    expect(requiresDoubleParse('draft_batch')).toBe(true);
    expect(requiresDoubleParse('draft_budget_payment')).toBe(true);
    expect(requiresDoubleParse('repeat_payment')).toBe(true);
    expect(requiresDoubleParse('draft_recurring')).toBe(true);
    expect(requiresDoubleParse('revoke_document')).toBe(true);
    expect(requiresDoubleParse('get_balance')).toBe(false);
    expect(requiresDoubleParse('get_statement')).toBe(false);
  });
});
