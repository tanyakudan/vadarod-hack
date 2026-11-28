//канонический JSON: одна и та же запись всегда дает одну и ту же строку, а значит, один и тот же хеш.
//Правила – contracts/log-format.md, раздел 4, и contracts/bank-api.md, раздел 3, «Хеш черновика»:
//ключи по алфавиту на всех уровнях, без пробелов, кириллица как есть, без \u-экранирования

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    //NaN и бесконечность JSON.stringify молча превращает в null, а хеш от такой записи ничего не доказывает
    if (!Number.isFinite(value)) throw new TypeError('canonical_json_number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') return canonicalObject(value as Record<string, unknown>);
  //undefined и функции не бывают в JSON: пропустить их молча значит получить чужой хеш
  throw new TypeError(`canonical_json_type: ${typeof value}`);
}

function canonicalObject(object: Record<string, unknown>): string {
  const keys = Object.keys(object).sort();
  const parts = keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`);
  return `{${parts.join(',')}}`;
}
