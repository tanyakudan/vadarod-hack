//детерминированный разбор фильтров по выписке (категория, порог/диапазон суммы, слово в назначении, направление)
//и точный расчет суммы в копейках без участия LLM
import {
  formatMoney,
  money,
  sumMoney,
  type Direction,
  type Money,
  type Operation,
} from '@vera/domain';
import { parseAmount } from '../guards/amount.ts';

export type StatementFilterSpec = {
  category: string | null;
  categoryLabel: string | null;
  minKopecks: number | null;
  minStrict: boolean;
  maxKopecks: number | null;
  maxStrict: boolean;
  purposeKeyword: string | null;
  direction: Direction | null;
};

export type FilteredStatementResult = {
  operations: Operation[];
  count: number;
  total: Money;
  income: Money;
  expense: Money;
  filterDesc: string;
};

type CategoryPattern = {
  code: string;
  label: string;
  re: RegExp;
};

const CATEGORY_PATTERNS: readonly CategoryPattern[] = [
  {
    code: 'delivery',
    label: 'доставка',
    re: /(?:^|[^а-я])(?:доставк[а-я]*|логистик[а-я]*|курьер[а-я]*|перевозк[а-я]*|транспорт[а-я]*)/i,
  },
  {
    code: 'rent',
    label: 'аренда',
    re: /(?:^|[^а-я])(?:аренд[а-я]*|офис[а-я]*)/i,
  },
  {
    code: 'goods',
    label: 'товары',
    re: /(?:^|[^а-я])(?:товар[а-я]*|закупк[а-я]*|материал[а-я]*|поставк[а-я]*)/i,
  },
  {
    code: 'taxes',
    label: 'налоги',
    re: /(?:^|[^а-я])(?:налог[а-я]*|усн|ндс|фсзн|бюджет[а-я]*|взнос[а-я]*)(?:$|[^а-я])/i,
  },
  {
    code: 'income',
    label: 'поступления',
    re: /(?:^|[^а-я])(?:выручк[а-я]*)/i,
  },
  {
    code: 'services',
    label: 'услуги',
    re: /(?:^|[^а-я])(?:услуг[а-я]*|обслуживан[а-я]*)/i,
  },
  {
    code: 'fees',
    label: 'комиссии',
    re: /(?:^|[^а-я])(?:комисси[а-я]*)/i,
  },
];

//не перехватываем команды создания/изменения платежей или расписаний (но пропускаем прошедшее время «оплатил/заплатил/перевел»)
const MUTATION_INTENT_RE =
  /(?:^|[^а-я])(?:перевед[иь](?:$|[^а-я])|перевести|скин[иь](?:$|[^а-я])|закин[иь](?:$|[^а-я])|оплат[иь](?:$|[^а-я])|заплат[иь](?:$|[^а-я])|отправ[иь](?:$|[^а-я])|повтор[иь](?:$|[^а-я])|отмен[иь](?:$|[^а-я])|отзов[иь](?:$|[^а-я])|удал[иь](?:$|[^а-я])|подпиш[иь](?:$|[^а-я])|созда[йт](?:$|[^а-я])|оформ[иь](?:$|[^а-я])|подключ[иь](?:$|[^а-я])|откро[йт](?:$|[^а-я])|настро[йт](?:$|[^а-я])|каждый\s+месяц|регулярн)/i;

const ANALYTICS_OR_FILTER_INTENT_RE =
  /(?:сколько|сумм[ауеы]|итого|посчита|подсчита|выписк|операц|платеж|списан|расход|поступлен|доход|трат|потратил|ушло|пришло)/i;

const OUTGOING_HINT_RE =
  /(?:^|[^а-я])(?:расход[а-я]*|трат[а-я]*|потратил[а-я]*|ушл[ои]|списан[а-я]*|списал[а-я]*|заплатил[а-я]*|платил[а-я]*|отправил[а-я]*|перевел[а-я]*|выплат[а-я]*)/i;

const INCOMING_HINT_RE =
  /(?:^|[^а-я])(?:доход[а-я]*|поступлен[а-я]*|поступил[а-я]*|пришл[ои]|выручк[а-я]*|зачислен[а-я]*|входящ[а-я]*)/i;

const NUM_TOKEN = '(\\d[\\d\\s\\u00A0]{0,12}(?:[.,]\\d{1,2})?(?:\\s*(?:тыс(?:яч[аиу]?|\\.)?))?)';
const UNIT_OPT = '(?:\\s*(?:бел\\.?\\s*)?(?:руб(?:лей|ля|ль|\\.)?|р\\.?|byn))?';

function parseThresholdAmount(raw: string): number | null {
  const m = parseAmount(raw.trim());
  return m && m.kopecks > 0 ? m.kopecks : null;
}

function extractAmountRange(text: string): {
  minKopecks: number | null;
  minStrict: boolean;
  maxKopecks: number | null;
  maxStrict: boolean;
} {
  const norm = text.toLowerCase().replace(/\u0451/g, 'е');

  //диапазон «от 200 до 1000 рублей» / «между 200 и 1000»
  const rangeRe = new RegExp(
    `(?:от\\s+${NUM_TOKEN}${UNIT_OPT}\\s+до\\s+${NUM_TOKEN}${UNIT_OPT}|между\\s+${NUM_TOKEN}${UNIT_OPT}\\s+и\\s+${NUM_TOKEN}${UNIT_OPT})`,
    'i',
  );
  const rm = rangeRe.exec(norm);
  if (rm) {
    const rawMin = rm[1] ?? rm[3];
    const rawMax = rm[2] ?? rm[4];
    const minK = rawMin ? parseThresholdAmount(rawMin) : null;
    const maxK = rawMax ? parseThresholdAmount(rawMax) : null;
    if (minK !== null && maxK !== null && minK <= maxK) {
      return { minKopecks: minK, minStrict: false, maxKopecks: maxK, maxStrict: false };
    }
  }

  let minKopecks: number | null = null;
  let minStrict = false;
  let maxKopecks: number | null = null;
  let maxStrict = false;

  //нижняя граница: больше / свыше / выше / дороже / от / не меньше / минимум
  const gtRe = new RegExp(
    `(?:(больше|свыше|выше|дороже|крупнее)|(не\\s+меньше|не\\s+ниже|минимум|от))\\s+${NUM_TOKEN}${UNIT_OPT}(?!\\s*(?:дн|мес|год|лет|контрагент|счет|операц|платеж|штук|шт|%|процент|квартал))`,
    'i',
  );
  const gtm = gtRe.exec(norm);
  if (gtm?.[3]) {
    //исключаем даты вида «от 20.11» или «от 14 октября»
    const afterMatch = norm.slice((gtm.index ?? 0) + gtm[0].length);
    const looksLikeDate =
      /^\.\d{2}/.test(afterMatch) ||
      /^\s*(?:январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр)/i.test(
        afterMatch,
      );
    if (!looksLikeDate) {
      const k = parseThresholdAmount(gtm[3]);
      if (k !== null) {
        minKopecks = k;
        minStrict = Boolean(gtm[1]);
      }
    }
  }

  //верхняя граница: меньше / ниже / дешевле / до / не больше / максимум
  const ltRe = new RegExp(
    `(?:(меньше|ниже|дешевле)|(не\\s+больше|не\\s+выше|максимум|до))\\s+${NUM_TOKEN}(?:\\s*(?:бел\\.?\\s*)?(?:руб(?:лей|ля|ль|\\.)?|р\\.?|byn))(?!\\s*(?:дн|мес|год|лет))`,
    'i',
  );
  const ltBareRe = new RegExp(
    `(?:(меньше|ниже|дешевле)|(не\\s+больше|не\\s+выше|максимум))\\s+${NUM_TOKEN}(?!\\s*(?:дн|мес|год|лет|контрагент|счет|операц|платеж|штук|шт|%|процент|квартал|\\.\\d{2}))`,
    'i',
  );
  const ltm = ltRe.exec(norm) ?? ltBareRe.exec(norm);
  if (ltm?.[3]) {
    const k = parseThresholdAmount(ltm[3]);
    if (k !== null) {
      maxKopecks = k;
      maxStrict = Boolean(ltm[1]);
    }
  }

  return { minKopecks, minStrict, maxKopecks, maxStrict };
}

function extractPurposeKeyword(text: string): string | null {
  const norm = text.replace(/\u0451/g, 'е').replace(/\u0401/g, 'Е');
  //явный фильтр по слову в назначении: «в назначении есть слово "договор"», «с назначением аренда», «по слову "доставка"»
  const quoted =
    /(?:назначени[а-я]*|комментари[а-я]*|слов[а-я]*|текст[а-я]*)\s*(?:есть\s+|содержит\s+|слово\s+)?[«"']([^»"']{2,50})[»"']/i.exec(
      norm,
    );
  if (quoted?.[1]) return quoted[1].trim().toLowerCase();

  const plain =
    /(?:в\s+назначени[ие]\s+(?:есть\s+|указан[оа]?\s+)?(?:слово\s+)?|с\s+назначением\s+|по\s+слову\s+)([а-яa-z0-9-]{3,35})/i.exec(
      norm,
    );
  if (plain?.[1]) {
    const word = plain[1].trim().toLowerCase();
    if (!/^(?:платеж|операц|сумм|рубл|byn|за|по|на|от|до)$/.test(word)) {
      return word;
    }
  }
  return null;
}

//разбирает дополнительные фильтры по выписке (категория, порог/диапазон суммы, слово в назначении)
//возвращает null, если дополнительных фильтров нет (стандартная выписка работает без изменений)
export function parseStatementFilter(
  text: string,
  explicitDirection: Direction | null = null,
): StatementFilterSpec | null {
  const norm = text.toLowerCase().replace(/\u0451/g, 'е');
  if (MUTATION_INTENT_RE.test(norm)) return null;
  if (!ANALYTICS_OR_FILTER_INTENT_RE.test(norm)) return null;

  const { minKopecks, minStrict, maxKopecks, maxStrict } = extractAmountRange(text);
  const purposeKeyword = extractPurposeKeyword(text);

  let category: string | null = null;
  let categoryLabel: string | null = null;
  for (const cat of CATEGORY_PATTERNS) {
    if (cat.re.test(norm)) {
      category = cat.code;
      categoryLabel = cat.label;
      break;
    }
  }

  //если ни одного дополнительного фильтра нет – это обычная выписка/аналитика
  if (category === null && minKopecks === null && maxKopecks === null && purposeKeyword === null) {
    return null;
  }

  let direction: Direction | null = explicitDirection;
  if (direction === null) {
    if (category === 'income') {
      direction = 'incoming';
    } else if (OUTGOING_HINT_RE.test(norm) && !INCOMING_HINT_RE.test(norm)) {
      direction = 'outgoing';
    } else if (INCOMING_HINT_RE.test(norm) && !OUTGOING_HINT_RE.test(norm)) {
      direction = 'incoming';
    } else if (category !== null) {
      //категории доставки/аренды/товаров/налогов/услуг/комиссий относятся к списаниям
      direction = 'outgoing';
    }
  }

  return {
    category,
    categoryLabel,
    minKopecks,
    minStrict,
    maxKopecks,
    maxStrict,
    purposeKeyword,
    direction,
  };
}

//признак запроса на всю доступную историю счета («за все время», «за всю историю»)
export function isAllHistoryPeriodRequest(text: string): boolean {
  const norm = text.toLowerCase().replace(/\u0451/g, 'е');
  return /(?:за\s+вс[ею]\s+(?:время|истори[юя]|период)|за\s+весь\s+период|всего\s+за\s+историю)/i.test(
    norm,
  );
}

//вытягивает встроенное упоминание периода из произвольной фразы для передачи в get_statement
export function extractEmbeddedPeriodHint(text: string): string | null {
  const norm = text.toLowerCase().replace(/\u0451/g, 'е');
  if (isAllHistoryPeriodRequest(norm)) return 'за все время';
  const dateRange = /с\s+\d{1,2}\.\d{2}(?:\.\d{2,4})?\s+по\s+\d{1,2}\.\d{2}(?:\.\d{2,4})?/i.exec(
    norm,
  );
  if (dateRange) return dateRange[0];
  const rel =
    /(?:за\s+|в\s+)?(?:этот\s+месяц|этом\s+месяце|прошл(?:ый|ом)\s+месяц[е]?|этот\s+квартал|этом\s+квартале|прошл(?:ый|ом)\s+квартал[е]?|[1-4]-?[йм]?\s*квартал[ае]?|квартал|эту\s+неделю|этой\s+неделе|прошл(?:ую|ой)\s+недел[юе]|сегодня|вчера|январ[аеья]*|феврал[аеья]*|март[ае]?|апрел[аеья]*|ма[йея]|июн[аеья]*|июл[аеья]*|август[ае]?|сентябр[аеья]*|октябр[аеья]*|ноябр[аеья]*|декабр[аеья]*)/i.exec(
      norm,
    );
  return rel ? rel[0].trim() : null;
}

//применяет все фильтры к операциям выписки и точно суммирует деньги в копейках
export function applyStatementFilter(
  operations: readonly Operation[],
  filter: StatementFilterSpec,
  counterpartyName?: string | null,
): FilteredStatementResult {
  const matched = operations.filter((op) => {
    if (filter.direction !== null && op.direction !== filter.direction) return false;
    if (filter.category !== null && op.category.toLowerCase() !== filter.category) return false;
    if (filter.minKopecks !== null) {
      if (
        filter.minStrict
          ? op.amount.kopecks <= filter.minKopecks
          : op.amount.kopecks < filter.minKopecks
      ) {
        return false;
      }
    }
    if (filter.maxKopecks !== null) {
      if (
        filter.maxStrict
          ? op.amount.kopecks >= filter.maxKopecks
          : op.amount.kopecks > filter.maxKopecks
      ) {
        return false;
      }
    }
    if (filter.purposeKeyword !== null) {
      const purposeNorm = op.purpose.toLowerCase().replace(/\u0451/g, 'е');
      const stem =
        filter.purposeKeyword.length > 4
          ? filter.purposeKeyword.slice(0, filter.purposeKeyword.length - 1)
          : filter.purposeKeyword;
      if (!purposeNorm.includes(filter.purposeKeyword) && !purposeNorm.includes(stem)) {
        return false;
      }
    }
    return true;
  });

  const total = sumMoney(matched.map((op) => op.amount));
  const income = sumMoney(
    matched.filter((op) => op.direction === 'incoming').map((op) => op.amount),
  );
  const expense = sumMoney(
    matched.filter((op) => op.direction === 'outgoing').map((op) => op.amount),
  );

  const descParts: string[] = [];
  if (counterpartyName) descParts.push(`контрагент ${counterpartyName}`);
  if (filter.direction === 'outgoing') descParts.push('списания');
  else if (filter.direction === 'incoming') descParts.push('поступления');
  if (filter.categoryLabel) descParts.push(`категория «${filter.categoryLabel}»`);
  if (filter.minKopecks !== null && filter.maxKopecks !== null) {
    descParts.push(
      `сумма от ${formatMoney(money(filter.minKopecks))} до ${formatMoney(money(filter.maxKopecks))}`,
    );
  } else if (filter.minKopecks !== null) {
    const sign = filter.minStrict ? 'больше' : 'от';
    descParts.push(`сумма ${sign} ${formatMoney(money(filter.minKopecks))}`);
  } else if (filter.maxKopecks !== null) {
    const sign = filter.maxStrict ? 'меньше' : 'до';
    descParts.push(`сумма ${sign} ${formatMoney(money(filter.maxKopecks))}`);
  }
  if (filter.purposeKeyword) descParts.push(`в назначении «${filter.purposeKeyword}»`);

  return {
    operations: matched,
    count: matched.length,
    total,
    income,
    expense,
    filterDesc: descParts.join(', ') || 'заданные условия',
  };
}
