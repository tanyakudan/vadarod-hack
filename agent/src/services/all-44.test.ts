//полное тестовое покрытие всех 44 JSON-укладчиков банковских функций (9 категорий):
//проверяет сборку JSON, извлечение параметров, запрос недостающих полей, человекочитаемый текст и защиту от ПДн
import { describe, expect, it } from 'vitest';
import {
  assembleServiceRequest,
  BANK_SERVICES,
  buildServiceRequestFromClassification,
  buildServiceRequestJson,
  formatMissingServiceParams,
  formatServiceParamsSummary,
  type BankServiceSpec,
} from './index.ts';

type ServiceTestCase = {
  id: string;
  fullText: string;
  expectedParams: Record<string, string | number>;
  missingText?: string;
  expectedMissing?: string[];
  followUpText?: string;
};

const ALL_44_CASES: readonly ServiceTestCase[] = [
  //1. Расчетно-кассовое обслуживание (РКО) – 10 функций
  {
    id: 'rko.open_rub_account',
    fullText: 'Открой расчетный счет в белорусских рублях',
    expectedParams: { currency: 'BYN' },
  },
  {
    id: 'rko.open_fx_account',
    fullText: 'Открой валютный счет в долларах',
    expectedParams: { currency: 'USD' },
    missingText: 'Открой валютный счет',
    expectedMissing: ['currency'],
    followUpText: 'в евро',
  },
  {
    id: 'rko.transfer_counterparty',
    fullText: 'Переведи оплату поставщику {{CP_1}} 1200 рублей по договору',
    expectedParams: { counterparty: '{{CP_1}}', amount: 1200, currency: 'BYN' },
    missingText: 'Переведи оплату поставщику по договору',
    expectedMissing: ['counterparty', 'amount'],
    followUpText: '{{CP_1}} 1200 рублей',
  },
  {
    id: 'rko.transfer_individual',
    fullText: 'Скинь 500 рублей физическому лицу',
    expectedParams: { amount: 500, currency: 'BYN' },
    missingText: 'Переведи деньги физическому лицу',
    expectedMissing: ['amount'],
    followUpText: '500 рублей',
  },
  {
    id: 'rko.transfer_internal',
    fullText: 'Переведи 1000 рублей между своими счетами',
    expectedParams: { amount: 1000, currency: 'BYN' },
    missingText: 'Сделай внутрибанковский перевод между своими счетами',
    expectedMissing: ['amount'],
    followUpText: '1000',
  },
  {
    id: 'rko.transfer_besp',
    fullText: 'Отправь срочный межбанковский перевод 3000 рублей по системе БЭСП',
    expectedParams: { amount: 3000, currency: 'BYN' },
    missingText: 'Отправь срочный перевод по БЭСП',
    expectedMissing: ['amount'],
    followUpText: '3000 рублей',
  },
  {
    id: 'rko.cash_deposit',
    fullText: 'Внести 2000 рублей наличными на счет через банкомат',
    expectedParams: { amount: 2000, channel: 'atm', currency: 'BYN' },
    missingText: 'Внести наличные на счет через кассу',
    expectedMissing: ['amount'],
    followUpText: '2000',
  },
  {
    id: 'rko.cash_withdraw',
    fullText: 'Снять 1500 рублей наличными через кассу на хознужды',
    expectedParams: { amount: 1500, channel: 'cash_desk', currency: 'BYN' },
    missingText: 'Снять наличные на хозяйственные нужды',
    expectedMissing: ['amount'],
    followUpText: '1500',
  },
  {
    id: 'rko.cash_service',
    fullText: 'Закажи размен купюр и монет в кассе на 400 рублей',
    expectedParams: { amount: 400 },
  },
  {
    id: 'rko.certificates_statements',
    fullText: 'Закажи справку об остатке на счете на бумаге',
    expectedParams: { channel: 'paper' },
  },

  //2. Эквайринг – 4 функции
  {
    id: 'acquiring.pos',
    fullText: 'Подключи торговый эквайринг на 2 POS-терминала',
    expectedParams: { quantity: 2 },
  },
  {
    id: 'acquiring.internet',
    fullText: 'Подключи интернет-эквайринг для моего сайта',
    expectedParams: {},
  },
  {
    id: 'acquiring.qr',
    fullText: 'Подключи QR-эквайринг для оплаты по QR-коду на 3 кассы',
    expectedParams: { quantity: 3 },
  },
  {
    id: 'acquiring.mobile',
    fullText: 'Подключи мобильный эквайринг mPOS через смартфон на 2 терминала',
    expectedParams: { quantity: 2 },
  },

  //3. Валютный контроль и ВЭД – 4 функции
  {
    id: 'ved.contract_registration',
    fullText: 'Поставь внешнеторговый контракт на учет в банке на 5000 долларов',
    expectedParams: { amount: 5000, currency: 'USD' },
  },
  {
    id: 'ved.fx_transfer',
    fullText: 'Отправь валютный перевод 2000 долларов за границу',
    expectedParams: { amount: 2000, currency: 'USD' },
    missingText: 'Отправь валютный перевод за границу',
    expectedMissing: ['amount', 'currency'],
    followUpText: '2000 долларов',
  },
  {
    id: 'ved.fx_conversion',
    fullText: 'Переведи 100 рублей в русские',
    expectedParams: { amount: 100, currency: 'RUB', direction: 'buy' },
    missingText: 'Проведи конверсию валюты по курсу',
    expectedMissing: ['amount', 'currency'],
    followUpText: 'купи 500 долларов',
  },
  {
    id: 'ved.fx_control_docs',
    fullText: 'Отправь документы валютного контроля в электронном виде',
    expectedParams: {},
  },

  //4. Зарплатные проекты – 3 функции
  {
    id: 'payroll.cards',
    fullText: 'Выпусти 5 зарплатных карт для сотрудников',
    expectedParams: { quantity: 5 },
  },
  {
    id: 'payroll.registries',
    fullText: 'Создай реестр на выплату зарплаты 4 сотрудникам на 8000 рублей',
    expectedParams: { amount: 8000, quantity: 4 },
  },
  {
    id: 'payroll.hr_edo',
    fullText: 'Подключи кадровый ЭДО для 10 сотрудников',
    expectedParams: { quantity: 10 },
  },

  //5. Онлайн-сервисы – 5 функций
  {
    id: 'online.banking_24_7',
    fullText: 'Подключи мобильный и интернет-банк для управления счетом 24/7',
    expectedParams: { channel: 'electronic' },
  },
  {
    id: 'online.accounting_integration',
    fullText: 'Настрой интеграцию банка с 1С Бухгалтерией',
    expectedParams: { accountingSystem: '1С' },
  },
  {
    id: 'online.autopayments',
    fullText: 'Создай шаблон платежа и настрой автоплатеж на 300 рублей',
    expectedParams: { amount: 300 },
  },
  {
    id: 'online.eds_reporting',
    fullText: 'Выпусти электронную подпись ЭЦП для сдачи отчетности',
    expectedParams: {},
  },
  {
    id: 'online.analytics_tax_export',
    fullText: 'Выгрузи данные учета и аналитики для налоговой',
    expectedParams: {},
  },

  //6. Кредитование и финансирование – 5 функций
  {
    id: 'credit.overdraft',
    fullText: 'Подключи овердрафт на 10000 рублей на 12 месяцев',
    expectedParams: { amount: 10000, termMonths: 12, currency: 'BYN' },
    missingText: 'Подключи овердрафт на расчетный счет',
    expectedMissing: ['amount'],
    followUpText: '10000 рублей на 12 месяцев',
  },
  {
    id: 'credit.business_loan',
    fullText: 'Оформи кредит на развитие бизнеса 20000 рублей на 24 месяца',
    expectedParams: { amount: 20000, termMonths: 24, currency: 'BYN' },
    missingText: 'Оформи кредит на развитие бизнеса',
    expectedMissing: ['amount'],
    followUpText: '20000',
  },
  {
    id: 'credit.credit_line',
    fullText: 'Открой возобновляемую кредитную линию на 30000 рублей на 12 месяцев',
    expectedParams: { amount: 30000, termMonths: 12, currency: 'BYN' },
    missingText: 'Открой кредитную линию для бизнеса',
    expectedMissing: ['amount'],
    followUpText: '30000 рублей',
  },
  {
    id: 'credit.bank_guarantee',
    fullText: 'Оформи банковскую гарантию на 15000 рублей на 6 месяцев для тендера',
    expectedParams: { amount: 15000, termMonths: 6 },
    missingText: 'Оформи банковскую гарантию для тендера',
    expectedMissing: ['amount'],
    followUpText: '15000',
  },
  {
    id: 'credit.leasing',
    fullText: 'Оформи лизинг оборудования на 40000 рублей на 36 месяцев',
    expectedParams: { amount: 40000, termMonths: 36 },
  },

  //7. Дополнительные финансовые инструменты – 4 функции
  {
    id: 'finance.deposit',
    fullText: 'Открой депозит на 5000 рублей на 6 месяцев',
    expectedParams: { amount: 5000, termMonths: 6, currency: 'BYN' },
    missingText: 'Открой депозит для бизнеса',
    expectedMissing: ['amount'],
    followUpText: '5000 рублей на 6 месяцев',
  },
  {
    id: 'finance.letter_of_credit',
    fullText: 'Открой документарный аккредитив на 12000 рублей',
    expectedParams: { amount: 12000, currency: 'BYN' },
    missingText: 'Открой аккредитив для расчетов с поставщиком',
    expectedMissing: ['amount'],
    followUpText: '12000 рублей',
  },
  {
    id: 'finance.cash_collection',
    fullText: 'Закажи инкассацию выручки 2500 рублей из магазина',
    expectedParams: { amount: 2500 },
  },
  {
    id: 'finance.safe_box',
    fullText: 'Арендуй сейфовую ячейку на 6 месяцев',
    expectedParams: { termMonths: 6 },
  },

  //8. Сопутствующие и нефинансовые сервисы – 5 функций
  {
    id: 'non_financial.business_registration',
    fullText: 'Помоги зарегистрировать бизнес и открыть ООО',
    expectedParams: { entityType: 'OOO' },
  },
  {
    id: 'non_financial.legal_support',
    fullText: 'Закажи юридическую консультацию по договору',
    expectedParams: {},
  },
  {
    id: 'non_financial.accounting_outsourcing',
    fullText: 'Подключи бухгалтерский аутсорсинг от банка',
    expectedParams: {},
  },
  {
    id: 'non_financial.tax_planning',
    fullText: 'Подключи сервис налогового планирования для ИП',
    expectedParams: {},
  },
  {
    id: 'non_financial.insurance',
    fullText: 'Оформи страхование бизнеса на 50000 рублей на 12 месяцев',
    expectedParams: { amount: 50000, termMonths: 12 },
  },

  //9. Специфические услуги – 4 функции
  {
    id: 'special.sbp',
    fullText: 'Подключи Систему быстрых платежей СБП для приема оплат',
    expectedParams: {},
  },
  {
    id: 'special.self_employed_payouts',
    fullText: 'Выплати 600 рублей 2 самозанятым через сервис банка',
    expectedParams: { amount: 600, quantity: 2 },
    missingText: 'Подключи выплаты самозанятым через сервис банка',
    expectedMissing: ['amount'],
    followUpText: '600 рублей',
  },
  {
    id: 'special.corporate_cards',
    fullText: 'Выпусти 3 корпоративные карты на хозяйственные расходы',
    expectedParams: { quantity: 3 },
  },
  {
    id: 'special.tax_fns_integration',
    fullText: 'Подключи интеграцию с ФНС и личным кабинетом налоговой',
    expectedParams: {},
  },
];

const SPEC_BY_ID = new Map<string, BankServiceSpec>(BANK_SERVICES.map((s) => [s.id, s]));

describe('полное покрытие всех 44 JSON-укладчиков банковских функций', () => {
  it('таблица тестов покрывает строго все 44 функции без пропусков и дублей', () => {
    expect(ALL_44_CASES).toHaveLength(44);
    const caseIds = new Set(ALL_44_CASES.map((c) => c.id));
    expect(caseIds.size).toBe(44);
    for (const spec of BANK_SERVICES) {
      expect(caseIds.has(spec.id)).toBe(true);
    }
  });

  for (const tc of ALL_44_CASES) {
    it(`[${tc.id}] собирает корректный JSON, человекочитаемую сводку и просит недостающие поля`, () => {
      const spec = SPEC_BY_ID.get(tc.id);
      expect(spec).toBeDefined();
      if (!spec) return;

      //1. Полный запрос -> draft_ready через assembleServiceRequest и через LLM-классификацию
      const built = assembleServiceRequest(
        spec,
        tc.fullText,
        'vector',
        0.91,
        null,
        spec.examples[0],
      );
      expect(built.json).toMatchObject({
        serviceId: spec.id,
        category: spec.categoryId,
        action: spec.action,
        title: spec.title,
        status: 'draft_ready',
        requiresSign: spec.requiresSign,
        missingParams: [],
      });
      for (const [k, v] of Object.entries(tc.expectedParams)) {
        expect(built.json.params[k]).toBe(v);
      }

      //проверка валидного JSON и отсутствия утечки ПДн
      const parsed = JSON.parse(built.formattedJson) as Record<string, unknown>;
      expect(parsed.serviceId).toBe(spec.id);

      const withPii = assembleServiceRequest(
        spec,
        `${tc.fullText} BY88DEMO30130000000000000001 УНП 191234567 тел +375291234567`,
        'vector',
        0.9,
      );
      expect(withPii.formattedJson).not.toContain('BY88DEMO');
      expect(withPii.formattedJson).not.toContain('191234567');
      expect(withPii.formattedJson).not.toContain('37529');

      //человекочитаемая сводка не содержит сырого JSON
      const summary = formatServiceParamsSummary(built.json.params, built.json.requiresSign);
      expect(summary.length).toBeGreaterThan(5);
      expect(summary).not.toContain('{');
      expect(summary).not.toContain('}');
      expect(summary).not.toContain(spec.id);

      //сборка через buildServiceRequestFromClassification дает тот же serviceId
      const viaClass = buildServiceRequestFromClassification(
        { serviceId: spec.id as never },
        tc.fullText,
      );
      expect(viaClass?.json.serviceId).toBe(spec.id);
      expect(viaClass?.json.status).toBe('draft_ready');

      //лексический fallback тоже находит функцию (кроме узких разговорных фраз, проверяемых вектором)
      if (tc.id !== 'ved.fx_conversion' && tc.id !== 'rko.transfer_individual') {
        const lex = buildServiceRequestJson(tc.fullText, tc.fullText);
        expect(lex).not.toBeNull();
      }

      //2. Неполный запрос -> needs_params + человекочитаемый вопрос + дозаполнение
      if (tc.missingText && tc.expectedMissing) {
        const partial = assembleServiceRequest(spec, tc.missingText, 'vector', 0.85);
        expect(partial.json.status).toBe('needs_params');
        expect(partial.json.missingParams).toEqual(tc.expectedMissing);

        const missingHuman = formatMissingServiceParams(partial.json.missingParams);
        expect(missingHuman.length).toBeGreaterThan(3);
        expect(missingHuman).not.toContain('{');

        if (tc.followUpText) {
          const completed = assembleServiceRequest(
            spec,
            `${tc.missingText} ${tc.followUpText}`,
            'vector',
            0.85,
          );
          expect(completed.json.status).toBe('draft_ready');
          expect(completed.json.missingParams).toEqual([]);
        }
      }
    });
  }
});
