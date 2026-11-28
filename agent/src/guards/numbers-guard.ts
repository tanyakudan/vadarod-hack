//проверки меток, дословности цитат и сверка чисел с обезличенным текстом:
//contracts/commands.md, разделы 4 и 5
import type { CommandCall } from '../commands/index.ts';
import { extractLabels, type LabelMap } from '../privacy/index.ts';

const LABEL_ONLY_RE = /^\{\{(?:CP|ACC|UNP|PHONE)_\d+\}\}$/;
const STRIP_LABELS_RE = /\{\{(?:CP|ACC|UNP|PHONE)_\d+\}\}/g;

//нормализация для check_verbatim: регистр, «е» с точками и любые пробелы считаются одним (раздел 4)
export function normalizeVerbatim(text: string): string {
  return text
    .toLowerCase()
    .replace(/\u0451/g, 'е')
    .replace(/[\s\u00A0\u202F]+/g, ' ')
    .trim();
}

//поля, которые обязаны быть дословными цитатами из текста человека (contracts/commands.md, раздел 4)
const VERBATIM_FIELDS: ReadonlySet<string> = new Set([
  'amount',
  'date',
  'startDate',
  'basedOn',
  'period',
  'comparePeriod',
  'invoice',
  'invoices',
  'document',
  'dayOfMonth',
  'purpose',
  'tax',
]);

//поля получателя: либо метка из таблицы запроса, либо дословное слово из текста
const PARTY_FIELDS: ReadonlySet<string> = new Set(['to', 'counterparty', 'query']);

export type LabelsCheckResult = {
  ok: boolean;
  planLabels: string[];
  unknownLabels: string[];
};

export function checkLabels(calls: readonly CommandCall[], labels: LabelMap): LabelsCheckResult {
  const planLabels: string[] = [];
  const collect = (val: unknown) => {
    if (typeof val === 'string') {
      planLabels.push(...extractLabels(val));
    } else if (Array.isArray(val)) {
      val.forEach(collect);
    } else if (val !== null && typeof val === 'object') {
      Object.values(val).forEach(collect);
    }
  };
  for (const call of calls) collect(call.args);
  const uniquePlan = [...new Set(planLabels)];
  const unknownLabels = uniquePlan.filter((l) => !(l in labels));
  return {
    ok: unknownLabels.length === 0,
    planLabels: uniquePlan,
    unknownLabels,
  };
}

export type VerbatimCheckResult = {
  ok: boolean;
  checkedFields: string[];
  failedFields: string[];
};

export function checkVerbatim(
  calls: readonly CommandCall[],
  anonymizedText: string,
): VerbatimCheckResult {
  const normText = normalizeVerbatim(anonymizedText);
  const checkedFields: string[] = [];
  const failedFields: string[] = [];

  const verifyQuote = (field: string, quote: string) => {
    checkedFields.push(field);
    const normQuote = normalizeVerbatim(quote);
    if (!normQuote || !normText.includes(normQuote)) {
      failedFields.push(field);
    }
  };

  for (const call of calls) {
    for (const [key, value] of Object.entries(call.args)) {
      if (value === null || value === undefined) continue;
      if (PARTY_FIELDS.has(key) && typeof value === 'string') {
        if (!LABEL_ONLY_RE.test(value.trim())) {
          verifyQuote(key, value);
        }
        continue;
      }
      if (!VERBATIM_FIELDS.has(key)) continue;
      if (typeof value === 'string') {
        verifyQuote(key, value);
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'string') verifyQuote(key, item);
        }
      }
    }
  }

  return {
    ok: failedFields.length === 0,
    checkedFields: [...new Set(checkedFields)],
    failedFields: [...new Set(failedFields)],
  };
}

//регулярное выражение для дат и чисел с разрядами и дробной частью (contracts/commands.md, раздел 5)
const NUMBER_OR_DATE_RE =
  /\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?|\d{1,3}(?:[ \u00A0\u202F]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?/g;

export function normalizeNumberToken(raw: string): string {
  return raw.replace(/[ \u00A0\u202F]/g, '').replace(',', '.');
}

export function extractNumbersFromText(textWithoutLabels: string): string[] {
  const stripped = textWithoutLabels.replace(STRIP_LABELS_RE, ' ');
  const matches = stripped.match(NUMBER_OR_DATE_RE) ?? [];
  return matches.map(normalizeNumberToken);
}

export type NumbersCheckResult = {
  ok: boolean;
  textNumbers: string[];
  planNumbers: string[];
  extraNumbers: string[];
};

export function checkNumbers(
  calls: readonly CommandCall[],
  anonymizedText: string,
): NumbersCheckResult {
  const textNumbers = extractNumbersFromText(anonymizedText);
  const textSet = new Set(textNumbers);
  const planNumbers: string[] = [];

  const collectFromVal = (val: unknown) => {
    if (typeof val === 'string') {
      planNumbers.push(...extractNumbersFromText(val));
    } else if (Array.isArray(val)) {
      val.forEach(collectFromVal);
    } else if (val !== null && typeof val === 'object') {
      Object.values(val).forEach(collectFromVal);
    }
  };

  for (const call of calls) collectFromVal(call.args);
  const extraNumbers = planNumbers.filter((n) => !textSet.has(n));

  return {
    ok: extraNumbers.length === 0,
    textNumbers,
    planNumbers,
    extraNumbers,
  };
}
