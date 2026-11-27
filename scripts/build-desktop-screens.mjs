//собирает макеты Демобанка для компьютера в docs/design/screens/desktop/
//компоненты и значки берутся из docs/design/components.html (С3), поэтому экраны не расходятся с библиотекой
//запуск: npm run design:screens. Цифры и имена из сида (AGENTS.md, раздел 7), тексты из docs/product/copy.md
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

function page({ file, title, section, main, panel, overlay = '', toast = '' }) {
  const inert = overlay ? ' inert class="app inert"' : ' class="app"';
  const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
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

mkdirSync(join(OUT, 'assets'), { recursive: true });
writeFileSync(join(OUT, 'assets/components.css'), componentsCss());
process.stdout.write(`Собрано экранов: ${screens.length}\n`);
