//тесты детерминированного разбора фильтров по выписке и точного суммирования в копейках
import { describe, expect, it } from 'vitest';
import { money, type Operation } from '@vera/domain';
import {
  applyStatementFilter,
  extractEmbeddedPeriodHint,
  isAllHistoryPeriodRequest,
  parseStatementFilter,
} from './statement-filter.ts';

const OPS: readonly Operation[] = [
  {
    id: 'op_1',
    date: '2026-10-03',
    direction: 'outgoing',
    amount: money(18000),
    counterpartyId: 'cp_32',
    purpose: 'Оплата за доставку',
    category: 'delivery',
    documentId: 'd_202',
  },
  {
    id: 'op_2',
    date: '2026-10-07',
    direction: 'outgoing',
    amount: money(135000),
    counterpartyId: 'cp_17',
    purpose: 'Оплата по счету № 8',
    category: 'goods',
    documentId: 'd_203',
  },
  {
    id: 'op_3',
    date: '2026-10-20',
    direction: 'outgoing',
    amount: money(65000),
    counterpartyId: 'cp_51',
    purpose: 'Аренда офиса за октябрь',
    category: 'rent',
    documentId: 'd_205',
  },
  {
    id: 'op_4',
    date: '2026-10-21',
    direction: 'incoming',
    amount: money(320000),
    counterpartyId: 'cp_41',
    purpose: 'Оплата по договору № 14',
    category: 'income',
    documentId: null,
  },
  {
    id: 'op_5',
    date: '2026-10-27',
    direction: 'outgoing',
    amount: money(30000),
    counterpartyId: 'cp_31',
    purpose: 'Оплата за доставку',
    category: 'delivery',
    documentId: 'd_208',
  },
];

describe('фильтрованный подсчет суммы по выписке', () => {
  it('считает точную сумму по категории (доставка, аренда, товары)', () => {
    const fDelivery = parseStatementFilter('Сколько я потратил на доставку в октябре?');
    expect(fDelivery).toMatchObject({ category: 'delivery', direction: 'outgoing' });
    if (!fDelivery) return;
    const res = applyStatementFilter(OPS, fDelivery);
    expect(res.count).toBe(2);
    expect(res.total.kopecks).toBe(48000);
    expect(res.filterDesc).toContain('доставка');
  });

  it('считает сумму по порогам и диапазонам (больше, меньше, от ... до ...)', () => {
    const fGt = parseStatementFilter('Сумма расходов больше 500 рублей за октябрь');
    expect(fGt).toMatchObject({ minKopecks: 50000, minStrict: true, direction: 'outgoing' });
    if (!fGt) return;
    const resGt = applyStatementFilter(OPS, fGt);
    expect(resGt.count).toBe(2);
    expect(resGt.total.kopecks).toBe(200000);

    const fRange = parseStatementFilter('Сколько ушло на платежи от 200 до 700 рублей в октябре?');
    expect(fRange).toMatchObject({
      minKopecks: 20000,
      maxKopecks: 70000,
      direction: 'outgoing',
    });
    if (!fRange) return;
    const resRange = applyStatementFilter(OPS, fRange);
    expect(resRange.count).toBe(2);
    expect(resRange.total.kopecks).toBe(95000);

    const fLt = parseStatementFilter('Сумма списаний меньше 250 рублей за октябрь');
    expect(fLt).toMatchObject({ maxKopecks: 25000, maxStrict: true, direction: 'outgoing' });
    if (!fLt) return;
    const resLt = applyStatementFilter(OPS, fLt);
    expect(resLt.count).toBe(1);
    expect(resLt.total.kopecks).toBe(18000);
  });

  it('считает сумму по слову в назначении платежа и по комбинации фильтров', () => {
    const fWord = parseStatementFilter('Сумма операций, где в назначении есть слово "договор"');
    expect(fWord?.purposeKeyword).toBe('договор');
    if (!fWord) return;
    const resWord = applyStatementFilter(OPS, fWord);
    expect(resWord.count).toBe(1);
    expect(resWord.total.kopecks).toBe(320000);

    const fCombo = parseStatementFilter('Сумма трат на доставку больше 200 рублей за октябрь');
    expect(fCombo).toMatchObject({
      category: 'delivery',
      minKopecks: 20000,
      direction: 'outgoing',
    });
    if (!fCombo) return;
    const resCombo = applyStatementFilter(OPS, fCombo);
    expect(resCombo.count).toBe(1);
    expect(resCombo.total.kopecks).toBe(30000);
  });

  it('не перехватывает обычную выписку и команды создания платежей', () => {
    expect(parseStatementFilter('Покажи выписку за октябрь')).toBeNull();
    expect(parseStatementFilter('Переведи 500 рублей за доставку Иванову')).toBeNull();
    expect(parseStatementFilter('Оплати аренду 650 рублей')).toBeNull();
    expect(isAllHistoryPeriodRequest('Сколько я потратил на аренду за все время?')).toBe(true);
    expect(extractEmbeddedPeriodHint('Сумма платежей больше 500 рублей за октябрь')).toBe(
      'за октябрь',
    );
  });
});
