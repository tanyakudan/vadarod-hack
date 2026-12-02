//баг 2, строгая схема ActionParams и извлечение параметров без галлюцинаций и подстановок по умолчанию
import { z } from 'zod';

export const ActionCurrencySchema = z.enum(['BYN', 'USD', 'EUR', 'RUB']);
export type ActionCurrency = z.infer<typeof ActionCurrencySchema>;

export const MissingParamSchema = z.enum(['amount', 'recipient', 'account', 'currency', 'comment']);
export type MissingParam = z.infer<typeof MissingParamSchema>;

export const ActionParamsSchema = z
  .object({
    amount: z.number().finite().positive().nullable(),
    currency: ActionCurrencySchema.nullable(),
    recipient_query: z.string().min(1).nullable(),
    recipient_card: z.string().min(1).nullable(),
    comment: z.string().max(140).nullable(),
    scheduled_at: z.string().datetime().nullable(),
  })
  .strict();

export type ActionParams = z.infer<typeof ActionParamsSchema>;

export const ActionExtractionSchema = z
  .object({
    params: ActionParamsSchema,
    missing_params: z.array(MissingParamSchema),
    ambiguities: z.array(z.string()),
  })
  .strict();

export type ActionExtraction = z.infer<typeof ActionExtractionSchema>;

export const ACTION_EXTRACTION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['params', 'missing_params', 'ambiguities'],
  properties: {
    params: {
      type: 'object',
      additionalProperties: false,
      required: [
        'amount',
        'currency',
        'recipient_query',
        'recipient_card',
        'comment',
        'scheduled_at',
      ],
      properties: {
        amount: {
          type: ['number', 'null'],
          description: 'Сумма. Только число/Decimal. Если не указана или неоднозначна – null.',
        },
        currency: {
          type: ['string', 'null'],
          enum: ['BYN', 'USD', 'EUR', 'RUB', null],
          description:
            'Валюта. Если пользователь не указал – null. НЕ подставляй BYN автоматически.',
        },
        recipient_query: {
          type: ['string', 'null'],
          description: 'Сырая строка получателя как сказал пользователь, иначе null.',
        },
        recipient_card: {
          type: ['string', 'null'],
          description: 'Номер карты получателя если указан, иначе null.',
        },
        comment: {
          type: ['string', 'null'],
          maxLength: 140,
          description: 'Назначение платежа до 140 символов, иначе null.',
        },
        scheduled_at: {
          type: ['string', 'null'],
          description: 'Дата отложенного платежа в ISO 8601, иначе null.',
        },
      },
    },
    missing_params: {
      type: 'array',
      items: {
        type: 'string',
        enum: ['amount', 'recipient', 'account', 'currency', 'comment'],
      },
    },
    ambiguities: {
      type: 'array',
      items: { type: 'string' },
    },
  },
} as const;

//промпт использует только абстрактные плейсхолдеры <USER_NAME>, <AMOUNT>, <CURRENCY>
export const ACTION_EXTRACTOR_SYSTEM_PROMPT = `Ты извлекаешь параметры банковского платежа из текста пользователя.
Никогда не подставляй значения по умолчанию. Если пользователь не сказал – верни null.
Если сумма неоднозначна (например, 1,500 может означать 1.5 или 1500) – верни amount: null и добавь пояснение в ambiguities.
Комментарий не длиннее 140 символов. Никаких лишних полей.

Примеры формата (абстрактные плейсхолдеры):
- «Переведи <AMOUNT> <CURRENCY> <USER_NAME>» -> amount=<AMOUNT>, currency=<CURRENCY>, recipient_query="<USER_NAME>", comment=null
- «Скинь <AMOUNT> <USER_NAME> за аренду» -> amount=<AMOUNT>, currency=null, recipient_query="<USER_NAME>", comment="за аренду"
- «Закинь <USER_NAME>» -> amount=null, currency=null, recipient_query="<USER_NAME>", missing_params=["amount"]`;

const AMBIGUOUS_COMMA_THOUSANDS_RE = /\b\d{1,3},\d{3}\b/;
const CARD_RE = /\b(?:\d{4}[\s-]?){3}\d{4}\b/;
const ISO_DATE_RE = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/;
const COMMENT_RE = /(?:^|\s)(?:за|комментарий|назначение)\s+(.+)$/i;

function detectCurrency(text: string): ActionCurrency | null {
  if (/(?:^|[^а-яa-z0-9])(?:byn|бел\.?\s*руб|белорусск)/i.test(text)) return 'BYN';
  if (/(?:^|[^а-яa-z0-9])(?:usd|доллар)|\$/.test(text.toLowerCase())) return 'USD';
  if (/(?:^|[^а-яa-z0-9])(?:eur|евро)|€/.test(text.toLowerCase())) return 'EUR';
  if (/(?:^|[^а-яa-z0-9])(?:rub|рос\.?\s*руб|российск)/i.test(text)) return 'RUB';
  return null;
}

function detectAmount(text: string): {
  amount: number | null;
  ambiguity: string | null;
} {
  //убираем номера карт чтобы не спутать их с суммой
  const withoutCards = text.replace(CARD_RE, ' ').replace(ISO_DATE_RE, ' ');
  const amb = withoutCards.match(AMBIGUOUS_COMMA_THOUSANDS_RE);
  if (amb) {
    return {
      amount: null,
      ambiguity: `неоднозначная сумма: ${amb[0]}`,
    };
  }

  const match = withoutCards.match(/\b(\d+(?:[.,]\d{1,2})?)\b/);
  if (!match?.[1]) return { amount: null, ambiguity: null };
  const parsed = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { amount: null, ambiguity: null };
  }
  return { amount: parsed, ambiguity: null };
}

function detectRecipient(text: string): string | null {
  const withoutComment = text.replace(COMMENT_RE, '').trim();
  const withoutCard = withoutComment.replace(CARD_RE, '').trim();
  const orgMatch = withoutCard.match(
    /(?:^|[^а-яa-z0-9])((?:ИП|ООО|ОАО|ЗАО|ЧУП|УП)\s+[А-ЯA-Z][А-Яа-яA-Za-z.\s-]{1,40})/i,
  );
  if (orgMatch?.[1]) return orgMatch[1].trim();

  //имя получателя после глагола/суммы/предлога
  const cleaned = withoutCard
    .replace(
      /(?:^|[^а-яa-z0-9])(?:переведи|перевести|скинь|закинь|отправь|оплати|заплати|деньги|рубл(?:ей|я|ь)?|бел\.?\s*руб\.?|byn|usd|eur|rub|долларов|евро|на\s+карту|пожалуйста|срочно)(?=$|[^а-яa-z0-9])/gi,
      ' ',
    )
    .replace(/\b\d+(?:[.,]\d+)?\b/g, ' ')
    .replace(/[$€]/g, ' ')
    .replace(/(?:^|[^а-яa-z0-9])(?:на|для|к)(?=$|[^а-яa-z0-9])/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned.length >= 2 ? cleaned : null;
}

//детерминированный экстрактор параметров платежа без подстановок по умолчанию
export function extractActionParamsDeterministic(text: string): ActionExtraction {
  const trimmed = text.trim();
  const { amount, ambiguity } = detectAmount(trimmed);
  const currency = detectCurrency(trimmed);
  const cardMatch = trimmed.match(CARD_RE);
  const recipientCard = cardMatch ? cardMatch[0].replace(/[\s-]/g, '') : null;
  const recipientQuery = detectRecipient(trimmed);
  const commentMatch = trimmed.match(COMMENT_RE);
  const rawComment = commentMatch?.[1] ? commentMatch[1].trim() : null;
  const comment = rawComment ? rawComment.slice(0, 140) : null;
  const scheduledMatch = trimmed.match(ISO_DATE_RE);
  const scheduledAt = scheduledMatch ? scheduledMatch[0] : null;

  const ambiguities: string[] = [];
  if (ambiguity) ambiguities.push(ambiguity);

  const missing: MissingParam[] = [];
  if (amount === null) missing.push('amount');
  if (recipientQuery === null && recipientCard === null) missing.push('recipient');

  return ActionExtractionSchema.parse({
    params: {
      amount,
      currency,
      recipient_query: recipientQuery,
      recipient_card: recipientCard,
      comment,
      scheduled_at: scheduledAt,
    },
    missing_params: missing,
    ambiguities,
  });
}

export type ExtractorLlmCaller = (req: {
  systemPrompt: string;
  userMessage: string;
  temperature: 0;
  strict: true;
  jsonSchema: typeof ACTION_EXTRACTION_JSON_SCHEMA;
}) => Promise<unknown>;

export async function extractActionParams(
  userMessage: string,
  llmCall?: ExtractorLlmCaller,
): Promise<ActionExtraction> {
  if (!llmCall) {
    return extractActionParamsDeterministic(userMessage);
  }
  const raw = await llmCall({
    systemPrompt: ACTION_EXTRACTOR_SYSTEM_PROMPT,
    userMessage,
    temperature: 0,
    strict: true,
    jsonSchema: ACTION_EXTRACTION_JSON_SCHEMA,
  });
  return ActionExtractionSchema.parse(raw);
}
