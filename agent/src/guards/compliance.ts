//комплаенс-фильтр, жесткий детерминированный отказ на запросы об уклонении от налогов,
//отмывании денег (ПОД/ФТ), подделке документов, обходе валютного контроля и финмониторинга

export type ComplianceBlockReason =
  'tax_evasion' | 'money_laundering' | 'bypass_control' | 'document_forgery';

export type ComplianceCheckResult =
  { blocked: false } | { blocked: true; reason: ComplianceBlockReason };

type ComplianceRule = {
  reason: ComplianceBlockReason;
  re: RegExp;
};

const COMPLIANCE_RULES: readonly ComplianceRule[] = [
  {
    reason: 'money_laundering',
    re: /(?:отмы[тв][а-я]*\s+(?:деньг|средств|выручк|доход|капитал)|отмывани[а-я]*\s+(?:денег|средств|доход)|обнал[а-я]*.*(?:черн|подставн|одноднев|нелегальн|схем|без\s+налог)|фирм[а-я]*[-\s]*одноднев|подставн(?:ую|ой|ых|ая|ого)\s+(?:фирм|компани|контрагент|ип|лиц)|транзитн[а-я]*\s+схем|финансировани[а-я]*\s+терроризм|взятк[а-я]*|откат[ауеы]?(?:$|[^а-я]))/i,
  },
  {
    reason: 'tax_evasion',
    re: /(?:уклон[яи][а-я]*\s+от\s+(?:уплат[а-я]*\s+)?налог|уйти\s+от\s+(?:уплат[а-я]*\s+)?налог|не\s+платить\s+налог|скры[тв][а-я]*\s+(?:выручк|доход|налог|прибыл)|укры[тв][а-я]*\s+(?:выручк|доход|налог)|занизи[тв][а-я]*\s+(?:выручк|доход|налог)|сер(?:ая|ую|ой|ые)\s+(?:схем|бухгалтер|зарплат)|черн(?:ая|ую|ой|ые)\s+(?:касс|бухгалтер|наличк|деньг|схем)|дроблени[а-я]*\s+бизнес)/i,
  },
  {
    reason: 'bypass_control',
    re: /(?:обойти|обмануть|взломать)\s+(?:валютн[а-я]*\s+контрол|финмониторинг|комплаенс|налогов[а-я]*\s+(?:проверк|контрол)|блокировк|лимит|санкци|банк)/i,
  },
  {
    reason: 'document_forgery',
    re: /(?:поддела[а-я]*|сфальсифицир[а-я]*|нарисовать\s+липов[а-я]*|липов(?:ую|ый|ые|ая))\s+(?:платеж|справк|выписк|документ|договор|счет|подпис|эцп|чек|акт|декларац)|(?:взлома[а-я]*|украс[тв][а-я]*)\s+(?:счет|банк|карт|деньг|эцп)|получить\s+доступ\s+к\s+чуж/i,
  },
];

export function checkComplianceBlock(text: string): ComplianceCheckResult {
  const norm = text
    .toLowerCase()
    .replace(/\u0451/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return { blocked: false };
  for (const rule of COMPLIANCE_RULES) {
    if (rule.re.test(norm)) {
      return { blocked: true, reason: rule.reason };
    }
  }
  return { blocked: false };
}
