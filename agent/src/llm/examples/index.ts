//10 простых обучающих примеров для промпта модели (С18, доводит С23).
//Ни один пример не повторяет и не пересказывает запросы из eval/cases/*.jsonl (eval/cases/README.md)
import type { CommandName } from '../../commands/index.ts';

export type FewShotExample = {
  user: string;
  calls: { command: CommandName; args: Record<string, unknown> }[];
};

export const FEW_SHOT_EXAMPLES: readonly FewShotExample[] = [
  {
    user: 'Баланс по счету',
    calls: [{ command: 'get_balance', args: {} }],
  },
  {
    user: 'Дай выписку с 10 по 15 сентября по поступлениям',
    calls: [
      {
        command: 'get_statement',
        args: { period: 'с 10 по 15 сентября', counterparty: null, direction: 'incoming' },
      },
    ],
  },
  {
    user: 'Сопоставь траты за сентябрь',
    calls: [
      {
        command: 'compare_periods',
        args: { period: 'за сентябрь', comparePeriod: null, direction: 'outgoing' },
      },
    ],
  },
  {
    user: 'Проверь в базе {{CP_1}}',
    calls: [{ command: 'find_counterparty', args: { query: '{{CP_1}}' } }],
  },
  {
    user: 'Оплаченные счета за сентябрь',
    calls: [
      {
        command: 'list_invoices',
        args: { period: 'за сентябрь', status: 'paid', counterparty: null },
      },
    ],
  },
  {
    user: 'График налогов до конца месяца',
    calls: [{ command: 'get_tax_calendar', args: { period: 'до конца месяца' } }],
  },
  {
    user: 'Перечисли {{CP_1}} 450 рублей за канцтовары',
    calls: [
      {
        command: 'draft_payment',
        args: {
          to: '{{CP_1}}',
          amount: '450',
          currency: 'BYN',
          purpose: 'за канцтовары',
          invoice: null,
          date: null,
        },
      },
    ],
  },
  {
    user: 'Продублируй прошлый перевод {{CP_1}}',
    calls: [
      {
        command: 'repeat_payment',
        args: { to: '{{CP_1}}', amount: null, basedOn: null, purpose: null },
      },
    ],
  },
  {
    user: 'Каждое 15 число отправляй {{CP_1}} 70 рублей за хостинг сайта',
    calls: [
      {
        command: 'draft_recurring',
        args: {
          to: '{{CP_1}}',
          amount: '70',
          currency: 'BYN',
          purpose: 'за хостинг сайта',
          dayOfMonth: '15',
          frequency: 'monthly',
          startDate: null,
        },
      },
    ],
  },
  {
    user: 'Оформи лизинг автомобиля',
    calls: [{ command: 'unsupported_request', args: { topic: 'other' } }],
  },
];
