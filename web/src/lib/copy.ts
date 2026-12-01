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
import { toDisplayValues } from '../../../agent/src/answers/index.ts';
import ui from '../copy/ui.json';
import type { BankData } from '../state/bank.tsx';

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

//итог кнопки после нажатия: «Подписать» – «Подписано», «Перенести на 28.11» – «Перенесено на 28.11»
export function buttonDone(key: string, values: Values = {}): string | null {
  return uiText(`buttons.${key}.done`, values);
}

//план кладет в значения идентификаторы (counterparty: cp_51, invoice: inv_17), так их сверяет npm run eval.
//Перед показом переводим их в имена и номера из банка той же функцией, что и сервер Веры
export function displayValues(raw: Record<string, unknown>, data: BankData | null): Values {
  return toDisplayValues(raw, {
    counterparties: new Map((data?.counterparties ?? []).map((c) => [c.id, c])),
    invoices: new Map((data?.invoices ?? []).map((i) => [i.id, i])),
    taxes: new Map((data?.taxes ?? []).map((x) => [x.id, x])),
    documents: new Map((data?.documents ?? []).map((d) => [d.id, d])),
  });
}
