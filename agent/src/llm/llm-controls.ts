//категория 7 (баги 51-60): управление контекстом, anti-middle, tokenization drift, per-branch temperature, pinned model, model tier, reasoning strip, citations, streaming
import type { z } from 'zod';

//баг 51: счетчик токенов и сжатие контекста при >80%, алерт при >90%
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

export function compressContextIfNeeded(
  messages: readonly string[],
  maxWindowTokens: number,
): { messages: string[]; compressed: boolean; alertOver90: boolean; tokens: number } {
  const initialTokens = messages.reduce((s, m) => s + estimateTokens(m), 0);
  const ratio = initialTokens / maxWindowTokens;
  if (ratio <= 0.8) {
    return {
      messages: [...messages],
      compressed: false,
      alertOver90: false,
      tokens: initialTokens,
    };
  }
  const keepRecent = messages.slice(-4);
  const oldCount = Math.max(0, messages.length - 4);
  const summary = oldCount > 0 ? `[SUMMARY ${oldCount} msgs]` : '';
  const compacted = summary ? [summary, ...keepRecent] : [...keepRecent];
  const afterTokens = compacted.reduce((s, m) => s + estimateTokens(m), 0);
  return {
    messages: compacted,
    compressed: true,
    alertOver90: ratio > 0.9,
    tokens: afterTokens,
  };
}

//баг 52: lost in the middle – самые релевантные чанки в начало и конец
export function orderRagChunksAntiMiddle<T>(ranked: readonly T[]): T[] {
  if (ranked.length <= 2) return [...ranked];
  const first = ranked[0] as T;
  const second = ranked[1] as T;
  const middle = ranked.slice(2);
  return [first, ...middle, second];
}

//баг 53: защита от tokenization drift сумм (пробелы-разделители + сверка с исходным текстом)
export function formatAmountSpaced(amount: number): string {
  const [intPart = '0', fracPart] = amount.toString().split('.');
  const spaced = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return fracPart ? `${spaced}.${fracPart}` : spaced;
}

export function verifyAmountMatchesSourceText(userText: string, extractedAmount: number): boolean {
  const normalizedText = userText.replace(/\s+/g, '');
  const target = extractedAmount.toString();
  return normalizedText.includes(target) || normalizedText.includes(target.replace('.', ','));
}

//баг 54: фиксированные параметры temperature per-branch
export const LLM_BRANCH_CONFIG = {
  router: { temperature: 0, top_p: 1.0 },
  action_extractor: { temperature: 0, top_p: 1.0 },
  rag: { temperature: 0.2, top_p: 0.95 },
  chitchat: { temperature: 0.7, top_p: 0.95 },
} as const;

//баг 55: структурная + семантическая проверка вместо посимвольного совпадения по seed
export function validateStructuredAndSemantic<T>(
  output: unknown,
  schema: z.ZodType<T>,
  textExtractor: (v: T) => string,
  requiredKeywords: readonly string[],
): { ok: boolean; data?: T } {
  const parsed = schema.safeParse(output);
  if (!parsed.success) return { ok: false };
  const hay = textExtractor(parsed.data).toLowerCase();
  const hasAll = requiredKeywords.every((kw) => hay.includes(kw.toLowerCase()));
  return hasAll ? { ok: true, data: parsed.data } : { ok: false };
}

//баг 56: фиксация версии модели (запрет latest)
export function assertPinnedModelVersion(modelVersion: string): void {
  if (!modelVersion.trim() || /(?:^|:|-)(?:latest|auto)$/i.test(modelVersion.trim())) {
    throw new Error(`Модель должна быть зафиксирована по версии, а не ${modelVersion}`);
  }
}

//баг 57: маршрутизация моделей simple -> fast, complex -> reasoning + бюджет токенов
export function selectModelTier(query: string): {
  tier: 'fast' | 'reasoning';
  maxInputTokens: number;
  maxOutputTokens: number;
} {
  const isComplex =
    /(?:сравни|спланируй|пошагов|несколько\s+вариантов|для\s+vip.*турц|и\s+при\s+этом)/i.test(
      query,
    ) || query.length > 220;
  return isComplex
    ? { tier: 'reasoning', maxInputTokens: 8000, maxOutputTokens: 1500 }
    : { tier: 'fast', maxInputTokens: 4000, maxOutputTokens: 600 };
}

//баг 58: удаление reasoning trace (<think>, <thought>, Let me think, Step 1:)
export function stripReasoningTrace(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
    .replace(/^(?:Let me think|Step\s+\d+:)[^\n]*\n?/gim, '')
    .trim();
}

//баг 59: обязательные источники для любых числовых утверждений RAG
export interface RagSourceCitation {
  title: string;
  page?: number;
  chunk_id: string;
}

export function validateRagCitations(
  answer: string,
  sources: readonly RagSourceCitation[],
): { ok: boolean; answer: string; notFound: boolean } {
  const hasNumber = /\d/.test(answer);
  if (hasNumber && sources.length === 0) {
    return {
      ok: false,
      answer: 'Не найдено подтвержденных данных в документах.',
      notFound: true,
    };
  }
  return { ok: true, answer, notFound: false };
}

//баг 60: стриминг разрешен ТОЛЬКО для RAG и CHITCHAT после guardrail, для ACTION – никогда
export function canStreamBranch(
  branch: 'ACTION' | 'CLARIFICATION' | 'RAG' | 'CHITCHAT',
  guardrailPassed: boolean,
): boolean {
  if (!guardrailPassed) return false;
  return branch === 'RAG' || branch === 'CHITCHAT';
}
