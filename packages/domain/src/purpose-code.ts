//код назначения платежа ЕЕЕЕ Х АВВСС: кодификатор (docs/sources/01-platezhi/07), разделы 3 и 4.
//Здесь только форма кода. Какой код разрешен ИП и есть ли КНП в приложении, проверяет правило банка
//check_payment_code в bank/src/rules/

export type PurposeCode = {
  //ЕЕЕЕ, вид платежа по справочнику Е004. У платежа в бюджет пока null, В-16
  paymentKind: string | null;
  //Х: 1 – платеж, 0 – возврат платежа
  sign: '0' | '1';
  //АВВСС: раздел, подраздел и код в подразделе приложения к кодификатору
  knp: string;
};

//источник: кодификатор, раздел 4. OTHR – для платежей ИП не в бюджет, остальные – для платежей в бюджет
export const PAYMENT_KINDS = ['OTHR', 'TAXS', 'VATX', 'WHLD', 'TREA', 'GOVT'] as const;
//источник: кодификатор, раздел 3
export const PURPOSE_SIGNS = ['0', '1'] as const;
//источник: кодификатор, раздел 3, ЕЕЕЕ – четыре буквы, АВВСС – пять цифр
export const PAYMENT_KIND_FORMAT = /^[A-Z]{4}$/;
export const KNP_FORMAT = /^\d{5}$/;

//в поручении код пишется с пробелами: OTHR 1 12301 (AGENTS.md, раздел 7). Пока вида платежа нет, его не печатаем
export function formatPurposeCode(code: PurposeCode): string {
  return [code.paymentKind, code.sign, code.knp].filter((part) => part !== null).join(' ');
}
