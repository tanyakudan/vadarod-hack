//второй слой защиты от утечки, contracts/log-format.md, раздел 5: писатель сам ищет в записи то,
//что похоже на реквизит или персональные данные. Первый слой – код шагов, он кладет только идентификаторы

//ключи, по которым в запись попадает чужое имя, счет, текст человека или код из СМС.
//Сравниваем окончание без регистра: fullName и payerIban ловятся так же, как name и iban
const FORBIDDEN_KEY_ENDINGS = ['name', 'iban', 'unp', 'phone', 'text', 'query', 'smscode'];

//IBAN: BY и еще 26 знаков. Ищем в любом месте строки, в том числе в середине фразы
const IBAN_LIKE = /BY\d{2}[A-Z0-9]{24}/i;
//УНП: 9 цифр подряд отдельным словом. Внутри хеша или ключа идемпотентности цифры стоят рядом
//с буквами a-f, поэтому хеш черновика не принимается за УНП
const UNP_LIKE = /(?<![0-9A-Za-z])\d{9}(?![0-9A-Za-z])/;
//телефон с кодом страны 375, с пробелами, дефисами и скобками или без них
const PHONE_LIKE = /(?<!\d)\+?375[\s\-()]*\d{2}[\s\-()]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?!\d)/;

const PATTERNS: [RegExp, string][] = [
  [IBAN_LIKE, 'iban'],
  [UNP_LIKE, 'unp'],
  [PHONE_LIKE, 'phone'],
];

export type PiiFinding = { path: string; kind: 'key' | 'iban' | 'unp' | 'phone' };

//числа не проверяем: суммы в копейках персональными данными не считаются (log-format.md, раздел 5)
export function findPii(value: unknown, path = ''): PiiFinding[] {
  if (typeof value === 'string') {
    const hit = PATTERNS.find(([re]) => re.test(value));
    return hit ? [{ path, kind: hit[1] as PiiFinding['kind'] }] : [];
  }
  if (Array.isArray(value)) return value.flatMap((item, i) => findPii(item, `${path}[${i}]`));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => {
      const keyPath = path ? `${path}.${key}` : key;
      const lower = key.toLowerCase();
      const badKey = FORBIDDEN_KEY_ENDINGS.some((ending) => lower.endsWith(ending));
      //под таким ключом опасен только текст: счетчик меток {"UNP": 0} из шага anonymize
      //персональных данных не несет, и log-format.md, раздел 3, требует писать его именно так
      return badKey && hasText(item)
        ? [{ path: keyPath, kind: 'key' as const }]
        : findPii(item, keyPath);
    });
  }
  return [];
}

function hasText(value: unknown): boolean {
  if (typeof value === 'string') return true;
  if (Array.isArray(value)) return value.some(hasText);
  if (value !== null && typeof value === 'object') return Object.values(value).some(hasText);
  return false;
}
