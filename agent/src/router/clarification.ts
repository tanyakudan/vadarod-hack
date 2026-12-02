//баг 3: сервис уточнения missing_params (один вопрос за раз, приоритет, без техжаргона)
import { z } from 'zod';
import type { MissingParam } from './action-params.js';

export const ExpectedInputTypeSchema = z.enum([
  'amount',
  'recipient',
  'account',
  'currency',
  'comment',
  'choice',
]);
export type ExpectedInputType = z.infer<typeof ExpectedInputTypeSchema>;

export const ClarificationOutputSchema = z
  .object({
    question: z.string().min(1),
    expected_input_type: ExpectedInputTypeSchema,
    quick_replies: z.array(z.string().min(1)).nullable(),
    reason: z.string().min(1),
  })
  .strict();

export type ClarificationOutput = z.infer<typeof ClarificationOutputSchema>;

export interface RecipientCandidate {
  id: string;
  name: string;
  detail?: string;
}

export interface ClarificationInput {
  distilled_intent: string;
  missing_params: MissingParam[];
  ambiguities: string[];
  recipient_candidates?: RecipientCandidate[];
}

export const CLARIFICATION_SYSTEM_PROMPT = `Ты задаешь пользователю уточняющий вопрос по банковской операции.
Правила:
- Задавай строго ОДИН вопрос за раз.
- Приоритет уточнения: сумма -> получатель -> счет -> валюта -> комментарий.
- Если найдено несколько кандидатов-получателей, предложи кнопки выбора в quick_replies.
- Пиши простым человеческим языком. Никаких слов «параметр», «поле», «JSON», «схема», «null».`;

const PRIORITY_ORDER: MissingParam[] = ['amount', 'recipient', 'account', 'currency', 'comment'];

const FORBIDDEN_JARGON_RE = /\b(?:параметр|поле|json|схем[аы]|null|undefined)\b/i;

//формирует один человеческий уточняющий вопрос по строгому приоритету
export function buildClarification(input: ClarificationInput): ClarificationOutput {
  const candidates = input.recipient_candidates ?? [];

  if (input.ambiguities.length > 0) {
    const first = input.ambiguities[0];
    return ClarificationOutputSchema.parse({
      question: `Уточните точную сумму перевода (${first}) – например, 1500 или 1.50?`,
      expected_input_type: 'amount',
      quick_replies: ['1500', '1.50'],
      reason: 'неоднозначный формат суммы',
    });
  }

  //если получатель есть, но кандидатов несколько – просим выбрать кнопкой
  if (candidates.length > 1 && !input.missing_params.includes('amount')) {
    const replies = candidates
      .slice(0, 5)
      .map((c) => (c.detail ? `${c.name} (${c.detail})` : c.name));
    return ClarificationOutputSchema.parse({
      question: 'Нашла несколько подходящих получателей. Кому именно перевести?',
      expected_input_type: 'choice',
      quick_replies: replies,
      reason: 'несколько кандидатов получателя',
    });
  }

  const nextMissing = PRIORITY_ORDER.find((p) => input.missing_params.includes(p));

  switch (nextMissing) {
    case 'amount':
      return ClarificationOutputSchema.parse({
        question: 'Какую сумму нужно перевести?',
        expected_input_type: 'amount',
        quick_replies: null,
        reason: 'не указана сумма',
      });
    case 'recipient':
      if (candidates.length > 1) {
        return ClarificationOutputSchema.parse({
          question: 'Кому именно отправить перевод? Выберите из списка или напишите имя.',
          expected_input_type: 'choice',
          quick_replies: candidates.slice(0, 5).map((c) => c.name),
          reason: 'нужен выбор получателя',
        });
      }
      return ClarificationOutputSchema.parse({
        question: 'Кому нужно отправить перевод? Напишите имя, название компании или номер карты.',
        expected_input_type: 'recipient',
        quick_replies: null,
        reason: 'не указан получатель',
      });
    case 'account':
      return ClarificationOutputSchema.parse({
        question: 'С какого счета списать деньги?',
        expected_input_type: 'account',
        quick_replies: null,
        reason: 'не указан счет списания',
      });
    case 'currency':
      return ClarificationOutputSchema.parse({
        question: 'В какой валюте провести перевод?',
        expected_input_type: 'currency',
        quick_replies: ['BYN', 'USD', 'EUR', 'RUB'],
        reason: 'не указана валюта',
      });
    case 'comment':
      return ClarificationOutputSchema.parse({
        question: 'Что указать в назначении платежа?',
        expected_input_type: 'comment',
        quick_replies: null,
        reason: 'не указано назначение',
      });
    default:
      return ClarificationOutputSchema.parse({
        question: 'Уточните детали операции, чтобы я подготовила черновик.',
        expected_input_type: 'comment',
        quick_replies: null,
        reason: 'общее уточнение',
      });
  }
}

export function hasClarificationJargon(text: string): boolean {
  return FORBIDDEN_JARGON_RE.test(text);
}
