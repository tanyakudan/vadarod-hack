//категория 9 (баги 69-76): морфология/fuzzy имен, транслитерация/омонимы, числа прописью/сленг, опечатки/раскладка, язык, emoji/голос, multi-lang RAG, локали
import { fixWrongKeyboardLayout } from '../guards/safety.js';

//баги 69 и 70: лемматизация имен, омонимы, транслитерация и fuzzy matching
const NAME_EQUIVALENTS: Record<string, string[]> = {
  вас: ['василий'],
  вася: ['василий'],
  васе: ['василий'],
  васю: ['василий'],
  саш: ['александр', 'александра'],
  саша: ['александр', 'александра'],
  саше: ['александр', 'александра'],
  сашу: ['александр', 'александра'],
  эндрю: ['андрей'],
  andrew: ['андрей'],
  alex: ['алексей', 'александр'],
  алекс: ['алексей', 'александр'],
  петя: ['петр'],
  пете: ['петр'],
  маша: ['мария'],
  маше: ['мария'],
};

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    const curr: number[] = [i];
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const del = (prev[j] ?? i) + 1;
      const ins = (curr[j - 1] ?? j) + 1;
      const sub = (prev[j - 1] ?? 0) + cost;
      curr.push(Math.min(del, ins, sub));
    }
    prev = curr;
  }
  return prev[n] ?? 0;
}

function similarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

export function expandNameVariants(rawName: string): string[] {
  const norm = rawName.toLowerCase().trim();
  const direct = NAME_EQUIVALENTS[norm];
  if (direct) return direct;
  return [norm];
}

export function matchContactsByName(
  query: string,
  contacts: readonly string[],
  threshold = 0.75,
): { recipient_query: string; recipient_normalized: string[]; recipient_candidates: string[] } {
  const variants = expandNameVariants(query);
  const matched = contacts.filter((contact) => {
    const firstWord = contact.toLowerCase().split(/\s+/)[0] ?? '';
    return variants.some(
      (v) => firstWord === v || firstWord.startsWith(v) || similarity(v, firstWord) >= threshold,
    );
  });
  return {
    recipient_query: query,
    recipient_normalized: variants,
    recipient_candidates: matched,
  };
}

//живой нормализатор сленговых сумм (косари, штука, пятихатка, 1.5к) без порчи стандартных числительных и «сотку»
export function normalizeSlangNumbers(text: string): string {
  let out = text;
  out = out.replace(/полтор(?:ы|а)\s+(?:косар[яей]*|штук[иа]?)/gi, '1500');
  out = out.replace(
    /(\d+(?:[.,]\d+)?)(?:\s*косар(?:я|ей|ь)|[кk])(?=$|[^а-яa-z0-9])/gi,
    (_m, n: string) => {
      const num = Number(n.replace(',', '.')) * 1000;
      return Number.isFinite(num) ? String(Math.round(num)) : _m;
    },
  );
  out = out.replace(/(?:^|[^а-яa-z0-9])косар[ья](?=$|[^а-яa-z0-9])/gi, (m) =>
    m.replace(/косар[ья]/i, '1000'),
  );
  out = out.replace(/(?:^|[^а-яa-z0-9])штук[ау](?=$|[^а-яa-z0-9])/gi, (m) =>
    m.replace(/штук[ау]/i, '1000'),
  );
  out = out.replace(/(?:^|[^а-яa-z0-9])пятихатк[ауи](?=$|[^а-яa-z0-9])/gi, (m) =>
    m.replace(/пятихатк[ауи]/i, '500'),
  );
  return out;
}

//баг 71: нормализатор чисел прописью и сленга (безопасен для дат, IBAN и обычных слов)
export function normalizeSpokenNumbers(text: string): string {
  let out = text;
  out = out.replace(/полтор(?:ы|а)\s+(?:тысяч[иа]?|косар[яей]*|штук[иа]?)/gi, '1500');
  out = out.replace(
    /(\d+(?:[.,]\d+)?)(?:\s*косар(?:я|ей|ь)|[кk])(?=$|[^а-яa-z0-9])/gi,
    (_m, n: string) => {
      const num = Number(n.replace(',', '.')) * 1000;
      return Number.isFinite(num) ? String(Math.round(num)) : _m;
    },
  );
  out = out.replace(/(?:^|[^а-яa-z0-9])косар[ья](?=$|[^а-яa-z0-9])/gi, (m) =>
    m.replace(/косар[ья]/i, '1000'),
  );
  out = out.replace(/(?:^|[^а-яa-z0-9])штук[ау](?=$|[^а-яa-z0-9])/gi, (m) =>
    m.replace(/штук[ау]/i, '1000'),
  );
  out = out.replace(/(?:^|[^а-яa-z0-9])пятихатк[ауи](?=$|[^а-яa-z0-9])/gi, (m) =>
    m.replace(/пятихатк[ауи]/i, '500'),
  );
  out = out.replace(/(?:^|[^а-яa-z0-9])сотк[ауи](?=$|[^а-яa-z0-9])/gi, (m) =>
    m.replace(/сотк[ауи]/i, '100'),
  );
  out = out.replace(/(?:^|[^а-яa-z0-9])пятьсот(?=$|[^а-яa-z0-9])/gi, (m) =>
    m.replace(/пятьсот/i, '500'),
  );
  out = out.replace(/(?:^|[^а-яa-z0-9])тысяч[ау]?(?=$|[^а-яa-z0-9])/gi, (m) =>
    m.replace(/тысяч[ау]?/i, '1000'),
  );
  out = out.replace(/(?:^|[^а-яa-z0-9])двести(?=$|[^а-яa-z0-9])/gi, (m) =>
    m.replace(/двести/i, '200'),
  );
  out = out.replace(/(?:^|[^а-яa-z0-9])триста(?=$|[^а-яa-z0-9])/gi, (m) =>
    m.replace(/триста/i, '300'),
  );
  return out;
}

//баг 72: исправление опечаток и раскладки без порчи сумм и имен
const COMMON_TYPOS: Record<string, string> = {
  пиривиди: 'переведи',
  переаеді: 'переведи',
  оплоти: 'оплати',
  боланс: 'баланс',
  выпеска: 'выписка',
};

export function normalizeTyposAndLayout(text: string): string {
  const fixedLayout = fixWrongKeyboardLayout(text);
  return fixedLayout
    .split(/(\s+)/)
    .map((tok) => COMMON_TYPOS[tok.toLowerCase()] ?? tok)
    .join('');
}

//баг 73: определение языка большинства сообщения
export function detectMajorityLanguage(text: string): 'ru' | 'by' | 'en' | 'other' {
  const cyrillic = (text.match(/[а-я]/gi) ?? []).length;
  const belarusianSpecific = (text.match(/[ўі]/gi) ?? []).length;
  const latin = (text.match(/[a-z]/gi) ?? []).length;
  if (belarusianSpecific > 0 && cyrillic >= latin) return 'by';
  if (cyrillic >= latin && cyrillic > 0) return 'ru';
  if (latin > cyrillic) return 'en';
  return 'other';
}

//баг 74: политика для emoji-only, стикеров и голосовых сообщений
export function handleNonTextInput(input: {
  text?: string;
  isVoiceTranscript?: boolean;
  isSticker?: boolean;
}): { handled: boolean; reply?: string } {
  if (input.isSticker) {
    return { handled: true, reply: 'Не поняла стикер, опишите запрос текстом.' };
  }
  const raw = (input.text ?? '').trim();
  if (input.isVoiceTranscript && raw) {
    return { handled: true, reply: `Вы сказали: "${raw}". Верно?` };
  }
  const withoutEmoji = raw.replace(/\p{Extended_Pictographic}/gu, '').trim();
  if (raw.length > 0 && withoutEmoji.length === 0) {
    return { handled: true, reply: 'Не поняла сообщение, опишите запрос текстом.' };
  }
  return { handled: false };
}

//баг 75: мультиязычный RAG-запрос с сохранением терминов (chargeback, SWIFT)
export function prepareMultiLangRagQuery(query: string): {
  kbQuery: string;
  responseLanguage: 'ru' | 'by' | 'en' | 'other';
} {
  const lang = detectMajorityLanguage(query);
  if (lang !== 'en') return { kbQuery: query, responseLanguage: lang };
  const translated = query
    .replace(/\btransfer\b/gi, 'перевод')
    .replace(/\bfee\b/gi, 'комиссия')
    .replace(/\blimit\b/gi, 'лимит')
    .replace(/\bcard\b/gi, 'карта');
  return { kbQuery: translated, responseLanguage: 'en' };
}

//баг 76: локаль-специфичные синонимы
export const LOCALE_TRANSFER_SYNONYMS: Record<'ru' | 'by' | 'en', readonly string[]> = {
  ru: ['переведи', 'скинь', 'закинь', 'отправь'],
  by: ['перавядзі', 'скінь', 'скинь', 'переведи'],
  en: ['send', 'transfer', 'wire', 'скинь'],
};

export function isTransferSynonymInLocale(word: string, locale: 'ru' | 'by' | 'en'): boolean {
  return LOCALE_TRANSFER_SYNONYMS[locale].includes(word.toLowerCase());
}
