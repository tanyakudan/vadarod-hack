//УНП, только формат. Алгоритма контрольной цифры в docs/sources/ нет, поэтому не выдумываем его (В-11)

//источник, СПР 2.02-2-2018, поля 50K, 59 и 77B, формат 9c
export const UNP_LENGTH = 9;
//какие символы входят в формат c, СПР отсылает к СПР 2.01, его нет (В-3). Пускаем буквы и цифры,
//отсекаем только пробелы и знаки, так проверка не строже источника
const UNP_FORMAT = /^[\p{L}\p{N}]+$/u;

export type UnpCheck = { ok: true } | { ok: false; reason: 'unp_format' };

export function checkUnp(unp: string): UnpCheck {
  return [...unp].length === UNP_LENGTH && UNP_FORMAT.test(unp)
    ? { ok: true }
    : { ok: false, reason: 'unp_format' };
}

export function isValidUnp(unp: string): boolean {
  return checkUnp(unp).ok;
}
