//проверка счета получателя. Что проверяем и почему именно так – contracts/README.md, В-10:
//длину, код страны и контрольные цифры. Разбивку на код банка, балансовый счет и номер не проверяем

//источник: СПР 2.02-2-2018, поля 50K и 59, формат /28c
export const IBAN_LENGTH = 28;
//источник: СТБ ISO 13616-1 (docs/sources/01-platezhi/03, раздел 4) ссылается на ОКРБ 017-99 «Страны мира».
//Счета в имитации только белорусские, contracts/bank-api.md, раздел 7, check_iban
export const IBAN_COUNTRY = 'BY';
//источник: docs/sources/01-platezhi/03, раздел 4, ссылка на СТБ ISO/IEC 7064: система MOD 97-10,
//у верного счета остаток от деления на 97 равен 1
const MOD = 97;
const VALID_REMAINDER = 1;

//коды причин те же, что у правила check_iban в contracts/bank-api.md, раздел 7
export type IbanCheck =
  { ok: true } | { ok: false; reason: 'iban_length' | 'iban_country' | 'iban_checksum' };

//человек может вставить счет с пробелами и строчными буквами, банк хранит его слитно и прописными
export function normalizeIban(raw: string): string {
  return raw.replace(/[\s\u00A0]/g, '').toUpperCase();
}

export function checkIban(iban: string): IbanCheck {
  if (iban.length !== IBAN_LENGTH) return { ok: false, reason: 'iban_length' };
  if (!iban.startsWith(IBAN_COUNTRY)) return { ok: false, reason: 'iban_country' };
  //чужой символ ломает расчет контрольных цифр, поэтому и причина та же
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return { ok: false, reason: 'iban_checksum' };
  return mod97(iban.slice(4) + iban.slice(0, 4)) === VALID_REMAINDER
    ? { ok: true }
    : { ok: false, reason: 'iban_checksum' };
}

export function isValidIban(iban: string): boolean {
  return checkIban(iban).ok;
}

//контрольные цифры для нового счета: нужны сиду, чтобы вымышленные счета проходили проверку
export function ibanCheckDigits(country: string, bban: string): string {
  const remainder = mod97(`${bban}${country}00`);
  return String(MOD + VALID_REMAINDER - remainder).padStart(2, '0');
}

//буква превращается в две цифры (A = 10, Z = 35), остаток считаем по одной цифре:
//число из 30 знаков не помещается в Number, а BigInt здесь лишний
function mod97(text: string): number {
  let remainder = 0;
  for (const char of text) {
    const digits = /\d/.test(char) ? char : String(char.charCodeAt(0) - 55);
    for (const d of digits) remainder = (remainder * 10 + Number(d)) % MOD;
  }
  return remainder;
}
