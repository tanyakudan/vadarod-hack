//тесты каталога из 9 категорий (44 банковских функций) и детерминированного сборщика JSON-заявок
import { describe, expect, it } from 'vitest';
import {
  BANK_SERVICES,
  buildServiceCatalogPrompt,
  buildServiceRequestFromClassification,
  buildServiceRequestJson,
  DEFAULT_MIN_SEMANTIC_CONFIDENCE,
  SemanticServiceRouter,
} from './index.ts';

describe('реестр 44 банковских функций и сборщик JSON-заявок', () => {
  it('содержит все 9 категорий и 44 уникальных функции', () => {
    const categories = new Set(BANK_SERVICES.map((s) => s.categoryId));
    const ids = new Set(BANK_SERVICES.map((s) => s.id));
    expect(categories.size).toBe(9);
    expect(BANK_SERVICES).toHaveLength(44);
    expect(ids.size).toBe(44);
  });

  it('собирает точные JSON-заявки по всем 9 категориям с извлечением параметров', () => {
    const rko = buildServiceRequestJson(
      'Внести 2000 рублей наличными через банкомат',
      'Внести 2000 рублей наличными через банкомат',
    );
    expect(rko?.json).toMatchObject({
      serviceId: 'rko.cash_deposit',
      category: 'rko',
      status: 'draft_ready',
      params: { amount: 2000, channel: 'atm', currency: 'BYN' },
    });

    const acq = buildServiceRequestJson(
      'Подключи торговый эквайринг на 2 терминала',
      'Подключи торговый эквайринг на 2 терминала',
    );
    expect(acq?.json).toMatchObject({
      serviceId: 'acquiring.pos',
      category: 'acquiring',
      status: 'draft_ready',
      params: { quantity: 2 },
    });

    const ved = buildServiceRequestJson('Купи 1000 долларов', 'Купи 1000 долларов');
    expect(ved?.json).toMatchObject({
      serviceId: 'ved.fx_conversion',
      category: 'ved',
      params: { amount: 1000, currency: 'USD', direction: 'buy' },
    });

    const payroll = buildServiceRequestJson(
      'Выпусти 5 зарплатных карт сотрудникам',
      'Выпусти 5 зарплатных карт сотрудникам',
    );
    expect(payroll?.json).toMatchObject({
      serviceId: 'payroll.cards',
      category: 'payroll',
      params: { quantity: 5 },
    });

    const online = buildServiceRequestJson('Настрой интеграцию с 1С', 'Настрой интеграцию с 1С');
    expect(online?.json).toMatchObject({
      serviceId: 'online.accounting_integration',
      category: 'online',
      params: { accountingSystem: '1С' },
    });

    const credit = buildServiceRequestJson(
      'Оформи овердрафт на 10000 рублей на 12 месяцев',
      'Оформи овердрафт на 10000 рублей на 12 месяцев',
    );
    expect(credit?.json).toMatchObject({
      serviceId: 'credit.overdraft',
      category: 'credit',
      status: 'draft_ready',
      params: { amount: 10000, termMonths: 12, currency: 'BYN' },
    });

    const deposit = buildServiceRequestJson(
      'Открой депозит на 5000 рублей на 6 месяцев',
      'Открой депозит на 5000 рублей на 6 месяцев',
    );
    expect(deposit?.json).toMatchObject({
      serviceId: 'finance.deposit',
      category: 'finance',
      params: { amount: 5000, termMonths: 6, currency: 'BYN' },
    });

    const insurance = buildServiceRequestJson(
      'Оформи страхование бизнеса и имущества',
      'Оформи страхование бизнеса и имущества',
    );
    expect(insurance?.json.serviceId).toBe('non_financial.insurance');

    const corpCard = buildServiceRequestJson(
      'Выпусти 3 корпоративные карты на хозрасходы',
      'Выпусти 3 корпоративные карты на хозрасходы',
    );
    expect(corpCard?.json).toMatchObject({
      serviceId: 'special.corporate_cards',
      category: 'special',
      params: { quantity: 3 },
    });
  });

  it('вырезает ПДн из JSON и возвращает null на оффтоп', () => {
    const built = buildServiceRequestJson(
      'Подключи QR-эквайринг на счет BY88DEMO30130000000000000001 УНП 191234567 тел +375291234567',
      'Подключи QR-эквайринг на счет {{ACC_1}} УНП {{UNP_1}} тел {{PHONE_1}}',
    );
    expect(built?.json.serviceId).toBe('acquiring.qr');
    expect(built?.formattedJson).not.toContain('BY88DEMO');
    expect(built?.formattedJson).not.toContain('191234567');
    expect(built?.formattedJson).not.toContain('37529');

    expect(
      buildServiceRequestJson('Расскажи рецепт борща на луне', 'Расскажи рецепт борща на луне'),
    ).toBeNull();
  });

  it('строит JSON по LLM-классификации, блокирует выдуманные числа (Numbers Guard) и включает все 44 описания в промпт', () => {
    const prompt = buildServiceCatalogPrompt();
    for (const s of BANK_SERVICES) {
      expect(prompt).toContain(s.id);
    }

    const a = buildServiceRequestFromClassification(
      { serviceId: 'rko.transfer_individual', amount: 500, currency: 'BYN' },
      'Скинь 500 рублей физлицу',
    );
    const b = buildServiceRequestFromClassification(
      { serviceId: 'rko.transfer_individual', amount: 500, currency: 'BYN' },
      'Переведи 500 рублей физлицу',
    );
    expect(a?.json.serviceId).toBe(b?.json.serviceId);
    expect(a?.json.params.amount).toBe(500);
    expect(a?.source).toBe('llm');

    //выдуманная моделью сумма 999999 не проходит Numbers Guard и обнуляется в missingParams
    const hall = buildServiceRequestFromClassification(
      { serviceId: 'credit.overdraft', amount: 999999 },
      'Подключи овердрафт',
    );
    expect(hall?.json.params.amount).toBeNull();
    expect(hall?.json.missingParams).toContain('amount');

    expect(
      buildServiceRequestFromClassification({ serviceId: 'none' }, 'Придумай стих про кота'),
    ).toBeNull();
  });

  it('векторный SemanticServiceRouter выбирает JSON только при высокой уверенности, иначе возвращает null для перехода в RAG', async () => {
    //синтетический эмбеддер, близкие вектора для физлица («скинь» == «переведи») и ортогональный для оффтопа
    const fakeEmbed = async (texts: string[]): Promise<number[][]> =>
      texts.map((t) => {
        const lower = t.toLowerCase();
        if (lower.includes('физлиц') || lower.includes('физическому лицу'))
          return [0.95, 0.31, 0, 0];
        if (lower.includes('эквайринг') || lower.includes('терминал')) return [0, 0.98, 0.2, 0];
        if (lower.includes('стих') || lower.includes('кота')) return [0, 0, 0, 1];
        return [0.2, 0.2, 0.95, 0];
      });

    const router = new SemanticServiceRouter(fakeEmbed, 0.8);
    const res1 = await router.buildRequest('Скинь 500 рублей физлицу');
    const res2 = await router.buildRequest('Переведи 500 рублей физлицу');
    expect(res1?.source).toBe('vector');
    expect(res1?.json.serviceId).toBe('rko.transfer_individual');
    expect(res2?.json.serviceId).toBe('rko.transfer_individual');
    expect(res1?.json.params.amount).toBe(500);
    expect(res2?.json.params.amount).toBe(500);

    //низкая уверенность на оффтопе -> null (запрос идет в RAG / not_found)
    const off = await router.buildRequest('Придумай стих про кота');
    expect(off).toBeNull();

    //теоретические вопросы сразу пропускаются в RAG
    const theory = await router.buildRequest('Что такое эквайринг?');
    expect(theory).toBeNull();
  });

  it('кэширует эталонные вектора по cacheKey между экземплярами роутера и использует порог 0.56', async () => {
    expect(DEFAULT_MIN_SEMANTIC_CONFIDENCE).toBe(0.56);
    let batchCalls = 0;
    const countingEmbed = async (texts: string[]): Promise<number[][]> => {
      if (texts.length > 1) batchCalls += 1;
      return texts.map((t) =>
        t.toLowerCase().includes('депозит') ? [0.95, 0.31, 0, 0] : [0, 0, 0, 1],
      );
    };

    const key = `test-shared-cache-${Date.now()}`;
    const r1 = new SemanticServiceRouter(countingEmbed, undefined, key);
    const r2 = new SemanticServiceRouter(countingEmbed, undefined, key);
    const first = await r1.buildRequest('Открой депозит на 5000 рублей');
    const second = await r2.buildRequest('Открой депозит на 5000 рублей');

    expect(batchCalls).toBe(1);
    expect(first?.json.serviceId).toBe('finance.deposit');
    expect(second?.json.serviceId).toBe('finance.deposit');
    expect(first?.score).toBe(second?.score);
  });
});
