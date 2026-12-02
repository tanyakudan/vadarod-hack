//каталог из 9 категорий и 44 банковских функций для сборки структурированных JSON-заявок
//у каждой функции есть эталонные примеры пользовательских запросов для векторного семантического роутинга

export type ServiceCategoryId =
  | 'rko'
  | 'acquiring'
  | 'ved'
  | 'payroll'
  | 'online'
  | 'credit'
  | 'finance'
  | 'non_financial'
  | 'special';

export type ServiceParamName =
  | 'amount'
  | 'currency'
  | 'termMonths'
  | 'quantity'
  | 'channel'
  | 'direction'
  | 'entityType'
  | 'accountingSystem'
  | 'counterparty'
  | 'comment';

export type BankServiceSpec = {
  id: string;
  categoryId: ServiceCategoryId;
  categoryTitle: string;
  title: string;
  action: string;
  requiredParams: readonly ServiceParamName[];
  optionalParams: readonly ServiceParamName[];
  requiresSign: boolean;
  examples: readonly string[];
  keywords: string;
};

export const BANK_SERVICES: readonly BankServiceSpec[] = [
  //1. Расчетно-кассовое обслуживание (РКО)
  {
    id: 'rko.open_rub_account',
    categoryId: 'rko',
    categoryTitle: 'Расчетно-кассовое обслуживание (РКО)',
    title: 'Открытие и ведение расчетного счета в рублях',
    action: 'open_account',
    requiredParams: ['currency'],
    optionalParams: ['comment'],
    requiresSign: true,
    examples: [
      'Открой расчетный счет в белорусских рублях',
      'Хочу открыть новый рублевый счет для ИП',
      'Оформи открытие расчетного счета по РКО',
    ],
    keywords: 'открыть расчетный счет рублевый счет рко ведение счета новый счет в рублях',
  },
  {
    id: 'rko.open_fx_account',
    categoryId: 'rko',
    categoryTitle: 'Расчетно-кассовое обслуживание (РКО)',
    title: 'Открытие счетов в иностранной валюте',
    action: 'open_fx_account',
    requiredParams: ['currency'],
    optionalParams: ['comment'],
    requiresSign: true,
    examples: [
      'Открой валютный счет в долларах',
      'Нужен счет в евро или юанях',
      'Открыть счет в иностранной валюте для расчетов',
    ],
    keywords:
      'открыть валютный счет иностранная валюта счет в долларах евро юанях usd eur cny валютный',
  },
  {
    id: 'rko.transfer_counterparty',
    categoryId: 'rko',
    categoryTitle: 'Расчетно-кассовое обслуживание (РКО)',
    title: 'Переводы средств контрагентам (поставщикам, подрядчикам)',
    action: 'transfer_counterparty',
    requiredParams: ['counterparty', 'amount'],
    optionalParams: ['currency', 'comment'],
    requiresSign: true,
    examples: [
      'Переведи оплату поставщику по договору',
      'Скинь деньги подрядчику за выполненные работы',
      'Отправь перевод контрагенту за поставку товара',
    ],
    keywords: 'перевод контрагенту поставщику подрядчику оплата поставщикам рко перевод скинь',
  },
  {
    id: 'rko.transfer_individual',
    categoryId: 'rko',
    categoryTitle: 'Расчетно-кассовое обслуживание (РКО)',
    title: 'Переводы средств физическим лицам (выплаты партнерам и возвраты)',
    action: 'transfer_individual',
    requiredParams: ['amount'],
    optionalParams: ['counterparty', 'currency', 'comment'],
    requiresSign: true,
    examples: [
      'Переведи 500 рублей физическому лицу',
      'Скинь 500 рублей физлицу на карту',
      'Сделай выплату партнеру физлицу или возврат клиенту',
    ],
    keywords:
      'перевод физическому лицу физлицу физлицам скинь выплата партнеру возврат клиенту на карту',
  },
  {
    id: 'rko.transfer_internal',
    categoryId: 'rko',
    categoryTitle: 'Расчетно-кассовое обслуживание (РКО)',
    title: 'Внутрибанковские переводы (между своими счетами или внутри банка)',
    action: 'transfer_internal',
    requiredParams: ['amount'],
    optionalParams: ['currency', 'comment'],
    requiresSign: true,
    examples: [
      'Переведи 1000 рублей между своими счетами',
      'Скинь деньги на мой второй счет внутри банка',
      'Сделай внутрибанковский перевод клиенту этого же банка',
    ],
    keywords: 'внутрибанковский перевод между своими счетами перекинуть на свой счет внутри банка',
  },
  {
    id: 'rko.transfer_besp',
    categoryId: 'rko',
    categoryTitle: 'Расчетно-кассовое обслуживание (РКО)',
    title: 'Межбанковские переводы по системе БЭСП (срочные)',
    action: 'transfer_besp',
    requiredParams: ['amount'],
    optionalParams: ['counterparty', 'currency', 'comment'],
    requiresSign: true,
    examples: [
      'Отправь срочный межбанковский перевод по системе БЭСП',
      'Скинь срочно деньги через БЭСП в другой банк',
      'Проведи моментальный срочный платеж БЭСП',
    ],
    keywords:
      'бэсп срочный межбанковский перевод срочный платеж система бэсп моментально в другой банк',
  },
  {
    id: 'rko.cash_deposit',
    categoryId: 'rko',
    categoryTitle: 'Расчетно-кассовое обслуживание (РКО)',
    title: 'Внесение наличных на счет (через кассу или банкоматы)',
    action: 'cash_deposit',
    requiredParams: ['amount'],
    optionalParams: ['channel', 'currency', 'comment'],
    requiresSign: true,
    examples: [
      'Внести 2000 рублей наличными на счет через банкомат',
      'Хочу положить наличку на расчетный счет через кассу',
      'Пополнение счета наличными деньгами',
    ],
    keywords: 'внести наличные положить наличные на счет пополнение наличными через кассу банкомат',
  },
  {
    id: 'rko.cash_withdraw',
    categoryId: 'rko',
    categoryTitle: 'Расчетно-кассовое обслуживание (РКО)',
    title: 'Снятие наличных (на хознужды или личные доходы ИП)',
    action: 'cash_withdraw',
    requiredParams: ['amount'],
    optionalParams: ['channel', 'currency', 'comment'],
    requiresSign: true,
    examples: [
      'Снять 1500 рублей наличными на хозяйственные нужды',
      'Закажи выдачу наличных как личный доход ИП',
      'Хочу обналичить деньги со счета в кассе',
    ],
    keywords: 'снять наличные выдача наличных обналичить на хозяйственные нужды личный доход ип',
  },
  {
    id: 'rko.cash_service',
    categoryId: 'rko',
    categoryTitle: 'Расчетно-кассовое обслуживание (РКО)',
    title: 'Кассовое обслуживание (размен, кассовые операции)',
    action: 'cash_service',
    requiredParams: [],
    optionalParams: ['amount', 'comment'],
    requiresSign: true,
    examples: [
      'Закажи размен купюр и монет в кассе',
      'Нужно кассовое обслуживание и размен наличных',
      'Оформи заявку на размен денег для торговой точки',
    ],
    keywords: 'кассовое обслуживание размен денег размен купюр монет заказ размена касса',
  },
  {
    id: 'rko.certificates_statements',
    categoryId: 'rko',
    categoryTitle: 'Расчетно-кассовое обслуживание (РКО)',
    title: 'Выдача справок и выписок по счету (электронно и на бумаге)',
    action: 'order_certificate',
    requiredParams: [],
    optionalParams: ['channel', 'comment'],
    requiresSign: false,
    examples: [
      'Закажи справку об остатке на счете на бумаге',
      'Нужна электронная справка об открытии расчетного счета',
      'Выдай официальную справку по счету с печатью',
    ],
    keywords:
      'справка по счету заказать справку справка об остатке справка об открытии счета на бумаге бумажная выписка',
  },

  //2. Эквайринг и торговый эквайринг
  {
    id: 'acquiring.pos',
    categoryId: 'acquiring',
    categoryTitle: 'Эквайринг и торговый эквайринг',
    title: 'Торговый эквайринг (прием оплаты картами в POS-терминалах)',
    action: 'connect_pos_acquiring',
    requiredParams: [],
    optionalParams: ['quantity', 'comment'],
    requiresSign: true,
    examples: [
      'Подключи торговый эквайринг на 2 POS-терминала',
      'Хочу принимать оплату банковскими картами в магазине на кассе',
      'Закажи терминал эквайринга для торговой точки',
    ],
    keywords:
      'торговый эквайринг pos терминал пос терминал прием карт в магазине точке подключить эквайринг терминалы',
  },
  {
    id: 'acquiring.internet',
    categoryId: 'acquiring',
    categoryTitle: 'Эквайринг и торговый эквайринг',
    title: 'Интернет-эквайринг (прием оплаты на сайте и в приложениях)',
    action: 'connect_internet_acquiring',
    requiredParams: [],
    optionalParams: ['comment'],
    requiresSign: true,
    examples: [
      'Подключи интернет-эквайринг для моего сайта',
      'Хочу принимать онлайн-оплату картами в мобильном приложении',
      'Настрой прием платежей на сайте интернет-магазина',
    ],
    keywords:
      'интернет эквайринг прием оплат на сайте онлайн оплата в приложении эквайринг для сайта',
  },
  {
    id: 'acquiring.qr',
    categoryId: 'acquiring',
    categoryTitle: 'Эквайринг и торговый эквайринг',
    title: 'QR-эквайринг (оплата через СБП или QR-код)',
    action: 'connect_qr_acquiring',
    requiredParams: [],
    optionalParams: ['quantity', 'comment'],
    requiresSign: true,
    examples: [
      'Подключи QR-эквайринг для оплаты по QR-коду',
      'Хочу принимать платежи от покупателей по QR коду через СБП',
      'Закажи куар-эквайринг для приема оплат по куар-коду',
    ],
    keywords: 'qr эквайринг оплата по qr коду куар эквайринг прием по qr сбп',
  },
  {
    id: 'acquiring.mobile',
    categoryId: 'acquiring',
    categoryTitle: 'Эквайринг и торговый эквайринг',
    title: 'Мобильный эквайринг (прием оплаты через смартфон или mPOS)',
    action: 'connect_mobile_acquiring',
    requiredParams: [],
    optionalParams: ['quantity', 'comment'],
    requiresSign: true,
    examples: [
      'Подключи мобильный эквайринг через смартфон',
      'Хочу принимать карты курьером через телефон или mPOS',
      'Оформи SoftPOS мобильный терминал для выездной торговли',
    ],
    keywords: 'мобильный эквайринг mpos прием оплаты смартфоном телефоном софтпос softpos',
  },

  //3. Валютный контроль и ВЭД
  {
    id: 'ved.contract_registration',
    categoryId: 'ved',
    categoryTitle: 'Валютный контроль и ВЭД',
    title: 'Постановка контрактов на учет (паспорт сделки)',
    action: 'register_ved_contract',
    requiredParams: [],
    optionalParams: ['amount', 'currency', 'counterparty', 'comment'],
    requiresSign: true,
    examples: [
      'Поставь внешнеторговый контракт на учет в банке',
      'Нужно оформить паспорт сделки по ВЭД договору',
      'Зарегистрируй валютный контракт для импорта',
    ],
    keywords:
      'паспорт сделки постановка контракта на учет вэд валютный контракт зарегистрировать контракт',
  },
  {
    id: 'ved.fx_transfer',
    categoryId: 'ved',
    categoryTitle: 'Валютный контроль и ВЭД',
    title: 'Валютные переводы за границу и получение платежей из-за рубежа',
    action: 'fx_transfer',
    requiredParams: ['amount', 'currency'],
    optionalParams: ['counterparty', 'comment'],
    requiresSign: true,
    examples: [
      'Отправь валютный перевод 2000 долларов за границу',
      'Скинь международный SWIFT перевод в евро зарубежному партнеру',
      'Переведи валюту или российские рубли зарубежному партнеру',
      'Проведи платеж в иностранной валюте за рубеж',
    ],
    keywords:
      'валютный перевод за границу международный перевод swift свифт оплата в долларах евро за рубеж зарубежному иностранному партнеру вэд',
  },
  {
    id: 'ved.fx_conversion',
    categoryId: 'ved',
    categoryTitle: 'Валютный контроль и ВЭД',
    title: 'Конверсионные операции (покупка и продажа валюты)',
    action: 'fx_conversion',
    requiredParams: ['amount', 'currency'],
    optionalParams: ['direction', 'comment'],
    requiresSign: true,
    examples: [
      'Купи 1000 долларов по текущему курсу',
      'Поменяй 500 баксов на рубли',
      'Продай 800 евро и проведи конверсию валюты',
      'Переведи 100 рублей в российские рубли',
      'Переведи 100 рублей в русские',
    ],
    keywords:
      'конверсия валюты купить валюту продать валюту купить доллары продать евро обмен валюты курс поменяй баксы',
  },
  {
    id: 'ved.fx_control_docs',
    categoryId: 'ved',
    categoryTitle: 'Валютный контроль и ВЭД',
    title: 'Предоставление документов валютного контроля в электронном виде',
    action: 'submit_fx_control_docs',
    requiredParams: [],
    optionalParams: ['comment'],
    requiresSign: true,
    examples: [
      'Отправь документы валютного контроля в электронном виде',
      'Подай справку о подтверждающих документах по ВЭД',
      'Загрузи инвойс и акт для валютного контроля',
    ],
    keywords:
      'документы валютного контроля отправить в валютный контроль справка о подтверждающих документах вэд',
  },

  //4. Зарплатные проекты и выплаты
  {
    id: 'payroll.cards',
    categoryId: 'payroll',
    categoryTitle: 'Зарплатные проекты и выплаты',
    title: 'Выпуск и обслуживание зарплатных карт для сотрудников',
    action: 'issue_payroll_cards',
    requiredParams: [],
    optionalParams: ['quantity', 'comment'],
    requiresSign: true,
    examples: [
      'Выпусти 5 зарплатных карт для сотрудников',
      'Подключи зарплатный проект и оформи карты работникам',
      'Закажи перевыпуск зарплатной карты сотруднику',
    ],
    keywords:
      'зарплатный проект зарплатные карты выпустить карты сотрудникам оформить зарплатную карту',
  },
  {
    id: 'payroll.registries',
    categoryId: 'payroll',
    categoryTitle: 'Зарплатные проекты и выплаты',
    title: 'Ведение реестров на выплату зарплаты',
    action: 'create_payroll_registry',
    requiredParams: [],
    optionalParams: ['amount', 'quantity', 'comment'],
    requiresSign: true,
    examples: [
      'Создай реестр на выплату зарплаты сотрудникам',
      'Подготовь зарплатную ведомость и перечисли аванс персоналу',
      'Сформируй реестр на зачисление заработной платы',
    ],
    keywords:
      'реестр на выплату зарплаты зарплатная ведомость выплатить зарплату сотрудникам реестр',
  },
  {
    id: 'payroll.hr_edo',
    categoryId: 'payroll',
    categoryTitle: 'Зарплатные проекты и выплаты',
    title: 'Электронный документооборот с сотрудниками (кадровый ЭДО)',
    action: 'connect_hr_edo',
    requiredParams: [],
    optionalParams: ['quantity', 'comment'],
    requiresSign: true,
    examples: [
      'Подключи кадровый ЭДО для обмена документами с сотрудниками',
      'Настрой электронный кадровый документооборот в компании',
      'Хочу подписывать кадровые приказы и заявления онлайн',
    ],
    keywords: 'кадровый эдо электронный документооборот с сотрудниками кадровые документы',
  },

  //5. Онлайн-сервисы и управление
  {
    id: 'online.banking_24_7',
    categoryId: 'online',
    categoryTitle: 'Онлайн-сервисы и управление',
    title: 'Мобильный и интернет-банк (управление счетом 24/7)',
    action: 'configure_online_banking',
    requiredParams: [],
    optionalParams: ['channel', 'comment'],
    requiresSign: false,
    examples: [
      'Подключи мобильный и интернет-банк для управления счетом 24/7',
      'Настрой круглосуточный онлайн-доступ в банк с телефона',
      'Активируй мобильное приложение и дистанционное банковское обслуживание ДБО',
    ],
    keywords:
      'мобильный банк интернет банк доступ 24 7 круглосуточный онлайн доступ дистанционное банковское обслуживание подключить дбо сдбо мобильное приложение бизнес банка',
  },
  {
    id: 'online.accounting_integration',
    categoryId: 'online',
    categoryTitle: 'Онлайн-сервисы и управление',
    title: 'Интеграция с бухгалтерскими сервисами (1С, Мое дело, Контур)',
    action: 'connect_accounting_integration',
    requiredParams: [],
    optionalParams: ['accountingSystem', 'comment'],
    requiresSign: true,
    examples: [
      'Настрой интеграцию банка с 1С Бухгалтерией',
      'Подключи обмен выписками с Мое дело или Контур',
      'Сделай автоматическую выгрузку платежей в 1С',
    ],
    keywords: 'интеграция с 1с мое дело контур подключить бухгалтерию обмен с 1с выгрузка в 1с',
  },
  {
    id: 'online.autopayments',
    categoryId: 'online',
    categoryTitle: 'Онлайн-сервисы и управление',
    title: 'Автоматические платежи и шаблоны',
    action: 'configure_autopayment',
    requiredParams: [],
    optionalParams: ['amount', 'counterparty', 'comment'],
    requiresSign: true,
    examples: [
      'Создай шаблон платежа и настрой автоплатеж',
      'Хочу настроить автоматическую оплату по шаблону',
      'Сохрани шаблон для частых переводов',
    ],
    keywords: 'автоплатеж автоматические платежи создать шаблон платежа шаблоны автооплата',
  },
  {
    id: 'online.eds_reporting',
    categoryId: 'online',
    categoryTitle: 'Онлайн-сервисы и управление',
    title: 'Электронная подпись (ЭЦП) для сдачи отчетности',
    action: 'issue_eds_reporting',
    requiredParams: [],
    optionalParams: ['comment'],
    requiresSign: true,
    examples: [
      'Выпусти электронную подпись ЭЦП для сдачи отчетности',
      'Продли сертификат ключа ЭЦП на токене',
      'Оформи новую ЭЦП для налоговой отчетности',
    ],
    keywords:
      'выпустить эцп оформить электронную подпись для отчетности токен ключ эцп продлить эцп',
  },
  {
    id: 'online.analytics_tax_export',
    categoryId: 'online',
    categoryTitle: 'Онлайн-сервисы и управление',
    title: 'Сервисы аналитики и учета (выгрузка данных для налоговой)',
    action: 'export_tax_analytics',
    requiredParams: [],
    optionalParams: ['comment'],
    requiresSign: false,
    examples: [
      'Выгрузи данные учета и аналитики для налоговой',
      'Сформируй книгу учета доходов и расходов КУДиР',
      'Экспортируй отчетность по операциям для налоговой инспекции',
    ],
    keywords:
      'выгрузка данных для налоговой аналитика и учет книга учета доходов кудир выгрузить для налоговой',
  },

  //6. Кредитование и финансирование
  {
    id: 'credit.overdraft',
    categoryId: 'credit',
    categoryTitle: 'Кредитование и финансирование',
    title: 'Овердрафт (кредит при недостатке средств на счете)',
    action: 'apply_overdraft',
    requiredParams: ['amount'],
    optionalParams: ['termMonths', 'currency', 'comment'],
    requiresSign: true,
    examples: [
      'Подключи овердрафт на 10000 рублей на 12 месяцев',
      'Нужен лимит овердрафта на случай нехватки денег на счете',
      'Оформи овердрафт для расчетного счета ИП',
    ],
    keywords: 'овердрафт подключить овердрафт лимит овердрафта при недостатке средств на счете',
  },
  {
    id: 'credit.business_loan',
    categoryId: 'credit',
    categoryTitle: 'Кредитование и финансирование',
    title: 'Кредиты на развитие бизнеса (инвестиционные, оборотные)',
    action: 'apply_business_loan',
    requiredParams: ['amount'],
    optionalParams: ['termMonths', 'currency', 'comment'],
    requiresSign: true,
    examples: [
      'Оформи кредит на развитие бизнеса 20000 рублей на 24 месяца',
      'Хочу взять оборотный или инвестиционный кредит для ИП',
      'Подай заявку на бизнес-кредит',
    ],
    keywords:
      'кредит на развитие бизнеса оборотный кредит инвестиционный кредит заявка на бизнес кредит',
  },
  {
    id: 'credit.credit_line',
    categoryId: 'credit',
    categoryTitle: 'Кредитование и финансирование',
    title: 'Кредитные линии (возобновляемые и невозобновляемые)',
    action: 'apply_credit_line',
    requiredParams: ['amount'],
    optionalParams: ['termMonths', 'currency', 'comment'],
    requiresSign: true,
    examples: [
      'Открой возобновляемую кредитную линию на 30000 рублей',
      'Нужна кредитная линия с выдачей траншами на год',
      'Оформи невозобновляемую кредитную линию для бизнеса',
    ],
    keywords: 'кредитная линия возобновляемая невозобновляемая открыть кредитную линию транш',
  },
  {
    id: 'credit.bank_guarantee',
    categoryId: 'credit',
    categoryTitle: 'Кредитование и финансирование',
    title: 'Банковские гарантии (обеспечение контрактов)',
    action: 'apply_bank_guarantee',
    requiredParams: ['amount'],
    optionalParams: ['termMonths', 'counterparty', 'comment'],
    requiresSign: true,
    examples: [
      'Оформи банковскую гарантию на 15000 рублей для тендера',
      'Нужна гарантия исполнения контракта на 6 месяцев',
      'Выпусти тендерную банковскую гарантию',
    ],
    keywords:
      'банковская гарантия гарантия исполнения контракта тендерная гарантия обеспечение контракта',
  },
  {
    id: 'credit.leasing',
    categoryId: 'credit',
    categoryTitle: 'Кредитование и финансирование',
    title: 'Лизинг оборудования и транспорта (через партнеров банка)',
    action: 'apply_leasing',
    requiredParams: [],
    optionalParams: ['amount', 'termMonths', 'comment'],
    requiresSign: true,
    examples: [
      'Оформи лизинг оборудования для производства',
      'Хочу взять автомобиль или фургон в лизинг на 36 месяцев',
      'Подай заявку на лизинг транспорта и спецтехники',
    ],
    keywords:
      'лизинг оборудования лизинг транспорта авто в лизинг оформить лизинг спецтехника тачка',
  },

  //7. Дополнительные финансовые инструменты
  {
    id: 'finance.deposit',
    categoryId: 'finance',
    categoryTitle: 'Дополнительные финансовые инструменты',
    title: 'Размещение свободных средств (депозиты, накопительные счета)',
    action: 'open_deposit',
    requiredParams: ['amount'],
    optionalParams: ['termMonths', 'currency', 'comment'],
    requiresSign: true,
    examples: [
      'Открой депозит на 5000 рублей на 6 месяцев',
      'Открой депозит',
      'Открой накопительный счет для бизнеса',
      'Хочу положить свободные деньги на вклад или накопительный счет под процент',
      'Размести средства на депозит овернайт',
    ],
    keywords:
      'депозит депозиты открой депозит открыть депозит вклад накопительный счет разместить свободные средства под процент овернайт',
  },
  {
    id: 'finance.letter_of_credit',
    categoryId: 'finance',
    categoryTitle: 'Дополнительные финансовые инструменты',
    title: 'Аккредитивы (для безопасных расчетов с контрагентами)',
    action: 'open_letter_of_credit',
    requiredParams: ['amount'],
    optionalParams: ['currency', 'counterparty', 'comment'],
    requiresSign: true,
    examples: [
      'Открой документарный аккредитив на 12000 рублей',
      'Хочу провести безопасный расчет с поставщиком через аккредитив',
      'Оформи аккредитив по контракту',
    ],
    keywords:
      'аккредитив открыть аккредитив документарный аккредитив безопасные расчеты с контрагентом',
  },
  {
    id: 'finance.cash_collection',
    categoryId: 'finance',
    categoryTitle: 'Дополнительные финансовые инструменты',
    title: 'Инкассация выручки',
    action: 'order_cash_collection',
    requiredParams: [],
    optionalParams: ['amount', 'comment'],
    requiresSign: true,
    examples: [
      'Закажи инкассацию выручки из магазина',
      'Подключи регулярную инкассацию наличной выручки',
      'Вызови инкассаторов на торговую точку',
    ],
    keywords: 'инкассация выручки заказать инкассацию инкассатор подключить инкассацию',
  },
  {
    id: 'finance.safe_box',
    categoryId: 'finance',
    categoryTitle: 'Дополнительные финансовые инструменты',
    title: 'Сейфовые ячейки для хранения документов и ценностей',
    action: 'rent_safe_box',
    requiredParams: [],
    optionalParams: ['termMonths', 'comment'],
    requiresSign: true,
    examples: [
      'Арендуй сейфовую ячейку на 6 месяцев',
      'Нужна банковская ячейка для хранения документов и ценностей',
      'Забронируй сейф в депозитарии банка',
    ],
    keywords: 'сейфовая ячейка арендовать ячейку банковская ячейка хранение документов и ценностей',
  },

  //8. Сопутствующие и нефинансовые сервисы
  {
    id: 'non_financial.business_registration',
    categoryId: 'non_financial',
    categoryTitle: 'Сопутствующие и нефинансовые сервисы',
    title: 'Регистрация бизнеса (помощь в открытии ИП/ООО)',
    action: 'register_business',
    requiredParams: [],
    optionalParams: ['entityType', 'comment'],
    requiresSign: false,
    examples: [
      'Помоги зарегистрировать бизнес и открыть ООО',
      'Хочу оформить регистрацию ИП через банк',
      'Подготовь документы для открытия новой фирмы',
    ],
    keywords: 'регистрация бизнеса открыть ип открыть ооо зарегистрировать бизнес фирму юрлицо',
  },
  {
    id: 'non_financial.legal_support',
    categoryId: 'non_financial',
    categoryTitle: 'Сопутствующие и нефинансовые сервисы',
    title: 'Юридическое сопровождение (консультации, проверка контрагентов)',
    action: 'request_legal_support',
    requiredParams: [],
    optionalParams: ['counterparty', 'comment'],
    requiresSign: false,
    examples: [
      'Закажи юридическую консультацию по договору',
      'Подключи сервис юридического сопровождения и проверки контрагентов на надежность',
      'Нужна помощь юриста для составления претензии',
    ],
    keywords:
      'юридическое сопровождение консультация юриста проверить контрагента на надежность юрпомощь договор',
  },
  {
    id: 'non_financial.accounting_outsourcing',
    categoryId: 'non_financial',
    categoryTitle: 'Сопутствующие и нефинансовые сервисы',
    title: 'Бухгалтерские сервисы (аутсорсинг, расчет налогов)',
    action: 'connect_accounting_service',
    requiredParams: [],
    optionalParams: ['comment'],
    requiresSign: true,
    examples: [
      'Подключи бухгалтерский аутсорсинг от банка',
      'Нужна онлайн-бухгалтерия и автоматический расчет налогов',
      'Закажи ведение бухучета для ИП',
    ],
    keywords:
      'бухгалтерский аутсорсинг подключить бухгалтера онлайн бухгалтерия сервис расчета налогов',
  },
  {
    id: 'non_financial.tax_planning',
    categoryId: 'non_financial',
    categoryTitle: 'Сопутствующие и нефинансовые сервисы',
    title: 'Сервисы налогового планирования',
    action: 'request_tax_planning',
    requiredParams: [],
    optionalParams: ['comment'],
    requiresSign: false,
    examples: [
      'Подключи сервис налогового планирования для ИП',
      'Помоги подобрать оптимальный налоговый режим и рассчитать нагрузку',
      'Нужен налоговый план на год',
    ],
    keywords: 'налоговое планирование оптимизация налогов подбор налогового режима налоговый план',
  },
  {
    id: 'non_financial.insurance',
    categoryId: 'non_financial',
    categoryTitle: 'Сопутствующие и нефинансовые сервисы',
    title: 'Страхование бизнеса и имущества',
    action: 'apply_insurance',
    requiredParams: [],
    optionalParams: ['amount', 'termMonths', 'comment'],
    requiresSign: true,
    examples: [
      'Оформи страхование бизнеса и офисного имущества',
      'Хочу застраховать склад и товар на 12 месяцев',
      'Закажи страховой полис гражданской ответственности бизнеса',
    ],
    keywords:
      'страхование бизнеса страховка имущества застраховать офис товар ответственность полис',
  },

  //9. Специфические услуги
  {
    id: 'special.sbp',
    categoryId: 'special',
    categoryTitle: 'Специфические услуги',
    title: 'СБП (Система быстрых платежей)',
    action: 'connect_sbp',
    requiredParams: [],
    optionalParams: ['amount', 'comment'],
    requiresSign: true,
    examples: [
      'Подключи Систему быстрых платежей СБП для приема оплат',
      'Скинь деньги через СБП с низкой комиссией',
      'Настрой мгновенные переводы по СБП',
    ],
    keywords: 'сбп система быстрых платежей подключить сбп перевод по сбп прием через сбп',
  },
  {
    id: 'special.self_employed_payouts',
    categoryId: 'special',
    categoryTitle: 'Специфические услуги',
    title: 'Выплаты самозанятым (через сервисы банка)',
    action: 'payout_self_employed',
    requiredParams: ['amount'],
    optionalParams: ['counterparty', 'quantity', 'comment'],
    requiresSign: true,
    examples: [
      'Выплати 600 рублей самозанятому через сервис банка',
      'Переведи деньги самозанятым исполнителям и подрядчикам',
      'Скинь оплату самозанятому с автоматическим чеком НПД',
      'Подключи массовые выплаты самозанятым исполнителям',
    ],
    keywords:
      'выплата самозанятым оплатить самозанятому перевести самозанятым сервис работы с самозанятыми чеки нпд скинь',
  },
  {
    id: 'special.corporate_cards',
    categoryId: 'special',
    categoryTitle: 'Специфические услуги',
    title: 'Корпоративные карты (для оплаты хозяйственных расходов)',
    action: 'issue_corporate_card',
    requiredParams: [],
    optionalParams: ['quantity', 'amount', 'comment'],
    requiresSign: true,
    examples: [
      'Выпусти 3 корпоративные карты на хозяйственные расходы',
      'Закажи бизнес-карту к расчетному счету ИП с лимитом 2000 рублей',
      'Оформи выпуск корпоративных карточек для сотрудников и командировок',
    ],
    keywords:
      'корпоративная карта корпоративные карточки бизнес карта выпустить корпоративную карту на хозрасходы командировочные лимит карты',
  },
  {
    id: 'special.tax_fns_integration',
    categoryId: 'special',
    categoryTitle: 'Специфические услуги',
    title: 'Оплата налогов и взносов (интеграция с налоговой / ФНС)',
    action: 'connect_tax_integration',
    requiredParams: [],
    optionalParams: ['comment'],
    requiresSign: true,
    examples: [
      'Подключи интеграцию с ФНС и личным кабинетом налоговой',
      'Настрой автоматическую сверку и оплату налогов через интеграцию с налоговой',
      'Свяжи онлайн-банк с кабинетом ФНС для оплаты взносов',
    ],
    keywords: 'интеграция с фнс подключить интеграцию с налоговой автооплата налогов кабинет фнс',
  },
];
