//разговор с Верой: POST /api/vera/chat потоком SSE. Ответ сервера проходит схему: это внешние данные (AGENTS.md, раздел 12)
import { DraftResultSchema, MoneySchema } from '@vera/domain';
import { z } from 'zod';
import { ApiError, apiHeaders, request } from './api.ts';

//типы меток из agent/src/answers/render.ts: по типу интерфейс решает, как рисовать значение
const PLACEHOLDER_TYPES = [
  'money',
  'date',
  'shortDate',
  'dateTime',
  'count',
  'number',
  'invoiceRef',
  'invoiceList',
  'docRef',
  'name',
  'requisite',
  'text',
  'userText',
  'list',
] as const;

const SegmentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string() }),
  z.object({
    kind: z.literal('value'),
    name: z.string(),
    type: z.enum(PLACEHOLDER_TYPES),
    text: z.string(),
  }),
]);

const ValueSchema = z.union([
  z.string(),
  z.number(),
  MoneySchema,
  z.array(z.string()),
  z.array(z.object({ label: z.string(), amount: MoneySchema })),
]);

export const AnswerCardSchema = z.object({
  template: z.string(),
  kind: z.string(),
  values: z.record(z.string(), z.unknown()).optional(),
  displayValues: z.record(z.string(), z.unknown()).optional(),
  segments: z.array(SegmentSchema),
  text: z.string().optional(),
  actions: z.array(z.string()).optional(),
});

const CheckLineSchema = z.object({
  rule: z.string(),
  result: z.enum(['ok', 'warn', 'block']),
  ruleRef: z.string(),
  text: z.string(),
  sourceLine: z.string(),
  on: z.array(z.string()).optional(),
});

const ClarifySchema = z.object({
  template: z.string(),
  options: z.array(z.string()).optional(),
  values: z.record(z.string(), ValueSchema).optional(),
  //ответ человека на этот вопрос, если он уже был: открыт только вопрос без choose
  choose: z.string().optional(),
});

export const ChatResultSchema = z.object({
  requestId: z.string(),
  bank: z.string(),
  kind: z.string(),
  template: z.string().nullable().optional(),
  values: z.record(z.string(), z.unknown()).optional(),
  calls: z
    .array(z.object({ command: z.string(), values: z.record(z.string(), z.unknown()).optional() }))
    .optional(),
  clarify: z.array(ClarifySchema).nullable().optional(),
  log: z.array(z.object({ action: z.string(), result: z.string() })).default([]),
  answer: z.array(AnswerCardSchema).nullable().optional(),
  checkLines: z.array(CheckLineSchema).default([]),
  drafts: z.array(DraftResultSchema).default([]),
  reminders: z.array(z.object({ invoiceIds: z.array(z.string()), date: z.string() })).default([]),
  //расписания, которые Вера создала по draft_recurring: «Изменить» их останавливает
  schedules: z.array(z.object({ id: z.string() })).default([]),
  serviceJson: z.record(z.string(), z.unknown()).optional(),
  stopped: z.boolean().optional(),
});

export type AnswerCard = z.infer<typeof AnswerCardSchema>;
export type ChatResult = z.infer<typeof ChatResultSchema>;
export type CheckLine = z.infer<typeof CheckLineSchema>;
export type Clarify = z.infer<typeof ClarifySchema>;

export type ChatInput = {
  text: string;
  requestId?: string;
  choices?: string[];
  section?: string;
  replaceDraftIds?: string[];
};

export type StepEvent = { step: number; steps: number; action: string; status: string };

//номер запроса создаем до отправки: если туннель придержит поток SSE и событие started придет позже,
//кнопка «Остановить» все равно уже знает requestId и сразу остановит план на сервере
function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `r_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
  }
  const hex = Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, '0');
  return `r_${hex}`;
}

//поток событий сервера: started – номер запроса для «Остановить», step – шаг начался, result – ответ целиком.
//Если туннель или прокси оборвали SSE без итогового события, делаем запасной обычный JSON-запрос без потока
export async function chat(
  input: ChatInput,
  on: { started?: (requestId: string) => void; step?: (ev: StepEvent) => void },
  signal?: AbortSignal,
): Promise<ChatResult> {
  const requestId =
    input.requestId && /^r_[0-9a-f]{8}$/.test(input.requestId)
      ? input.requestId
      : createRequestId();
  const payload: ChatInput = { ...input, requestId };
  on.started?.(requestId);

  try {
    return await chatStream(payload, on, signal);
  } catch (err) {
    //человек нажал «Остановить» или сервер вернул осмысленную ошибку банка – запасной запрос не нужен
    if (signal?.aborted) throw err;
    if (err instanceof ApiError && err.status >= 400 && err.status < 500) throw err;
    return await chatPlain(payload, signal);
  }
}

async function chatStream(
  input: ChatInput,
  on: { started?: (requestId: string) => void; step?: (ev: StepEvent) => void },
  signal?: AbortSignal,
): Promise<ChatResult> {
  const res = await fetch('/api/vera/chat?stream=1', {
    method: 'POST',
    headers: apiHeaders({ 'content-type': 'application/json', accept: 'text/event-stream' }),
    body: JSON.stringify(input),
    signal,
  });
  if (!res.ok || !res.body) throw new ApiError('llm_unavailable', res.status);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let cut = buffer.indexOf('\n\n');
    while (cut >= 0) {
      const result = handleEvent(buffer.slice(0, cut), on);
      if (result) return result;
      buffer = buffer.slice(cut + 2);
      cut = buffer.indexOf('\n\n');
    }
  }
  throw new ApiError('llm_unavailable', 0);
}

//запасной путь без SSE: на случай, если временный туннель режет или обрывает event-stream
async function chatPlain(input: ChatInput, signal?: AbortSignal): Promise<ChatResult> {
  const res = await fetch('/api/vera/chat', {
    method: 'POST',
    headers: apiHeaders({ 'content-type': 'application/json', accept: 'application/json' }),
    body: JSON.stringify(input),
    signal,
  });
  if (!res.ok) throw new ApiError('llm_unavailable', res.status);
  const data: unknown = await res.json();
  return ChatResultSchema.parse(data);
}

function handleEvent(
  raw: string,
  on: { started?: (requestId: string) => void; step?: (ev: StepEvent) => void },
): ChatResult | null {
  const event = /^event: (.*)$/m.exec(raw)?.[1];
  const data = /^data: (.*)$/m.exec(raw)?.[1];
  if (!event || data === undefined) return null;
  const json: unknown = JSON.parse(data);
  if (event === 'started') {
    on.started?.(z.object({ requestId: z.string() }).parse(json).requestId);
  } else if (event === 'step') {
    on.step?.(
      z
        .object({ step: z.number(), steps: z.number(), action: z.string(), status: z.string() })
        .parse(json),
    );
  } else if (event === 'result') {
    return ChatResultSchema.parse(json);
  } else if (event === 'error') {
    const err = z
      .object({ code: z.string(), details: z.record(z.string(), z.unknown()).optional() })
      .parse(json);
    throw new ApiError(err.code, 500, err.details);
  }
  return null;
}

export const stopChat = (requestId: string) =>
  request(
    '/api/vera/stop',
    { parse: () => null },
    { method: 'POST', body: JSON.stringify({ requestId }) },
  );

const LogRecordSchema = z.object({
  step: z.number(),
  ts: z.string(),
  actor: z.string(),
  action: z.string(),
  result: z.string(),
  reason: z.string().nullable().optional(),
  ruleRef: z.string().nullable().optional(),
  bank: z.string().nullable().optional(),
  durationMs: z.number().optional(),
  offsetMs: z.number().optional(),
  actorLabel: z.string(),
  actionLabel: z.string(),
  resultLabel: z.string(),
  shortHash: z.string(),
  hash: z.string(),
  prevHash: z.string().nullable().optional(),
  citation: z
    .object({
      sourceRef: z.string(),
      docTitle: z.string(),
      section: z.string(),
      quote: z.string(),
    })
    .optional(),
});
export type LogRecord = z.infer<typeof LogRecordSchema>;

const LogSchema = z.object({
  requestId: z.string(),
  records: z.array(LogRecordSchema),
  chain: z.object({ ok: z.boolean() }).loose(),
});
export type RequestLog = z.infer<typeof LogSchema>;

export const readLog = (requestId: string): Promise<RequestLog> =>
  request(`/api/vera/log/${requestId}`, LogSchema);

export const VeraHealthSchema = z.object({
  llmAvailable: z.boolean(),
  llmMode: z.string(),
  bank: z.string(),
});

export const veraHealth = () => request('/api/vera/health', VeraHealthSchema);
