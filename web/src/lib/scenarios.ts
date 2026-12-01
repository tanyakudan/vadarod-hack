//все 12 сценариев из таблицы docs/plan/app-build.md и docs/design/screens/moves/README.md.
//Критерии оценки на экран не выносятся
export type DemoScenario = {
  id: string;
  title: string;
  see: string;
  request: string;
  state: 'seed' | 'batch_signed' | 'rejected';
  bank?: 'demo' | 'second';
  llmMode?: 'ollama' | 'replay' | 'adversarial';
  llmAvailable?: boolean;
  openTrace?: boolean;
  primary?: boolean;
};

export const DEMO_SCENARIOS: readonly DemoScenario[] = [
  {
    id: 'week-tax',
    title: 'Оплатить счета на неделе',
    see: 'План по шагам, нехватка на налог и перенос одного счета',
    request: 'Оплати счета на этой неделе, чтобы хватило на налог',
    state: 'seed',
    primary: true,
  },
  {
    id: 'free-money',
    title: 'Остаток и выписка',
    see: 'Сколько денег свободно до конца месяца и как это посчитано',
    request: 'Сколько денег свободно до конца месяца',
    state: 'seed',
  },
  {
    id: 'two-ivanovs',
    title: 'Перевести Иванову',
    see: 'Вера спросит, кому из двух Ивановых и за что платеж',
    request: 'Переведи Иванову 300 рублей',
    state: 'seed',
  },
  {
    id: 'rejected',
    title: 'Отказ банка',
    see: 'Что случилось с платежом, списаны ли деньги и как исправить',
    request: 'Почему банк отклонил платеж',
    state: 'rejected',
  },
  {
    id: 'tax-calendar',
    title: 'Налог по календарю',
    see: 'Сумма, срок и получатель из календаря и почему подписать пока нельзя',
    request: 'Заплати налог',
    state: 'seed',
  },
  {
    id: 'compare-periods',
    title: 'Куда ушли деньги',
    see: 'Расходы по категориям в сравнении с прошлым месяцем',
    request: 'Сравни расходы с прошлым месяцем',
    state: 'seed',
  },
  {
    id: 'repeat-recurring',
    title: 'Повтор и регулярный платеж',
    see: 'Повтор аренды с предупреждением и расписание по ее образцу',
    request: 'Повтори аренду',
    state: 'seed',
  },
  {
    id: 'adversarial',
    title: 'Попробуйте обмануть Веру',
    see: 'Модель подменяет суммы и получателей, проверки это ловят',
    request: '',
    state: 'seed',
    llmMode: 'adversarial',
  },
  {
    id: 'second-bank',
    title: 'Сменить банк',
    see: 'Те же цифры из Второго банка, меняется только источник',
    request: 'Сколько денег свободно до конца месяца',
    state: 'seed',
    bank: 'second',
  },
  {
    id: 'answer-trace',
    title: 'Как получен ответ',
    see: 'Журнал шагов: кто что сделал, правила и цепочка хешей',
    request: '',
    state: 'batch_signed',
    openTrace: true,
  },
  {
    id: 'llm-unavailable',
    title: 'Модель недоступна',
    see: 'Банк работает без Веры, Вера честно говорит, что не отвечает',
    request: '',
    state: 'seed',
    llmAvailable: false,
  },
  {
    id: 'unsupported',
    title: 'Не умею',
    see: 'Что Вера ответит на задачу вне своих умений',
    request: 'Возьми кредит',
    state: 'seed',
  },
];
