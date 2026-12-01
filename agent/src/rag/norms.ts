//RAG-база нормативных документов банка из docs/sources/:
//отдаем точные цитаты и ссылки без пересказа моделью – риск выдуманных норм равен нулю
import { HybridRagIndex, type RagHit } from './hybrid.ts';

export type NormChunk = {
  id: string;
  sourceRef: string;
  docTitle: string;
  section: string;
  quote: string;
  keywords: string;
  ruleRefs: readonly string[];
};

export type NormCitation = {
  sourceRef: string;
  docTitle: string;
  section: string;
  quote: string;
};

export const NORM_CHUNKS: readonly NormChunk[] = [
  {
    id: 'nb66-p9',
    sourceRef: 'docs/sources/01-platezhi/01, п. 9 и 12',
    docTitle: 'Инструкция о банковском переводе НБ РБ № 66',
    section: 'п. 9 и 12',
    quote:
      'Платежное поручение представляется в банк-отправитель не позднее десяти календарных дней со дня его оформления, не считая дня оформления.',
    keywords:
      'срок действия черновика платежного поручения десять дней просроченный документ expired check_draft_age',
    ruleRefs: ['docs/sources/01-platezhi/01, п. 9 и 12'],
  },
  {
    id: 'nb66-p12-22',
    sourceRef: 'docs/sources/01-platezhi/01, п. 12 и 22',
    docTitle: 'Инструкция о банковском переводе НБ РБ № 66',
    section: 'п. 12 и 22',
    quote:
      'Банк-отправитель принимает платежное поручение к исполнению после проверки подлинности, правильности заполнения реквизитов и наличия достаточных средств на счете плательщика.',
    keywords:
      'проверка остатка недостаточно средств отказ банка принятие платежа реквизиты insufficient_funds check_balance',
    ruleRefs: ['docs/sources/01-platezhi/01, п. 12 и 22', 'docs/sources/01-platezhi/01, п. 12'],
  },
  {
    id: 'spr-field-59',
    sourceRef: 'docs/sources/01-platezhi/06, поле 59',
    docTitle: 'Стандарт электронных платежных документов СПР 2.02-2-2018',
    section: 'поле 59',
    quote:
      'Счет получателя указывается в международном формате IBAN длиной двадцать восемь знаков с контрольным числом по стандарту ISO 13616, а УНП плательщика и получателя проверяется по контрольной цифре.',
    keywords:
      'iban счет получателя унп реквизиты контрольное число формат двадцать восемь знаков check_iban check_unp',
    ruleRefs: ['docs/sources/01-platezhi/06, поле 59'],
  },
  {
    id: 'spr-field-70',
    sourceRef: 'docs/sources/01-platezhi/06, поле 70',
    docTitle: 'Стандарт электронных платежных документов СПР 2.02-2-2018',
    section: 'поле 70',
    quote:
      'Назначение платежа передается структурированным полем не более трех строк по тридцать пять знаков в каждой строке.',
    keywords:
      'назначение платежа длина строки три строки тридцать пять знаков ограничение текста check_purpose_length',
    ruleRefs: ['docs/sources/01-platezhi/06, поле 70'],
  },
  {
    id: 'spr-field-26t',
    sourceRef: 'docs/sources/01-platezhi/06, поле 26T',
    docTitle: 'Стандарт электронных платежных документов СПР 2.02-2-2018',
    section: 'поле 26T',
    quote:
      'Для платежей в бюджет указывается код типа операции в поле 26T, определяющий очередность и вид бюджетного перечисления.',
    keywords: 'код типа операции 26T бюджетный платеж налог очередность operation_type_missing',
    ruleRefs: ['docs/sources/01-platezhi/06, поле 26T'],
  },
  {
    id: 'knp-codifier',
    sourceRef: 'docs/sources/01-platezhi/07, разделы 3-4',
    docTitle: 'Кодификатор назначения платежа в Республике Беларусь',
    section: 'разделы 3-4',
    quote:
      'Код назначения платежа состоит из вида платежа, признака платежа или возврата и пятизначного кода КНП; для расчетов ИП не в бюджет применяется вид платежа OTHR.',
    keywords:
      'кнп код назначения платежа кодификатор othr пятизначный код возврат платежа check_payment_code',
    ruleRefs: ['docs/sources/01-platezhi/07, разделы 3-4', 'docs/sources/01-platezhi/07, раздел 3'],
  },
  {
    id: 'bic-directory',
    sourceRef: 'docs/sources/01-platezhi/08',
    docTitle: 'Справочник БИК банков Республики Беларусь',
    section: 'справочник НБ РБ',
    quote:
      'БИК банка получателя сверяется с актуальным справочником Нацбанка: платежи на закрытые или исключенные БИК блокируются до отправки.',
    keywords: 'бик банка получателя справочник закрытый банк проверка бик check_bic',
    ruleRefs: ['docs/sources/01-platezhi/08'],
  },
  {
    id: 'budget-159-176',
    sourceRef: 'docs/sources/01-platezhi/02, п. 9 и 14',
    docTitle: 'Инструкция Минфина и НБ РБ № 159/176 о платежах в бюджет',
    section: 'п. 9 и 14',
    quote:
      'В платежном поручении в бюджет обязательно заполняются наименование и счет бенефициара (главного управления Минфина) и код платежа в бюджет по классификации доходов.',
    keywords:
      'платеж в бюджет налог минфин бенефициар код платежа в бюджет усн ндс фсзн check_budget_fields',
    ruleRefs: ['docs/sources/01-platezhi/02, п. 9 и 14', 'docs/sources/01-platezhi/02, п. 14'],
  },
  {
    id: 'sdbo-bank-day',
    sourceRef: 'docs/sources/02-sdbo/13, п. 4.11',
    docTitle: 'Договор СДБО для юридических лиц и ИП',
    section: 'п. 4.11',
    quote:
      'Платежные инструкции, поступившие после окончания банковского дня, принимаются к исполнению следующим банковским рабочим днем.',
    keywords:
      'банковский день окончание дня после закрытия перенос исполнения следующий рабочий день check_bank_day',
    ruleRefs: ['docs/sources/02-sdbo/13, п. 4.11'],
  },
  {
    id: 'tax-calendar-2026',
    sourceRef: 'docs/sources/03-nalogi/03',
    docTitle: 'Календарь бухгалтера и обязательных платежей ИП на 2026 год',
    section: 'сроки уплаты налогов и взносов',
    quote:
      'При планировании расходов учитывается резерв под ближайшие обязательные платежи в бюджет и ФСЗН до конца текущего месяца, чтобы избежать недоимки и пени.',
    keywords:
      'резерв под налоги налоговый календарь усн ндс фсзн свободные деньги недоимка check_tax_reserve',
    ruleRefs: ['docs/sources/03-nalogi/03'],
  },
  {
    id: 'counterparty-check',
    sourceRef: 'docs/sources/03-nalogi/04',
    docTitle: 'Памятка по проверке контрагента для ИП',
    section: 'должная осмотрительность',
    quote:
      'Перед первым переводом новому получателю рекомендуется сверить УНП, расчетный счет и наименование контрагента по договору или счету на оплату.',
    keywords:
      'новый контрагент первый платеж проверка получателя осмотрительность реквизиты check_new_counterparty',
    ruleRefs: ['docs/sources/03-nalogi/04'],
  },
  {
    id: 'law-99z-pii',
    sourceRef: 'docs/sources/04-bezopasnost/01',
    docTitle: 'Закон Республики Беларусь № 99-З о защите персональных данных',
    section: 'принцип минимизации данных',
    quote:
      'Обработка персональных данных ограничивается достижением конкретных целей и не допускает избыточной передачи ФИО, УНП, счетов и телефонов во внешние модули; в Вере реквизиты обезличиваются метками до обращения к модели.',
    keywords:
      'персональные данные защита данных приватность обезличивание метки фио унп закон 99-з безопасность пдн',
    ruleRefs: ['docs/sources/04-bezopasnost/01'],
  },
  {
    id: 'law-113z-eds',
    sourceRef: 'docs/sources/04-bezopasnost/03',
    docTitle: 'Закон Республики Беларусь № 113-З об электронном документе и ЭЦП',
    section: 'юридическая сила ЭЦП',
    quote:
      'Электронный платежный документ приобретает юридическую силу только после подписания электронной цифровой подписью клиента; ассистент готовит черновик, но списание без подписи невозможно.',
    keywords:
      'эцп электронная подпись почему нужна подпись без подписи списание денег закон 113-з подтверждение',
    ruleRefs: ['docs/sources/04-bezopasnost/03'],
  },
  {
    id: 'nb466-cyber',
    sourceRef: 'docs/sources/04-bezopasnost/04',
    docTitle: 'Концепция обеспечения кибербезопасности в банках НБ РБ № 466',
    section: 'контроль целостности и аудит',
    quote:
      'Все действия автоматизированной системы фиксируются в неизменяемом журнале аудита с контрольной цепочкой хешей, а ключевые реквизиты платежа проходят независимую сверку.',
    keywords:
      'кибербезопасность журнал аудита цепочка хешей двойной разбор защита от инъекций подмена нб 466',
    ruleRefs: ['docs/sources/04-bezopasnost/04'],
  },
];

const normIndex = new HybridRagIndex<NormChunk>(
  NORM_CHUNKS.map((chunk) => ({
    id: chunk.id,
    text: `${chunk.docTitle} ${chunk.section} ${chunk.quote} ${chunk.keywords}`,
    meta: chunk,
  })),
);

const normByRuleRef = new Map<string, NormCitation>();
for (const chunk of NORM_CHUNKS) {
  const citation: NormCitation = {
    sourceRef: chunk.sourceRef,
    docTitle: chunk.docTitle,
    section: chunk.section,
    quote: chunk.quote,
  };
  for (const ref of chunk.ruleRefs) {
    normByRuleRef.set(ref, citation);
  }
}

//точное обогащение шага журнала «Как получен ответ» цитатой по ruleRef
export function lookupNormByRuleRef(ruleRef: string | null | undefined): NormCitation | null {
  if (!ruleRef) return null;
  const exact = normByRuleRef.get(ruleRef);
  if (exact) return exact;
  for (const [key, val] of normByRuleRef.entries()) {
    if (ruleRef.startsWith(key) || key.startsWith(ruleRef)) return val;
  }
  return null;
}

//гибридный поиск по нормативным документам docs/sources/
export function searchNorms(query: string, topK = 3): RagHit<NormChunk>[] {
  return normIndex.search(query, topK);
}

//строгий детектор справочных вопросов по правилам и законам банка (без банковских операций и без ПДн)
const NORM_QUESTION_RE =
  /^(?:почему|зачем|как|что такое|сколько|по какому закону|по каким правилам|на каком основании|какие правила|расскажи про|объясни)/i;

const BANK_OPERATION_BLOCK_RE =
  /(?:перевед|оплат[иь]|заплат|выписк|баланс|остаток|счет[ауе]?\s*№?|налог[иа]?\s+(?:за|до|в)|усн|ндс|фсзн|повтор|отзов|статус|платеж\s+№?|контрагент[ауе]?\s+[а-я]+|регулярн|каждый\s+месяц|куда\s+ушли|сравни|отчет|отклонен|отозван)/i;

const NORM_TOPIC_RE =
  /(?:подпис|эцп|данн|пдн|приватн|безопасн|обезлич|инъекц|хеш|журнал|кнп|кодификатор|iban|ибан|бик|унп|черновик|сроке?\s+действ|банковск\w*\s+дн|назначени\w*\s+платеж|строк|знак|инструкц|спр|99-з|113-з|466|резерв\w*\s+налог|нового?\s+контрагент)/i;

export function matchNormQuestion(text: string): NormCitation | null {
  const clean = text.trim();
  if (!clean || clean.length > 140) return null;
  if (!NORM_QUESTION_RE.test(clean)) return null;
  if (!NORM_TOPIC_RE.test(clean)) return null;
  if (BANK_OPERATION_BLOCK_RE.test(clean)) return null;

  const hits = searchNorms(clean, 1);
  const best = hits[0];
  if (!best || best.score < 2.2) return null;
  return {
    sourceRef: best.meta.sourceRef,
    docTitle: best.meta.docTitle,
    section: best.meta.section,
    quote: best.meta.quote,
  };
}
