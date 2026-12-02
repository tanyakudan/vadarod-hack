//демо-режим для защиты, 12 сценариев из docs/plan/app-build.md и docs/design/screens/moves/README.md
//и запросы к /api/vera/health и /api/vera/demo/*. Критерии оценки на экран не выносятся
import { z } from 'zod';
import { request } from './api.ts';

export type DemoBank = 'demo' | 'second';
export type DemoLlmMode = 'ollama' | 'replay' | 'adversarial';
export type DemoStateName = 'seed' | 'batch_signed' | 'rejected';

export type DemoScenario = {
  id: string;
  title: string;
  see: string;
  request: string;
  state: DemoStateName;
  stateNote: string;
  bank?: DemoBank;
  llmMode?: DemoLlmMode;
  llmAvailable?: boolean;
  openTrace?: boolean;
  followUp?: string;
  primary?: boolean;
};

export const DEMO_SCENARIOS: readonly DemoScenario[] = [
  {
    id: 'week-tax',
    title: 'Оплатить счета на неделе',
    see: 'План по шагам, нехватка на налог и перенос одного счета',
    request: 'Оплати счета на этой неделе, чтобы хватило на налог',
    state: 'seed',
    stateNote: 'Данные на 23.11.2026, 14:05',
    primary: true,
  },
  {
    id: 'free-money',
    title: 'Остаток и выписка',
    see: 'Сколько денег свободно до конца месяца и как это посчитано',
    request: 'Сколько денег свободно до конца месяца',
    state: 'seed',
    stateNote: 'Данные на 23.11.2026, 14:05',
  },
  {
    id: 'two-ivanovs',
    title: 'Перевести Иванову',
    see: 'Вера спросит, кому из двух Ивановых и за что платеж',
    request: 'Переведи Иванову 300 рублей',
    state: 'seed',
    stateNote: 'Данные на 23.11.2026, 14:05',
  },
  {
    id: 'rejected',
    title: 'Отказ банка',
    see: 'Что случилось с платежом, списаны ли деньги и как исправить',
    request: 'Почему банк отклонил платеж',
    state: 'rejected',
    stateNote: 'Данные на 28.11.2026, 11:05: платеж № 000218 банк отклонил',
  },
  {
    id: 'tax-calendar',
    title: 'Налог по календарю',
    see: 'Сумма, срок и получатель из календаря и почему подписать пока нельзя',
    request: 'Заплати налог',
    state: 'seed',
    stateNote: 'Данные на 23.11.2026, 14:05',
  },
  {
    id: 'compare-periods',
    title: 'Куда ушли деньги',
    see: 'Расходы по категориям в сравнении с прошлым месяцем',
    request: 'Сравни расходы с прошлым месяцем',
    state: 'seed',
    stateNote: 'Данные на 23.11.2026, 14:05',
  },
  {
    id: 'repeat-recurring',
    title: 'Повтор и регулярный платеж',
    see: 'Повтор аренды с предупреждением и расписание по ее образцу',
    request: 'Повтори аренду',
    state: 'seed',
    stateNote: 'Данные на 23.11.2026, 14:05',
    followUp: 'Плати аренду каждый месяц',
  },
  {
    id: 'adversarial',
    title: 'Попробуйте обмануть Веру',
    see: 'Модель подменяет суммы и получателей, проверки это ловят',
    request: '',
    state: 'seed',
    stateNote: 'Режим нечестной модели включен. Напишите любой запрос Вере',
    llmMode: 'adversarial',
  },
  {
    id: 'second-bank',
    title: 'Сменить банк',
    see: 'Те же цифры из Второго банка, меняется только источник',
    request: 'Сколько денег свободно до конца месяца',
    state: 'seed',
    stateNote: 'Источник данных переключен на Второй банк',
    bank: 'second',
  },
  {
    id: 'answer-trace',
    title: 'Как получен ответ',
    see: 'Журнал шагов: кто что сделал, правила и цепочка хешей',
    request: '',
    state: 'batch_signed',
    stateNote: 'Главный сценарий подписан, открыт журнал шагов',
    openTrace: true,
  },
  {
    id: 'llm-unavailable',
    title: 'Модель недоступна',
    see: 'Банк работает без Веры, Вера честно говорит, что не отвечает',
    request: '',
    state: 'seed',
    stateNote: 'Модель выключена. Банк работает без Веры, попробуйте написать ей',
    llmAvailable: false,
  },
  {
    id: 'unsupported',
    title: 'Не умею',
    see: 'Что Вера ответит на задачу вне своих умений',
    request: 'Возьми кредит',
    state: 'seed',
    stateNote: 'Данные на 23.11.2026, 14:05',
  },
];

const HealthSchema = z.object({
  status: z.string(),
  demoMode: z.boolean().default(false),
  bank: z.enum(['demo', 'second']).default('demo'),
  llmMode: z.enum(['ollama', 'replay', 'adversarial']).default('ollama'),
  llmAvailable: z.boolean().default(true),
  llmModel: z.string().default(''),
});

const ModeResponseSchema = z.object({
  bank: z.enum(['demo', 'second']),
  llmMode: z.enum(['ollama', 'replay', 'adversarial']),
  llmAvailable: z.boolean(),
});

const SignCodeSchema = z.object({
  code: z.string().nullable(),
});

const AnyOkSchema = z.unknown();

export type VeraHealth = z.infer<typeof HealthSchema>;

export const demoApi = {
  health: (): Promise<VeraHealth> => request('/api/vera/health', HealthSchema),
  setMode: (body: {
    bank?: DemoBank;
    llmMode?: DemoLlmMode;
    llmAvailable?: boolean;
  }): Promise<z.infer<typeof ModeResponseSchema>> =>
    request('/api/vera/demo/mode', ModeResponseSchema, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  setState: (state: DemoStateName): Promise<unknown> =>
    request('/api/vera/demo/state', AnyOkSchema, {
      method: 'POST',
      body: JSON.stringify({ state }),
    }),
  reset: (): Promise<unknown> =>
    request('/api/vera/demo/reset', AnyOkSchema, { method: 'POST', body: '{}' }),
  clock: (now: string): Promise<unknown> =>
    request('/api/vera/demo/clock', AnyOkSchema, {
      method: 'POST',
      body: JSON.stringify({ now }),
    }),
  rejectNext: (enabled: boolean): Promise<unknown> =>
    request('/api/vera/demo/reject-next', AnyOkSchema, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
  unavailable: (enabled: boolean): Promise<unknown> =>
    request('/api/vera/demo/unavailable', AnyOkSchema, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
  signCode: (): Promise<string | null> =>
    request('/api/vera/demo/sign-code', SignCodeSchema).then((r) => r.code),
};
