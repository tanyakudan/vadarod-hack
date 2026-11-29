//оболочка Демобанка на компьютере: меню слева, раздел в центре, Вера справа, облака разговора.
//Ей пользуются макеты компьютера (С5) и макеты пяти ходов (С7), поэтому меню, панель Веры и шапка у них одни и те же
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sprite, ico, mark } from './screens-lib.mjs';

//знак номера не отрываем от числа: «№ 23» не должен разъехаться по строкам.
//Инициалы тоже не разрываем: «Иванов А. С.» переносится целиком, и число не отрываем от слова после него
const nbsp = (html) =>
  html
    .replace(/№ /g, '№&nbsp;')
    .replace(/([А-Я]\.) ([А-Я]\.)/g, '$1&nbsp;$2')
    .replace(/(\d) ([а-я])/g, '$1&nbsp;$2');

//out – куда писать страницы, link – путь от страницы до экранов компьютера, assets – до их CSS и скрипта,
//css – свои стили страницы поверх общих
export function createShell({ out, link = '', assets = 'assets/', css = [] }) {
  //каркас окна: меню слева, раздел в центре, Вера справа
  const SECTIONS = [
    ['home', 'home', 'Главная', link + '01-home.html'],
    ['payments', 'doc', 'Платежи', link + '07-documents.html'],
    ['statement', 'list', 'Выписка', link + '08-statement.html'],
    ['counterparties', 'people', 'Контрагенты', link + '09-counterparties.html'],
    ['taxes', 'calendar', 'Налоги', link + '14-taxes.html'],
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

  const NOTE =
    '<p class="composer-note">Вера – ИИ-помощница и может ошибаться. Деньги уходят только после вашей подписи</p>';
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
  function page({
    file,
    title,
    section,
    main,
    panel,
    overlay = '',
    toast = '',
    mode = '',
    width = 1440,
  }) {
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
<link rel="stylesheet" href="${assets}components.css">
<link rel="stylesheet" href="${assets}screens.css">${css.map((href) => `\n<link rel="stylesheet" href="${href}">`).join('')}
<script src="${assets}screens.js"></script>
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
    writeFileSync(join(out, file), nbsp(html));
    return file;
  }

  //служебный экран демо без меню банка: панель демо и QR-код открываются по своему адресу (decisions.md, 31)
  function stage({ file, title, body }) {
    const html = `<!doctype html>
<html lang="ru" class="standalone">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="shot-width" content="1440">
<title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geologica:wght@400;500;600;700&family=JetBrains+Mono:wght@400;600&display=swap">
<link rel="stylesheet" href="${assets}components.css">
<link rel="stylesheet" href="${assets}screens.css">${css.map((href) => `\n<link rel="stylesheet" href="${href}">`).join('')}
<script src="${assets}screens.js"></script>
</head>
<body>
${sprite()}
${body}
</body>
</html>
`;
    writeFileSync(join(out, file), nbsp(html));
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
    `<div class="work-line" aria-label="Ход работы"><span>${ico('check', true)}Готово за ${steps} шага, <span class="tnum">${time}</span> с</span><a class="link" href="${link}16-answer-trace.html">${ico('route', true)}Как получен ответ</a></div>`;

  return { sidebar, appbar, NOTE, foot, vera, page, stage, me, her, after, done };
}
