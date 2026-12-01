//чтение дат и периодов от «сегодня» банка (Account.bankDay.date),
//contracts/commands.md, раздел 2, таблица «Как код читает даты и периоды»
import { addDays, dayOfWeek, endOfMonth, isIsoDate } from '@vera/domain';
import type { CommandName } from '../commands/index.ts';

export type DatePeriod = { from: string; to: string };

const WEEKDAYS: Readonly<Record<string, number>> = {
  воскресенье: 0,
  воскресенья: 0,
  понедельник: 1,
  понедельника: 1,
  вторник: 2,
  вторника: 2,
  среда: 3,
  среду: 3,
  среды: 3,
  четверг: 4,
  четверга: 4,
  пятница: 5,
  пятницу: 5,
  пятницы: 5,
  суббота: 6,
  субботу: 6,
  субботы: 6,
};

const MONTHS: Readonly<Record<string, number>> = {
  январ: 1,
  феврал: 2,
  март: 3,
  апрел: 4,
  мае: 5,
  мая: 5,
  май: 5,
  маем: 5,
  июн: 6,
  июл: 7,
  август: 8,
  сентябр: 9,
  октябр: 10,
  ноябр: 11,
  декабр: 12,
};

//команды, у которых месяц без года смотрит назад (contracts/commands.md, раздел 2)
const BACKWARD_PERIOD_COMMANDS: ReadonlySet<string> = new Set(['get_statement', 'compare_periods']);

function cleanDateText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\u0451/g, 'е')
    .replace(/[\s\u00A0\u202F]+/g, ' ')
    .trim();
}

function parseYMD(iso: string): { year: number; month: number; day: number } {
  const [y = '2026', m = '11', d = '23'] = iso.split('-');
  return { year: Number(y), month: Number(m), day: Number(d) };
}

function makeIso(year: number, month: number, day: number): string | null {
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return isIsoDate(iso) ? iso : null;
}

function detectMonth(word: string): number | null {
  for (const [stem, m] of Object.entries(MONTHS)) {
    if (word.startsWith(stem)) return m;
  }
  return null;
}

function resolveDayMonthYear(
  day: number,
  month: number,
  explicitYear: number | null,
  today: string,
  direction: 'forward' | 'backward',
): string | null {
  if (explicitYear !== null) {
    const y = explicitYear < 100 ? 2000 + explicitYear : explicitYear;
    return makeIso(y, month, day);
  }
  const { year: curYear } = parseYMD(today);
  const sameYear = makeIso(curYear, month, day);
  if (direction === 'forward') {
    if (sameYear && sameYear >= today) return sameYear;
    return makeIso(curYear + 1, month, day);
  }
  if (sameYear && sameYear <= today) return sameYear;
  return makeIso(curYear - 1, month, day);
}

//разбор одной даты: вперед (date, startDate) или назад (basedOn)
export function resolveDate(
  raw: string,
  today: string,
  direction: 'forward' | 'backward' = 'forward',
): string | null {
  const text = cleanDateText(raw).replace(/^(?:от|на|к|в|во|до|с|по)\s+/, '');
  if (!text) return null;
  if (isIsoDate(text)) return text;

  if (text === 'сегодня') return today;
  if (text === 'завтра') return addDays(today, 1);
  if (text === 'послезавтра') return addDays(today, 2);
  if (text === 'вчера') return addDays(today, -1);

  //день недели: ближайший такой день не раньше сегодня (в пятницу «в пятницу» – сегодня)
  for (const [word, targetDow] of Object.entries(WEEKDAYS)) {
    if (text === word || text.endsWith(` ${word}`)) {
      const curDow = dayOfWeek(today);
      const diff =
        direction === 'forward' ? (targetDow - curDow + 7) % 7 : -((curDow - targetDow + 7) % 7);
      return addDays(today, diff);
    }
  }

  //ДД.ММ.ГГГГ или ДД.ММ или ДД/ММ
  const dotMatch = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?$/.exec(text);
  if (dotMatch) {
    const day = Number(dotMatch[1]);
    const month = Number(dotMatch[2]);
    const year = dotMatch[3] !== undefined ? Number(dotMatch[3]) : null;
    return resolveDayMonthYear(day, month, year, today, direction);
  }

  //«20 декабря» или «20 декабря 2026»
  const wordMonthMatch = /^(\d{1,2})\s+([а-я]+)(?:\s+(\d{4}))?/.exec(text);
  if (wordMonthMatch && wordMonthMatch[2]) {
    const day = Number(wordMonthMatch[1]);
    const month = detectMonth(wordMonthMatch[2]);
    const year = wordMonthMatch[3] !== undefined ? Number(wordMonthMatch[3]) : null;
    if (month !== null) {
      return resolveDayMonthYear(day, month, year, today, direction);
    }
  }

  return null;
}

function monthRange(month: number, year: number, today: string, backward: boolean): DatePeriod {
  const from = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  const fullEnd = endOfMonth(from);
  const { year: curY, month: curM } = parseYMD(today);
  //текущий месяц у команд, которые смотрят назад, – с первого числа по сегодня
  const to = backward && year === curY && month === curM ? today : fullEnd;
  return { from, to };
}

export function resolvePeriod(
  raw: string,
  today: string,
  command?: CommandName,
): DatePeriod | null {
  const text = cleanDateText(raw);
  if (!text) return null;
  const backward = command !== undefined && BACKWARD_PERIOD_COMMANDS.has(command);
  const { year: curYear, month: curMonth } = parseYMD(today);

  //«на этой неделе» – сегодня и семь дней вперед (decisions.md, 20)
  if (
    text.includes('этой недел') ||
    text === 'на неделе' ||
    text === 'за неделю' ||
    text === 'неделя'
  ) {
    return { from: today, to: addDays(today, 7) };
  }

  //«в этом месяце», «за этот месяц», «текущий месяц»
  if (
    text.includes('этом месяц') ||
    text.includes('этот месяц') ||
    text.includes('текущий месяц')
  ) {
    return monthRange(curMonth, curYear, today, backward);
  }

  //«до конца месяца»
  if (text.includes('до конца месяц')) {
    return { from: today, to: endOfMonth(today) };
  }

  //«прошлый месяц», «с прошлым месяцем», «за прошлый месяц»
  if (text.includes('прошл') && text.includes('месяц')) {
    const prevMonth = curMonth === 1 ? 12 : curMonth - 1;
    const prevYear = curMonth === 1 ? curYear - 1 : curYear;
    return monthRange(prevMonth, prevYear, today, false);
  }

  //«прошлый квартал», «предыдущий квартал» – предыдущий календарный квартал
  if ((text.includes('прошл') || text.includes('предыдущ')) && text.includes('квартал')) {
    const curQ = Math.floor((curMonth - 1) / 3);
    const prevQ = curQ === 0 ? 3 : curQ - 1;
    const prevY = curQ === 0 ? curYear - 1 : curYear;
    const startM = prevQ * 3 + 1;
    const endM = startM + 2;
    const from = `${String(prevY).padStart(4, '0')}-${String(startM).padStart(2, '0')}-01`;
    const to = endOfMonth(`${String(prevY).padStart(4, '0')}-${String(endM).padStart(2, '0')}-01`);
    return { from, to };
  }

  //явный номер квартала: «1 квартал», «3 квартал 2026», «за 4 квартал»
  const numQuarter = /(?:^|\s)([1-4])\s*(?:-?[йм]?\s*)?квартал[ауе]?(?:\s+(\d{4}))?/.exec(text);
  if (numQuarter && numQuarter[1]) {
    const q = Number(numQuarter[1]);
    const startM = (q - 1) * 3 + 1;
    const endM = startM + 2;
    let y = numQuarter[2] ? Number(numQuarter[2]) : curYear;
    if (!numQuarter[2] && backward && startM > curMonth) y = curYear - 1;
    const from = `${String(y).padStart(4, '0')}-${String(startM).padStart(2, '0')}-01`;
    const fullEnd = endOfMonth(`${String(y).padStart(4, '0')}-${String(endM).padStart(2, '0')}-01`);
    const to =
      backward && y === curYear && curMonth >= startM && curMonth <= endM ? today : fullEnd;
    return { from, to };
  }

  //«квартал», «за квартал», «этот квартал», «текущий квартал» – текущий месяц и два прошлых (как в Statement.tsx)
  if (text.includes('квартал')) {
    if (backward) {
      let startM = curMonth - 2;
      let startY = curYear;
      if (startM <= 0) {
        startM += 12;
        startY -= 1;
      }
      const from = `${String(startY).padStart(4, '0')}-${String(startM).padStart(2, '0')}-01`;
      return { from, to: today };
    }
    let endM = curMonth + 2;
    let endY = curYear;
    if (endM > 12) {
      endM -= 12;
      endY += 1;
    }
    const to = endOfMonth(`${String(endY).padStart(4, '0')}-${String(endM).padStart(2, '0')}-01`);
    return { from: today, to };
  }

  //«до пятницы», «до 28.11», «до 28 ноября» – с сегодня по этот день включительно
  if (text.startsWith('до ')) {
    const target = resolveDate(text.slice(3), today, 'forward');
    if (target && target >= today) {
      return { from: today, to: target };
    }
  }

  //«с 1 по 20 ноября», «с 01.10 по 23.10»
  const rangeSameMonth = /^с\s+(\d{1,2})\s+по\s+(\d{1,2})\s+([а-я]+)(?:\s+(\d{4}))?/.exec(text);
  if (rangeSameMonth && rangeSameMonth[3]) {
    const d1 = Number(rangeSameMonth[1]);
    const d2 = Number(rangeSameMonth[2]);
    const m = detectMonth(rangeSameMonth[3]);
    if (m !== null) {
      let y = rangeSameMonth[4] ? Number(rangeSameMonth[4]) : curYear;
      if (!rangeSameMonth[4]) {
        if (backward && m > curMonth) y = curYear - 1;
        if (!backward && m < curMonth) y = curYear + 1;
      }
      const from = makeIso(y, m, d1);
      const to = makeIso(y, m, d2);
      if (from && to && from <= to) return { from, to };
    }
  }

  const rangeDates = /^с\s+(.+?)\s+по\s+(.+)$/.exec(text);
  if (rangeDates && rangeDates[1] && rangeDates[2]) {
    const dir = backward ? 'backward' : 'forward';
    const from = resolveDate(rangeDates[1], today, dir);
    const to = resolveDate(rangeDates[2], today, dir);
    if (from && to && from <= to) return { from, to };
  }

  //год числом: «за 2025 год», «в 2025 году», «2019 год»
  const yearMatch = /^(?:за\s+|в\s+)?(\d{4})(?:\s*г(?:од[ауе]?)?\.?)?$/.exec(text);
  if (yearMatch && yearMatch[1]) {
    const y = Number(yearMatch[1]);
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }

  //месяц словами (с годом или без года): «за сентябрь», «в октябре», «с августом»
  const isReportingFor = /^за\s+/.test(text);
  const words = text.replace(/^(?:за|в|во|с|со|на)\s+/, '').split(/\s+/);
  const monthNum = words[0] ? detectMonth(words[0]) : null;
  if (monthNum !== null) {
    const explicitYear = words[1] && /^\d{4}$/.test(words[1]) ? Number(words[1]) : null;
    if (explicitYear !== null) {
      return monthRange(monthNum, explicitYear, today, backward);
    }
    if (backward || isReportingFor) {
      //последний такой месяц, который уже начался (для «за октябрь» это отчетный период текущего года, не следующий год)
      const year = monthNum <= curMonth ? curYear : curYear - 1;
      return monthRange(monthNum, year, today, backward);
    }
    //ближайший такой месяц, который еще не закончился
    const year = monthNum >= curMonth ? curYear : curYear + 1;
    return monthRange(monthNum, year, today, false);
  }

  return null;
}

//равные части для compare_periods (contracts/commands.md, раздел 3.3, решение 100)
export function resolveComparePeriods(
  periodArg: string | null,
  comparePeriodArg: string | null,
  today: string,
): { period: DatePeriod; comparePeriod: DatePeriod } | null {
  const { year: curYear, month: curMonth } = parseYMD(today);
  const period =
    periodArg === null
      ? monthRange(curMonth, curYear, today, true)
      : resolvePeriod(periodArg, today, 'compare_periods');
  if (!period) return null;

  const isPartialMonth = period.from.endsWith('-01') && period.to < endOfMonth(period.from);
  const dayCap = isPartialMonth ? Number(period.to.slice(8, 10)) : null;

  let baseCompare: DatePeriod | null;
  if (comparePeriodArg === null) {
    const pY = Number(period.from.slice(0, 4));
    const pM = Number(period.from.slice(5, 7));
    const prevM = pM === 1 ? 12 : pM - 1;
    const prevY = pM === 1 ? pY - 1 : pY;
    baseCompare = monthRange(prevM, prevY, today, false);
  } else {
    baseCompare = resolvePeriod(comparePeriodArg, today, 'compare_periods');
  }
  if (!baseCompare) return null;

  if (dayCap !== null && baseCompare.from.endsWith('-01')) {
    const maxDayInCompare = Number(endOfMonth(baseCompare.from).slice(8, 10));
    const cappedDay = Math.min(dayCap, maxDayInCompare);
    const cappedTo = `${baseCompare.from.slice(0, 8)}${String(cappedDay).padStart(2, '0')}`;
    return { period, comparePeriod: { from: baseCompare.from, to: cappedTo } };
  }
  return { period, comparePeriod: baseCompare };
}

//первая дата регулярного платежа по числу месяца после сегодня (contracts/commands.md, раздел 3.11)
export function resolveFirstScheduleDate(
  dayOfMonth: number,
  today: string,
  useLastDay = false,
): string {
  const { year: curY, month: curM, day: curD } = parseYMD(today);
  const buildForMonth = (y: number, m: number): string | null => {
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    if (dayOfMonth > lastDay && !useLastDay) return null;
    const actualDay = Math.min(dayOfMonth, lastDay);
    return makeIso(y, m, actualDay);
  };

  if (curD < dayOfMonth) {
    const thisMonth = buildForMonth(curY, curM);
    if (thisMonth && thisMonth > today) return thisMonth;
  }
  let y = curY;
  let m = curM + 1;
  for (let i = 0; i < 12; i += 1) {
    if (m > 12) {
      m = 1;
      y += 1;
    }
    const candidate = buildForMonth(y, m);
    if (candidate) return candidate;
    m += 1;
  }
  return addDays(today, 30);
}
