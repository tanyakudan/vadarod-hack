//проверка шаблонов Веры и текстов интерфейса по docs/product/copy.md
//запуск: npm run check:copy, еще она идет внутри npm run check:text
//главное здесь – ни одной цифры вне меток: verify.ts на лету ловит то же самое,
//но дешевле поймать ошибку в шаблоне до запуска, чем на защите
import { readFileSync } from 'node:fs';

const TEMPLATES = 'agent/src/answers/templates.json';
const UI = 'web/src/copy/ui.json';

const templates = JSON.parse(readFileSync(TEMPLATES, 'utf8'));
const ui = JSON.parse(readFileSync(UI, 'utf8'));

const placeholders = { ...templates.placeholders, ...ui.placeholders };
const actionKeys = new Set([...Object.keys(ui.buttons), ...Object.keys(ui.suggestions)]);
//склонять можно только по числу, по сумме или имени форма слова не выбирается
const PLURAL_TYPES = new Set(['count', 'number']);

//слова, за которые Веру ругают в copy.md: канцелярит, извинения, паника
const STOP_WORDS = [
  'к сожалению',
  'пожалуйста',
  'уважаем',
  'в связи с',
  'осуществ',
  'данный',
  'данная',
  'данное',
  'произвести',
  'произведен',
  'является',
  'в целях',
  'просим',
  'успешно',
  'в настоящее время',
  'денежные средства',
  'недостаточно средств',
  'внимание',
];

const PLACEHOLDER = /\{([A-Za-z]+)(?::([^{}]*))?\}/g;
const problems = [];

function checkText(file, path, text) {
  const where = `${file} ${path.join('.')}`;
  for (const m of text.matchAll(PLACEHOLDER)) {
    const [, name, forms] = m;
    const def = placeholders[name];
    if (!def) {
      problems.push(`${where}: метка {${name}} не объявлена в placeholders`);
      continue;
    }
    if (forms === undefined) continue;
    if (forms.split('|').length !== 3) {
      problems.push(`${where}: у {${name}:…} должно быть три формы через |`);
    }
    if (!PLURAL_TYPES.has(def.type)) {
      problems.push(
        `${where}: форму слова можно выбирать только по числу, а {${name}} – ${def.type}`,
      );
    }
  }
  const bare = text.replace(PLACEHOLDER, '');
  if (/\d/.test(bare)) problems.push(`${where}: цифра вне метки`);
  if (bare.includes('!')) problems.push(`${where}: восклицательный знак`);
  if (/BYN/.test(bare)) problems.push(`${where}: валюту печатает метка суммы, не шаблон`);
  if (/ {2}|^ | $/.test(text)) problems.push(`${where}: лишний пробел`);
  const lower = bare.toLowerCase();
  for (const word of STOP_WORDS) {
    if (lower.includes(word)) problems.push(`${where}: «${word}» – см. стоп-слова в copy.md`);
  }
}

function checkActions(file, path, list) {
  for (const key of list) {
    if (!actionKeys.has(key))
      problems.push(`${file} ${path.join('.')}: нет кнопки «${key}» в ${UI}`);
  }
}

//обходим все строки, кроме служебных разделов: описания меток и пометки $ – это документация
function walk(file, node, path = []) {
  if (typeof node === 'string') return checkText(file, path, node);
  if (Array.isArray(node)) return node.forEach((v, i) => walk(file, v, [...path, i]));
  if (!node || typeof node !== 'object') return;
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('$') || key === 'placeholders') continue;
    //в журнале actions – это подписи шагов, а не кнопки, поэтому смотрим на форму значения
    const isButtonRef = typeof value === 'string' || Array.isArray(value);
    if (['actions', 'action', 'opens'].includes(key) && isButtonRef) {
      checkActions(file, [...path, key], [value].flat());
      continue;
    }
    walk(file, value, [...path, key]);
  }
}

walk(TEMPLATES, templates);
walk(UI, ui);

for (const [key, button] of Object.entries(ui.buttons)) {
  if (button.done && button.done === button.label) {
    problems.push(
      `${UI} buttons.${key}: результат совпадает с надписью, так не видно, что действие прошло`,
    );
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\nНарушений в шаблонах: ${problems.length}`);
  process.exit(1);
}
console.log(
  `Шаблоны в порядке: ${Object.keys(placeholders).length} меток, ${actionKeys.size} кнопок и подсказок`,
);
