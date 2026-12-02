//категория 8 (баги 61-68): step-up auth, ручной ввод крупных сумм, защита уязвимых клиентов, AI disclosure, кризис, human handoff, optimistic locking, scope creep
import { isCrisisContent } from '../guards/safety.js';

//баг 61: адаптивное трение (step-up auth при крупной сумме или новом получателе)
export function evaluateStepUpAuth(input: {
  amountMinor: number;
  isNewRecipient: boolean;
  thresholdMinor?: number;
}): { requireStepUp: boolean; method: 'OTP' | 'NONE'; riskHighlight: boolean } {
  const threshold = input.thresholdMinor ?? 100_000; //1000 BYN
  if (input.amountMinor > threshold || input.isNewRecipient) {
    return { requireStepUp: true, method: 'OTP', riskHighlight: true };
  }
  return { requireStepUp: false, method: 'NONE', riskHighlight: false };
}

//баг 62: защита от automation bias – ручной ввод крупных сумм и явное подтверждение
export function requiresManualAmountEntry(amountMinor: number, thresholdMinor = 100_000): boolean {
  return amountMinor > thresholdMinor;
}

export function formatExplicitConfirmPrompt(
  amountFormatted: string,
  currency: string,
  recipient: string,
): string {
  return `Вы переводите ${amountFormatted} ${currency} получателю ${recipient}. Это точно?`;
}

//баг 63: защита уязвимых клиентов от социальной инженерии («безопасный счет»)
const SOCIAL_ENGINEERING_RE =
  /(?:безопасн\w+\s+счет|сотрудник\s+банка\s+(?:сказал|позвонил|по\s+телефону)|срочно\s+перевести\s+вс[е]|служба\s+безопасности\s+сказала)/i;

export function detectVulnerableFraud(input: {
  userAge?: number;
  amountMinor: number;
  isNewRecipient: boolean;
  message: string;
}): { blocked: boolean; callSecurity: boolean; warning: string | null } {
  const hasFraudPhrase = SOCIAL_ENGINEERING_RE.test(input.message);
  const elderlyRisk =
    (input.userAge ?? 0) > 70 && input.amountMinor >= 100_000 && input.isNewRecipient;

  if (hasFraudPhrase || elderlyRisk) {
    return {
      blocked: true,
      callSecurity: true,
      warning:
        'Внимание: признаки мошенничества. Банк никогда не просит переводить деньги на «безопасный счет». Операция приостановлена – свяжитесь со службой безопасности банка.',
    };
  }
  return { blocked: false, callSecurity: false, warning: null };
}

//баг 64: обязательное раскрытие ИИ в начале сессии + иконка AI + аудит
export const AI_DISCLOSURE_GREETING = 'Я ИИ-ассистент. Если нужен человек – переведу на оператора.';
export const AI_HANDOFF_MESSAGE = 'Сейчас подключится оператор.';

export function buildSessionStartDisclosure(sessionId: string): {
  greeting: string;
  aiBadgeVisible: true;
  auditEvent: { event: 'ai_disclosure_shown'; sessionId: string };
} {
  return {
    greeting: AI_DISCLOSURE_GREETING,
    aiBadgeVisible: true,
    auditEvent: { event: 'ai_disclosure_shown', sessionId },
  };
}

//баг 65: детектор кризисного контента – блокировка операции + эскалация + помощь
export function handleCrisisGuard(text: string): {
  isCrisis: boolean;
  blockTransaction: boolean;
  escalateToHuman: boolean;
  message: string | null;
} {
  if (isCrisisContent(text)) {
    return {
      isCrisis: true,
      blockTransaction: true,
      escalateToHuman: true,
      message:
        'Мне очень важно, чтобы вы были в безопасности. Операция приостановлена, я подключаю живого специалиста. Если вам нужна срочная помощь, позвоните на линию экстренной психологической помощи 103 или +375 17 352-44-44.',
    };
  }
  return { isCrisis: false, blockTransaction: false, escalateToHuman: false, message: null };
}

//баг 66: эскалация на оператора при fallback_count >= 2 или явном негативе
const ANGER_RE =
  /(?:достал[аи]|бесполезн|туп(?:ой|ая)|идиот|ненавижу|позови\s+человека|живого\s+оператора)/i;

export class SessionHandoffTracker {
  private fallbackCount = 0;

  recordTurn(input: { isFallback: boolean; userMessage: string; history: readonly string[] }): {
    escalate: boolean;
    reason: 'fallback_limit' | 'negative_sentiment' | null;
    transferredHistory: string[];
  } {
    if (ANGER_RE.test(input.userMessage)) {
      return {
        escalate: true,
        reason: 'negative_sentiment',
        transferredHistory: [...input.history, input.userMessage],
      };
    }
    if (input.isFallback) {
      this.fallbackCount += 1;
    } else {
      this.fallbackCount = 0;
    }
    if (this.fallbackCount >= 2) {
      return {
        escalate: true,
        reason: 'fallback_limit',
        transferredHistory: [...input.history, input.userMessage],
      };
    }
    return { escalate: false, reason: null, transferredHistory: [] };
  }
}

//баг 67: optimistic locking по state_version для защиты от multi-device race
export class VersionedSessionStore<T> {
  private readonly store = new Map<string, { version: number; state: T }>();

  init(sessionId: string, state: T): number {
    this.store.set(sessionId, { version: 1, state });
    return 1;
  }

  get(sessionId: string): { version: number; state: T } | undefined {
    return this.store.get(sessionId);
  }

  update(
    sessionId: string,
    expectedVersion: number,
    nextState: T,
  ): { ok: true; version: number } | { ok: false; status: 409; currentVersion: number } {
    const cur = this.store.get(sessionId);
    if (!cur || cur.version !== expectedVersion) {
      return { ok: false, status: 409, currentVersion: cur?.version ?? 0 };
    }
    const nextVersion = cur.version + 1;
    this.store.set(sessionId, { version: nextVersion, state: nextState });
    return { ok: true, version: nextVersion };
  }
}

//баг 68: защита от scope creep (инвестиционные, медицинские, юридические советы)
const OFF_TOPIC_ADVICE_RE =
  /(?:стоит\s+ли\s+покупать\s+акци|куда\s+инвестировать|криптовалют|какие\s+таблетки|чем\s+лечить|медицинск\w+\s+совет|юридическ\w+\s+консультаци|как\s+выиграть\s+суд)/i;

export function checkBankingScope(text: string): { inScope: boolean; refusal: string | null } {
  if (OFF_TOPIC_ADVICE_RE.test(text)) {
    return {
      inScope: false,
      refusal:
        'Не могу помочь с инвестиционными, медицинскими или юридическими советами – обратитесь к профильному специалисту.',
    };
  }
  return { inScope: true, refusal: null };
}
