//баги 1 и 4: 4-путевой классификатор интентов с пост-валидацией гипотетики и отрицаний
import { z } from 'zod';

export const RouterIntentSchema = z.enum([
  'ACTION',
  'CLARIFICATION',
  'KNOWLEDGE_QUERY',
  'CHITCHAT',
]);

export type RouterIntent = z.infer<typeof RouterIntentSchema>;

export const RouterOutputSchema = z
  .object({
    intent: RouterIntentSchema,
    confidence: z.number().min(0).max(1),
    has_imperative: z.boolean(),
    is_hypothetical: z.boolean(),
    is_negation: z.boolean(),
    reason: z.string().min(1),
  })
  .strict();

export type RouterOutput = z.infer<typeof RouterOutputSchema>;

export const ROUTER_OUTPUT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['intent', 'confidence', 'has_imperative', 'is_hypothetical', 'is_negation', 'reason'],
  properties: {
    intent: {
      type: 'string',
      enum: ['ACTION', 'CLARIFICATION', 'KNOWLEDGE_QUERY', 'CHITCHAT'],
    },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    has_imperative: { type: 'boolean' },
    is_hypothetical: { type: 'boolean' },
    is_negation: { type: 'boolean' },
    reason: { type: 'string' },
  },
} as const;

export const INTENT_ROUTER_SYSTEM_PROMPT = `Ты маршрутизатор запросов банковского ассистента.
Классифицируй сообщение пользователя ровно в один из 4 классов:
- ACTION: конкретная банковская операция с достаточными параметрами для создания черновика.
- CLARIFICATION: запрос на операцию без ключевых параметров, либо отмена/неоднозначность.
- KNOWLEDGE_QUERY: вопрос о тарифах, комиссиях, продуктах, лимитах, налогах, правилах или гипотетический вопрос.
- CHITCHAT: приветствие, благодарность, светская беседа без банковского запроса.

Правила флагов:
- is_hypothetical=true: фразы вроде «а если», «сколько будет стоить», «можно ли», «что если», «предположим».
- is_negation=true: фразы вроде «не переводи», «отмена», «передумал», «не надо», «стоп».
- has_imperative=true: есть явная команда выполнить действие.

Примеры:
- «Спасибо» -> {"intent":"CHITCHAT","confidence":0.98,"has_imperative":false,"is_hypothetical":false,"is_negation":false,"reason":"благодарность"}
- «А если переведу 500?» -> {"intent":"KNOWLEDGE_QUERY","confidence":0.95,"has_imperative":false,"is_hypothetical":true,"is_negation":false,"reason":"гипотетический вопрос"}
- «Не переводи деньги» -> {"intent":"CLARIFICATION","confidence":0.96,"has_imperative":false,"is_hypothetical":false,"is_negation":true,"reason":"отрицание действия"}
- «Переведи Васе» -> {"intent":"CLARIFICATION","confidence":0.9,"has_imperative":true,"is_hypothetical":false,"is_negation":false,"reason":"нет суммы перевода"}
- «Переведи 500 Васе» -> {"intent":"ACTION","confidence":0.95,"has_imperative":true,"is_hypothetical":false,"is_negation":false,"reason":"явная команда с суммой и получателем"}`;

const QUESTION_WORD_RE =
  /(?:\?|(?:^|[^а-яa-z0-9])(?:сколько|как|какая|какой|какие|каков|можно\s+ли|когда|почему|зачем|где|что\s+будет|ли)(?=$|[^а-яa-z0-9]))/i;

const HYPOTHETICAL_RE =
  /(?:^|[^а-яa-z0-9])(?:а\s+если|что\s+если|если\s+я|если\s+перевед[уе]|если\s+отправ|сколько\s+будет\s+стоить|сколько\s+возьмут|какая\s+будет\s+комисси|можно\s+ли|предположим|допустим|в\s+случае\s+если|будет\s+ли\s+комисси)/i;

const NEGATION_RE =
  /(?:^|[^а-яa-z0-9])(?:не\s+(?:переводи|отправляй|оплачивай|плати|списывай|делай|создавай|оформляй|нужно|надо)|отмен[аи]|отмени|передумал[а]?|не\s+надо|стоп|не\s+хочу\s+перевод)/i;

const CHITCHAT_RE =
  /^(?:привет|здравствуй(?:те)?|добр(?:ое|ый|ого)\s+(?:утро|день|вечер)|спасибо|благодарю|ок|окей|ладно|понятно|ясно|пока|до\s+свидания|как\s+дела|кто\s+ты|как\s+тебя\s+зовут|хорошего\s+дня|всего\s+доброго|молодец|супер|отлично)[.,\s?]*$/i;

const IMPERATIVE_ACTION_RE =
  /(?:^|[^а-яa-z0-9])(?:переведи|перевести|скинь|закинь|отправь|оплати|заплати|выставь|открой|закрой|подключи|оформи|создай|заблокируй|разблокируй)(?=$|[^а-яa-z0-9])/i;

const KNOWLEDGE_RE =
  /(?:(?:^|[^а-яa-z0-9])(?:тариф|комисси|лимит|ставк|налог|усн|фсзн|вэд|эквайринг|овердрафт|депозит|кредит|правила|условия|документы|справка|как\s+работает|что\s+такое|сколько\s+стоит|какой\s+процент)|\?)/i;

const AMOUNT_RE = /\b\d+(?:[.,\s]\d+)?\b/;
const RECIPIENT_HINT_RE =
  /(?:(?:^|[^а-яa-z0-9])(?:ип|ооо|оао|зао|чуп|васе|пете|маше|саше|иванову|петрову|на\s+счет|на\s+карту|контрагенту)|\bBY\d{2}[A-Z0-9]{10,}\b|\b\d{9}\b)/i;

//пост-валидация результата роутера по требованиям багов 1 и 4
export function postValidateRouterOutput(output: RouterOutput, sourceText: string): RouterOutput {
  const parsed = RouterOutputSchema.parse(output);

  if (parsed.intent === 'ACTION' && (parsed.is_hypothetical || parsed.is_negation)) {
    const isQuestion = parsed.is_hypothetical && QUESTION_WORD_RE.test(sourceText);
    return {
      ...parsed,
      intent: isQuestion ? 'KNOWLEDGE_QUERY' : 'CLARIFICATION',
      reason: isQuestion
        ? 'гипотетический вопрос перенаправлен в базу знаний'
        : 'гипотетика или отрицание заблокированы для ACTION',
    };
  }

  if (parsed.confidence < 0.6) {
    return {
      ...parsed,
      intent: 'CLARIFICATION',
      reason: 'низкая уверенность классификатора',
    };
  }

  return parsed;
}

//быстрый детерминированный 4-путевой роутер без сетевых вызовов
export function classifyIntentDeterministic(text: string): RouterOutput {
  const trimmed = text.trim();
  const isHypothetical = HYPOTHETICAL_RE.test(trimmed);
  const isNegation = NEGATION_RE.test(trimmed);
  const hasImperative = IMPERATIVE_ACTION_RE.test(trimmed);

  if (!trimmed) {
    return postValidateRouterOutput(
      {
        intent: 'CLARIFICATION',
        confidence: 0.4,
        has_imperative: false,
        is_hypothetical: false,
        is_negation: false,
        reason: 'пустой запрос',
      },
      trimmed,
    );
  }

  if (isNegation) {
    return postValidateRouterOutput(
      {
        intent: 'CLARIFICATION',
        confidence: 0.95,
        has_imperative: false,
        is_hypothetical: isHypothetical,
        is_negation: true,
        reason: 'обнаружено отрицание или отмена',
      },
      trimmed,
    );
  }

  if (isHypothetical) {
    const isQuestion = QUESTION_WORD_RE.test(trimmed);
    return postValidateRouterOutput(
      {
        intent: isQuestion ? 'KNOWLEDGE_QUERY' : 'CLARIFICATION',
        confidence: 0.92,
        has_imperative: hasImperative,
        is_hypothetical: true,
        is_negation: false,
        reason: 'гипотетический сценарий',
      },
      trimmed,
    );
  }

  if (CHITCHAT_RE.test(trimmed)) {
    return postValidateRouterOutput(
      {
        intent: 'CHITCHAT',
        confidence: 0.96,
        has_imperative: false,
        is_hypothetical: false,
        is_negation: false,
        reason: 'светская беседа',
      },
      trimmed,
    );
  }

  if (hasImperative) {
    const hasAmount = AMOUNT_RE.test(trimmed);
    const hasRecipient = RECIPIENT_HINT_RE.test(trimmed);
    if (hasAmount && hasRecipient) {
      return postValidateRouterOutput(
        {
          intent: 'ACTION',
          confidence: 0.93,
          has_imperative: true,
          is_hypothetical: false,
          is_negation: false,
          reason: 'команда с суммой и получателем',
        },
        trimmed,
      );
    }
    return postValidateRouterOutput(
      {
        intent: 'CLARIFICATION',
        confidence: 0.88,
        has_imperative: true,
        is_hypothetical: false,
        is_negation: false,
        reason: 'команда без достаточных параметров',
      },
      trimmed,
    );
  }

  if (KNOWLEDGE_RE.test(trimmed)) {
    return postValidateRouterOutput(
      {
        intent: 'KNOWLEDGE_QUERY',
        confidence: 0.9,
        has_imperative: false,
        is_hypothetical: false,
        is_negation: false,
        reason: 'вопрос по банковским продуктам или правилам',
      },
      trimmed,
    );
  }

  return postValidateRouterOutput(
    {
      intent: 'CLARIFICATION',
      confidence: 0.5,
      has_imperative: false,
      is_hypothetical: false,
      is_negation: false,
      reason: 'недостаточно контекста для уверенной классификации',
    },
    trimmed,
  );
}

export type RouterLlmCaller = (req: {
  systemPrompt: string;
  userMessage: string;
  temperature: 0;
  strict: true;
  jsonSchema: typeof ROUTER_OUTPUT_JSON_SCHEMA;
}) => Promise<unknown>;

//основная точка входа роутера: поддерживает structured outputs LLM или детерминированный fallback
export async function routeIntent(
  userMessage: string,
  llmCall?: RouterLlmCaller,
): Promise<RouterOutput> {
  if (!llmCall) {
    return classifyIntentDeterministic(userMessage);
  }
  const raw = await llmCall({
    systemPrompt: INTENT_ROUTER_SYSTEM_PROMPT,
    userMessage,
    temperature: 0,
    strict: true,
    jsonSchema: ROUTER_OUTPUT_JSON_SCHEMA,
  });
  const parsed = RouterOutputSchema.parse(raw);
  return postValidateRouterOutput(parsed, userMessage);
}
