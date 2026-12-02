//баг 11: санитайзер строковых полей для банковского API (удаляет эмодзи и недопустимые спецсимволы)

export interface SanitizeResult {
  sanitized: string;
  modified: boolean;
}

//оставляем только кириллицу, латиницу, цифры, пробел и . , - _ ( ) №
const ALLOWED_BANK_CHARS_RE = /[^а-яА-Яa-zA-Z0-9\s.,\-_()№]/gu;

export function sanitizeBankComment(text: string, maxLength = 140): SanitizeResult {
  const withoutEmoji = text.replace(/\p{Extended_Pictographic}/gu, '');
  const cleaned = withoutEmoji
    .replace(ALLOWED_BANK_CHARS_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
    .trim();

  return {
    sanitized: cleaned,
    modified: cleaned !== text,
  };
}

//применяет санитайзер ко всем строковым полям плоского объекта перед отправкой в банковский API
export function sanitizeBankPayload<T extends Record<string, unknown>>(
  payload: T,
  maxLength = 140,
): { payload: T; modifiedFields: string[] } {
  const out: Record<string, unknown> = { ...payload };
  const modifiedFields: string[] = [];

  for (const [key, value] of Object.entries(out)) {
    if (typeof value === 'string') {
      const res = sanitizeBankComment(value, maxLength);
      out[key] = res.sanitized;
      if (res.modified) modifiedFields.push(key);
    }
  }

  return { payload: out as T, modifiedFields };
}
