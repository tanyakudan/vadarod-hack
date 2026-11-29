//оболочка Демобанка на телефоне: строка состояния, навигация iOS, вкладки, разговор с Верой, шторка подписи с кодом.
//Ей пользуются макеты телефона (С6) и экран «Сценарии» с демо-режимом (С22), поэтому устройство у них одно и то же
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sprite, byn, ico, mark, demoCode } from './screens-lib.mjs';

//out – куда писать страницы, link – путь от страницы до экранов телефона, assets – до их CSS и скрипта,
//css – свои стили страницы поверх общих
export function createMobileShell({ out, link = '', assets = 'assets/', css = [] }) {
  //строка состояния iPhone 390 на 844 по шаблону Apple Design Resources: время слева, связь, Wi-Fi и батарея справа.
  //Обе группы стоят по центру «ушей» по бокам от выреза камеры. Системная, поэтому значки нарисованы здесь, а не в С3
  const SB_SIGNAL =
    '<svg class="sb-signal" width="17" height="11" viewBox="0 0 17 11" aria-hidden="true"><rect x="0" y="7" width="3" height="4" rx="0.9"/><rect x="4.67" y="5" width="3" height="6" rx="0.9"/><rect x="9.33" y="2.5" width="3" height="8.5" rx="0.9"/><rect x="14" y="0" width="3" height="11" rx="0.9"/></svg>';
  const SB_WIFI =
    '<svg class="sb-wifi" width="16" height="11" viewBox="0 0 16 11.5" aria-hidden="true"><path d="M8 2.3c2.3 0 4.5.9 6.1 2.4.1.1.3.1.5 0l1.2-1.2c.1-.1.1-.3 0-.5A10.7 10.7 0 0 0 8 0C5.1 0 2.3 1.1.3 3c-.1.1-.1.3 0 .5l1.2 1.2c.1.1.3.1.5 0A8.8 8.8 0 0 1 8 2.3Zm0 3.9c1.3 0 2.5.5 3.4 1.3.1.1.3.1.5 0l1.2-1.2c.1-.1.1-.3 0-.5a7.1 7.1 0 0 0-10 0c-.1.1-.1.3 0 .5l1.2 1.2c.1.1.3.1.5 0 .8-.8 2-1.3 3.2-1.3Zm2.4 2.6c.1-.1.1-.3 0-.5a3.5 3.5 0 0 0-4.8 0c-.1.1-.1.3 0 .5l2.1 2.1c.1.1.3.1.5 0l2.2-2.1Z"/></svg>';
  const SB_BATTERY =
    '<svg class="sb-battery" width="27" height="13" viewBox="0 0 27.3 13" aria-hidden="true"><rect x="0.5" y="0.5" width="24" height="12" rx="3.8" fill="none" stroke="currentColor" stroke-opacity="0.35"/><rect x="2" y="2" width="21" height="9" rx="2.5"/><path d="M25.8 4.4v4.2c.8-.3 1.4-1.2 1.4-2.1s-.6-1.8-1.4-2.1Z" fill-opacity="0.4"/></svg>';
  const statusBar = (time) =>
    `<div class="sb" aria-hidden="true"><span class="sb-time">${time}</span><span class="sb-icons">${SB_SIGNAL}${SB_WIFI}${SB_BATTERY}</span></div>`;
  const homeInd = '<div class="home-ind" aria-hidden="true"><i></i></div>';

  //навигация iOS: «назад» называет экран, откуда пришли, заголовок по центру, справа одно действие или пусто.
  //Длинное название не помещается рядом с заголовком, тогда, как в iOS по умолчанию, кнопка говорит «Назад», а полное название слышит диктор.
  //subtitle – вторая строка под заголовком, как в iOS 26: у Веры там «ИИ-помощница», так честность про ИИ видна всегда
  const BACK_MAX = 8;
  function navBar({ back, backHref, title, vera = false, subtitle = '', end = '' }) {
    const backLink = !back
      ? '<span></span>'
      : back.length > BACK_MAX
        ? `<a class="btn btn-text back" href="${backHref}" aria-label="Назад: ${back}">${ico('left')}<span>Назад</span></a>`
        : `<a class="btn btn-text back" href="${backHref}">${ico('left')}<span>${back}</span></a>`;
    const text = subtitle
      ? `<span class="title-text"><span>${title}</span><small>${subtitle}</small></span>`
      : `<span>${title}</span>`;
    return `<header class="nav">
    ${backLink}
    <h1 class="title">${vera ? mark : ''}${text}</h1>
    <span class="end">${end}</span>
  </header>`;
  }
  const traceBtn = `<a class="btn btn-text btn-icon" href="${link}14-trace.html" aria-label="Как получен ответ">${ico('route')}</a>`;

  //нижняя панель разговора: действие шага, подсказки, поле, строка про ИИ (components.md, «Поле ввода Веры»)
  const NOTE =
    '<p class="composer-note">Вера – ИИ-помощница и может ошибаться. Деньги уходят только после вашей подписи</p>';
  const COMPOSER =
    '<div class="composer"><label class="sr" for="cmp">Сообщение Вере</label><textarea id="cmp" rows="1" placeholder="Напишите Вере"></textarea><button class="btn btn-primary send" type="button" aria-label="Отправить" disabled>' +
    ico('send') +
    '</button></div>';
  //off – модель недоступна: поле серое, подсказок нет
  function dock({ chips = [], action = '', stop = false, off = false, composer = COMPOSER }) {
    //действие текущего шага стоит над полем: выбор плана, подготовка платежа, подпись. Подсказки тогда не нужны.
    //Строку про ИИ в этот момент убираем: «ИИ-помощница» всегда видна в заголовке, а нижняя панель не съедает четверть экрана
    if (off) {
      return `<div class="dock">
      ${action}
      <div class="composer is-disabled"><textarea rows="1" aria-label="Сообщение Вере" placeholder="Вера сейчас не отвечает" disabled></textarea><button class="btn btn-primary send" type="button" aria-label="Отправить" disabled>${ico('send')}</button></div>
    </div>`;
    }
    if (stop) {
      return `<div class="dock">
      <button class="btn btn-secondary" type="button">${ico('stop')}Остановить</button>
      ${NOTE}
    </div>`;
    }
    const chipRow = chips.length
      ? `<div class="chips" role="group" aria-label="Подсказки Веры">${chips.map((c) => `<button class="chip" type="button">${c}</button>`).join('')}</div>`
      : '';
    return `<div class="dock">
      ${action}${chipRow}
      ${composer}
      ${action ? '' : NOTE}
    </div>`;
  }

  //вкладки: Вера в центре со своим знаком, текущая отмечена графитом (components.md, «Навигация на телефоне»)
  const TABS = [
    ['home', ico('home'), 'Главная', '01-home.html'],
    ['payments', ico('doc'), 'Платежи', '26-payments.html'],
    ['vera', mark, 'Вера', '02-greeting.html'],
    ['statement', ico('list'), 'Выписка', '17-statement.html'],
    ['counterparties', ico('people'), 'Контрагенты', '27-counterparties.html'],
  ];
  const tabBar = (current) =>
    `<div class="tabdock"><nav class="tabbar" aria-label="Разделы банка">${TABS.map(
      ([key, icon, label, href]) =>
        `<a class="tab" href="${link}${href}"${key === current ? ' aria-current="page"' : ''}>${icon}${label}</a>`,
    ).join('')}</nav></div>`;

  //страница: шрифты, компоненты С3, раскладка телефона. large – экран с крупным текстом
  function page({ file, title, device, large = false }) {
    const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geologica:wght@400;500;600;700&family=JetBrains+Mono:wght@400;600&display=swap">
<link rel="stylesheet" href="${assets}components.css">
<link rel="stylesheet" href="${assets}screens.css">${large ? `\n<link rel="stylesheet" href="${assets}large-text.css">` : ''}${css.map((href) => `\n<link rel="stylesheet" href="${href}">`).join('')}
<script src="${assets}screens.js"></script>
</head>
<body class="mobile${large ? ' ax' : ''}">
${sprite()}
${device}
</body>
</html>
`;
    //знак номера не отрываем от числа: «№ 23» не должен разъехаться по строкам
    //инициалы тоже не разрываем: «Иванов А. С.» переносится целиком.
    //число не отрываем от слова после него: «Подписать 2 платежа» не должно разбиться на «2» и «платежа»
    const text = html
      .replace(/№ /g, '№&nbsp;')
      .replace(/([А-Я]\.) ([А-Я]\.)/g, '$1&nbsp;$2')
      .replace(/(\d) ([а-я])/g, '$1&nbsp;$2');
    writeFileSync(join(out, file), text);
    return file;
  }

  //экран разговора с Верой: панель вкладок скрыта, внизу зона большого пальца (decisions.md, 11)
  function chat({
    time,
    back = 'Главная',
    backHref = link + '01-home.html',
    end = traceBtn,
    subtitle = 'ИИ-помощница',
    thread,
    foot,
    scrollTo = '',
    overlay = '',
  }) {
    return `<div class="device chat">
  ${statusBar(time)}
  <div class="device-in"${overlay ? ' inert' : ''}>
  ${navBar({ back, backHref, title: 'Вера', vera: true, subtitle, end })}
  <div class="scroll${scrollTo ? '' : ' to-end'}"${scrollTo ? ` data-scroll-to="${scrollTo}"` : ''}>
    <div class="thread" role="log" aria-label="Разговор с Верой">
      ${thread}
      ${NOTE.replace('composer-note', 'composer-note thread-note')}
    </div>
  </div>
  ${foot}
  ${homeInd}
  </div>
  ${overlay}
</div>`;
  }

  //корневой экран вкладки: крупный заголовок, карточки, плавающая панель вкладок
  const ROOT_TOOLS = `<button class="btn btn-text btn-icon round" type="button" aria-label="Создать платеж">${ico('plus')}</button><button class="btn btn-text btn-icon avatar" type="button" aria-label="Профиль и письма, 2 новых письма">АК</button>`;
  function root({ time, title, eyebrow, body, tab, banner = '', tools = ROOT_TOOLS }) {
    return `<div class="device root">
  ${statusBar(time)}
  <main class="scroll">
    <header class="large-head">
      <div><span class="eyebrow">${eyebrow}</span><h1>${title}</h1></div>
      <div class="tools">${tools}</div>
    </header>
    <div class="page-body">
      ${body}
    </div>
  </main>
  ${tabBar(tab)}
  ${homeInd}
  ${banner}
</div>`;
  }

  //экран внутри вкладки: «назад», заголовок по центру, действия внизу
  function pushed({ time, back, backHref, title, end = '', body, bar = '', overlay = '' }) {
    return `<div class="device pushed">
  ${statusBar(time)}
  <div class="device-in"${overlay ? ' inert' : ''}>
  ${navBar({ back, backHref, title, end })}
  <main class="scroll">
    ${body}
  </main>
  ${bar}
  ${homeInd}
  </div>
  ${overlay}
</div>`;
  }

  //облака разговора
  const me = (text, time) =>
    `<div class="msg me"><p class="bubble me last">${text}<span class="time">${time}</span></p></div>`;
  const her = (text, last = true, id = '') =>
    `<div class="msg">${last ? mark : '<span class="slot"></span>'}<p class="bubble${last ? ' last' : ''}"${id ? ` id="${id}"` : ''}>${text}</p></div>`;
  const after = (inner) => `<div class="calc-wrap">${inner}</div>`;
  const done = (steps, time) =>
    `<div class="work-line" aria-label="Ход работы"><span>${ico('check', true)}Готово за ${steps} шага, <span class="tnum">${time}</span> с</span><a class="link" href="${link}14-trace.html">${ico('route', true)}Как получен ответ</a></div>`;

  const KEYS = [
    ['1', ''],
    ['2', 'ABC'],
    ['3', 'DEF'],
    ['4', 'GHI'],
    ['5', 'JKL'],
    ['6', 'MNO'],
    ['7', 'PQRS'],
    ['8', 'TUV'],
    ['9', 'WXYZ'],
  ];
  const keyboard = (suggest) => `<div class="kb" aria-hidden="true">
    <div class="kb-bar">${suggest ? '<span class="kb-suggest"><small>Из Сообщений</small><b>481529</b></span>' : ''}</div>
    <div class="kb-keys">${KEYS.map(([n, l]) => `<span class="kb-key">${n}${l ? `<small>${l}</small>` : ''}</span>`).join('')}<span class="kb-key blank"></span><span class="kb-key">0</span><span class="kb-key del"><svg viewBox="0 0 26 20"><path d="M8.5 1.5h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-14L1.5 10Z"/><path d="m12 6.5 7 7m0-7-7 7"/></svg></span></div>
  </div>`;
  const CODE = '481529';
  //шторка с кодом из СМС: подпись и отзыв платежа устроены одинаково (decisions.md, 25).
  //wrong – код не подошел: клетки очищены, сообщение остается, «Отправить код снова» доступна сразу
  const SIGN_DOCS = `<ul class="sign-docs">
        <li><span>Счет № 17, ООО «Ромашка»</span><span>${byn('1 240,00')}</span></li>
        <li><span>Счет № 21, ООО «Вектор»</span><span>${byn('600,00')}</span></li>
        <li class="total"><span>Всего</span><span class="amt" style="cursor:default">${byn('1 840,00')}</span></li>
      </ul>`;
  const SIGN_BTN = (on) =>
    `<button class="btn btn-sign block" type="submit"${on ? '' : ' disabled'}><span class="sign-word">Подписать 2 платежа</span><span class="sign-sum"><span class="val">${byn('1 840,00')}</span></span></button>`;
  function codeSheet({
    title = 'Подпись',
    docs = SIGN_DOCS,
    button = SIGN_BTN,
    filled = false,
    wrong = false,
    scrollTo = '',
    hint = 'Подпись относится именно к этим платежам. Если их изменить, понадобится новый код',
    demo = false,
  }) {
    const cells = filled
      ? [...CODE].map((d) => `<span class="cell" aria-hidden="true">${d}</span>`).join('')
      : '<span class="cell cur" aria-hidden="true"></span>' +
        '<span class="cell" aria-hidden="true"></span>'.repeat(5);
    const msg = wrong
      ? `<p class="code-msg" id="code-msg" aria-live="polite">${ico('alert', true)}Код не подошел, осталось 2 попытки</p>`
      : '';
    //в демо СМС нет: код показан в шторке, поэтому и «Отправить код снова», и подсказка из Сообщений не нужны
    const label = demo
      ? 'Код подтверждения'
      : 'Код из СМС. Отправили на номер, который заканчивается на 47';
    const resend = demo
      ? ''
      : wrong
        ? '<button class="btn btn-text resend" type="button">Отправить код снова</button>'
        : '<button class="btn btn-text resend" type="button" disabled><span>Отправить код снова через <span class="tnum">0:42</span></span></button>';
    return `<div class="scrim" aria-hidden="true"></div>
  <form class="sheet with-kb" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
    <div class="sheet-top"><button class="btn btn-text" type="button">Отменить</button><h2 id="sheet-title">${title}</h2><span></span></div>
    <div class="sheet-body"${scrollTo ? ` data-scroll-to="${scrollTo}"` : ''}>
      ${docs}
      <div class="code-block" id="code-block">
        <label class="code-label" for="code">${label}</label>${demo ? `\n        ${demoCode(CODE)}` : ''}
        <div class="code">
          <input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"${filled ? ` value="${CODE}"` : ''} aria-describedby="${wrong ? 'code-msg' : 'code-hint'}"${wrong ? ' aria-invalid="true"' : ''}>
          ${cells}
        </div>
        ${msg}
        ${resend}
        ${wrong ? '' : `<p class="code-label" id="code-hint">${hint}</p>`}
      </div>
    </div>
    <div class="sheet-foot">
      ${button(filled)}
    </div>
  </form>
  ${keyboard(!filled && !wrong && !demo)}`;
  }

  return {
    statusBar,
    homeInd,
    navBar,
    traceBtn,
    NOTE,
    COMPOSER,
    dock,
    tabBar,
    page,
    chat,
    ROOT_TOOLS,
    root,
    pushed,
    me,
    her,
    after,
    done,
    CODE,
    SIGN_DOCS,
    SIGN_BTN,
    codeSheet,
  };
}
