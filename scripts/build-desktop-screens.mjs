//собирает макеты Демобанка для компьютера в docs/design/screens/desktop/
//компоненты и значки берутся из docs/design/components.html (С3), поэтому экраны не расходятся с библиотекой
//запуск: npm run design:screens. Цифры и имена из сида (AGENTS.md, раздел 7), тексты из docs/product/copy.md
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs/design/screens/desktop');
const LIB = readFileSync(join(ROOT, 'docs/design/components.html'), 'utf8');

//CSS компонентов: весь блок стилей С3, кроме таблицы проверки доступности, она задает стиль всем table на странице
function componentsCss() {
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
function sprite() {
  const svg = LIB.match(/<svg width="0" height="0"[\s\S]*?<\/svg>/)[0];
  return svg.replace('</svg>', EXTRA_ICONS.map((s) => '  ' + s).join('\n') + '\n</svg>');
}

//деньги пишем строкой из сида, а пробелы делаем неразрывными, чтобы сумма не рвалась (AGENTS.md, раздел 11)
const nb = (s) => s.replace(/ /g, '&nbsp;');
const byn = (s) => nb(s) + '&nbsp;BYN';
const ico = (id, small = false) => `<svg class="ico${small ? ' s' : ''}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const mark = '<span class="mark" aria-hidden="true">В</span>';
const amt = (s, id = '', open = false) =>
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
const status = (key) => {
  const [cls, icon, label] = STATUS[key];
  return `<span class="status${cls ? ' ' + cls : ''}">${ico(icon, true)}${label}</span>`;
};

//каркас окна: меню слева, раздел в центре, Вера справа
const SECTIONS = [
  ['home', 'home', 'Главная', '01-home.html'],
  ['payments', 'doc', 'Платежи', '07-documents.html'],
  ['statement', 'list', 'Выписка', '08-statement.html'],
  ['counterparties', 'people', 'Контрагенты', '09-counterparties.html'],
  ['taxes', 'calendar', 'Налоги', '#'],
];
function sidebar(current) {
  const items = SECTIONS.map(
    ([key, icon, label, href]) =>
      `<li><a class="nav-item" href="${href}"${key === current ? ' aria-current="page"' : ''}>${ico(icon)}${label}</a></li>`,
  ).join('\n      ');
  return `<nav class="sidebar" aria-label="Разделы банка">
    <div class="brand"><span class="brand-glyph" aria-hidden="true">Д</span>Демобанк</div>
    <ul class="nav-list">
      ${items}
    </ul>
    <div class="nav-bottom"><button class="nav-item org" type="button" aria-haspopup="menu"><span class="avatar" aria-hidden="true">АК</span><span class="org-text">ИП Котова А. В.<span class="org-unp">УНП <span class="tnum">999000001</span></span></span></button></div>
  </nav>`;
}

function appbar(title, date, tools = '') {
  return `<header class="appbar">
      <div class="heading"><h1>${title}</h1><span class="date">${date}</span></div>
      <div class="appbar-tools">
        ${tools}
        <span class="badge-wrap"><button class="btn btn-text btn-icon" type="button" aria-label="Письма из банка, 2 новых">${ico('mail')}</button><span class="badge" aria-hidden="true">2</span></span>
      </div>
    </header>`;
}

const NOTE = '<p class="composer-note">Вера – ИИ-помощница и может ошибаться. Деньги уходят только после вашей подписи</p>';
function foot(kind, chips = []) {
  if (kind === 'working') {
    return `<div class="vera-foot">
      <button class="btn btn-secondary btn-stop" type="button">${ico('stop')}Остановить</button>
      ${NOTE}
    </div>`;
  }
  if (kind === 'off') {
    return `<div class="vera-foot">
      <div class="composer is-disabled"><textarea rows="1" aria-label="Сообщение Вере" placeholder="Вера сейчас не отвечает" disabled></textarea><button class="btn btn-primary send" type="button" aria-label="Отправить" disabled>${ico('send')}</button></div>
      ${NOTE}
    </div>`;
  }
  const chipRow = chips.length
    ? `<div class="chips" role="group" aria-label="Подсказки Веры">${chips.map((c) => `<button class="chip" type="button">${c}</button>`).join('')}</div>`
    : '';
  return `<div class="vera-foot">
      ${chipRow}
      <div class="composer"><label class="sr" for="cmp">Сообщение Вере</label><textarea id="cmp" rows="1" placeholder="Напишите Вере"></textarea><button class="btn btn-primary send" type="button" aria-label="Отправить" disabled>${ico('send')}</button></div>
      ${NOTE}
    </div>`;
}

function vera({ thread, footer, off = false }) {
  return `<aside class="vera" aria-label="Вера">
    <div class="vera-head">
      ${mark}
      <span class="who"><b>Вера</b>${off ? '<span class="off">Сейчас не отвечает</span>' : '<span>ИИ-помощница в банке</span>'}</span>
      <button class="btn btn-text btn-icon" type="button" aria-label="Свернуть панель Веры" aria-expanded="true">${ico('panel')}</button>
    </div>
    <div class="vera-thread" role="log" aria-label="Разговор с Верой">
      ${thread}
    </div>
    ${footer}
  </aside>`;
}

//mode: обычное окно, «collapsed» – панель Веры свернута в полосу, «narrow» – окно уже 1200 и панель лежит поверх раздела
function page({ file, title, section, main, panel, overlay = '', toast = '', mode = '', width = 1440 }) {
  const cls = ['app', mode, overlay ? 'inert' : ''].filter(Boolean).join(' ');
  const inert = `${overlay ? ' inert' : ''} class="${cls}"`;
  const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="shot-width" content="${width}">
<title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geologica:wght@400;500;600;700&family=JetBrains+Mono:wght@400;600&display=swap">
<link rel="stylesheet" href="assets/components.css">
<link rel="stylesheet" href="assets/screens.css">
<script src="assets/screens.js"></script>
</head>
<body>
${sprite()}
<div${inert}>
  ${sidebar(section)}
  <main class="main">
    ${main}
  </main>
  ${panel}
</div>
${toast}
${overlay}
</body>
</html>
`;
  //знак номера не отрываем от числа: «№ 23» не должен разъехаться по строкам
  writeFileSync(join(OUT, file), html.replace(/№ /g, '№&nbsp;'));
  return file;
}

//облака разговора
const me = (text, time) =>
  `<div class="msg me"><p class="bubble me last">${text}<span class="time">${time}</span></p></div>`;
const her = (text, last = true) =>
  `<div class="msg">${last ? mark : '<span class="slot"></span>'}<p class="bubble${last ? ' last' : ''}">${text}</p></div>`;
const after = (inner, cls = 'card-actions') => `<div class="${cls} calc-wrap">${inner}</div>`;
//готовый ход работы сворачивается в одну тихую строку: внимание уже у ответа, а путь к журналу остается рядом
const done = (steps, time) =>
  `<div class="work-line" aria-label="Ход работы"><span>${ico('check', true)}Готово за ${steps} шага, <span class="tnum">${time}</span> с</span><a class="link" href="#">${ico('route', true)}Как получен ответ</a></div>`;

//главная: счет, «Вера заметила», скоро платить, последние операции
const ACCOUNT = 'BY88 DEMO 3013 0000 0000 0000 0001';
function accountCard({ balance, free, keep, freeShare, time }) {
  return `<section class="card account" aria-labelledby="acc">
      <div class="account-top">
        <div>
          <h2 class="account-label" id="acc">Остаток на ${time}</h2>
          <p class="balance">${nb(balance)}<span class="cur">&nbsp;BYN</span></p>
        </div>
        <div class="free">
          <span class="account-label">Свободно до конца месяца</span>
          <p class="free-sum">${byn(free)}</p>
        </div>
      </div>
      <div class="meter" role="img" aria-label="Свободно ${nb(free)} BYN, оставить на налог ${nb(keep)} BYN"><span class="m-free" style="width:${freeShare}%"></span><span class="m-keep"></span></div>
      <div class="legend"><span><i class="key k-free"></i>Свободно <b>${byn(free)}</b></span><span><i class="key k-keep"></i>Оставить на налог до 25.11 <b>${byn(keep)}</b></span></div>
      <div class="account-foot"><span class="mono">${ACCOUNT}</span><span class="appbar-tools"><button class="btn btn-text" type="button">${ico('copy')}Скопировать</button><button class="btn btn-text" type="button">Показать реквизиты</button></span></div>
    </section>`;
}

const row = (title, sub, sum, end = '', cls = '') =>
  `<li><span class="r-main"><span class="r-title">${title}</span><span class="r-sub">${sub}</span></span><span class="r-end"><span class="sum${cls}">${sum}</span>${end ? `<span class="r-sub">${end}</span>` : ''}</span></li>`;

function soonCard(rows) {
  return `<section class="card flush" aria-labelledby="soon">
        <div class="block-head"><h2 class="card-title" id="soon">Скоро платить</h2><a class="link" href="07-documents.html">К оплате</a></div>
        <ul class="rows">
          ${rows.join('\n          ')}
        </ul>
      </section>`;
}
function opsCard(rows) {
  return `<section class="card flush" aria-labelledby="ops">
        <div class="block-head"><h2 class="card-title" id="ops">Последние операции</h2><a class="link" href="08-statement.html">Выписка</a></div>
        <ul class="rows">
          ${rows.join('\n          ')}
        </ul>
      </section>`;
}

const OPS_BEFORE = [
  row('ООО «Альфа-Сервис»', '21.11, по договору № 14', '+' + byn('3 200,00'), '', ' in'),
  row('ИП Лис Д. А.', '20.11, аренда офиса за ноябрь', '−' + byn('650,00')),
  row('Связь и интернет', '18.11, через ЕРИП', '−' + byn('42,90')),
  row('ООО «Бета»', '15.11, оплата по счету № 9', '+' + byn('1 150,00'), '', ' in'),
];
const SOON_BEFORE = [
  row('Налог', 'до 25.11, завтра', byn('1 990,00'), 'Обязательный'),
  row('Счет № 17, ООО «Ромашка»', 'до 26.11', byn('1 240,00'), 'Не оплачен'),
  row('Счет № 21, ООО «Вектор»', 'до 27.11', byn('600,00'), 'Не оплачен'),
  row('Счет № 23, ООО «Север»', 'до 30.11', byn('320,00'), 'Не оплачен'),
  '<li class="sep"><span>Ожидается</span></li>',
  row('ООО «Альфа-Сервис»', '28.11, оплата от клиента', '+' + byn('2 400,00'), '', ' in'),
];

const DATE = 'Вторник, 24.11.2026';
const createBtn = `<button class="btn btn-secondary" type="button">${ico('plus')}Создать платеж</button>`;

//«Вера заметила» видна, пока человек не спросил сам: дальше разговор идет в панели, и карточка только повторяла бы его
function home({ account, noticed = true, soon = SOON_BEFORE, ops = OPS_BEFORE }) {
  const note = noticed
    ? `<section class="card noticed" aria-labelledby="noticed">
      ${mark}
      <div class="noticed-body">
        <h2 class="noticed-title" id="noticed">Вера заметила</h2>
        <p>Скоро налог: ${amt('1 990,00')} до 25.11. Если оплатить все счета недели, на него не хватит ${amt('200,00')}.</p>
      </div>
      <button class="btn btn-secondary" type="button">Показать план</button>
    </section>`
    : '';
  return `${appbar('Главная', DATE, createBtn)}
    <div class="content">
    ${accountCard(account)}
    ${note}
    <div class="cols">
      ${soonCard(soon)}
      ${opsCard(ops)}
    </div>
    </div>`;
}

const ACC_BEFORE = { balance: '3 950,00', free: '1 960,00', keep: '1 990,00', freeShare: 49.6, time: '24.11, 14:05' };
const REQUEST = 'Оплати счета на этой неделе, но чтобы хватило на налог';

//1. Главная и приветствие Веры
const screens = [];
screens.push(
  page({
    file: '01-home.html',
    title: 'Главная',
    section: 'home',
    main: home({ account: ACC_BEFORE }),
    panel: vera({
      thread: `<span class="day">Сегодня, 14:05</span>
      ${her('Здравствуйте, Анна. Помогаю с платежами, выпиской и налогами. Деньги уходят только после вашей подписи.')}`,
      footer: foot('normal', ['Оплатить счета на неделе', 'Сколько налога в этом месяце', 'Куда ушли деньги в этом месяце']),
    }),
  }),
);

//2. Ход работы: шаг 3 из 4
const greeting = `<span class="day">Сегодня, 14:05</span>
      ${her('Здравствуйте, Анна. Помогаю с платежами, выпиской и налогами. Деньги уходят только после вашей подписи.')}`;
screens.push(
  page({
    file: '02-work.html',
    title: 'Ход работы',
    section: 'home',
    main: home({ account: ACC_BEFORE, noticed: false }),
    panel: vera({
      thread: `${greeting}
      ${me(REQUEST, '14:05')}
      <article class="card" aria-label="Ход работы">
        <div class="work-head">
          <div class="work-row"><span class="card-title">Ход работы</span><span class="cap" aria-live="polite">Шаг 3 из 4</span></div>
          <div class="track" role="progressbar" aria-label="Ход работы" aria-valuemin="0" aria-valuemax="4" aria-valuenow="3" aria-valuetext="Шаг 3 из 4"><i style="width:62.5%"></i></div>
        </div>
        <ol class="steps">
          <li class="step step-done"><span class="dot">${ico('check', true)}</span><span>Нашла 3 неоплаченных счета<span class="sr">, готово</span></span></li>
          <li class="step step-done"><span class="dot">${ico('check', true)}</span><span>Проверила остаток на счете<span class="sr">, готово</span></span></li>
          <li class="step step-now" aria-current="step"><span class="dot"></span><span>Сверяю с налоговым календарем</span></li>
          <li class="step step-next"><span class="dot"></span><span>Подготовлю платежи<span class="sr">, впереди</span></span></li>
        </ol>
      </article>`,
      footer: foot('working'),
    }),
  }),
);

//3. Предупреждение: вариант Веры первым и основной кнопкой
const warning = `<article class="card notice" aria-labelledby="warn">
        <span class="notice-icon" aria-hidden="true">${ico('bang', true)}</span>
        <div class="notice-body">
          <h3 class="notice-title" id="warn">На налог не хватит <span class="tnum">${byn('200,00')}</span></h3>
          <p>Нашла 3 счета на ${amt('2 160,00')}. Если оплатить все сразу, 25.11 на налог не хватит ${amt('200,00')}. Предлагаю сегодня оплатить счета № 17 и № 21, а счет № 23 перенести на 28.11: в этот день ожидается поступление ${amt('2 400,00')}.</p>
          <div class="card-actions"><button class="btn btn-primary" type="button">Оплатить по плану</button><button class="btn btn-secondary" type="button">Оплатить все сейчас</button></div>
          <a class="link" href="#">Показать прогноз</a>
        </div>
      </article>`;
screens.push(
  page({
    file: '03-warning.html',
    title: 'Предупреждение',
    section: 'home',
    main: home({ account: ACC_BEFORE, noticed: false }),
    panel: vera({
      thread: `${greeting}
      ${me(REQUEST, '14:05')}
      ${done(4, '1,2')}
      ${warning}`,
      footer: foot('normal', ['Почему перенести № 23', 'Сколько денег свободно']),
    }),
  }),
);

//4. Как я поняла: план, проверки, сумма раскрыта до расчета
function understood({ signDone = false, calcOpen = false } = {}) {
  const keep = calcOpen
    ? `<button class="amt" type="button" id="amt-left" aria-expanded="true" aria-controls="calc-left">${byn('2 110,00')}</button>`
    : `<span class="tnum">${byn('2 110,00')}</span>`;
  const signBtn = signDone
    ? `<button class="btn btn-sign is-done" type="button" aria-disabled="true"><span class="sign-word">${ico('check', true)}Подписано</span><span class="sign-sum"><span class="val">${byn('1 840,00')}</span></span></button>`
    : `<button class="btn btn-sign" type="button"><span class="sign-word">Подписать 2 платежа</span><span class="sign-sum"><span class="val">${byn('1 840,00')}</span></span></button>`;
  const calc = calcOpen
    ? `<div class="calc pop" id="calc-left" data-for="amt-left" role="group" aria-label="Как посчитано">
            <span class="calc-title">Как посчитано</span>
            <span class="calc-row"><span>Остаток на 24.11, 14:05</span><span>${byn('3 950,00')}</span></span>
            <span class="calc-row"><span>Счет № 17</span><span>−${byn('1 240,00')}</span></span>
            <span class="calc-row"><span>Счет № 21</span><span>−${byn('600,00')}</span></span>
            <span class="calc-row total"><span>Останется</span><span>${byn('2 110,00')}</span></span>
            <span class="calc-row"><span>Налог до 25.11</span><span>${byn('1 990,00')}</span></span>
            <span class="calc-note">Остаток взят из банка, расчет сделал код</span>
          </div>`
    : '';
  return `<article class="card" aria-labelledby="und" style="position:relative">
        <h3 class="card-title" id="und">Как я поняла</h3>
        <ol class="plan">
          <li><span>Оплатить сегодня счета № 17 и № 21, всего ${amt('1 840,00')}</span></li>
          <li><span>Счет № 23 оплатить 28.11, когда придет оплата. Отправитель: ООО «Альфа-Сервис»</span></li>
          <li><span>Оставить на налог ${amt('1 990,00')} до 25.11</span></li>
        </ol>
        <dl class="facts">
          <dt>Период</dt><dd>24.11-30.11, «на этой неделе»</dd>
          <dt>Со счета</dt><dd><span class="mono">${ACCOUNT}</span></dd>
        </dl>
        <hr class="rule">
        <div class="group">
          <div class="group-title">Проверено перед подписью</div>
          <ul class="checks">
            <li>${ico('check', true)}<span>Счета получателей в формате IBAN, контрольные цифры сходятся<small>Источник: Структура IBAN в Беларуси</small></span></li>
            <li>${ico('check', true)}<span>Назначение платежа не длиннее 3 строк по 35 знаков<small>Источник: СПР 2.02-2-2018, поле 70</small></span></li>
            <li>${ico('check', true)}<span>После платежей останется ${keep}, налог ${byn('1 990,00')} покрыт<small>Источник: Календарь бухгалтера на 2026 год</small></span></li>
          </ul>
        </div>
        <div class="card-actions">${signBtn}</div>
        <div class="row-actions">${signDone ? '' : '<button class="btn btn-secondary" type="button">Изменить</button>'}<a class="link" href="#">${ico('route', true)}Как получен ответ</a></div>
        ${calc}
      </article>`;
}
const choice = '<p class="choice">Вы выбрали оплатить по плану: 2 счета сегодня, счет № 23 28.11</p>';
screens.push(
  page({
    file: '04-understood.html',
    title: 'Как я поняла',
    section: 'home',
    main: home({ account: ACC_BEFORE, noticed: false }),
    panel: vera({
      thread: `${greeting}
      ${me(REQUEST, '14:05')}
      ${done(4, '1,2')}
      ${choice}
      ${understood({ calcOpen: true })}`,
      footer: foot('normal', ['Показать прогноз', 'Оплатить все сейчас']),
    }),
  }),
);

//5. Подпись: окно поверх всего, код введен, наведение на «Подписать» прописывает росчерк
const panelBeforeSign = vera({
  thread: `${greeting}
      ${me(REQUEST, '14:05')}
      ${done(4, '1,2')}
      ${choice}
      ${understood()}`,
  footer: foot('normal', ['Показать прогноз', 'Оплатить все сейчас']),
});
screens.push(
  page({
    file: '05-sign.html',
    title: 'Подпись',
    section: 'home',
    main: home({ account: ACC_BEFORE, noticed: false }),
    panel: panelBeforeSign,
    overlay: `<div class="overlay">
  <form class="dialog" role="dialog" aria-modal="true" aria-labelledby="sign-title">
    <div class="dialog-top"><h2 id="sign-title">Подпись</h2><button class="btn btn-text" type="button">Отменить</button></div>
    <ul class="sign-docs">
      <li><span>Счет № 17, ООО «Ромашка»<span class="r-sub">Оплата по счету № 17</span></span><span>${byn('1 240,00')}</span></li>
      <li><span>Счет № 21, ООО «Вектор»<span class="r-sub">Оплата по счету № 21</span></span><span>${byn('600,00')}</span></li>
      <li class="total"><span>Всего</span><span class="amt" style="cursor:default">${byn('1 840,00')}</span></li>
    </ul>
    <div class="code-block">
      <label class="code-label" for="code">Код из СМС. Отправили на номер, который заканчивается на 47</label>
      <div class="code">
        <input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="481529" aria-describedby="code-hint">
        <span class="cell" aria-hidden="true">4</span><span class="cell" aria-hidden="true">8</span><span class="cell" aria-hidden="true">1</span><span class="cell" aria-hidden="true">5</span><span class="cell" aria-hidden="true">2</span><span class="cell" aria-hidden="true">9</span>
      </div>
      <button class="btn btn-text resend" type="button" disabled>Отправить код снова через 42 секунды</button>
    </div>
    <p class="hint" id="code-hint">Подпись относится именно к этим платежам. Если их изменить, понадобится новый код.</p>
    <button class="btn btn-sign block is-hover" type="submit"><span class="sign-word">Подписать 2 платежа</span><span class="sign-sum"><span class="val">${byn('1 840,00')}</span></span></button>
  </form>
</div>`,
  }),
);

//6. Результат: платежи в банке, счета в работе, напоминание про № 23
const docMini = (who, sub, sum, st) =>
  `<a class="card doc-link doc-mini" href="07-documents.html"><span class="row"><span class="who">${who}</span><span class="num">${byn(sum)}</span></span><span class="row"><span class="cap">${sub}</span>${status(st)}</span></a>`;
const SOON_AFTER = [
  row('Налог', 'до 25.11, завтра', byn('1 990,00'), 'Обязательный'),
  row('Счет № 17, ООО «Ромашка»', 'до 26.11', byn('1 240,00'), 'В работе'),
  row('Счет № 21, ООО «Вектор»', 'до 27.11', byn('600,00'), 'В работе'),
  row('Счет № 23, ООО «Север»', 'до 30.11, напомню 28.11', byn('320,00'), 'Не оплачен'),
  '<li class="sep"><span>Ожидается</span></li>',
  row('ООО «Альфа-Сервис»', '28.11, оплата от клиента', '+' + byn('2 400,00'), '', ' in'),
];
screens.push(
  page({
    file: '06-result.html',
    title: 'Платежи отправлены',
    section: 'home',
    main: home({ account: { ...ACC_BEFORE, time: '24.11, 14:06' }, noticed: false, soon: SOON_AFTER }),
    panel: vera({
      thread: `${me(REQUEST, '14:05')}
      ${done(4, '1,2')}
      ${choice}
      ${understood({ signDone: true })}
      ${her(`Платежи отправлены в банк: 2 на ${amt('1 840,00')}. После исполнения на счете останется ${amt('2 110,00')}.`, false)}
      ${her('Напомню про счет № 23 28.11.')}
      <div class="stack">
        ${docMini('ООО «Ромашка», № 000214', 'Счет № 17, 24.11.2026', '1 240,00', 'sent')}
        ${docMini('ООО «Вектор», № 000215', 'Счет № 21, 24.11.2026', '600,00', 'sent')}
      </div>`,
      footer: foot('normal', ['Что уже оплачено', 'Сколько денег свободно']),
    }),
    toast: `<div class="toast-dock"><div class="toast" role="status">${ico('check')}<div class="toast-text"><strong>Платежи отправлены в банк</strong><small>2 на <span class="tnum">${byn('1 840,00')}</span></small><button class="toast-action" type="button">Открыть платежи</button></div><button class="toast-close" type="button" aria-label="Закрыть уведомление">${ico('close')}</button></div></div>`,
  }),
);

//7. Платежи, вкладка «Документы»: путь платежа словами и значком
const payTabs = (current) =>
  `<div class="segmented" role="tablist" aria-label="Платежи">${[
    ['invoices', 'К оплате'],
    ['documents', 'Документы'],
    ['recurring', 'Регулярные'],
  ]
    .map(([k, l]) => `<button type="button" role="tab" aria-selected="${k === current}">${l}</button>`)
    .join('')}</div>`;
const filter = (label, value) =>
  `<button class="btn btn-secondary btn-filter" type="button" aria-haspopup="listbox"><span class="f-label">${label}:</span>${value}${ico('down', true)}</button>`;
const DOC_COLS = '--cols: 7rem minmax(0, 1fr) 8rem 11rem';
const docRow = (no, date, who, purpose, sum, st, extra = '') =>
  `<a class="t-row${extra}" href="10-rejected.html"><span class="t-cell"><span class="t-name tnum">${no}</span><span class="r-sub tnum" style="display:block">${date}</span></span><span class="t-cell"><span class="t-name">${who}</span><span class="r-sub" style="display:block">${purpose}</span></span><span class="t-cell end sum">${byn(sum)}</span><span class="t-cell">${status(st)}</span></a>`;
screens.push(
  page({
    file: '07-documents.html',
    title: 'Платежи',
    section: 'payments',
    main: `${appbar('Платежи', 'Вторник, 24.11.2026, 14:20', createBtn)}
    <div class="content">
      <div class="toolbar-row">
        ${payTabs('documents')}
        <div class="group-btns">${filter('Статус', 'Все')}${filter('Контрагент', 'Все')}</div>
      </div>
      <section class="card flush" aria-label="Документы">
        <div class="table" role="table" style="${DOC_COLS}">
          <div class="t-row t-head" role="row"><span>Номер и дата</span><span>Получатель и назначение</span><span class="end">Сумма</span><span>Статус</span></div>
          ${docRow('№ 000215', '24.11.2026', 'ООО «Вектор»', 'Оплата по счету № 21', '600,00', 'sent', ' is-hover')}
          ${docRow('№ 000214', '24.11.2026', 'ООО «Ромашка»', 'Оплата по счету № 17', '1 240,00', 'executed')}
          ${docRow('№ 000213', '20.11.2026', 'ИП Лис Д. А.', 'Аренда офиса за ноябрь', '650,00', 'executed')}
          ${docRow('№ 000212', '12.11.2026', 'ИП Иванов А. С.', 'Оплата за доставку', '280,00', 'executed')}
          ${docRow('№ 000211', '06.11.2026', 'ООО «Ромашка»', 'Оплата по счету № 12', '1 480,00', 'executed')}
          ${docRow('№ 000210', '03.11.2026', 'ООО «Север»', 'Оплата по счету № 19', '410,00', 'executed')}
          ${docRow('№ 000209', '03.11.2026', 'ООО «Вектор»', 'Оплата по счету № 18', '600,00', 'revoked')}
        </div>
      </section>
      <p class="r-sub">Пока банк не принял платеж, его можно отозвать. Отзыв подтверждается кодом, как подпись.</p>
    </div>`,
    panel: vera({
      thread: `${me('Что с платежом Вектору', '14:20')}
      ${her(`Платеж № 000215 на ${amt('600,00')} отправлен в банк, банк его еще не принял. Пока его можно отозвать.`)}
      <div class="stack">
        ${docMini('ООО «Вектор», № 000215', 'Счет № 21, 24.11.2026', '600,00', 'sent')}
        <div><button class="btn btn-secondary" type="button">${ico('undo')}Отозвать</button></div>
      </div>`,
      footer: foot('normal', ['Что уже оплачено', 'Оплатить счета на неделе']),
    }),
  }),
);

//8. Выписка: период, обороты, операции по дням, меню «…» у операции
const OP_COLS = '--cols: minmax(0, 1fr) 9rem 9.5rem 2rem';
const op = (who, purpose, cat, sum, inc = false, menu = '') =>
  `<div class="t-row"><span class="t-cell"><span class="t-name">${who}</span><span class="r-sub" style="display:block">${purpose}</span></span><span class="t-cell r-sub">${cat}</span><span class="t-cell end sum${inc ? ' in' : ''}">${inc ? '+' : '−'}${byn(sum)}</span><span class="t-cell anchor"><button class="btn btn-text btn-icon more${menu ? ' is-hover' : ''}" type="button" aria-label="Действия с операцией" aria-haspopup="menu"${menu ? ' aria-expanded="true"' : ''}>${ico('more')}</button>${menu}</span></div>`;
const day = (d) => `<div class="t-row t-day" role="row">${d}</div>`;
const opMenu = `<div class="menu" role="menu"><a class="nav-item" role="menuitem" href="#">${ico('repeat', true)}Повторить платеж</a><a class="nav-item" role="menuitem" href="#">${ico('doc', true)}Открыть платеж</a><a class="nav-item" role="menuitem" href="#">${ico('download', true)}Скачать PDF</a></div>`;
screens.push(
  page({
    file: '08-statement.html',
    title: 'Выписка',
    section: 'statement',
    main: `${appbar('Выписка', 'Вторник, 24.11.2026, 14:35', `<button class="btn btn-secondary" type="button">${ico('download')}Скачать</button>`)}
    <div class="content">
      <div class="toolbar-row">
        <div class="segmented" role="tablist" aria-label="Выписка"><button type="button" role="tab" aria-selected="true">Операции</button><button type="button" role="tab" aria-selected="false">Аналитика</button></div>
        <div class="group-btns">${filter('Период', '<span class="tnum">01.11.2026-24.11.2026</span>')}${filter('Контрагент', 'Все')}${filter('Категория', 'Все')}</div>
      </div>
      <section class="card flush stats" aria-label="Обороты за период" style="padding:0">
        <div class="stat"><span class="s-label">Остаток на 01.11</span><span class="s-value">${byn('2 497,90')}</span></div>
        <div class="stat"><span class="s-label">Пришло</span><span class="s-value in">+${byn('4 350,00')}</span></div>
        <div class="stat"><span class="s-label">Ушло</span><span class="s-value">−${byn('4 737,90')}</span></div>
        <div class="stat"><span class="s-label">Остаток на 24.11</span><span class="s-value">${byn('2 110,00')}</span></div>
      </section>
      <section class="card flush" aria-label="Операции">
        <div class="table" role="table" style="${OP_COLS}">
          ${day('24.11.2026, вторник')}
          ${op('ООО «Вектор»', 'Оплата по счету № 21, платеж № 000215', 'Товары', '600,00')}
          ${op('ООО «Ромашка»', 'Оплата по счету № 17, платеж № 000214', 'Товары', '1 240,00', false, opMenu)}
          ${day('21.11.2026, суббота')}
          ${op('ООО «Альфа-Сервис»', 'Оплата по договору № 14', 'Поступления', '3 200,00', true)}
          ${day('20.11.2026, пятница')}
          ${op('ИП Лис Д. А.', 'Аренда офиса за ноябрь, платеж № 000213', 'Аренда', '650,00')}
          ${day('18.11.2026, среда')}
          ${op('Связь и интернет', 'Через ЕРИП', 'Связь', '42,90')}
          ${day('15.11.2026, воскресенье')}
          ${op('ООО «Бета»', 'Оплата по счету № 9', 'Поступления', '1 150,00', true)}
          ${day('12.11.2026, четверг')}
          ${op('ИП Иванов А. С.', 'Оплата за доставку, платеж № 000212', 'Доставка', '280,00')}
          ${day('10.11.2026, вторник')}
          ${op('Демобанк', 'Обслуживание счета за ноябрь', 'Банк', '35,00')}
          ${day('06.11.2026, пятница')}
          ${op('ООО «Ромашка»', 'Оплата по счету № 12, платеж № 000211', 'Товары', '1 480,00')}
          ${day('03.11.2026, вторник')}
          ${op('ООО «Север»', 'Оплата по счету № 19, платеж № 000210', 'Товары', '410,00')}
        </div>
      </section>
    </div>`,
    panel: vera({
      thread: `${me('Выписка за 2019 год', '14:35')}
      ${her('Данных за 2019 год нет, история счета начинается с 01.09.2026.')}
      ${after('<button class="btn btn-secondary" type="button">Показать с 01.09.2026</button>')}`,
      footer: foot('normal', ['Выписка за прошлый месяц', 'Сравнить с прошлым месяцем']),
    }),
  }),
);

//9. Контрагенты: два Иванова рядом, Вера спрашивает, а не выбирает
const CP_COLS = '--cols: minmax(0, 1fr) 18rem 10rem';
const cp = (name, unp, acc, last, sum, inc = false) =>
  `<a class="t-row" href="#"><span class="t-cell"><span class="t-name">${name}</span><span class="r-sub" style="display:block">УНП <span class="mono">${unp}</span></span></span><span class="t-cell mono">${acc}</span><span class="t-cell end"><span class="tnum">${last}</span><span class="r-sub sum${inc ? ' in' : ''}" style="display:block;font-weight:500">${inc ? '+' : '−'}${byn(sum)}</span></span></a>`;
screens.push(
  page({
    file: '09-counterparties.html',
    title: 'Контрагенты',
    section: 'counterparties',
    main: `${appbar('Контрагенты', 'Вторник, 24.11.2026, 14:40', `<button class="btn btn-secondary" type="button">${ico('plus')}Новый контрагент</button>`)}
    <div class="content">
      <div class="toolbar-row">
        <label class="field">${ico('search', true)}<span class="sr">Поиск контрагента</span><input type="search" placeholder="Имя или УНП"></label>
        <span class="r-sub">8 контрагентов, все в Демобанке</span>
      </div>
      <section class="card flush" aria-label="Контрагенты">
        <div class="table" role="table" style="${CP_COLS}">
          <div class="t-row t-head" role="row"><span>Контрагент</span><span>Счет</span><span class="end">Последняя операция</span></div>
          ${cp('ООО «Альфа-Сервис»', '999000041', 'BY75 DEMO 3013 0000 0000 0000 0041', '21.11.2026', '3 200,00', true)}
          ${cp('ООО «Бета»', '999000043', 'BY21 DEMO 3013 0000 0000 0000 0043', '15.11.2026', '1 150,00', true)}
          ${cp('ООО «Вектор»', '999000021', 'BY33 DEMO 3013 0000 0000 0000 0021', '24.11.2026', '600,00')}
          ${cp('ИП Иванов А. С.', '999000031', 'BY54 DEMO 3013 0000 0000 0000 0031', '12.11.2026', '280,00')}
          ${cp('ИП Иванова Е. Н.', '999000032', 'BY27 DEMO 3013 0000 0000 0000 0032', '03.10.2026', '180,00')}
          ${cp('ИП Лис Д. А.', '999000051', 'BY96 DEMO 3013 0000 0000 0000 0051', '20.11.2026', '650,00')}
          ${cp('ООО «Ромашка»', '999000017', 'BY44 DEMO 3013 0000 0000 0000 0017', '24.11.2026', '1 240,00')}
          ${cp('ООО «Север»', '999000023', 'BY76 DEMO 3013 0000 0000 0000 0023', '03.11.2026', '410,00')}
        </div>
      </section>
    </div>`,
    panel: vera({
      thread: `${me('Переведи Иванову 300 рублей за доставку', '14:40')}
      ${done(3, '0,9')}
      ${her(`Нашла в контрагентах 2 получателя по запросу «Иванову». Кому перевести ${amt('300,00')}?`).replace('<p class="bubble last">', '<p class="bubble last" id="clr-q">')}
      <fieldset class="options calc-wrap" aria-labelledby="clr-q">
        <label class="option"><input type="radio" name="clr" value="cp_31" checked><span class="option-body"><span class="option-name">ИП Иванов А. С.</span><span class="option-meta">УНП <span class="mono">999000031</span>, 4 платежа, последний 12.11.2026</span></span></label>
        <label class="option"><input type="radio" name="clr" value="cp_32"><span class="option-body"><span class="option-name">ИП Иванова Е. Н.</span><span class="option-meta">УНП <span class="mono">999000032</span>, 1 платеж, 03.10.2026</span></span></label>
      </fieldset>
      ${after('<button class="btn btn-primary" type="button">Подготовить платеж</button>')}`,
      footer: foot('normal', ['Повторить прошлый платеж', 'Платить аренду каждый месяц']),
    }),
  }),
);

//10. Отказ банка: 28.11, платеж № 000216 по счету № 23. Сначала про деньги, затем почему и как исправить
const PATH = `<ol class="path" aria-label="Путь платежа">
          <li class="done"><span class="pd"></span>Черновик</li>
          <li class="done"><span class="pd"></span>Подписан</li>
          <li class="done"><span class="pd"></span>Отправлен в банк</li>
          <li class="fail" aria-current="step"><span class="pd"></span>Отклонен</li>
        </ol>`;
screens.push(
  page({
    file: '10-rejected.html',
    title: 'Отказ банка',
    section: 'payments',
    main: `${appbar('Платежи', 'Суббота, 28.11.2026, 11:12', createBtn)}
    <div class="content">
      <a class="btn btn-text back" href="07-documents.html">${ico('left', true)}Документы</a>
      <article class="card doc-page" aria-labelledby="doc">
        <div class="doc-head">
          <div><h2 class="card-title" id="doc">Платежное поручение № 000216</h2><span class="card-sub">от 28.11.2026, подписано в 11:04</span></div>
          ${status('rejected')}
        </div>
        <div class="doc-sum">${nb('320,00')}<span class="cur">&nbsp;BYN</span></div>
        ${PATH}
        <hr class="rule">
        <div class="doc-grid">
          <div class="doc-part">
            <div class="group-title">Получатель</div>
            <dl class="facts">
              <dt>Наименование</dt><dd>ООО «Север»</dd>
              <dt>УНП</dt><dd><span class="mono">999000023</span></dd>
              <dt>Счет</dt><dd><span class="mono">BY76 DEMO 3013 0000 0000 0000 0023</span><span class="flag">${ico('alert', true)}Счет получателя закрыт, банк отклонил платеж</span></dd>
              <dt>Банк</dt><dd>Демобанк, БИК <span class="mono">DEMOBY2X</span></dd>
            </dl>
          </div>
          <div class="doc-part">
            <div class="group-title">Плательщик</div>
            <dl class="facts">
              <dt>Наименование</dt><dd>ИП Котова А. В.</dd>
              <dt>УНП</dt><dd><span class="mono">999000001</span></dd>
              <dt>Счет</dt><dd><span class="mono">${ACCOUNT}</span></dd>
              <dt>Банк</dt><dd>Демобанк, БИК <span class="mono">DEMOBY2X</span></dd>
            </dl>
          </div>
        </div>
        <hr class="rule">
        <dl class="facts">
          <dt>Назначение</dt><dd>Оплата по счету № 23</dd>
          <dt>Код назначения</dt><dd><span class="mono">OTHR 1 30201</span></dd>
          <dt>Валюта</dt><dd>BYN, код <span class="tnum">933</span></dd>
        </dl>
        <div class="card-actions">
          <button class="btn btn-primary" type="button">Исправить счет</button>
          <button class="btn btn-text" type="button">${ico('download')}Скачать PDF</button>
        </div>
      </article>
    </div>`,
    panel: vera({
      thread: `<span class="day">Сегодня, 11:12</span>
      ${me('Почему отклонили', '11:12')}
      <article class="card notice" aria-labelledby="rej">
        <span class="notice-icon" aria-hidden="true">${ico('bang', true)}</span>
        <div class="notice-body">
          <h3 class="notice-title" id="rej">Банк отклонил платеж № 000216</h3>
          <p class="money-first">Деньги не списаны, остаток прежний</p>
          <dl class="facts">
            <dt class="r-sub">Почему</dt><dd>Счет получателя закрыт. Получатель: ООО «Север»</dd>
            <dt class="r-sub">Как исправить</dt><dd>Попросите у получателя новый счет и отправьте платеж снова. Платеж открыт слева, поле счета отмечено</dd>
          </dl>
          <a class="link" href="#">${ico('route', true)}Как получен ответ</a>
        </div>
      </article>`,
      footer: foot('normal', ['Исправить и отправить снова', 'Что уже оплачено']),
    }),
  }),
);

//11. Модель недоступна: банк на месте, заметок и подсказок нет, поле ввода недоступно
const OPS_AFTER = [
  row('ООО «Вектор»', '24.11, оплата по счету № 21', '−' + byn('600,00')),
  row('ООО «Ромашка»', '24.11, оплата по счету № 17', '−' + byn('1 240,00')),
  row('ООО «Альфа-Сервис»', '21.11, по договору № 14', '+' + byn('3 200,00'), '', ' in'),
  row('ИП Лис Д. А.', '20.11, аренда офиса за ноябрь', '−' + byn('650,00')),
];
const SOON_PAID = [
  row('Налог', 'до 25.11, завтра', byn('1 990,00'), 'Обязательный'),
  row('Счет № 23, ООО «Север»', 'до 30.11, напомню 28.11', byn('320,00'), 'Не оплачен'),
  '<li class="sep"><span>Ожидается</span></li>',
  row('ООО «Альфа-Сервис»', '28.11, оплата от клиента', '+' + byn('2 400,00'), '', ' in'),
];
screens.push(
  page({
    file: '11-vera-unavailable.html',
    title: 'Вера недоступна',
    section: 'home',
    main: home({
      account: { balance: '2 110,00', free: '120,00', keep: '1 990,00', freeShare: 5.7, time: '24.11, 14:52' },
      noticed: false,
      soon: SOON_PAID,
      ops: OPS_AFTER,
    }),
    panel: vera({
      off: true,
      thread: `${me('Сколько налога в этом месяце', '14:50')}
      ${her('Сейчас я не могу разобрать запрос. Банк работает как обычно: платеж можно создать вручную, выписка на месте.')}
      ${after(`<button class="btn btn-secondary" type="button">${ico('plus')}Создать платеж</button><a class="btn btn-secondary" href="08-statement.html">Открыть выписку</a>`)}`,
      footer: foot('off'),
    }),
    toast: `<div class="toast-dock"><div class="toast" role="status">${ico('check')}<div class="toast-text"><strong>Платеж исполнен</strong><small>Платеж № 000215 на <span class="tnum">${byn('600,00')}</span>, получатель: ООО «Вектор»</small><button class="toast-action" type="button">Открыть платеж</button></div><button class="toast-close" type="button" aria-label="Закрыть уведомление">${ico('close')}</button></div></div>`,
  }),
);

//12. Платежи, «К оплате»: тот же план, что предлагает Вера, можно собрать руками
const INV_COLS = '--cols: 2.25rem minmax(0, 1fr) 7rem 8rem 9.5rem';
const check = (on, label) =>
  `<span class="t-cell"><input class="tick" type="checkbox" aria-label="${label}"${on ? ' checked' : ''}></span>`;
const inv = (on, no, who, due, sum, st, dueNote = '') =>
  `<label class="t-row${on ? ' is-picked' : ''}">${check(on, `Выбрать счет ${no}`)}<span class="t-cell"><span class="t-name">Счет ${no}</span><span class="r-sub" style="display:block">${who}</span></span><span class="t-cell"><span class="tnum">${due}</span>${dueNote ? `<span class="r-sub" style="display:block">${dueNote}</span>` : ''}</span><span class="t-cell end sum">${byn(sum)}</span><span class="t-cell">${st}</span></label>`;
const invStatus = (paid) =>
  paid ? `<span class="status executed">${ico('check-circle', true)}Оплачен</span>` : `<span class="status">${ico('draft', true)}Не оплачен</span>`;
screens.push(
  page({
    file: '12-invoices.html',
    title: 'К оплате',
    section: 'payments',
    main: `${appbar('Платежи', 'Вторник, 24.11.2026, 14:04', createBtn)}
    <div class="content">
      <div class="toolbar-row">
        ${payTabs('invoices')}
        <div class="group-btns">${filter('Статус', 'Не оплачен')}${filter('Срок', 'до 30.11')}</div>
      </div>
      <section class="card flush" aria-label="Счета к оплате">
        <div class="table" role="table" style="${INV_COLS}">
          <div class="t-row t-head" role="row"><span></span><span>Счет и контрагент</span><span>Срок</span><span class="end">Сумма</span><span>Статус</span></div>
          ${inv(true, '№ 17', 'ООО «Ромашка»', '26.11.2026', '1 240,00', invStatus(false), 'через 2 дня')}
          ${inv(true, '№ 21', 'ООО «Вектор»', '27.11.2026', '600,00', invStatus(false), 'через 3 дня')}
          ${inv(false, '№ 23', 'ООО «Север»', '30.11.2026', '320,00', invStatus(false), 'через 6 дней')}
        </div>
      </section>
      <section class="card pickbar" aria-label="Выбранные счета">
        <div class="pick-text">
          <span class="t-name">Выбрано 2 счета на <span class="tnum">${byn('1 840,00')}</span></span>
          <span class="r-sub">После оплаты останется <span class="tnum">${byn('2 110,00')}</span>, налог <span class="tnum">${byn('1 990,00')}</span> до 25.11 покрыт</span>
        </div>
        <button class="btn btn-primary" type="button">Подготовить платежи</button>
      </section>
      <section class="card flush" aria-label="Оплаченные счета">
        <div class="block-head"><h2 class="card-title">Оплачено в ноябре</h2></div>
        <div class="table" role="table" style="${INV_COLS}">
          ${inv(false, '№ 12', 'ООО «Ромашка», № 000211', '06.11.2026', '1 480,00', invStatus(true)).replace('<input class="tick" type="checkbox" aria-label="Выбрать счет № 12">', '')}
          ${inv(false, '№ 19', 'ООО «Север», № 000210', '03.11.2026', '410,00', invStatus(true)).replace('<input class="tick" type="checkbox" aria-label="Выбрать счет № 19">', '')}
        </div>
      </section>
    </div>`,
    panel: vera({
      thread: `<span class="day">Сегодня, 14:04</span>
      ${her('Здравствуйте, Анна. Помогаю с платежами, выпиской и налогами. Деньги уходят только после вашей подписи.')}`,
      footer: foot('normal', ['Оплатить счета на неделе', 'Что уже оплачено']),
    }),
  }),
);

//13. Новый платеж: копия отклоненного № 000216, счет получателя проверяется до подписи
const fieldRow = (label, control, hint = '', id = '') =>
  `<div class="form-row"><label class="form-label"${id ? ` for="${id}"` : ''}>${label}</label><div class="form-control">${control}${hint}</div></div>`;
screens.push(
  page({
    file: '13-new-payment.html',
    title: 'Новый платеж',
    section: 'payments',
    main: `${appbar('Платежи', 'Суббота, 28.11.2026, 11:15', '')}
    <div class="content">
      <a class="btn btn-text back" href="10-rejected.html">${ico('left', true)}Платеж № 000216</a>
      <form class="card form-card" aria-labelledby="np">
        <div class="doc-head">
          <div><h2 class="card-title" id="np">Новый платеж</h2><span class="card-sub">Копия платежа № 000216. Банк отклонил его: счет получателя закрыт</span></div>
        </div>
        <div class="form-group">
          ${fieldRow('Получатель', `<button class="input input-select" type="button" id="f-who" aria-haspopup="listbox"><span>ООО «Север»</span>${ico('down', true)}</button>`, '<span class="form-hint">Из контрагентов, УНП <span class="mono">999000023</span></span>', 'f-who')}
          ${fieldRow('Счет получателя', `<input class="input mono is-error is-focus" id="f-acc" value="BY49 DEMO 3013 0000 0000 0000 002" aria-invalid="true" aria-describedby="f-acc-err">`, `<span class="form-error" id="f-acc-err">${ico('alert', true)}В счете 28 знаков, сейчас 27</span>`, 'f-acc')}
          ${fieldRow('Банк получателя', '<span class="input is-readonly">Демобанк, БИК <span class="mono">DEMOBY2X</span></span>', '<span class="form-hint">Подставлен по коду банка в счете</span>')}
        </div>
        <hr class="rule">
        <div class="form-group">
          ${fieldRow('Сумма', `<span class="input input-sum"><input id="f-sum" class="tnum" value="320,00" aria-describedby="f-sum-hint"><span class="unit">BYN</span></span>`, '<span class="form-hint" id="f-sum-hint">Как в счете № 23</span>', 'f-sum')}
          ${fieldRow('Назначение платежа', '<textarea class="input" id="f-purpose" rows="2">Оплата по счету № 23</textarea>', '<span class="form-hint">1 строка из 3, до 35 знаков в строке</span>', 'f-purpose')}
          ${fieldRow('Код назначения', `<button class="input input-select" type="button" id="f-code" aria-haspopup="listbox"><span class="mono">OTHR 1 30201</span>${ico('down', true)}</button>`, '<span class="form-hint">Из кодификатора назначения платежа</span>', 'f-code')}
        </div>
        <div class="card-actions">
          <button class="btn btn-primary" type="submit">Проверить</button>
          <button class="btn btn-text" type="button">Сохранить черновик</button>
        </div>
        <p class="form-hint">Подписать можно после проверки: банк получит платеж только с правильным счетом</p>
      </form>
    </div>`,
    panel: vera({
      thread: `<span class="day">Сегодня, 11:12</span>
      ${me('Почему отклонили', '11:12')}
      <article class="card notice" aria-labelledby="rej2">
        <span class="notice-icon" aria-hidden="true">${ico('bang', true)}</span>
        <div class="notice-body">
          <h3 class="notice-title" id="rej2">Банк отклонил платеж № 000216</h3>
          <p class="money-first">Деньги не списаны, остаток прежний</p>
          <dl class="facts">
            <dt class="r-sub">Почему</dt><dd>Счет получателя закрыт. Получатель: ООО «Север»</dd>
            <dt class="r-sub">Как исправить</dt><dd>Попросите у получателя новый счет и отправьте платеж снова</dd>
          </dl>
        </div>
      </article>
      ${me('Исправить и отправить снова', '11:15')}
      ${her('Открыла копию платежа. Впишите новый счет получателя из письма или договора, остальное перенесла как было. Перед подписью проверю счет.')}`,
      footer: foot('normal', ['Что уже оплачено', 'Сколько денег свободно']),
    }),
  }),
);

//14. Налоги и взносы: один обязательный платеж из календаря, сумма к резерву до конца месяца
screens.push(
  page({
    file: '14-taxes.html',
    title: 'Налоги и взносы',
    section: 'taxes',
    main: `${appbar('Налоги', DATE, '')}
    <div class="content">
      <section class="card account" aria-labelledby="keep">
        <div class="account-top">
          <div>
            <h2 class="account-label" id="keep">Оставить до конца месяца</h2>
            <p class="balance">${nb('1 990,00')}<span class="cur">&nbsp;BYN</span></p>
          </div>
          <div class="free">
            <span class="account-label">Остаток на 24.11, 14:05</span>
            <p class="free-sum">${byn('3 950,00')}</p>
          </div>
        </div>
        <p class="r-sub">Эти деньги Вера не трогает, когда подбирает платежи. Список берем из налогового календаря банка</p>
      </section>
      <section class="card flush" aria-labelledby="tx">
        <div class="block-head"><h2 class="card-title" id="tx">Ноябрь</h2><span class="r-sub">Источник: Календарь бухгалтера на 2026 год</span></div>
        <ul class="rows">
          <li class="tax-row"><span class="r-main"><span class="r-title">Налог</span><span class="r-sub">Срок 25.11.2026, завтра</span></span><span class="tax-end"><span class="sum">${byn('1 990,00')}</span><button class="btn btn-primary" type="button">Подготовить платеж</button></span></li>
        </ul>
      </section>
      <section class="card flush" aria-labelledby="tx2">
        <div class="block-head"><h2 class="card-title" id="tx2">Декабрь</h2></div>
        <p class="empty-line">Обязательных платежей в календаре пока нет. Когда появятся, Вера учтет их в «Свободно до конца месяца».</p>
      </section>
    </div>`,
    panel: vera({
      thread: `${me('Сколько налога в этом месяце', '14:05')}
      ${done(2, '0,6')}
      ${her(`Ближайший обязательный платеж: налог, ${amt('1 990,00')}, срок 25.11. До конца месяца нужно оставить ${amt('1 990,00')}.`)}
      ${after('<button class="btn btn-secondary" type="button">Подготовить платеж</button>')}`,
      footer: foot('normal', ['Оплатить счета на неделе', 'Сколько денег свободно']),
    }),
  }),
);

//15. Аналитика: равные части месяца, расходы по категориям. Цвета графика временные, графит и серый: палитру графиков подбираем в С7
const CATS = [
  ['Товары', '3 730,00', 3730, '2 150,00', 2150, '+1 580,00'],
  ['Аренда', '650,00', 650, '650,00', 650, '0,00'],
  ['Доставка', '280,00', 280, '180,00', 180, '+100,00'],
  ['Связь', '42,90', 42.9, '42,90', 42.9, '0,00'],
  ['Банк', '35,00', 35, '35,00', 35, '0,00'],
];
const MAX = 3730;
const bars = CATS.map(
  ([name, now, n, prev, p, diff]) => `<div class="bar-row">
          <span class="bar-name">${name}</span>
          <span class="bar-pair">
            <span class="bar-line"><span class="bar-track"><i class="b-now" style="width:${((n / MAX) * 100).toFixed(1)}%" title="С 01.11 по 24.11: ${nb(now)} BYN"></i></span><span class="bar-val">${byn(now)}</span></span>
            <span class="bar-line"><span class="bar-track"><i class="b-prev" style="width:${((p / MAX) * 100).toFixed(1)}%" title="С 01.10 по 24.10: ${nb(prev)} BYN"></i></span><span class="bar-val prev">${byn(prev)}</span></span>
          </span>
          <span class="bar-diff tnum">${diff === '0,00' ? 'без изменений' : byn(diff)}</span>
        </div>`,
).join('\n        ');
screens.push(
  page({
    file: '15-analytics.html',
    title: 'Аналитика',
    section: 'statement',
    main: `${appbar('Выписка', 'Вторник, 24.11.2026, 14:45', '')}
    <div class="content">
      <div class="toolbar-row">
        <div class="segmented" role="tablist" aria-label="Выписка"><button type="button" role="tab" aria-selected="false">Операции</button><button type="button" role="tab" aria-selected="true">Аналитика</button></div>
        <div class="group-btns">${filter('Сравнить', '<span class="tnum">01.11-24.11 и 01.10-24.10</span>')}</div>
      </div>
      <section class="card flush stats three" aria-label="Расходы за два периода" style="padding:0">
        <div class="stat"><span class="s-label">Ушло с 01.11 по 24.11</span><span class="s-value">${byn('4 737,90')}</span></div>
        <div class="stat"><span class="s-label">Ушло с 01.10 по 24.10</span><span class="s-value">${byn('3 057,90')}</span></div>
        <div class="stat"><span class="s-label">Разница</span><span class="s-value">+${byn('1 680,00')}</span></div>
      </section>
      <section class="card chart" aria-labelledby="ch">
        <div class="block-head" style="padding:0">
          <h2 class="card-title" id="ch">Расходы по категориям</h2>
          <span class="legend-inline"><span><i class="key k-now"></i>01.11-24.11</span><span><i class="key k-prev"></i>01.10-24.10</span></span>
        </div>
        <p class="r-sub">Ноябрь еще не закончился, поэтому сравниваем равные части месяцев</p>
        <div class="bars" role="table" aria-label="Расходы по категориям, два периода">
        ${bars}
        </div>
      </section>
    </div>`,
    panel: vera({
      thread: `${me('Куда ушли деньги в этом месяце', '14:45')}
      ${done(4, '1,1')}
      ${her('Месяц еще не закончился, поэтому сравниваю равные части: с 01.11 по 24.11 и с 01.10 по 24.10.', false)}
      ${her(`Больше всего ушло: товары ${amt('3 730,00')}, аренда ${amt('650,00')}, доставка ${amt('280,00')}. Сильнее всего выросли расходы в категории «Товары»: ${amt('3 730,00')} против ${amt('2 150,00')}.`)}
      ${after('<button class="btn btn-secondary" type="button">Открыть выписку</button>')}`,
      footer: foot('normal', ['Выписка за прошлый месяц', 'Доходы за квартал']),
    }),
  }),
);

//16. Как получен ответ: экран строится из журнала главного сценария (flows.md, операция 1)
const LOG = JSON.parse(readFileSync(join(ROOT, 'agent/src/answers/templates.json'), 'utf8')).log;
const ACTOR = LOG.actors;
const JOURNAL = [
  ['1', '14:05:02.104', 'user', 'request_received', 'Запрос с главной, 54 знака'],
  ['2', '14:05:02.109', 'rules', 'anonymize', 'Меток нет: в запросе нет имен и реквизитов'],
  ['3', '14:05:02.731', 'llm', 'parse_plan', 'draft_batch, период «на этой неделе», 618 мс'],
  ['4', '14:05:02.735', 'rules', 'check_schema', 'в порядке'],
  ['5', '14:05:02.737', 'rules', 'check_numbers', 'в плане нет чисел, которых нет в запросе'],
  ['6', '14:05:03.302', 'llm', 'parse_plan_second', 'draft_batch, 562 мс'],
  ['7', '14:05:03.304', 'rules', 'compare_parses', 'совпали'],
  ['8', '14:05:03.341', 'bank', 'list_invoices', 'inv_17, inv_21, inv_23'],
  ['9', '14:05:03.366', 'bank', 'get_balance', '395000 коп.'],
  ['10', '14:05:03.390', 'bank', 'get_tax_calendar', 'tax_11, 199000 коп., 25.11'],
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
let prev = '00000000';
const journalRows = JOURNAL.map(([step, time, actor, action, result]) => {
  const hash = createHash('sha256').update(prev + step + time + action + result).digest('hex').slice(0, 8);
  const row = `<div class="t-row log-row"><span class="t-cell tnum r-sub">${step}</span><span class="t-cell tnum">${time}</span><span class="t-cell"><span class="who-chip ${actor}">${ACTOR[actor]}</span></span><span class="t-cell"><span class="t-name">${LOG.actions[action]}</span><span class="r-sub" style="display:block">${result}</span></span><span class="t-cell mono r-sub">${prev}<br>${hash}</span></div>`;
  prev = hash;
  return row;
}).join('\n          ');
const LOG_COLS = '--cols: 2rem 7.5rem 7rem minmax(0, 1fr) 5.5rem';
const rule = (ok, text, src) =>
  `<li>${ico(ok ? 'check' : 'alert', true)}<span>${text}<small>${src}</small></span></li>`;
screens.push(
  page({
    file: '16-answer-trace.html',
    title: 'Как получен ответ',
    section: 'home',
    main: `${appbar('Как получен ответ', 'Запрос r_7f3a91c2, 24.11.2026, 14:05', `<button class="btn btn-secondary" type="button">${ico('download')}Скачать журнал</button>`)}
    <div class="content">
      <a class="btn btn-text back" href="06-result.html">${ico('left', true)}Главная</a>
      <div class="trace-grid">
        <section class="card" aria-labelledby="tr-data">
          <h2 class="card-title" id="tr-data">Данные из банка</h2>
          <dl class="facts">
            <dt>Остаток</dt><dd><span class="tnum">${byn('3 950,00')}</span>, 14:05:03</dd>
            <dt>Счета к оплате</dt><dd>№ 17, № 21, № 23 на <span class="tnum">${byn('2 160,00')}</span></dd>
            <dt>Обязательные</dt><dd>Налог <span class="tnum">${byn('1 990,00')}</span> до 25.11</dd>
            <dt>Ожидается</dt><dd><span class="tnum">${byn('2 400,00')}</span> 28.11</dd>
          </dl>
        </section>
        <section class="card" aria-labelledby="tr-calc">
          <h2 class="card-title" id="tr-calc">Расчет</h2>
          <div class="calc flat">
            <span class="calc-row"><span>Остаток</span><span>${byn('3 950,00')}</span></span>
            <span class="calc-row"><span>Все три счета</span><span>−${byn('2 160,00')}</span></span>
            <span class="calc-row total"><span>Осталось бы</span><span>${byn('1 790,00')}</span></span>
            <span class="calc-row"><span>Не хватило бы на налог</span><span>${byn('200,00')}</span></span>
            <span class="calc-row total"><span>По плану: № 17 и № 21</span><span>−${byn('1 840,00')}</span></span>
            <span class="calc-row"><span>Останется</span><span>${byn('2 110,00')}</span></span>
            <span class="calc-note">Считал код, модель чисел не подставляла</span>
          </div>
        </section>
      </div>
      <section class="card" aria-labelledby="tr-rules">
        <h2 class="card-title" id="tr-rules">Сработавшие правила</h2>
        <ul class="checks">
          ${rule(true, 'Счет получателя без ошибок, оба платежа', 'Источник: Структура IBAN в Беларуси')}
          ${rule(true, 'Назначение помещается в поручение', 'Источник: СПР 2.02-2-2018, поле 70')}
          ${rule(true, 'Похожих платежей за 30 дней не было', 'Источник не найден, сверим на лекции 1 декабря')}
          ${rule(false, 'Все три счета сразу: 25.11 на налог не хватит 200,00 BYN. По плану из двух счетов хватит', 'Источник: Календарь бухгалтера на 2026 год')}
          ${rule(true, 'Подпись: хеши черновиков совпали с подписанными', 'Код из СМС, 14:06:25')}
        </ul>
      </section>
      <section class="card flush" aria-labelledby="tr-log">
        <div class="block-head"><h2 class="card-title" id="tr-log">Журнал</h2><span class="r-sub chain">${ico('check', true)}Цепочка записей не прерывается</span></div>
        <div class="table" role="table" style="${LOG_COLS}">
          <div class="t-row t-head" role="row"><span>Шаг</span><span>Время</span><span>Кто</span><span>Что сделано</span><span>Хеш</span></div>
          ${journalRows}
        </div>
      </section>
      <p class="r-sub">В журнале нет имен, УНП, счетов, телефонов и кодов подтверждения: только идентификаторы и суммы в копейках</p>
    </div>`,
    panel: vera({
      thread: `${me(REQUEST, '14:05')}
      ${done(4, '1,2')}
      ${choice}
      ${her(`Платежи отправлены в банк: 2 на ${amt('1 840,00')}. После исполнения на счете останется ${amt('2 110,00')}.`, false)}
      ${her('Напомню про счет № 23 28.11.')}`,
      footer: foot('normal', ['Что уже оплачено', 'Сколько денег свободно']),
    }),
  }),
);

//17. Панель Веры свернута: полоса со знаком, выписке достается вся ширина
const rail = `<aside class="vera vera-collapsed" aria-label="Вера">
    <button class="btn btn-text btn-icon rail-btn" type="button" aria-label="Открыть панель Веры" aria-expanded="false">${mark}</button>
    <button class="btn btn-text btn-icon rail-btn" type="button" aria-label="Открыть панель Веры" aria-expanded="false">${ico('panel')}</button>
  </aside>`;
//берем раздел выписки из уже собранного экрана 8, чтобы свернутая панель показывала тот же раздел
const statementMain = readFileSync(join(OUT, '08-statement.html'), 'utf8');
const mainOf = (html) => html.slice(html.indexOf('<main class="main">') + 19, html.indexOf('</main>'));
screens.push(
  page({
    file: '17-panel-collapsed.html',
    title: 'Панель свернута',
    section: 'statement',
    mode: 'collapsed',
    main: mainOf(statementMain).replace(' is-hover', '').replace(opMenu, '').replace(' aria-expanded="true"', ''),
    panel: rail,
  }),
);

//18. Окно 1180: уже 1200 панель Веры не сжимает раздел, а ложится поверх него (app-map.md)
screens.push(
  page({
    file: '18-narrow-window.html',
    title: 'Узкое окно',
    section: 'home',
    mode: 'narrow',
    width: 1180,
    main: home({ account: ACC_BEFORE }),
    panel: vera({
      thread: `<span class="day">Сегодня, 14:05</span>
      ${her('Здравствуйте, Анна. Помогаю с платежами, выпиской и налогами. Деньги уходят только после вашей подписи.')}`,
      footer: foot('normal', ['Оплатить счета на неделе', 'Сколько налога в этом месяце', 'Куда ушли деньги в этом месяце']),
    }),
  }),
);

mkdirSync(join(OUT, 'assets'), { recursive: true });
writeFileSync(join(OUT, 'assets/components.css'), componentsCss());
process.stdout.write(`Собрано экранов: ${screens.length}\n`);
