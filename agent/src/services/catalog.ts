//каталог из 9 категорий и 44 банковских функций для сборки структурированных JSON-заявок
//(РКО, эквайринг, ВЭД, зарплатные проекты, онлайн-сервисы, кредитование, фин. инструменты, нефинансовые и специфические услуги)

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
    keywords: 'перевод контрагенту поставщику подрядчику оплата поставщикам рко перевод',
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
    keywords: 'перевод физическому лицу физлицу физлицам выплата партнеру возврат клиенту на карту',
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
    keywords:
      'валютный перевод за границу международный перевод swift свифт оплата в долларах евро за рубеж вэд',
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
    keywords:
      'конверсия валюты купить валюту продать валюту купить доллары продать евро обмен валюты курс',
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
    keywords: 'мобильный банк интернет банк доступ 24 7 подключить дбо сдбо приложение банка',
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
    keywords: 'лизинг оборудования лизинг транспорта авто в лизинг оформить лизинг спецтехника',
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
    keywords: 'выплата самозанятым оплатить самозанятому сервис работы с самозанятыми чеки нпд',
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
    keywords:
      'корпоративная карта бизнес карта выпустить корпоративную карту на хозрасходы лимит карты',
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
    keywords: 'интеграция с фнс подключить интеграцию с налоговой автооплата налогов кабинет фнс',
  },
];
