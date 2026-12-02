//баг 21: QueryRewriterService для раскрытия coreference и эллипсиса перед vector search
import { z } from 'zod';

export const QueryRewriteOutputSchema = z
  .object({
    rewritten_query: z.string().min(1).max(200),
    language: z.enum(['ru', 'en']),
    original_query: z.string().min(1),
  })
  .strict();

export type QueryRewriteOutput = z.infer<typeof QueryRewriteOutputSchema>;

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export const QUERY_REWRITER_SYSTEM_PROMPT = `Перепиши последний вопрос пользователя в самодостаточный поисковый запрос для базы знаний банка.
Правила:
- Используй последние 2-3 сообщения диалога для раскрытия местоимений и коротких отсылок.
- Подставь пропущенный субъект из истории.
- Сохрани точные термины (SWIFT, chargeback, IBAN, УСН, ФСЗН).
- Если вопрос уже самодостаточный – оставь его без изменений.
- Максимум 200 символов.`;

const ELLIPSIS_START_RE = /^(?:а\s+|и\s+|но\s+|для\s+|по\s+|в\s+|на\s+|если\s+|тогда\s+)/i;

export class QueryRewriterService {
  rewrite(history: readonly ChatTurn[], currentQuery: string): QueryRewriteOutput {
    const original = currentQuery.trim();
    const language: 'ru' | 'en' = /[а-я]/i.test(original) ? 'ru' : 'en';

    const recentUsers = history
      .slice(-3)
      .filter((m) => m.role === 'user')
      .map((m) => m.content.trim())
      .filter(Boolean);

    const lastUser = recentUsers[recentUsers.length - 1];
    const isShortFollowUp = original.split(/\s+/).length <= 5 && ELLIPSIS_START_RE.test(original);

    if (!lastUser || !isShortFollowUp) {
      return QueryRewriteOutputSchema.parse({
        rewritten_query: original.slice(0, 200),
        language,
        original_query: original,
      });
    }

    const tail = original.replace(/^а\s+/i, '').replace(/\?+$/, '').trim();
    const base = lastUser.replace(/\?+$/, '').trim();
    const rewritten = `${base} (${tail})?`.slice(0, 200);

    return QueryRewriteOutputSchema.parse({
      rewritten_query: rewritten,
      language,
      original_query: original,
    });
  }
}
