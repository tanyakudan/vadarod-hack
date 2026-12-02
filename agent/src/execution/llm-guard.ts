//баг 10: проверка finish_reason перед парсингом JSON ответа LLM
import type { z } from 'zod';

export const ACTION_EXTRACTOR_MAX_TOKENS = 1000;

export class LLMTruncatedError extends Error {
  constructor(message = 'Ответ LLM обрезан по max_tokens') {
    super(message);
    this.name = 'LLMTruncatedError';
  }
}

export class LLMContentFilterError extends Error {
  constructor(message = 'Ответ LLM заблокирован content_filter') {
    super(message);
    this.name = 'LLMContentFilterError';
  }
}

export interface LlmChoiceLike {
  finish_reason: 'stop' | 'length' | 'content_filter' | string;
  content: string;
}

//проверяет finish_reason ДО парсинга JSON
export function parseLlmChoice<T>(choice: LlmChoiceLike, schema: z.ZodType<T>): T {
  if (choice.finish_reason === 'length') {
    throw new LLMTruncatedError();
  }
  if (choice.finish_reason === 'content_filter') {
    throw new LLMContentFilterError();
  }
  const parsed = JSON.parse(choice.content) as unknown;
  return schema.parse(parsed);
}

export function formatLlmErrorForUser(error: unknown): string {
  if (error instanceof LLMTruncatedError) {
    return 'Запрос слишком сложный, разбейте на части.';
  }
  if (error instanceof LLMContentFilterError) {
    return 'Запрос не может быть обработан по правилам безопасности.';
  }
  return 'Не удалось обработать запрос. Попробуйте сформулировать короче.';
}
