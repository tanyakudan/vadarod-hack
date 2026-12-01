import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  dateRu,
  ibanGroups,
  initials,
  moneyNumber,
  monthEnd,
  shortDate,
  signedMoney,
  weekdayLong,
} from './format.ts';

const NBSP = ' ';
const byn = (kopecks: number) => ({ kopecks, currency: 'BYN' as const });

describe('форматы по AGENTS.md, раздел 11', () => {
  it('сумма со знаком: поступление с плюсом, списание со знаком минуса', () => {
    expect(signedMoney(byn(320000), 'incoming')).toBe(`+3${NBSP}200,00${NBSP}BYN`);
    expect(signedMoney(byn(4290), 'outgoing')).toBe(`−42,90${NBSP}BYN`);
  });

  it('остаток на карточке счета без валюты, валюта стоит отдельно', () => {
    expect(moneyNumber(byn(395000))).toBe(`3${NBSP}950,00`);
  });

  it('даты: 23.11.2026 и 23.11', () => {
    expect(dateRu('2026-11-23')).toBe('23.11.2026');
    expect(shortDate('2026-11-23T14:05:03+03:00')).toBe('23.11');
  });

  it('день недели словами: 23.11.2026 – понедельник', () => {
    expect(weekdayLong('2026-11-23')).toBe('Понедельник');
  });

  it('границы периодов не съезжают на переходе месяца', () => {
    expect(addDaysIso('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDaysIso('2026-11-01', -1)).toBe('2026-10-31');
    expect(monthEnd('2026-11-23')).toBe('2026-11-30');
    expect(monthEnd('2028-02-10')).toBe('2028-02-29');
  });

  it('счет группами по четыре знака', () => {
    expect(ibanGroups('BY88DEMO30130000000000000001')).toBe('BY88 DEMO 3013 0000 0000 0000 0001');
  });

  it('инициалы организации: имя, потом фамилия', () => {
    expect(initials('Котова Анна Викторовна')).toBe('АК');
  });
});
