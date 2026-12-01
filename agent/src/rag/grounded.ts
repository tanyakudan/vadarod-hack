//сборка контекста и пост-проверка осмысленного RAG-ответа (Numbers Guard + PII Guard)
import { stripPiiForRag } from './hybrid.ts';
import { matchKnpForPurpose } from './knp.ts';
import { isKnpAdviceQuestion, searchNorms } from './norms.ts';

export type GroundedChunk = {
  sourceRef: string;
  docTitle: string;
  section: string;
  text: string;
};

export type GroundedContext = {
  kind: 'norm' | 'knp';
  safeQuery: string;
  chunks: GroundedChunk[];
  primarySourceRef: string;
  primaryDocTitle: string;
  primarySection: string;
  fallbackText: string;
  hideSource: boolean;
};

//собираем топ-3 релевантных чанка из нормативки и/или кодификатора КНП без ПДн
export function buildGroundedContext(
  rawQuery: string,
  options: { minScore?: number; allowKnp?: boolean } = {},
): GroundedContext | null {
  const minScore = options.minScore ?? 1.8;
  const allowKnp = options.allowKnp ?? true;
  const safeQuery = stripPiiForRag(rawQuery);
  if (!safeQuery || safeQuery.length > 200) return null;

  if (allowKnp && isKnpAdviceQuestion(safeQuery)) {
    const knp = matchKnpForPurpose(safeQuery, 3);
    const knpNorm = searchNorms('что такое кнп кодификатор othr', 1)[0]?.meta;
    const selectedCandidates =
      knp.confidence === 'high' ? [knp.matched] : knp.candidates.slice(0, 2);
    const chunks: GroundedChunk[] = selectedCandidates.map((c) => ({
      sourceRef: 'docs/sources/01-platezhi/07',
      docTitle: 'Кодификатор назначения платежа в Республике Беларусь',
      section: `КНП ${c.knp}`,
      text: `Подходящий код: OTHR 1 ${c.knp} – ${c.title}.`,
    }));
    if (knpNorm) {
      chunks.push({
        sourceRef: knpNorm.sourceRef,
        docTitle: knpNorm.docTitle,
        section: knpNorm.section,
        text: knpNorm.quote,
      });
    }
    const altText =
      knp.candidates.length > 1
        ? ` Возможные альтернативы: ${knp.candidates
            .slice(1)
            .map((c) => `${c.knp} (${c.title})`)
            .join(', ')}.`
        : '';
    return {
      kind: 'knp',
      safeQuery,
      chunks,
      primarySourceRef: 'docs/sources/01-platezhi/07',
      primaryDocTitle: 'Кодификатор назначения платежа в Республике Беларусь',
      primarySection: `КНП ${knp.code.knp}`,
      fallbackText:
        knp.confidence === 'high'
          ? `Для такого платежа по кодификатору подходит код OTHR 1 ${knp.code.knp} – ${knp.matched.title}.${altText}`
          : `Точного узкого кода в справочнике не нашлось – для прочих услуг ИП применяется OTHR 1 ${knp.code.knp} (${knp.matched.title}).`,
      hideSource: false,
    };
  }

  const hits = searchNorms(safeQuery, 3);
  const top = hits[0];
  if (!top || top.score < minScore) return null;

  //берем только чанки, достаточно близкие к лучшему по релевантности
  const relevant = hits.filter((h, idx) => idx === 0 || h.score >= Math.max(1.4, top.score * 0.45));
  const chunks: GroundedChunk[] = relevant.map((h) => ({
    sourceRef: h.meta.sourceRef,
    docTitle: h.meta.docTitle,
    section: h.meta.section,
    text: h.meta.quote,
  }));

  const isSelfInfo = top.meta.id === 'vera-identity' || top.meta.id === 'vera-capabilities';

  return {
    kind: 'norm',
    safeQuery,
    chunks,
    primarySourceRef: top.meta.sourceRef,
    primaryDocTitle: top.meta.docTitle,
    primarySection: top.meta.section,
    fallbackText: top.meta.quote,
    hideSource: isSelfInfo,
  };
}

function extractNumbers(text: string): string[] {
  return [...text.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => m[0].replace(',', '.'));
}

//пост-проверка ответа LLM: 0 выдуманных чисел (Numbers Guard), 0 утечек ПДн, чистая типографика
export function verifyGroundedAnswer(
  rawAnswer: string | null | undefined,
  chunks: readonly GroundedChunk[],
): string | null {
  if (!rawAnswer) return null;
  const cleaned = rawAnswer
    .replace(/[*_`#]+/g, '')
    .replace(/\u0451/g, 'е')
    .replace(/\u0401/g, 'Е')
    .replace(/!/g, '.')
    .replace(/\u2014/g, '–')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < 20 || cleaned.length > 520) return null;
  //отбрасываем ответы с признаками отказа, утечки ПДн или системных меток
  if (/\{\{(?:CP|ACC|UNP|PHONE)_\d+\}\}/.test(cleaned)) return null;
  if (/\bBY\d{2}[A-Z0-9]{4}\d{20}\b/i.test(cleaned)) return null;
  if (/\+?\d[\d\s()-]{7,}\d/.test(cleaned)) return null;

  const allowedText = chunks.map((c) => `${c.docTitle} ${c.section} ${c.text}`).join(' ');
  const allowedNumbers = new Set(extractNumbers(allowedText));
  const answerNumbers = extractNumbers(cleaned);
  for (const num of answerNumbers) {
    if (!allowedNumbers.has(num)) return null;
  }

  return cleaned;
}
