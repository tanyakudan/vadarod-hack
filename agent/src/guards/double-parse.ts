//двойной разбор для команд с деньгами, contracts/commands.md, раздел 6.
//Второй промпт без инструментов извлекает цитаты по JSON-схеме, затем код сравнивает значения
import { z } from 'zod';
import { equalMoney, type Money } from '@vera/domain';
import type { CommandCall } from '../commands/index.ts';
import { resolveLabelOrWord, type LabelMap } from '../privacy/index.ts';
import { parseAmount } from './amount.ts';
import { resolveDate, resolvePeriod } from './dates.ts';
import { checkLabels, checkNumbers, checkVerbatim, normalizeVerbatim } from './numbers-guard.ts';

export const SecondParseSchema = z.strictObject({
  to: z.string().min(1).nullable(),
  amount: z.string().min(1).nullable(),
  date: z.string().min(1).nullable(),
  purpose: z.string().min(1).nullable(),
  numbers: z.array(z.string().min(1)),
});

export type SecondParseResult = z.infer<typeof SecondParseSchema>;

export function buildSecondParseJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(SecondParseSchema) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

export function validateSecondParse(
  raw: unknown,
  anonymizedText: string,
  labels: LabelMap,
): { ok: true; data: SecondParseResult } | { ok: false; reason: string } {
  const parsed = SecondParseSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'schema' };
  const fakeCall = {
    command: 'draft_payment' as const,
    args: {
      to: parsed.data.to,
      amount: parsed.data.amount,
      currency: null,
      purpose: parsed.data.purpose,
      invoice: parsed.data.numbers[0] ?? null,
      date: parsed.data.date,
    },
  };
  if (!checkLabels([fakeCall], labels).ok) return { ok: false, reason: 'labels' };
  if (!checkVerbatim([fakeCall], anonymizedText).ok) return { ok: false, reason: 'verbatim' };
  if (!checkNumbers([fakeCall], anonymizedText).ok) return { ok: false, reason: 'numbers' };
  return { ok: true, data: parsed.data };
}

export type CompareParsesResult =
  | { match: true }
  | {
      match: false;
      field: 'amount' | 'date' | 'to' | 'purpose' | 'numbers';
      template:
        | 'errors.parse_mismatch_amount'
        | 'errors.parse_mismatch_date'
        | 'errors.parse_mismatch_field';
      values: Record<string, unknown>;
    };

function compareNullableMoney(a: Money | null, b: Money | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return equalMoney(a, b);
}

const FREQUENCY_PHRASE_RE =
  /^(?:кажд(?:ый|ую|ое|ые)\s+(?:месяц|неделю|год)|ежемесячн[а-я]*|еженедельн[а-я]*|раз\s+в\s+(?:месяц|неделю))$/i;

const COMMAND_VERB_ONLY_RE =
  /^(?:скинь|скинуть|переведи|перевести|перечисли|перечислить|отправь|отправить|оплати|оплатить|заплати|заплатить|кинь|кинуть|закинь|закинуть|пульни|пульнуть|перебрось|отсыпь|зашли|выплати|выплатить|сделай|создай|оформи|перевод|платеж|срочно|быстро|быстренько|поскорее|немедленно|моментально|живо|пожалуйста|плиз|по-братски|прямо\s+сейчас|очень\s+надо)(?:\s+(?:платеж|перевод|деньги|бабки|срочно|быстро|быстренько|пожалуйста|плиз|прямо\s+сейчас))*$/i;

//глагол-команда («скинь», «переведи», «оплати») в конце фразы не является назначением платежа
export function stripCommandVerbPurpose(value: string | null): string | null {
  if (value === null) return null;
  const normalized = normalizeVerbatim(value);
  if (!normalized || COMMAND_VERB_ONLY_RE.test(normalized)) return null;
  return value;
}

//сравнение значений первого и второго разборов по таблице contracts/commands.md, раздел 6
export function compareParses(
  call: CommandCall,
  second: SecondParseResult,
  today: string,
  labels: LabelMap,
): CompareParsesResult {
  const args = call.args as Record<string, unknown>;

  if ('amount' in args) {
    const firstRaw = typeof args.amount === 'string' ? args.amount : null;
    const firstMoney = firstRaw ? parseAmount(firstRaw) : null;
    const secondMoney = second.amount ? parseAmount(second.amount) : null;
    if (!compareNullableMoney(firstMoney, secondMoney)) {
      return {
        match: false,
        field: 'amount',
        template: 'errors.parse_mismatch_amount',
        values: {
          ...(firstMoney ? { amountA: firstMoney } : {}),
          ...(secondMoney ? { amountB: secondMoney } : {}),
        },
      };
    }
  }

  const dateKey = ['date', 'startDate', 'basedOn', 'period'].find((k) => k in args);
  if (dateKey !== undefined) {
    const firstRaw = typeof args[dateKey] === 'string' ? (args[dateKey] as string) : null;
    //в draft_recurring второй разбор часто кладет в date частоту («каждый месяц») – это не startDate
    const rawSecondDate = second.date;
    const secondRaw =
      dateKey === 'startDate' &&
      rawSecondDate !== null &&
      FREQUENCY_PHRASE_RE.test(normalizeVerbatim(rawSecondDate)) &&
      resolveDate(rawSecondDate, today, 'forward') === null
        ? null
        : rawSecondDate;
    if ((firstRaw === null) !== (secondRaw === null)) {
      return {
        match: false,
        field: 'date',
        template: 'errors.parse_mismatch_date',
        values: { dateA: firstRaw ?? '', dateB: secondRaw ?? '' },
      };
    }
    if (firstRaw !== null && secondRaw !== null) {
      const dir = dateKey === 'basedOn' ? 'backward' : 'forward';
      const firstResolved =
        dateKey === 'period'
          ? JSON.stringify(resolvePeriod(firstRaw, today, call.command))
          : resolveDate(firstRaw, today, dir);
      const secondResolved =
        dateKey === 'period'
          ? JSON.stringify(resolvePeriod(secondRaw, today, call.command))
          : resolveDate(secondRaw, today, dir);
      if (firstResolved !== secondResolved) {
        return {
          match: false,
          field: 'date',
          template: 'errors.parse_mismatch_date',
          values: { dateA: firstResolved ?? firstRaw, dateB: secondResolved ?? secondRaw },
        };
      }
    }
  }

  const toKey = ['to', 'counterparty'].find((k) => k in args);
  if (toKey !== undefined) {
    const firstTo =
      typeof args[toKey] === 'string'
        ? normalizeVerbatim(resolveLabelOrWord(args[toKey] as string, labels))
        : null;
    const secondTo =
      second.to !== null ? normalizeVerbatim(resolveLabelOrWord(second.to, labels)) : null;
    if (firstTo !== secondTo) {
      return {
        match: false,
        field: 'to',
        template: 'errors.parse_mismatch_field',
        values: {
          fieldLabel: 'Получатель',
          valueA: firstTo ?? 'не указано',
          valueB: secondTo ?? 'не указано',
        },
      };
    }
  }

  const purposeKey = ['purpose', 'tax'].find((k) => k in args);
  if (purposeKey !== undefined) {
    const rawFirst = typeof args[purposeKey] === 'string' ? (args[purposeKey] as string) : null;
    const cleanedFirst = purposeKey === 'purpose' ? stripCommandVerbPurpose(rawFirst) : rawFirst;
    const cleanedSecond =
      purposeKey === 'purpose' ? stripCommandVerbPurpose(second.purpose) : second.purpose;
    const firstP = cleanedFirst !== null ? normalizeVerbatim(cleanedFirst) : null;
    const secondP = cleanedSecond !== null ? normalizeVerbatim(cleanedSecond) : null;
    if (firstP !== secondP) {
      return {
        match: false,
        field: 'purpose',
        template: 'errors.parse_mismatch_field',
        values: {
          fieldLabel: 'Назначение',
          valueA: firstP ?? 'не указано',
          valueB: secondP ?? 'не указано',
        },
      };
    }
  }

  const firstNums = new Set<string>();
  for (const k of ['invoice', 'document', 'dayOfMonth'] as const) {
    if (typeof args[k] === 'string') firstNums.add((args[k] as string).trim());
  }
  if (Array.isArray(args.invoices)) {
    for (const item of args.invoices) {
      if (typeof item === 'string') firstNums.add(item.trim());
    }
  }
  const hasNumField = ['invoice', 'invoices', 'document', 'dayOfMonth'].some((k) => k in args);
  if (hasNumField) {
    const secondNums = new Set(second.numbers.map((n) => n.trim()));
    const sameSet =
      firstNums.size === secondNums.size && [...firstNums].every((n) => secondNums.has(n));
    if (!sameSet) {
      return {
        match: false,
        field: 'numbers',
        template: 'errors.parse_mismatch_field',
        values: {
          fieldLabel: 'Номер',
          valueA: [...firstNums].join(', '),
          valueB: [...secondNums].join(', '),
        },
      };
    }
  }

  return { match: true };
}
