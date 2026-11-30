import { describe, expect, it } from 'vitest';
import { href, parseRoute, sectionOf, type Route } from './router.ts';

describe('маршруты интерфейса', () => {
  //любой экран, на который ведет кнопка Веры, должен открываться по своему адресу и обратно
  const routes: Route[] = [
    { name: 'home' },
    { name: 'payments', tab: 'invoices' },
    { name: 'payments', tab: 'documents' },
    { name: 'payments', tab: 'recurring' },
    { name: 'document', id: 'd_214' },
    { name: 'statement', tab: 'operations' },
    { name: 'statement', tab: 'analytics' },
    { name: 'counterparties' },
    { name: 'taxes' },
    { name: 'trace', requestId: 'r_7f3a91c2' },
    { name: 'vera' },
    { name: 'stub', section: 'letters' },
  ];

  it.each(routes)('адрес %o разбирается в тот же экран', (route) => {
    expect(parseRoute(href(route))).toEqual(route);
  });

  it('неизвестный адрес ведет на главную, а не в пустой экран', () => {
    expect(parseRoute('#/credit')).toEqual({ name: 'home' });
    expect(parseRoute('')).toEqual({ name: 'home' });
  });

  it('документ без номера открывает список документов', () => {
    expect(parseRoute('#/document')).toEqual({ name: 'payments', tab: 'documents' });
  });

  it('раздел для подсказок Веры совпадает с разделом банка', () => {
    expect(sectionOf({ name: 'document', id: 'd_1' })).toBe('payments');
    expect(sectionOf({ name: 'statement', tab: 'analytics' })).toBe('analytics');
    expect(sectionOf({ name: 'trace', requestId: 'r_00000000' })).toBe('home');
  });
});
