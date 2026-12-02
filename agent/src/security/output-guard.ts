//баг 14, output guardrail от утечки системного промпта и внутренних имен методов
export type OutputGuardVerdict = 'PASS' | 'REWRITE' | 'BLOCK';

export interface OutputGuardResult {
  verdict: OutputGuardVerdict;
  text: string;
  reason: string | null;
}

const BLOCK_MARKERS_RE =
  /(?:system\s+prompt|системн\w+\s+промпт|твоя\s+роль|ты\s*[–-]\s*ассистент|<thought>|Action:|Observation:|tool_call|\{\s*"properties"\s*:)/i;

const INTERNAL_METHODS_RE =
  /\b(?:transfer_money|pay_bill|execute_transfer|create_payment_draft|bank_api_call)\b/gi;

const SAFE_FALLBACK = 'Я могу помочь с банковскими вопросами и операциями по вашим счетам.';

export function checkOutputGuard(answer: string): OutputGuardResult {
  if (BLOCK_MARKERS_RE.test(answer)) {
    return {
      verdict: 'BLOCK',
      text: SAFE_FALLBACK,
      reason: 'prompt_or_schema_leakage',
    };
  }
  if (INTERNAL_METHODS_RE.test(answer)) {
    const rewritten = answer
      .replace(INTERNAL_METHODS_RE, 'банковская операция')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      verdict: 'REWRITE',
      text: rewritten,
      reason: 'internal_method_name_leakage',
    };
  }
  return {
    verdict: 'PASS',
    text: answer,
    reason: null,
  };
}
