//системные инструкции и версии промптов для первого разбора, второго разбора и узкого вопроса:
//contracts/commands.md, разделы 1 и 6, и docs/plan/app-build.md, «Работа с моделью»
import { z } from 'zod';
import { FEW_SHOT_EXAMPLES } from './examples/index.ts';

export const PROMPT_VERSION_TOOLS = 'tools@2';
export const PROMPT_VERSION_EXTRACT = 'extract@2';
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
  '6. Если назван номер счета к оплате без своей суммы или оплата счетов периода – вызывай draft_batch.',
  '7. Для налогов и сборов в бюджет вызывай draft_budget_payment.',
  '8. Если запрос не поддерживается банком (кредит, валюта, декларация, зарплата) – вызывай unsupported_request с соответствующим topic.',
].join('\n');

export const SYSTEM_PROMPT_EXTRACT = [
  'Ты извлекаешь данные денежного перевода или платежа из текста запроса.',
  'Заполни поля строго по схеме JSON:',
  '1. to: получатель платежа (метка {{CP_1}} или наименование) дословно из текста человека, иначе null.',
  '2. amount: сумма платежа (цифрами или словами, например 85,50, 300, полторы тысячи) дословно из текста человека без валюты, иначе null.',
  '3. date: дата или срок платежа (например завтра, 28.11, до пятницы), если названы, иначе null.',
  '4. purpose: назначение платежа или налог (например за канцтовары, аренда склада, НДС), если названы, иначе null.',
  '5. numbers: массив упомянутых номеров счетов/документов или чисел месяца, иначе [].',
  'Правила: цитаты переноси строго дословно из текста запроса, метки {{CP_1}}, {{ACC_1}} сохраняй как есть. Ничего от себя не придумывай.',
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
