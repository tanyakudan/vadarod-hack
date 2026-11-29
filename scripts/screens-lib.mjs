//общее для макетов компьютера и телефона: CSS компонентов С3, значки, суммы, статусы, журнал главного сценария
//сборщики экранов берут все отсюда, поэтому деньги, статусы и хеши на двух устройствах не расходятся
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LIB = readFileSync(join(ROOT, 'docs/design/components.html'), 'utf8');

//CSS компонентов: весь блок стилей С3, кроме таблицы проверки доступности, она задает стиль всем table на странице
export function componentsCss() {
  const style = LIB.slice(LIB.indexOf('<style>') + 7, LIB.indexOf('</style>'));
  const start = style.indexOf('/* tokens:begin */');
  const a11y = style.indexOf('/* Проверка доступности */');
  const after = style.indexOf('/* Зазор кольца фокуса');
  const head =
    '/* Собрано из docs/design/components.html командой npm run design:screens. Здесь не править: меняем компоненты в С3 и собираем заново */\n';
  return head + style.slice(start, a11y) + style.slice(after);
}

//значки С3 плюс три, которых не хватало экранам банка: поиск, «еще» у строки, копирование
const EXTRA_ICONS = [
  '<symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></symbol>',
  '<symbol id="i-more" viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.25" style="fill:currentColor"/><circle cx="12" cy="12" r="1.25" style="fill:currentColor"/><circle cx="18" cy="12" r="1.25" style="fill:currentColor"/></symbol>',
  '<symbol id="i-copy" viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/></symbol>',
];
export function sprite(more = []) {
  const svg = LIB.match(/<svg width="0" height="0"[\s\S]*?<\/svg>/)[0];
  return svg.replace(
    '</svg>',
    [...EXTRA_ICONS, ...more].map((s) => '  ' + s).join('\n') + '\n</svg>',
  );
}

//деньги пишем строкой из сида, а пробелы делаем неразрывными, чтобы сумма не рвалась (AGENTS.md, раздел 11)
export const nb = (s) => s.replace(/ /g, '&nbsp;');
export const byn = (s) => nb(s) + '&nbsp;BYN';
export const ico = (id, small = false) =>
  `<svg class="ico${small ? ' s' : ''}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
export const mark = '<span class="mark" aria-hidden="true">В</span>';
export const amt = (s, id = '', open = false) =>
  `<button class="amt" type="button"${id ? ` id="${id}"` : ''} aria-expanded="${open}">${byn(s)}</button>`;

//статусы платежа: слова из ui.json, значки из С3
const STATUS = {
  draft: ['draft', 'draft', 'Черновик'],
  signed: ['', 'check', 'Подписан'],
  sent: ['', 'arrow', 'Отправлен в банк'],
  accepted: ['', 'check2', 'Принят банком'],
  executed: ['executed', 'check-circle', 'Исполнен'],
  rejected: ['rejected', 'alert', 'Отклонен'],
  revoked: ['', 'undo', 'Отозван'],
};
export const status = (key) => {
  const [cls, icon, label] = STATUS[key];
  return `<span class="status${cls ? ' ' + cls : ''}">${ico(icon, true)}${label}</span>`;
};

//счет ИП Котовой, контрольные цифры посчитаны по модулю 97 (desktop/README.md, «Данные»)
export const ACCOUNT = 'BY88 DEMO 3013 0000 0000 0000 0001';

//карточка счета на главной: класс и свет под стеклом. Свет только декор, поэтому скрыт от чтения с экрана
export const ACCOUNT_GLASS = 'card account account-glass t-dark';
export const accountGlow =
  '<span class="account-glow" aria-hidden="true"><i class="g1"></i><i class="g2"></i><i class="g3"></i><i class="g4"></i></span><span class="account-sheen" aria-hidden="true"></span>';

//журнал главного сценария (flows.md, операция 1). Время шагов показательное, хеши настоящие
export const LOG = JSON.parse(
  readFileSync(join(ROOT, 'agent/src/answers/templates.json'), 'utf8'),
).log;
export const JOURNAL = [
  ['1', '14:05:02.104', 'user', 'request_received', 'Запрос с главной, 54 знака'],
  ['2', '14:05:02.109', 'rules', 'anonymize', 'Меток нет: в запросе нет имен и реквизитов'],
  ['3', '14:05:02.731', 'llm', 'parse_plan', 'draft_batch, период «на этой неделе», 618 мс'],
  ['4', '14:05:02.735', 'rules', 'check_schema', 'в порядке'],
  ['5', '14:05:02.737', 'rules', 'check_numbers', 'в плане нет чисел, которых нет в запросе'],
  ['6', '14:05:03.302', 'llm', 'parse_plan_second', 'draft_batch, 562 мс'],
  ['7', '14:05:03.304', 'rules', 'compare_parses', 'совпали'],
  ['8', '14:05:03.341', 'bank', 'list_invoices', 'inv_17, inv_21, inv_23'],
  ['9', '14:05:03.366', 'bank', 'get_balance', '395000 коп.'],
  ['10', '14:05:03.390', 'bank', 'get_tax_calendar', 'tax_11, tax_12, 199000 коп., 23.11'],
  ['11', '14:05:03.396', 'rules', 'select_batch', 'сейчас inv_17, inv_21, перенос inv_23'],
  ['12', '14:05:03.428', 'bank', 'create_draft', 'd_17, d_21'],
  ['13', '14:05:03.431', 'rules', 'check_iban', 'в порядке'],
  ['14', '14:05:03.432', 'rules', 'check_purpose_length', 'в порядке'],
  ['15', '14:05:03.434', 'rules', 'check_duplicate', 'в порядке'],
  ['16', '14:05:03.437', 'rules', 'check_tax_reserve', 'все три: предупреждение, два: в порядке'],
  ['17', '14:05:03.441', 'rules', 'render_answer', 'draft_batch.proposePlan'],
  ['18', '14:05:03.443', 'rules', 'verify_answer', 'в порядке, чисел вне меток 0'],
  ['19', '14:05:03.460', 'ui', 'answer_shown', 'предупреждение, «Как я поняла»'],
  ['S1', '14:06:10.212', 'ui', 'sign_requested', 'd_17, d_21 и хеш каждого'],
  ['S2', '14:06:10.380', 'bank', 'code_sent', 'канал СМС, номера телефона в журнале нет'],
  ['S3', '14:06:24.905', 'user', 'code_entered', 'только факт ввода, самого кода в журнале нет'],
  ['S4', '14:06:25.034', 'bank', 'sign_verified', 'хеши совпали'],
  ['S5', '14:06:25.051', 'bank', 'status_changed', 'черновик, подписан, отправлен в банк'],
];

//цепочка хешей: каждая запись хранит хеш предыдущей, поэтому подмену одной строки видно по всем следующим
export function chainJournal() {
  let prev = '00000000';
  return JOURNAL.map(([step, time, actor, action, result]) => {
    const hash = createHash('sha256')
      .update(prev + step + time + action + result)
      .digest('hex')
      .slice(0, 8);
    const entry = { step, time, actor, action, result, prev, hash };
    prev = hash;
    return entry;
  });
}

//уведомление С3: значок в круге, заголовок и время, пояснение, одно действие и закрытие.
//href без action – баннер телефона: нажимается вся плашка, закрытия нет, как в iOS
const TOAST_ICON = {
  ok: `<span class="toast-icon ok" aria-hidden="true">${ico('check')}</span>`,
  fail: `<span class="toast-icon fail" aria-hidden="true">${ico('bang')}</span>`,
  vera: mark,
};
export function toast({ kind = 'ok', title, text, time = 'сейчас', action = '', href = '' }) {
  const body = `${TOAST_ICON[kind]}<span class="toast-text"><span class="toast-head"><strong>${title}</strong><span class="toast-time">${time}</span></span><small>${text}</small>${action ? `<button class="toast-action${kind === 'vera' ? ' vera' : ''}" type="button">${action}</button>` : ''}</span>`;
  if (href && !action) return `<a class="toast" href="${href}">${body}</a>`;
  return `<div class="toast">${body}<button class="toast-close" type="button" aria-label="Закрыть уведомление">${ico('close')}</button></div>`;
}

//демо-режим на защите: метка «Демо» у всего, чего нет в настоящем банке, чтобы жюри не путало показ и продукт
export const DEMO_TAG = '<span class="demo-tag">Демо</span>';
//код подписи в демо виден прямо в окне подписи: СМС на защите не отправляем, а спрашивать код у команды неудобно.
//Код настоящий, его выдал банк методом GET /demo/sign-code (contracts/bank-api.md, раздел 10), проверка подписи та же
export const demoCode = (code) =>
  `<div class="demo-code" role="note" aria-labelledby="demo-code-t">${DEMO_TAG}<span class="demo-code-text" id="demo-code-t">СМС на показе не отправляем. Код для этой подписи</span><span class="demo-code-value">${code}</span><button class="btn btn-secondary" type="button">Вставить код</button></div>`;
