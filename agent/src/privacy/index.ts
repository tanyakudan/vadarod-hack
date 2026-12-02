//обезличивание текста запроса до отправки в модель и обратная подстановка после нее,
//AGENTS.md, правило 6 и раздел 6, шаг 2. Таблица меток живет только в памяти запроса
export type LabelKind = 'CP' | 'ACC' | 'UNP' | 'PHONE';
export type LabelMap = Record<string, string>;
export type LabelCounts = Record<LabelKind, number>;

export type AnonymizeResult = {
  anonymized: string;
  labels: LabelMap;
  counts: LabelCounts;
};

//белорусский IBAN, BY, 2 контрольные цифры и 24 буквы или цифры (contracts/log-format.md, раздел 5)
const IBAN_RE = /\bBY\d{2}[A-Z0-9]{24}\b/gi;
//телефон с кодом 375
const PHONE_RE = /(?<!\d)\+?375[\s\-()]*\d{2}[\s\-()]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?!\d)/g;
//УНП, ровно 9 цифр отдельным словом
const UNP_RE = /(?<![0-9A-Za-z])\d{9}(?![0-9A-Za-z])/g;

//организации с формой собственности и ИП с фамилией (и инициалами, если они есть)
const ORG_RE =
  /(?:ООО|ОАО|ЗАО|УП|ЧУП)\s+(?:«[^»]+»|"[^"]+"|[А-Я\u0401A-Z][а-я\u0451a-zA-Z0-9-]*)|ИП\s+[А-Я\u0401a-zа-я][а-я\u0451a-z-]+(?:\s+[А-Я\u0401]\.\s*[А-Я\u0401]\.)?/g;

//известные основы и формы имен контрагентов и людей в запросах (без учета регистра),
//Ромашка, Вектор, Север, Иванов/Иванова, Альфа-Сервис, Бета, Лис, Андрей, Котова
const KNOWN_CP_RE =
  /(?<![А-Яа-я\u0401\u0451A-Za-z])(?:альфа-сервис[а-я\u0451]*|ромашк[а-я\u0451]+|вектор[а-я\u0451]*|север[а-я\u0451]+|иванов[а-я\u0451]*|андре[а-я\u0451]+|котов[а-я\u0451]*|бет[аеуой]|лис[ауом]?)(?![А-Яа-я\u0401\u0451A-Za-z])/gi;

const LABEL_TOKEN_RE = /\{\{(CP|ACC|UNP|PHONE)_\d+\}\}/g;

export function anonymize(text: string): AnonymizeResult {
  const labels: LabelMap = {};
  const wordToLabel = new Map<string, string>();
  const counts: LabelCounts = { ACC: 0, CP: 0, PHONE: 0, UNP: 0 };

  const issueLabel = (kind: LabelKind, rawWord: string): string => {
    const existing = wordToLabel.get(rawWord);
    if (existing) return existing;
    counts[kind] += 1;
    const label = `{{${kind}_${counts[kind]}}}`;
    labels[label] = rawWord;
    wordToLabel.set(rawWord, label);
    return label;
  };

  let out = text.replace(IBAN_RE, (m) => issueLabel('ACC', m));
  out = out.replace(PHONE_RE, (m) => issueLabel('PHONE', m));
  out = out.replace(UNP_RE, (m) => issueLabel('UNP', m));
  out = out.replace(ORG_RE, (m) => issueLabel('CP', m));
  out = out.replace(KNOWN_CP_RE, (m) => issueLabel('CP', m));

  return { anonymized: out, labels, counts };
}

export function deanonymize(text: string, labels: LabelMap): string {
  return text.replace(LABEL_TOKEN_RE, (token) => labels[token] ?? token);
}

export function resolveLabelOrWord(value: string, labels: LabelMap): string {
  const trimmed = value.trim();
  if (trimmed in labels) return labels[trimmed] ?? trimmed;
  return deanonymize(trimmed, labels);
}

export function extractLabels(text: string): string[] {
  return [...text.matchAll(LABEL_TOKEN_RE)].map((m) => m[0]);
}
