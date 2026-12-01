//тексты интерфейса живут в copy/ui.json, ответы Веры – в agent/src/answers/templates.json.
//Собираем их тем же кодом, что и сервер Веры (agent/src/answers/render.ts): формы слов, суммы и даты
//печатаются одинаково в облаке Веры и на экране банка, разойтись им негде
import {
  placeholders as answerPlaceholders,
  render,
  renderText,
  toPlainText,
  type PlaceholderDef,
  type Segment,
  type Values,
} from '../../../agent/src/answers/render.ts';
import ui from '../copy/ui.json';

export { ui };
export type { Segment, Values };

const defs: Record<string, PlaceholderDef> = {
  ...answerPlaceholders,
  ...(ui.placeholders as Record<string, PlaceholderDef>),
};

//строка ui.json по пути вида buttons.sign.label. Нет значения для метки – возвращаем null, а не «{count}» на экране
export function uiText(path: string, values: Values = {}): string | null {
  let node: unknown = ui;
  for (const key of path.split('.')) {
    if (!node || typeof node !== 'object') return null;
    node = (node as Record<string, unknown>)[key];
  }
  if (typeof node !== 'string') return null;
  const res = renderText(node, values, defs);
  return res.ok ? toPlainText(res.segments) : null;
}

//то же, но для мест, где текст обязан быть: пропавший ключ видно сразу, а не пустой кнопкой
export function t(path: string, values: Values = {}): string {
  return uiText(path, values) ?? path;
}

//шаблон Веры по пути. Куски со значениями из банка интерфейс рисует отдельно: сумма идет чернилами с росчерком
export function answer(path: string, values: Values): Segment[] | null {
  const res = render(path, values);
  return res.ok ? res.segments : null;
}

export function buttonLabel(key: string, values: Values = {}): string | null {
  return uiText(`buttons.${key}.label`, values);
}
