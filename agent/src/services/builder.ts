//классификатор 44 банковских функций на основе LLM-описаний (с жесткой JSON-схемой и Numbers Guard)
//плюс детерминированный fallback для режима replay/тестов без вызова модели
import { z } from 'zod';
import { HybridRagIndex, searchNorms, stripPiiForRag } from '../rag/index.ts';
import { BANK_SERVICES, type BankServiceSpec, type ServiceParamName } from './catalog.ts';

export type ServiceRequestJson = {
  serviceId: string;
  category: string;
  action: string;
  title: string;
  status: 'draft_ready' | 'needs_params';
  requiresSign: boolean;
  params: Record<string, string | number | null>;
  missingParams: string[];
};

export type BuiltServiceRequest = {
  spec: BankServiceSpec;
  score: number;
  source: 'vector' | 'llm' | 'lexical';
  matchedExample?: string;
  json: ServiceRequestJson;
  formattedJson: string;
};

const SERVICE_BY_ID = new Map<string, BankServiceSpec>(BANK_SERVICES.map((s) => [s.id, s]));
const SERVICE_ID_ENUM = ['none', ...BANK_SERVICES.map((s) => s.id)] as [string, ...string[]];

export const ServiceClassificationSchema = z.object({
  serviceId: z.enum(SERVICE_ID_ENUM),
  amount: z.number().nullable().optional(),
  currency: z.enum(['BYN', 'RUB', 'USD', 'EUR', 'CNY']).nullable().optional(),
  termMonths: z.number().int().positive().nullable().optional(),
  quantity: z.number().int().positive().nullable().optional(),
  channel: z.enum(['atm', 'cash_desk', 'paper', 'electronic', 'mobile']).nullable().optional(),
  direction: z.enum(['buy', 'sell']).nullable().optional(),
  entityType: z.enum(['IP', 'OOO']).nullable().optional(),
  accountingSystem: z.string().nullable().optional(),
});

export type ServiceClassification = z.infer<typeof ServiceClassificationSchema>;

export function buildServiceClassificationJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(ServiceClassificationSchema) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

//компактный список описаний всех 44 банковских функций для LLM-классификатора
export function buildServiceCatalogPrompt(): string {
  const lines = BANK_SERVICES.map((s) => `- ${s.id}: ${s.title} [${s.categoryTitle}]`);
  return (
    'Ты маршрутизатор банковских функций для ИП. По обезличенному запросу пользователя выбери ОДИН наиболее подходящий serviceId из списка ниже строго по смыслу. ' +
    'Разговорные синонимы (например: «скинь», «закинь», «перекинь», «кинь» = перевод; «поменяй», «баксы» = конверсия/USD; «наличкой» = наличные; «тачка» = транспорт) понимай по смыслу одинаково с официальными формулировками. ' +
    'Если это справочный/теоретический вопрос («что такое...», «почему...», «какой закон...»), просьба рассказать стих/погоду или запрос не относится ни к одной функции из списка – обязательно верни serviceId: "none". ' +
    'Параметры amount, termMonths, quantity заполняй ТОЛЬКО числами из запроса пользователя (иначе null). Ничего не выдумывай.\n\n' +
    'Список функций:\n' +
    lines.join('\n')
  );
}

const serviceIndex = new HybridRagIndex<BankServiceSpec>(
  BANK_SERVICES.map((spec) => ({
    id: spec.id,
    text: `${spec.categoryTitle} ${spec.title} ${spec.keywords}`,
    meta: spec,
  })),
);

const PURE_INFO_QUESTION_RE =
  /(?:^|[^а-я])(?:что такое|что значит|почему|зачем|как работает|чем отличается|в чем разница|по какому закону|расскажи про|объясни)/i;

const ACTION_INTENT_RE =
  /(?:подключ|откр|оформ|закаж|созда|выпуст|выгруж|настро|внес|полож|сним|снять|перевед|скин|закин|перекин|подкин|кин[ьи]|пульн|переброс|отсып|зашл|оплат|выплат|куп[иь]|прода|обмен|поменя|конверт|зарегистр|аренд|размест|пода|отправ|проверь|проверить|застрах|сдела|нужн|нужен|хочу|давай|заявк)/i;

function extractCurrency(clean: string): string | null {
  if (/(?:доллар|бакс|usd|\$)/i.test(clean)) return 'USD';
  if (/(?:евро|eur|€)/i.test(clean)) return 'EUR';
  if (/(?:юан|cny)/i.test(clean)) return 'CNY';
  if (/(?:рос\.?\s*рубл|российск|(?<![а-я])русск|rub|₽)/i.test(clean)) return 'RUB';
  if (/(?:byn|бел\.?\s*рубл|белорусск|рубл)/i.test(clean)) return 'BYN';
  return null;
}

function extractTermMonths(clean: string): number | null {
  const mMonths = /(?:на\s+)?(\d{1,3})\s*(?:месяц[а-я]*|мес\.?)/i.exec(clean);
  if (mMonths?.[1]) return Number(mMonths[1]);
  const mYears = /(?:на\s+)?(\d{1,2})\s*(?:год[а-я]*|лет)/i.exec(clean);
  if (mYears?.[1]) return Number(mYears[1]) * 12;
  if (/на\s+год\b/i.test(clean)) return 12;
  if (/на\s+полгода\b/i.test(clean)) return 6;
  return null;
}

function extractQuantity(clean: string): number | null {
  const m =
    /(\d{1,4})\s+(?:[a-zа-я]{2,}[-\s]+)?(?:карт[а-я]*|терминал[а-я]*|касс[а-я]*|сотрудник[а-я]*|яче[йе][а-я]*|самозанят[а-я]*|штук|шт\.?)/i.exec(
      clean,
    );
  return m?.[1] ? Number(m[1]) : null;
}

function extractAmount(
  clean: string,
  termMonths: number | null,
  quantity: number | null,
  allowBareNumber = false,
): number | null {
  const withUnit =
    /(\d[\d\s\u00A0]{0,12}(?:[.,]\d{1,2})?)\s*(?:byn|rub|usd|eur|cny|рубл[а-я]*|р\.|доллар[а-я]*|бакс[а-я]*|евро|юан[а-я]*|тыс\.?|тысяч[а-я]*)/i.exec(
      clean,
    );
  if (withUnit?.[1]) {
    const rawNum = Number(withUnit[1].replace(/[\s\u00A0]+/g, '').replace(',', '.'));
    if (Number.isFinite(rawNum) && rawNum > 0) {
      const hasThousand = /(?:тыс\.?|тысяч)/i.test(withUnit[0]);
      return hasThousand ? rawNum * 1000 : rawNum;
    }
  }
  const byPrep =
    /(?:сумм[ауеы]?\s+|лимит[а-я]*\s+|на\s+)(\d[\d\s\u00A0]{1,12}(?:[.,]\d{1,2})?)/i.exec(clean);
  if (byPrep?.[1]) {
    const num = Number(byPrep[1].replace(/[\s\u00A0]+/g, '').replace(',', '.'));
    if (Number.isFinite(num) && num > 0 && num !== termMonths && num !== quantity) {
      return num;
    }
  }
  if (allowBareNumber) {
    const matches = clean.matchAll(/(?:^|\s)(\d[\d\s\u00A0]{0,12}(?:[.,]\d{1,2})?)(?=\s|$)/g);
    for (const m of matches) {
      if (!m[1]) continue;
      const num = Number(m[1].replace(/[\s\u00A0]+/g, '').replace(',', '.'));
      if (Number.isFinite(num) && num > 0 && num !== termMonths && num !== quantity) {
        return num;
      }
    }
  }
  return null;
}

function extractChannel(clean: string): string | null {
  if (/банкомат|atm/i.test(clean)) return 'atm';
  if (/касс[ауеы]/i.test(clean)) return 'cash_desk';
  if (/бумаг|бумажн/i.test(clean)) return 'paper';
  if (/электрон|онлайн|интернет/i.test(clean)) return 'electronic';
  if (/мобильн|смартфон|телефон/i.test(clean)) return 'mobile';
  return null;
}

function extractDirection(clean: string): string | null {
  if (/куп[иь]|покупк/i.test(clean)) return 'buy';
  if (/прода/i.test(clean)) return 'sell';
  if (
    /(?:перевед[а-я]*|обменя[а-я]*|поменя[а-я]*|конверт[а-я]*|сконверт[а-я]*).*\s+(?:в|на)\s+(?:доллар|бакс|евро|юан|рос|российск|русск|usd|eur|rub|cny)/i.test(
      clean,
    )
  ) {
    return 'buy';
  }
  if (
    /(?:перевед[а-я]*|обменя[а-я]*|поменя[а-я]*|конверт[а-я]*|сконверт[а-я]*).*\s+(?:в|на)\s+(?:белорусск|бел\.?\s*рубл|byn)/i.test(
      clean,
    )
  ) {
    return 'sell';
  }
  return null;
}

function extractEntityType(clean: string): string | null {
  if (/(?:^|[^а-я])ооо(?:$|[^а-я])/i.test(clean)) return 'OOO';
  if (/(?:^|[^а-я])ип(?:$|[^а-я])|индивидуальн/i.test(clean)) return 'IP';
  return null;
}

function extractAccountingSystem(clean: string): string | null {
  if (/1[сc]/i.test(clean)) return '1С';
  if (/мо[е\u0451]\s+дело/i.test(clean)) return 'Мое дело';
  if (/контур/i.test(clean)) return 'Контур';
  return null;
}

//Numbers Guard, проверяем, что число, возвращенное LLM, действительно есть в тексте пользователя
export function numberGroundedInText(num: number | null | undefined, text: string): number | null {
  if (num === null || num === undefined || !Number.isFinite(num) || num <= 0) return null;
  const normalized = text.replace(/(\d)[\s\u00A0]+(?=\d{3}(?!\d))/g, '$1');
  const hasToken = (val: string): boolean => {
    const pattern = val.replace('.', '[.,]');
    return new RegExp(`(?<!\\d)${pattern}(?!\\d)`).test(normalized);
  };
  const asInt = String(Math.round(num));
  const asStr = String(num);
  if (hasToken(asStr) || hasToken(asInt)) return num;
  if (
    num >= 1000 &&
    num % 1000 === 0 &&
    /(?:тыс|\d\s*[кk](?![а-яa-z])|(?<![а-яa-z])[кk](?![а-яa-z]))/i.test(text) &&
    hasToken(String(num / 1000))
  ) {
    return num;
  }
  if (num === 12 && /на\s+год\b/i.test(text)) return 12;
  if (num === 6 && /на\s+полгода\b/i.test(text)) return 6;
  return null;
}

export function assembleServiceRequest(
  spec: BankServiceSpec,
  anonymizedText: string,
  source: 'vector' | 'llm' | 'lexical',
  score: number,
  llmHints?: ServiceClassification | null,
  matchedExample?: string,
): BuiltServiceRequest {
  const safe = stripPiiForRag(anonymizedText);
  const clean = safe.toLowerCase().replace(/\u0451/g, 'е');

  const detTerm = extractTermMonths(clean);
  const detQty = extractQuantity(clean);
  const detAmount = extractAmount(clean, detTerm, detQty, spec.requiredParams.includes('amount'));

  const termMonths = numberGroundedInText(llmHints?.termMonths, clean) ?? detTerm;
  const quantity = numberGroundedInText(llmHints?.quantity, clean) ?? detQty;
  const amount = numberGroundedInText(llmHints?.amount, clean) ?? detAmount;
  const currency =
    llmHints?.currency ??
    extractCurrency(clean) ??
    (spec.id === 'rko.open_rub_account' ? 'BYN' : null);
  const channel = llmHints?.channel ?? extractChannel(clean);
  const direction = llmHints?.direction ?? extractDirection(clean);
  const entityType = llmHints?.entityType ?? extractEntityType(clean);
  const accountingSystem = llmHints?.accountingSystem ?? extractAccountingSystem(clean);
  const cpLabelMatch = /\{\{CP_\d+\}\}/.exec(anonymizedText);
  const counterparty = cpLabelMatch ? cpLabelMatch[0] : null;

  const extracted: Record<ServiceParamName, string | number | null> = {
    amount,
    currency,
    termMonths,
    quantity,
    channel,
    direction,
    entityType,
    accountingSystem,
    counterparty,
    comment: safe || null,
  };

  const params: Record<string, string | number | null> = {};
  const missingParams: string[] = [];

  for (const name of spec.requiredParams) {
    const val = extracted[name];
    params[name] = val;
    if (val === null) missingParams.push(name);
  }
  for (const name of spec.optionalParams) {
    const val = extracted[name];
    if (val !== null) params[name] = val;
  }

  const json: ServiceRequestJson = {
    serviceId: spec.id,
    category: spec.categoryId,
    action: spec.action,
    title: spec.title,
    status: missingParams.length === 0 ? 'draft_ready' : 'needs_params',
    requiresSign: spec.requiresSign,
    params,
    missingParams,
  };

  return {
    spec,
    score,
    source,
    ...(matchedExample ? { matchedExample } : {}),
    json,
    formattedJson: JSON.stringify(json, null, 2),
  };
}

const PARAM_MISSING_LABELS: Record<ServiceParamName, string> = {
  amount: 'сумму',
  currency: 'валюту',
  termMonths: 'срок в месяцах',
  quantity: 'количество',
  channel: 'способ (банкомат, касса, онлайн или на бумаге)',
  direction: 'направление (покупка или продажа валюты)',
  entityType: 'форму бизнеса (ИП или ООО)',
  accountingSystem: 'бухгалтерский сервис (например, 1С)',
  counterparty: 'получателя',
  comment: 'детали заявки',
};

const CHANNEL_LABELS: Record<string, string> = {
  atm: 'через банкомат',
  cash_desk: 'через кассу',
  paper: 'на бумаге',
  electronic: 'в электронном виде',
  mobile: 'через смартфон',
};

const DIRECTION_LABELS: Record<string, string> = {
  buy: 'покупка валюты',
  sell: 'продажа валюты',
};

//перечень недостающих полей человеческим языком для уточнения у пользователя
export function formatMissingServiceParams(missingParams: readonly string[]): string {
  const labels = missingParams.map((p) => PARAM_MISSING_LABELS[p as ServiceParamName] ?? p);
  if (labels.length <= 1) return labels[0] ?? 'параметры заявки';
  return `${labels.slice(0, -1).join(', ')} и ${labels[labels.length - 1]}`;
}

//человекочитаемая сводка заполненных параметров заявки (без вывода сырого JSON в чат)
export function formatServiceParamsSummary(
  params: Record<string, string | number | null>,
  requiresSign: boolean,
): string {
  const parts: string[] = [];
  const amount = typeof params.amount === 'number' ? params.amount : null;
  const currency = typeof params.currency === 'string' ? params.currency : null;
  if (amount !== null) {
    const numStr = amount.toLocaleString('ru-RU').replace(/\u00A0/g, ' ');
    parts.push(currency ? `сумма ${numStr} ${currency}` : `сумма ${numStr}`);
  } else if (currency) {
    parts.push(`валюта ${currency}`);
  }
  if (typeof params.direction === 'string') {
    parts.push(DIRECTION_LABELS[params.direction] ?? params.direction);
  }
  if (typeof params.termMonths === 'number') {
    parts.push(`срок ${params.termMonths} мес.`);
  }
  if (typeof params.quantity === 'number') {
    parts.push(`количество ${params.quantity}`);
  }
  if (typeof params.channel === 'string') {
    parts.push(CHANNEL_LABELS[params.channel] ?? params.channel);
  }
  if (typeof params.entityType === 'string') {
    parts.push(`форма бизнеса ${params.entityType}`);
  }
  if (typeof params.accountingSystem === 'string') {
    parts.push(`сервис ${params.accountingSystem}`);
  }
  const suffix = requiresSign
    ? 'Для завершения потребуется подпись.'
    : 'Заявка готова к оформлению.';
  if (parts.length === 0) return suffix;
  return `Параметры: ${parts.join(', ')}. ${suffix}`;
}

//сборка JSON на основе ответа LLM-классификатора с жесткой пост-валидацией чисел и ПДн
export function buildServiceRequestFromClassification(
  classification: ServiceClassification | null | undefined,
  anonymizedText: string,
): BuiltServiceRequest | null {
  if (!classification || classification.serviceId === 'none') return null;
  const spec = SERVICE_BY_ID.get(classification.serviceId);
  if (!spec) return null;
  return assembleServiceRequest(spec, anonymizedText, 'llm', 1, classification);
}

const LEXICAL_NOISE_RE =
  /(?:^|[^а-яa-z0-9])(?:быстро|быстренько|побыстрее|поскорее|срочно|немедленно|моментально|живо|прямо\s+сейчас|пожалуйста|плиз|по-братски|слушай|короче|блин|капец|устал[аи]?|сил\s+нет|я\s+в\s+панике|в\s+панике|паника|я\s+в\s+шоке|в\s+шоке|горит|некогда|очень\s+надо|очень\s+прошу|если\s+не\s+сложно|заранее\s+спасибо|добрый\s+(?:день|вечер)|доброе\s+утро|ужасно|злой|злая|бесит|достало|умоляю|нервничаю|переживаю|боюсь\s+опоздать|боюсь|выручай|дружище|родной|маленький|давай|ну|типа|как\s+бы|вообще|просто)(?=$|[^а-яa-z0-9])/gi;

const EXPLICIT_BESP_RE = /(?:бэсп|срочн\w+\s+платеж|мгновенн\w+\s+платеж)/i;

//детерминированный лексический fallback (используется в режиме replay / тестах без Ollama)
export function matchBankService(
  rawText: string,
  minScore = 2.3,
): { spec: BankServiceSpec; score: number } | null {
  const safe = stripPiiForRag(rawText);
  if (!safe || safe.length > 260) return null;
  const searchQuery = EXPLICIT_BESP_RE.test(safe)
    ? safe
    : safe.replace(LEXICAL_NOISE_RE, ' ').replace(/\s+/g, ' ').trim() || safe;
  const hasAction = ACTION_INTENT_RE.test(searchQuery) || ACTION_INTENT_RE.test(safe);
  if (PURE_INFO_QUESTION_RE.test(searchQuery) && !hasAction) return null;

  const hits = serviceIndex.search(searchQuery, 3);
  const top = hits[0];
  const threshold = hasAction ? minScore : Math.max(minScore, 3.6);
  if (!top || top.score < threshold) return null;
  if (!hasAction) {
    const ragTop = searchNorms(safe, 1)[0];
    if (ragTop && ragTop.score >= top.score) return null;
  }
  return { spec: top.meta, score: top.score };
}

export function buildServiceRequestJson(
  rawText: string,
  anonymizedText: string,
  options: { minScore?: number } = {},
): BuiltServiceRequest | null {
  const matched = matchBankService(rawText, options.minScore ?? 2.3);
  if (!matched) return null;
  return assembleServiceRequest(matched.spec, anonymizedText, 'lexical', matched.score, null);
}
