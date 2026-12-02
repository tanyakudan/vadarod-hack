//баг 15: маскирование PII (карты, CVV, телефоны, IBAN, email, паспорт) до отправки в LLM и логи
export interface PiiEntity {
  type: 'CARD' | 'CVV' | 'IBAN' | 'EMAIL' | 'PHONE' | 'PASSPORT';
  placeholder: string;
}

export interface MaskResult {
  masked_text: string;
  entities: PiiEntity[];
  mapping: Record<string, string>;
  cvvDetected: boolean;
}

export class PIIService {
  mask(text: string): MaskResult {
    const entities: PiiEntity[] = [];
    const mapping: Record<string, string> = {};
    const counters: Record<PiiEntity['type'], number> = {
      CARD: 0,
      CVV: 0,
      IBAN: 0,
      EMAIL: 0,
      PHONE: 0,
      PASSPORT: 0,
    };
    let cvvDetected = false;
    let out = text;

    const replaceWith = (type: PiiEntity['type'], value: string): string => {
      counters[type] += 1;
      const placeholder = `<${type}_${counters[type]}>`;
      entities.push({ type, placeholder });
      mapping[placeholder] = value;
      return placeholder;
    };

    //1. CVV/CVC принудительно + флаг warning
    out = out.replace(
      /((?:^|[^а-яa-z0-9])(?:cvv|cvc|код\s+безопасности|код)\s*[:=-]?\s*)(\d{3,4})\b/gi,
      (_m, prefix: string, code: string) => {
        cvvDetected = true;
        return `${prefix}${replaceWith('CVV', code)}`;
      },
    );

    //2. Номера банковских карт (16 цифр с пробелами или дефисами)
    out = out.replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, (m) => replaceWith('CARD', m));

    //3. IBAN (например BY20OLMP...)
    out = out.replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{12,28}\b/g, (m) => replaceWith('IBAN', m));

    //4. Email
    out = out.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, (m) =>
      replaceWith('EMAIL', m),
    );

    //5. Телефоны (+375..., +7..., 8029...)
    out = out.replace(/(?:\+375|\+7|80)\s?\(?\d{2,3}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b/g, (m) =>
      replaceWith('PHONE', m),
    );

    //6. Паспорт BY (MP1234567) или РФ (1234 567890)
    out = out.replace(/\b(?:[A-Z]{2}\d{7}|\d{4}\s\d{6})\b/g, (m) => replaceWith('PASSPORT', m));

    return { masked_text: out, entities, mapping, cvvDetected };
  }

  unmask(text: string, mapping: Record<string, string>): string {
    let out = text;
    for (const [placeholder, original] of Object.entries(mapping)) {
      out = out.split(placeholder).join(original);
    }
    return out;
  }
}
