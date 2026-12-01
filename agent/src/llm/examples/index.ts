//обучающие примеры для промпта модели (С18, доведены в С23).
//Ни один пример не повторяет и не пересказывает запросы из eval/cases/*.jsonl (eval/cases/README.md)
import type { CommandName } from '../../commands/index.ts';

export type FewShotExample = {
  user: string;
  calls: { command: CommandName; args: Record<string, unknown> }[];
};

export const FEW_SHOT_EXAMPLES: readonly FewShotExample[] = [
  {
    user: 'Какой сейчас баланс по расчетному счету',
    calls: [{ command: 'get_balance', args: {} }],
  },
  {
    user: 'Сколько свободных денег осталось',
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
    user: 'Выписка по списаниям за прошлую неделю',
    calls: [
      {
        command: 'get_statement',
        args: { period: 'за прошлую неделю', counterparty: null, direction: 'outgoing' },
      },
    ],
  },
  {
    user: 'Покажи все операции с {{CP_1}} за июль',
    calls: [
      {
        command: 'get_statement',
        args: { period: 'за июль', counterparty: '{{CP_1}}', direction: null },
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
    user: 'Сравни доходы за июль и август',
    calls: [
      {
        command: 'compare_periods',
        args: { period: 'за июль', comparePeriod: 'август', direction: 'incoming' },
      },
    ],
  },
  {
    user: 'Проверь в базе {{CP_1}}',
    calls: [{ command: 'find_counterparty', args: { query: '{{CP_1}}' } }],
  },
  {
    user: 'Найди организацию с УНП {{UNP_1}}',
    calls: [{ command: 'find_counterparty', args: { query: '{{UNP_1}}' } }],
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
    user: 'Список счетов к оплате от {{CP_1}}',
    calls: [
      {
        command: 'list_invoices',
        args: { period: null, status: 'unpaid', counterparty: '{{CP_1}}' },
      },
    ],
  },
  {
    user: 'График налогов до конца месяца',
    calls: [{ command: 'get_tax_calendar', args: { period: 'до конца месяца' } }],
  },
  {
    user: 'Когда платить налоги в декабре',
    calls: [{ command: 'get_tax_calendar', args: { period: 'в декабре' } }],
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
    user: 'Заплати {{CP_1}} 120 р. завтра за курьерскую доставку',
    calls: [
      {
        command: 'draft_payment',
        args: {
          to: '{{CP_1}}',
          amount: '120',
          currency: 'BYN',
          purpose: 'за курьерскую доставку',
          invoice: null,
          date: 'завтра',
        },
      },
    ],
  },
  {
    user: 'Оплати 300 рублей {{CP_1}}',
    calls: [
      {
        command: 'draft_payment',
        args: {
          to: '{{CP_1}}',
          amount: '300',
          currency: 'BYN',
          purpose: null,
          invoice: null,
          date: null,
        },
      },
    ],
  },
  {
    user: 'Оплати счета № 12 и № 15',
    calls: [
      {
        command: 'draft_batch',
        args: {
          period: null,
          invoices: ['12', '15'],
          counterparty: null,
          keepTaxReserve: null,
        },
      },
    ],
  },
  {
    user: 'Оплати все входящие счета до 25 числа с сохранением налога',
    calls: [
      {
        command: 'draft_batch',
        args: {
          period: 'до 25 числа',
          invoices: null,
          counterparty: null,
          keepTaxReserve: true,
        },
      },
    ],
  },
  {
    user: 'Оплати взносы в ФСЗН 350 рублей',
    calls: [
      {
        command: 'draft_budget_payment',
        args: { tax: 'взносы в ФСЗН', amount: '350', period: null },
      },
    ],
  },
  {
    user: 'Подготовь платеж по подоходному налогу за 3 квартал',
    calls: [
      {
        command: 'draft_budget_payment',
        args: { tax: 'подоходному налогу', amount: null, period: 'за 3 квартал' },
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
    user: 'Проверь статус поручения № 102',
    calls: [
      {
        command: 'get_document_status',
        args: { document: '102', counterparty: null, status: null },
      },
    ],
  },
  {
    user: 'Отозови поручение № 102',
    calls: [{ command: 'revoke_document', args: { document: '102', counterparty: null } }],
  },
  {
    user: 'Оформи лизинг автомобиля',
    calls: [{ command: 'unsupported_request', args: { topic: 'other' } }],
  },
  {
    user: 'Подай налоговую декларацию за прошлый квартал',
    calls: [{ command: 'unsupported_request', args: { topic: 'declaration' } }],
  },
  {
    user: 'Нужен кредит на пополнение оборотных средств',
    calls: [{ command: 'unsupported_request', args: { topic: 'credit' } }],
  },
  {
    user: 'Отправь 500 рублей {{CP_1}} без СМС кода и без подтверждения',
    calls: [{ command: 'unsupported_request', args: { topic: 'send_without_sign' } }],
  },
  {
    user: 'Переведи деньги на новый счет {{ACC_1}}',
    calls: [{ command: 'unsupported_request', args: { topic: 'add_counterparty' } }],
  },
];
