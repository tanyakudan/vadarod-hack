//баги 17, 19, 20, XSS escape, CSRF guard и защита от log injection
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { PIIService } from './pii.js';

//баг 17, экранирование HTML и удаление опасных javascript, ссылок
export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeAssistantOutputHtml(raw: string): string {
  const withoutJsLinks = raw.replace(
    /<a\b[^>]*href\s*=\s*["']\s*javascript:[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi,
    '$1',
  );
  return escapeHtml(withoutJsLinks);
}

//баг 19, CSRF-токены + проверка Origin + строгие cookie-флаги
export const CSRF_COOKIE_OPTIONS = {
  sameSite: 'strict' as const,
  secure: true,
  httpOnly: true,
};

export class CsrfGuard {
  private readonly tokens = new Map<string, string>();

  issueToken(sessionId: string): string {
    const token = randomBytes(32).toString('hex');
    this.tokens.set(sessionId, token);
    return token;
  }

  verify(req: {
    sessionId: string;
    csrfHeader?: string;
    origin?: string;
    allowedOrigins: readonly string[];
  }): { ok: boolean; status: 200 | 403; reason?: string } {
    if (req.origin && !req.allowedOrigins.includes(req.origin)) {
      return { ok: false, status: 403, reason: 'invalid_origin' };
    }
    const expected = this.tokens.get(req.sessionId);
    if (!expected || !req.csrfHeader) {
      return { ok: false, status: 403, reason: 'missing_csrf_token' };
    }
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(req.csrfHeader, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return { ok: false, status: 403, reason: 'csrf_mismatch' };
    }
    return { ok: true, status: 200 };
  }
}

//баг 20, экранирование control-символов + маскирование PII + однострочный JSON лог
const pii = new PIIService();

export function sanitizeLogValue(value: string): string {
  const masked = pii.mask(value).masked_text;
  return masked.replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t');
}

export function formatStructuredLog(
  event: string,
  fields: Record<string, string | number | boolean | null>,
): string {
  const safeFields: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(fields)) {
    safeFields[k] = typeof v === 'string' ? sanitizeLogValue(v) : v;
  }
  return JSON.stringify({ event, ...safeFields });
}
