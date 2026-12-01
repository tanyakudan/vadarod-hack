//тесты каталога из 9 категорий (44 банковских функций) и детерминированного сборщика JSON-заявок
import { describe, expect, it } from 'vitest';
import { BANK_SERVICES, buildServiceRequestJson } from './index.ts';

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
});
