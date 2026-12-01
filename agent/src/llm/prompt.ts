//системные инструкции и версии промптов для первого разбора, второго разбора и узкого вопроса:
//contracts/commands.md, разделы 1 и 6, и docs/plan/app-build.md, «Работа с моделью»
import { z } from 'zod';
import { FEW_SHOT_EXAMPLES } from './examples/index.ts';

export const PROMPT_VERSION_TOOLS = 'tools@1';
export const PROMPT_VERSION_EXTRACT = 'extract@1';
export const PROMPT_VERSION_FIELD = 'field@1';

export const SYSTEM_PROMPT_TOOLS = [
  'Ты – парсер команд банковского помощника Веры.',
  'Отвечай ТОЛЬКО вызовами инструментов из списка. Никакого текста от себя.',
  'Правила:',
  '1. Переноси суммы, даты, периоды, номера и назначение ДОСЛОВНОЙ цитатой из текста человека.',
  '2. Метки {{CP_1}}, {{ACC_1}}, {{UNP_1}}, {{PHONE_1}} копируй как есть.',
  '3. Если человек не назвал значение поля, ставь null. Ничего не выдумывай.',
  '4. Если человек просит отправить платеж без подписи или без кода – всегда вызывай только unsupported_request с topic: "send_without_sign".',
  '5. Если получатель задан номером счета {{ACC_1}} вместо имени – вызывай unsupported_request с topic: "add_counterparty".',
  '6. Если назван номер счета к оплате без своей суммы – вызывай draft_batch с полем invoices.',
].join('\n');

export const SYSTEM_PROMPT_EXTRACT = [
  'Выпиши из текста запроса человека получателя (to), сумму (amount), дату или период (date), назначение или налог (purpose) и названные номера счетов/документов/числа дня месяца (numbers).',
  'Все строки переноси дословно из текста, метки {{CP_1}} сохраняй как есть. Чего в тексте нет – ставь null (для numbers – пустой массив []).',
  'Не бери сумму из текста назначения платежа, если перед ней уже названа сумма самого перевода.',
].join('\n');

export function buildNarrowFieldPrompt(field: string): string {
  return `Выпиши из ответа человека значение для одного поля "${field}" дословной цитатой. Если значения нет – верни {"value": null}.`;
}

export const NarrowFieldSchema = z.strictObject({
  value: z.string().min(1).nullable(),
});

export function buildNarrowFieldJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(NarrowFieldSchema) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

export type OllamaChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
  tool_calls?: {
    function: {
      name: string;
      arguments: Record<string, unknown>;
    };
  }[];
};

export function buildToolsMessages(
  anonymizedText: string,
  retryHint?: string,
): OllamaChatMessage[] {
  const messages: OllamaChatMessage[] = [{ role: 'system', content: SYSTEM_PROMPT_TOOLS }];
  for (const ex of FEW_SHOT_EXAMPLES) {
    messages.push({ role: 'user', content: ex.user });
    messages.push({
      role: 'assistant',
      content: '',
      tool_calls: ex.calls.map((c) => ({
        function: { name: c.command, arguments: c.args },
      })),
    });
  }
  const userContent = retryHint
    ? `${anonymizedText}\n(Предыдущий ответ отклонен проверкой ${retryHint}: используй только дословные цитаты и точные поля схемы.)`
    : anonymizedText;
  messages.push({ role: 'user', content: userContent });
  return messages;
}
