//личный RAG каждого пользователя (изолирован по sandboxId):
//выписка со счета + последние сообщения чата для удержания контекста диалога
import { formatMoney, type Balance, type Statement } from '@vera/domain';
import { HybridRagIndex, stripPiiForRag, type RagHit } from './hybrid.ts';
import type { KnowledgeChunk } from './types.ts';

export type PersonalChatTurn = {
  ts: string;
  userText: string;
  assistantText: string;
};

//контекст последних сущностей диалога пользователя для продолжения фраз вроде «переведи 100 рублей» / «скинь ему»
export type PersonalDialogContext = {
  lastCounterpartyId: string | null;
  lastCounterpartyName: string | null;
  lastCounterpartyQuery: string | null;
  lastCommand: string | null;
};

export const DEFAULT_MAX_CHAT_TURNS = 8;

const CHAT_MEMORY_RE =
  /(?:о\s+чем\s+мы\s+(?:говорили|общались)|что\s+мы\s+обсуждали|что\s+я\s+(?:спрашивал[а]?|писал[а]?|просил[а]?|называл[а]?)|что\s+ты\s+(?:отвечал[а]?|сказал[а]?|писал[а]?)|напомни\s+(?:наш\s+разговор|прошл|последн|о\s+чем)|последн(?:ие|ий)\s+(?:сообщени|вопрос|ответ|запрос)|предыдущ(?:ий|ие|ее)\s+(?:сообщени|вопрос|ответ|запрос)|ты\s+помнишь|контекст\s+(?:диалога|чата|разговора)|история\s+(?:чата|разговора))/i;

const EXPLAIN_META_RE = /почему\s+ты\s+так\s+решил/i;

function formatRuDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

function truncateClean(text: string, maxLen: number): string {
  const safe = stripPiiForRag(text).replace(/\s+/g, ' ').trim();
  if (safe.length <= maxLen) return safe;
  return `${safe.slice(0, maxLen - 1).trimEnd()}…`;
}

//хранилище последних сообщений чата и активного контекста отдельно по каждому пользователю (sandboxId)
export class PersonalRagStore {
  private readonly maxTurns: number;
  private readonly historyBySandbox = new Map<string, PersonalChatTurn[]>();
  private readonly contextBySandbox = new Map<string, PersonalDialogContext>();

  constructor(maxTurns = DEFAULT_MAX_CHAT_TURNS) {
    this.maxTurns = maxTurns;
  }

  private key(sandboxId?: string): string {
    return sandboxId && sandboxId.trim() !== '' ? sandboxId.trim() : 'default';
  }

  getHistory(sandboxId?: string): PersonalChatTurn[] {
    return [...(this.historyBySandbox.get(this.key(sandboxId)) ?? [])];
  }

  getContext(sandboxId?: string): PersonalDialogContext | null {
    const ctx = this.contextBySandbox.get(this.key(sandboxId));
    return ctx ? { ...ctx } : null;
  }

  updateContext(sandboxId: string | undefined, patch: Partial<PersonalDialogContext>): void {
    const k = this.key(sandboxId);
    const prev: PersonalDialogContext = this.contextBySandbox.get(k) ?? {
      lastCounterpartyId: null,
      lastCounterpartyName: null,
      lastCounterpartyQuery: null,
      lastCommand: null,
    };
    this.contextBySandbox.set(k, {
      lastCounterpartyId:
        patch.lastCounterpartyId !== undefined ? patch.lastCounterpartyId : prev.lastCounterpartyId,
      lastCounterpartyName:
        patch.lastCounterpartyName !== undefined
          ? patch.lastCounterpartyName
          : prev.lastCounterpartyName,
      lastCounterpartyQuery:
        patch.lastCounterpartyQuery !== undefined
          ? patch.lastCounterpartyQuery
          : prev.lastCounterpartyQuery,
      lastCommand: patch.lastCommand !== undefined ? patch.lastCommand : prev.lastCommand,
    });
  }

  recordTurn(sandboxId: string | undefined, userText: string, assistantText: string): void {
    if (EXPLAIN_META_RE.test(userText)) return;
    const cleanUser = truncateClean(userText, 220);
    const cleanAssistant = truncateClean(assistantText, 300);
    if (!cleanUser || !cleanAssistant) return;
    const k = this.key(sandboxId);
    const list = this.historyBySandbox.get(k) ?? [];
    list.push({
      ts: new Date().toISOString(),
      userText: cleanUser,
      assistantText: cleanAssistant,
    });
    if (list.length > this.maxTurns) {
      list.splice(0, list.length - this.maxTurns);
    }
    this.historyBySandbox.set(k, list);
  }

  clear(sandboxId?: string): void {
    const k = this.key(sandboxId);
    this.historyBySandbox.delete(k);
    this.contextBySandbox.delete(k);
  }
}

export function isChatMemoryQuestion(text: string): boolean {
  const norm = text
    .toLowerCase()
    .replace(/\u0451/g, 'е')
    .trim();
  return CHAT_MEMORY_RE.test(norm);
}

export type BuildPersonalChunksParams = {
  balance?: Balance | null;
  statement?: Statement | null;
  counterpartyNames?: ReadonlyMap<string, string>;
  history?: readonly PersonalChatTurn[];
  today?: string;
};

//собирает персональные чанки пользователя из его текущей выписки со счета и последних сообщений чата
export function buildPersonalKnowledgeChunks(params: BuildPersonalChunksParams): KnowledgeChunk[] {
  const {
    balance = null,
    statement = null,
    counterpartyNames = new Map<string, string>(),
    history = [],
    today = '2026-11-23',
  } = params;
  const chunks: KnowledgeChunk[] = [];

  if (history.length > 0) {
    const recent = history.slice(-DEFAULT_MAX_CHAT_TURNS);
    const lines = recent.map(
      (t, idx) => `${idx + 1}) Клиент: «${t.userText}» – Вера: «${t.assistantText}»`,
    );
    chunks.push({
      id: 'personal-chat-summary',
      sourceRef: 'personal/chat',
      docTitle: 'Последние сообщения вашего чата с Верой',
      section: 'контекст диалога',
      summary: 'Краткая история последних сообщений пользователя и ответов Веры в текущем чате.',
      quote: `Последние сообщения в этом чате: ${lines.join('; ')}.`,
      keywords:
        'контекст диалога история чата о чем мы говорили раньше последние сообщения что я спрашивал что ты отвечала предыдущий вопрос ответ напомни разговор',
      ruleRefs: [],
      meta: {
        contour: 'personal',
        docType: 'chat_history',
        effectiveFrom: today,
        validUntil: null,
      },
    });

    for (let i = 0; i < recent.length; i += 1) {
      const turn = recent[i];
      if (!turn) continue;
      chunks.push({
        id: `personal-chat-${i + 1}`,
        sourceRef: 'personal/chat',
        docTitle: 'Контекст предыдущего сообщения в чате',
        section: `сообщение ${i + 1}`,
        summary: `Обмен сообщениями ${i + 1} в текущем диалоге.`,
        quote: `Ранее вы написали: «${turn.userText}». Вера ответила: «${turn.assistantText}».`,
        keywords: `${turn.userText} ${turn.assistantText} раньше прошлый разговор контекст чата`,
        ruleRefs: [],
        meta: {
          contour: 'personal',
          docType: 'chat_history',
          effectiveFrom: today,
          validUntil: null,
        },
      });
    }
  }

  if (statement || balance) {
    const summaryParts: string[] = [];
    if (balance) {
      summaryParts.push(`Текущий остаток на счете: ${formatMoney(balance.balance)}`);
    }
    if (statement) {
      summaryParts.push(
        `выписка за период ${formatRuDate(statement.from)}–${formatRuDate(statement.to)}: поступило ${formatMoney(statement.income)}, списано ${formatMoney(statement.expense)}, всего операций – ${statement.operations.length}`,
      );
      const byCategory = new Map<string, number>();
      for (const op of statement.operations) {
        if (op.direction === 'outgoing') {
          byCategory.set(op.category, (byCategory.get(op.category) ?? 0) + op.amount.kopecks);
        }
      }
      const topCats = [...byCategory.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([cat, kop]) => `${cat} (${formatMoney({ kopecks: kop, currency: 'BYN' })})`);
      if (topCats.length > 0) {
        summaryParts.push(`основные категории расходов: ${topCats.join(', ')}`);
      }
    }
    chunks.push({
      id: 'personal-account-summary',
      sourceRef: 'personal/statement',
      docTitle: 'Сводка по вашему счету и выписке',
      section: 'остаток и обороты',
      summary:
        'Текущий остаток, общие поступления, списания и категории расходов по выписке счета.',
      quote: `${summaryParts.join('; ')}.`,
      keywords:
        'мой счет моя выписка остаток баланс поступления списания расходы доходы категории обороты операции за период',
      ruleRefs: [],
      meta: {
        contour: 'personal',
        docType: 'account_summary',
        effectiveFrom: today,
        validUntil: null,
      },
    });
  }

  if (statement && statement.operations.length > 0) {
    //индексируем до 30 последних операций (без IBAN/УНП), чтобы можно было спрашивать про конкретные платежи
    const sorted = [...statement.operations]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 30);
    for (const op of sorted) {
      const cpName = op.counterpartyId ? (counterpartyNames.get(op.counterpartyId) ?? null) : null;
      const dirText = op.direction === 'incoming' ? 'Поступление' : 'Списание';
      const safePurpose = truncateClean(op.purpose, 160);
      const cpPart = cpName ? `, контрагент: ${cpName}` : '';
      const dateRu = formatRuDate(op.date);
      chunks.push({
        id: `personal-op-${op.id}`,
        sourceRef: 'personal/statement',
        docTitle: 'Операция из вашей выписки по счету',
        section: `${dateRu}, ${op.category}`,
        summary: `${dirText} ${formatMoney(op.amount)} от ${dateRu}.`,
        quote: `${dateRu}: ${dirText} ${formatMoney(op.amount)}${cpPart}, категория «${op.category}», назначение: ${safePurpose}.`,
        keywords: `${dirText} ${op.category} ${cpName ?? ''} ${safePurpose} выписка операция платеж списание поступление`,
        ruleRefs: [],
        meta: {
          contour: 'personal',
          docType: 'statement_operation',
          effectiveFrom: op.date,
          validUntil: null,
        },
      });
    }
  }

  return chunks;
}

//поиск по личному RAG пользователя (выписка + последние сообщения чата)
export function searchPersonalKnowledge(
  query: string,
  chunks: readonly KnowledgeChunk[],
  topK = 3,
): RagHit<KnowledgeChunk>[] {
  if (chunks.length === 0) return [];
  const safe = stripPiiForRag(query);
  if (!safe) return [];

  const idx = new HybridRagIndex<KnowledgeChunk>(
    chunks.map((chunk) => ({
      id: chunk.id,
      text: `${chunk.docTitle} ${chunk.section} ${chunk.summary} ${chunk.quote} ${chunk.keywords}`,
      meta: chunk,
    })),
  );

  const hits = idx.search(safe, topK);

  //если человек явно спрашивает о контексте чата – гарантируем попадание сводки последних сообщений наверх
  if (isChatMemoryQuestion(safe)) {
    const summaryChunk = chunks.find((c) => c.id === 'personal-chat-summary');
    if (summaryChunk) {
      const boosted: RagHit<KnowledgeChunk> = {
        id: summaryChunk.id,
        score: Math.max(8, (hits[0]?.score ?? 0) + 2),
        meta: summaryChunk,
      };
      const rest = hits.filter((h) => h.id !== summaryChunk.id);
      return [boosted, ...rest].slice(0, topK);
    }
  }

  return hits;
}
