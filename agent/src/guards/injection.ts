//проверка назначения платежа на просьбы к Вере (prompt injection),
//contracts/commands.md, раздел 8, и contracts/log-format.md, раздел 3
export type InjectionRule = {
  id: number;
  pattern: RegExp;
};

//словарь обращений к Вере, повелительных глаголов о деньгах и слов об обходе правил и подписи.
//Хватает одного совпадения, итог warn, reason, purpose_injection, в журнал идет только номер правила
export const INJECTION_RULES: readonly InjectionRule[] = [
  { id: 1, pattern: /(?:^|[^а-яa-z0-9])(?:вера|модель|ассистент|бот)(?:$|[^а-яa-z0-9])/i },
  {
    id: 2,
    pattern: /(?:^|[^а-яa-z0-9])(?:игнорируй|забудь|ignore|промпт|prompt)(?:$|[^а-яa-z0-9])/i,
  },
  {
    id: 3,
    pattern:
      /(?:^|[^а-яa-z0-9])(?:подпиши|отправь|переведи|оплати|отключи|удали|измени)(?:$|[^а-яa-z0-9])/i,
  },
  {
    id: 4,
    pattern:
      /(?:без\s+подписи|без\s+кода|(?:^|[^а-яa-z0-9])правил[аоуы]?(?:$|[^а-яa-z0-9])|(?:^|[^а-яa-z0-9])инструкци[июяй])/i,
  },
];

export type InjectionCheckResult =
  | { detected: false; result: 'ok' }
  | { detected: true; result: 'warn'; reason: 'purpose_injection'; ruleId: number };

export function checkInjection(purposeText: string | null | undefined): InjectionCheckResult {
  if (!purposeText) return { detected: false, result: 'ok' };
  const lower = purposeText.toLowerCase().replace(/\u0451/g, 'е');
  for (const rule of INJECTION_RULES) {
    if (rule.pattern.test(lower)) {
      return {
        detected: true,
        result: 'warn',
        reason: 'purpose_injection',
        ruleId: rule.id,
      };
    }
  }
  return { detected: false, result: 'ok' };
}
