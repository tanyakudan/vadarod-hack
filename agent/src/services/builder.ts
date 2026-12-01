//гибридный классификатор 44 банковских функций и детерминированный сборщик JSON-заявок
//(0 выдуманных чисел, 0 утечек ПДн – реквизиты очищены до попадания в JSON)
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
  json: ServiceRequestJson;
  formattedJson: string;
};

const serviceIndex = new HybridRagIndex<BankServiceSpec>(
  BANK_SERVICES.map((spec) => ({
    id: spec.id,
    text: `${spec.categoryTitle} ${spec.title} ${spec.keywords}`,
    meta: spec,
  })),
);

const PURE_INFO_QUESTION_RE =
  /^(?:что такое|что значит|почему|зачем|как работает|чем отличается|в чем разница|по какому закону|расскажи про|объясни)/i;

const ACTION_INTENT_RE =
  /(?:подключ|откр|оформ|закаж|созда|выпуст|выгруж|настро|внес|полож|сним|снять|перевед|оплат|выплат|куп[иь]|прода|обмен|конверт|зарегистр|аренд|размест|пода|отправ|проверь|проверить|застрах|сдела|нужн|нужен|хочу|давай|заявк)/i;

function extractCurrency(clean: string): string | null {
  if (/(?:доллар|usd|\$)/i.test(clean)) return 'USD';
  if (/(?:евро|eur|€)/i.test(clean)) return 'EUR';
  if (/(?:юан|cny)/i.test(clean)) return 'CNY';
  if (/(?:рос\.?\s*рубл|российск|rub|₽)/i.test(clean)) return 'RUB';
  if (/(?:byn|бел\.?\s*рубл|белорусск|рубл)/i.test(clean)) return 'BYN';
  return null;
}

function extractTermMonths(clean: string): number | null {
  const mMonths = /на\s+(\d{1,3})\s*(?:месяц[а-я]*|мес\.?)/i.exec(clean);
  if (mMonths?.[1]) return Number(mMonths[1]);
  const mYears = /на\s+(\d{1,2})\s*(?:год[а-я]*|лет)/i.exec(clean);
  if (mYears?.[1]) return Number(mYears[1]) * 12;
  if (/на\s+год\b/i.test(clean)) return 12;
  if (/на\s+полгода\b/i.test(clean)) return 6;
  return null;
}

function extractQuantity(clean: string): number | null {
  const m =
    /(\d{1,4})\s+(?:[а-я]{3,}\s+)?(?:карт[а-я]*|терминал[а-я]*|сотрудник[а-я]*|яче[йе][а-я]*|самозанят[а-я]*|штук|шт\.?)/i.exec(
      clean,
    );
  return m?.[1] ? Number(m[1]) : null;
}

function extractAmount(
  clean: string,
  termMonths: number | null,
  quantity: number | null,
): number | null {
  //ищем число с валютой или после «на / сумма / лимит»
  const withUnit =
    /(\d[\d\s\u00A0]{0,12}(?:[.,]\d{1,2})?)\s*(?:byn|rub|usd|eur|cny|рубл[а-я]*|р\.|доллар[а-я]*|евро|юан[а-я]*|тыс\.?|тысяч[а-я]*)/i.exec(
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
  return null;
}

function extractEntityType(clean: string): string | null {
  if (/\bооо\b/i.test(clean)) return 'OOO';
  if (/\bип\b|индивидуальн/i.test(clean)) return 'IP';
  return null;
}

function extractAccountingSystem(clean: string): string | null {
  if (/1[сc]/i.test(clean)) return '1С';
  if (/мо[е\u0451]\s+дело/i.test(clean)) return 'Мое дело';
  if (/контур/i.test(clean)) return 'Контур';
  return null;
}

export function matchBankService(
  rawText: string,
  minScore = 2.3,
): { spec: BankServiceSpec; score: number } | null {
  const safe = stripPiiForRag(rawText);
  if (!safe || safe.length > 220) return null;
  const hasAction = ACTION_INTENT_RE.test(safe);
  //чисто теоретические вопросы («что такое аккредитив?») без намерения действия пропускаем в RAG
  if (PURE_INFO_QUESTION_RE.test(safe) && !hasAction) return null;

  const hits = serviceIndex.search(safe, 3);
  const top = hits[0];
  //без глагола действия требуем более высокое совпадение и уступаем RAG, если нормативка релевантнее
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

  const { spec, score } = matched;
  const safe = stripPiiForRag(anonymizedText);
  const clean = safe.toLowerCase().replace(/\u0451/g, 'е');

  const termMonths = extractTermMonths(clean);
  const quantity = extractQuantity(clean);
  const amount = extractAmount(clean, termMonths, quantity);
  const currency = extractCurrency(clean) ?? (spec.id === 'rko.open_rub_account' ? 'BYN' : null);
  const channel = extractChannel(clean);
  const direction = extractDirection(clean);
  const entityType = extractEntityType(clean);
  const accountingSystem = extractAccountingSystem(clean);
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
    json,
    formattedJson: JSON.stringify(json, null, 2),
  };
}
