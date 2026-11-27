//собирает макеты Демобанка для телефона в docs/design/screens/mobile/, экран 390 на 844
//компоненты, значки, суммы и журнал те же, что у компьютера (scripts/screens-lib.mjs), поэтому устройства не расходятся
//запуск: npm run design:screens:mobile. Цифры и имена из сида (AGENTS.md, раздел 7), тексты из docs/product/copy.md и web/src/copy/ui.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, componentsCss, sprite, nb, byn, ico, mark, amt, status, toast, ACCOUNT, LOG, chainJournal } from './screens-lib.mjs';

const OUT = join(ROOT, 'docs/design/screens/mobile');

//крупный текст как Dynamic Type в iOS: растут только размеры шрифта, поля и отступы остаются прежними.
//200 % от шкалы телефона – основной текст 34, это между AX1 (28) и AX2 (33) в iOS, порог из design-system.md
const LARGE = 2;
function largeTextCss(css) {
  const block = css.match(/\.mobile \{([^}]*)\}/)[1];
  const vars = block
    .split(';')
    .map((s) => s.trim())
    .filter((s) => /^--type-[\w-]+-(size|line):/.test(s))
    .map((s) => s.replace(/([\d.]+)rem$/, (_, n) => `${+(n * LARGE).toFixed(4)}rem`));
  return `/* Собрано командой npm run design:screens:mobile из шкалы телефона С3. Крупный текст: шрифт ×${LARGE}, поля и отступы как есть, как Dynamic Type в iOS */
.mobile.ax { ${vars.join('; ')}; }
`;
}

//строка состояния iPhone 390 на 844 по шаблону Apple Design Resources: время слева, связь, Wi-Fi и батарея справа.
//Обе группы стоят по центру «ушей» по бокам от выреза камеры. Системная, поэтому значки нарисованы здесь, а не в С3
const SB_SIGNAL = '<svg class="sb-signal" width="17" height="11" viewBox="0 0 17 11" aria-hidden="true"><rect x="0" y="7" width="3" height="4" rx="0.9"/><rect x="4.67" y="5" width="3" height="6" rx="0.9"/><rect x="9.33" y="2.5" width="3" height="8.5" rx="0.9"/><rect x="14" y="0" width="3" height="11" rx="0.9"/></svg>';
const SB_WIFI = '<svg class="sb-wifi" width="16" height="11" viewBox="0 0 16 11.5" aria-hidden="true"><path d="M8 2.3c2.3 0 4.5.9 6.1 2.4.1.1.3.1.5 0l1.2-1.2c.1-.1.1-.3 0-.5A10.7 10.7 0 0 0 8 0C5.1 0 2.3 1.1.3 3c-.1.1-.1.3 0 .5l1.2 1.2c.1.1.3.1.5 0A8.8 8.8 0 0 1 8 2.3Zm0 3.9c1.3 0 2.5.5 3.4 1.3.1.1.3.1.5 0l1.2-1.2c.1-.1.1-.3 0-.5a7.1 7.1 0 0 0-10 0c-.1.1-.1.3 0 .5l1.2 1.2c.1.1.3.1.5 0 .8-.8 2-1.3 3.2-1.3Zm2.4 2.6c.1-.1.1-.3 0-.5a3.5 3.5 0 0 0-4.8 0c-.1.1-.1.3 0 .5l2.1 2.1c.1.1.3.1.5 0l2.2-2.1Z"/></svg>';
const SB_BATTERY = '<svg class="sb-battery" width="27" height="13" viewBox="0 0 27.3 13" aria-hidden="true"><rect x="0.5" y="0.5" width="24" height="12" rx="3.8" fill="none" stroke="currentColor" stroke-opacity="0.35"/><rect x="2" y="2" width="21" height="9" rx="2.5"/><path d="M25.8 4.4v4.2c.8-.3 1.4-1.2 1.4-2.1s-.6-1.8-1.4-2.1Z" fill-opacity="0.4"/></svg>';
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
  const text = subtitle ? `<span class="title-text"><span>${title}</span><small>${subtitle}</small></span>` : `<span>${title}</span>`;
  return `<header class="nav">
    ${backLink}
    <h1 class="title">${vera ? mark : ''}${text}</h1>
    <span class="end">${end}</span>
  </header>`;
}
const traceBtn = `<a class="btn btn-text btn-icon" href="14-trace.html" aria-label="Как получен ответ">${ico('route')}</a>`;

//нижняя панель разговора: действие шага, подсказки, поле, строка про ИИ (components.md, «Поле ввода Веры»)
const NOTE = '<p class="composer-note">Вера – ИИ-помощница и может ошибаться. Деньги уходят только после вашей подписи</p>';
const COMPOSER =
  '<div class="composer"><label class="sr" for="cmp">Сообщение Вере</label><textarea id="cmp" rows="1" placeholder="Напишите Вере"></textarea><button class="btn btn-primary send" type="button" aria-label="Отправить" disabled>' +
  ico('send') +
  '</button></div>';
//off – модель недоступна: поле серое, подсказок нет
function dock({ chips = [], action = '', stop = false, off = false }) {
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
      ${COMPOSER}
      ${action ? '' : NOTE}
    </div>`;
}

//вкладки: Вера в центре со своим знаком, текущая отмечена графитом (components.md, «Навигация на телефоне»)
const TABS = [
  ['home', ico('home'), 'Главная', '01-home.html'],
  ['payments', ico('doc'), 'Платежи', '27-payments.html'],
  ['vera', mark, 'Вера', '02-greeting.html'],
  ['statement', ico('list'), 'Выписка', '17-statement.html'],
  ['counterparties', ico('people'), 'Контрагенты', '28-counterparties.html'],
];
const tabBar = (current) => `<div class="tabdock"><nav class="tabbar" aria-label="Разделы банка">${TABS.map(
  ([key, icon, label, href]) => `<a class="tab" href="${href}"${key === current ? ' aria-current="page"' : ''}>${icon}${label}</a>`,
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
<link rel="stylesheet" href="assets/components.css">
<link rel="stylesheet" href="assets/screens.css">${large ? '\n<link rel="stylesheet" href="assets/large-text.css">' : ''}
<script src="assets/screens.js"></script>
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
  writeFileSync(join(OUT, file), text);
  return file;
}

//экран разговора с Верой: панель вкладок скрыта, внизу зона большого пальца (decisions.md, 11)
function chat({ time, back = 'Главная', backHref = '01-home.html', end = traceBtn, subtitle = 'ИИ-помощница', plate = '', thread, foot, scrollTo = '', overlay = '' }) {
  return `<div class="device chat">
  ${statusBar(time)}
  <div class="device-in"${overlay ? ' inert' : ''}>
  ${navBar({ back, backHref, title: 'Вера', vera: true, subtitle, end })}
  ${plate}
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
const me = (text, time) => `<div class="msg me"><p class="bubble me last">${text}<span class="time">${time}</span></p></div>`;
const her = (text, last = true, id = '') =>
  `<div class="msg">${last ? mark : '<span class="slot"></span>'}<p class="bubble${last ? ' last' : ''}"${id ? ` id="${id}"` : ''}>${text}</p></div>`;
const after = (inner) => `<div class="calc-wrap">${inner}</div>`;
const done = (steps, time) =>
  `<div class="work-line" aria-label="Ход работы"><span>${ico('check', true)}Готово за ${steps} шага, <span class="tnum">${time}</span> с</span><a class="link" href="14-trace.html">${ico('route', true)}Как получен ответ</a></div>`;

const REQUEST = 'Оплати счета на этой неделе, но чтобы хватило на налог';
const GREETING = 'Здравствуйте, Анна. Помогаю с платежами, выпиской и налогами. Деньги уходят только после вашей подписи.';

//главная: счет со шкалой «свободно и на налог», заметка Веры, скоро платить, последние операции
function accountCard({ balance, free, keep, freeShare, time }) {
  return `<section class="card account" aria-labelledby="acc">
        <h2 class="account-label" id="acc">Остаток на ${time}</h2>
        <p class="balance">${nb(balance)}<span class="cur">&nbsp;BYN</span></p>
        <div class="meter" role="img" aria-label="Свободно ${nb(free)} BYN, оставить на налог ${nb(keep)} BYN"><span class="m-free" style="width:${freeShare}%"></span><span class="m-keep"></span></div>
        <ul class="legend">
          <li><span><i class="key k-free"></i>Свободно</span><b>${byn(free)}</b></li>
          <li><span><i class="key k-keep"></i>На налог до 25.11</span><b>${byn(keep)}</b></li>
        </ul>
        <div class="account-foot"><span class="mono">${ACCOUNT}</span><button class="btn btn-text btn-icon" type="button" aria-label="Скопировать счет">${ico('copy')}</button></div>
      </section>`;
}
//строки списков открываются нажатием, поэтому у всех шеврон, как в списках iOS
const row = ({ title, sub, sum, end = '', inc = false, href = '' }) => {
  const tag = href ? 'a' : 'div';
  const chev = href ? `<svg class="ico s chev" aria-hidden="true"><use href="#i-right"/></svg>` : '';
  return `<li><${tag} class="row-in"${href ? ` href="${href}"` : ''}><span class="r-main"><span class="r-title">${title}</span><span class="r-sub">${sub}</span></span><span class="r-end"><span class="r-end-text"><span class="sum${inc ? ' in' : ''}">${sum}</span>${end ? `<span class="r-sub">${end}</span>` : ''}</span>${chev}</span></${tag}></li>`;
};
const listCard = (id, title, link, linkHref, rows) => `<section class="card flush" aria-labelledby="${id}">
        <div class="block-head"><h2 class="card-title" id="${id}">${title}</h2><a class="link" href="${linkHref}">${link}</a></div>
        <ul class="rows">
          ${rows.join('\n          ')}
        </ul>
      </section>`;
const expected = '<li class="sep" aria-hidden="true">Ожидается</li>';
const ALFA = row({ title: 'ООО «Альфа-Сервис»', sub: '28.11, оплата от клиента', sum: '+' + byn('2 400,00'), inc: true });
//на телефоне налоги не вкладка: строка налога ведет в экран налогов (decisions.md, 12)
const TAX = row({ title: 'Налог', sub: 'до 25.11, завтра', sum: byn('1 990,00'), end: 'Обязательный', href: '20-taxes.html' });
const SOON_BEFORE = [
  TAX,
  row({ title: 'Счет № 17, ООО «Ромашка»', sub: 'до 26.11', sum: byn('1 240,00'), end: 'Не оплачен' , href: '27-payments.html' }),
  row({ title: 'Счет № 21, ООО «Вектор»', sub: 'до 27.11', sum: byn('600,00'), end: 'Не оплачен' , href: '27-payments.html' }),
  row({ title: 'Счет № 23, ООО «Север»', sub: 'до 30.11', sum: byn('320,00'), end: 'Не оплачен' , href: '27-payments.html' }),
  expected,
  ALFA,
];
const SOON_PAID = [
  TAX,
  row({ title: 'Счет № 23, ООО «Север»', sub: 'до 30.11, напомню 28.11', sum: byn('320,00'), end: 'Не оплачен', href: '27-payments.html' }),
  expected,
  ALFA,
];
const OPS_BEFORE = [
  row({ title: 'ООО «Альфа-Сервис»', sub: '21.11, по договору № 14', sum: '+' + byn('3 200,00'), inc: true }),
  row({ title: 'ИП Лис Д. А.', sub: '20.11, аренда офиса за ноябрь', sum: '−' + byn('650,00') }),
  row({ title: 'Связь и интернет', sub: '18.11, через ЕРИП', sum: '−' + byn('42,90') }),
];
const OPS_AFTER = [
  row({ title: 'ООО «Вектор»', sub: '24.11, оплата по счету № 21', sum: '−' + byn('600,00'), href: '10-document.html' }),
  row({ title: 'ООО «Ромашка»', sub: '24.11, оплата по счету № 17', sum: '−' + byn('1 240,00') }),
  row({ title: 'ООО «Альфа-Сервис»', sub: '21.11, по договору № 14', sum: '+' + byn('3 200,00'), inc: true }),
];
const noticed = `<section class="card noticed" aria-labelledby="noticed">
        <div class="noticed-top">${mark}<h2 class="noticed-title" id="noticed">Вера заметила</h2></div>
        <p>Скоро налог: ${amt('1 990,00')} до 25.11. Если оплатить все счета недели, на него не хватит ${amt('200,00')}.</p>
        <a class="btn btn-secondary" href="03-work.html">Показать план</a>
      </section>`;

const ACC_BEFORE = { balance: '3 950,00', free: '1 960,00', keep: '1 990,00', freeShare: 49.6, time: '24.11, 14:05' };
const ACC_AFTER = { balance: '2 110,00', free: '120,00', keep: '1 990,00', freeShare: 5.7, time: '24.11, 14:52' };

const screens = [];

//1. Главная: остаток, «Вера заметила», скоро платить. Вкладка «Вера» в центре под большим пальцем
screens.push(
  page({
    file: '01-home.html',
    title: 'Главная',
    device: root({
      time: '14:05',
      title: 'Главная',
      eyebrow: 'Вторник, 24.11.2026',
      tab: 'home',
      body: `${accountCard(ACC_BEFORE)}
      ${noticed}
      ${listCard('soon', 'Скоро платить', 'К оплате', '27-payments.html', SOON_BEFORE)}
      ${listCard('ops', 'Последние операции', 'Выписка', '17-statement.html', OPS_BEFORE)}`,
    }),
  }),
);

//2. Приветствие: кто такая Вера, что она не тратит деньги сама, подсказки по разделу
const intro = `<div class="intro">
        <span class="mark" aria-hidden="true">В</span>
        <h2>Вера</h2>
        <p>Разбирает задачу, готовит платежи и объясняет, как посчитала</p>
        <button class="link" type="button" aria-haspopup="dialog">Как это работает</button>
      </div>`;
const greeting = `<span class="day">Сегодня, 14:05</span>
      ${her(GREETING)}`;
screens.push(
  page({
    file: '02-greeting.html',
    title: 'Вера',
    device: chat({
      time: '14:05',
      end: '',
      thread: `${intro}
      ${greeting}`,
      foot: dock({ chips: ['Оплатить счета на неделе', 'Сколько налога в этом месяце', 'Куда ушли деньги в этом месяце'] }),
    }),
  }),
);

//3. Ход работы: шаг 3 из 4, на месте поля ввода «Остановить»
const workCard = `<article class="card" aria-label="Ход работы">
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
      </article>`;
screens.push(
  page({
    file: '03-work.html',
    title: 'Ход работы',
    device: chat({
      time: '14:05',
      end: '',
      thread: `${intro}
      ${greeting}
      ${me(REQUEST, '14:05')}
      ${workCard}`,
      foot: dock({ stop: true }),
    }),
  }),
);

//4. Предупреждение: вариант Веры первым и основной кнопкой, оба варианта внизу в зоне большого пальца
screens.push(
  page({
    file: '04-warning.html',
    title: 'Предупреждение',
    device: chat({
      time: '14:05',
      thread: `${greeting}
      ${me(REQUEST, '14:05')}
      ${done(4, '1,2')}
      <article class="card notice" id="warn-card" aria-labelledby="warn">
        <div class="notice-head"><span class="notice-icon" aria-hidden="true">${ico('bang', true)}</span><h2 class="notice-title" id="warn">На налог не хватит <span class="tnum">${byn('200,00')}</span></h2></div>
        <div class="notice-body">
          <p>Нашла 3 счета на ${amt('2 160,00')}. Если оплатить все сразу, 25.11 на налог не хватит ${amt('200,00')}.</p>
          <p>Предлагаю сегодня оплатить счета № 17 и № 21, а счет № 23 перенести на 28.11: в этот день ожидается поступление ${amt('2 400,00')}.</p>
        </div>
      </article>`,
      //выбор человека – действие шага, поэтому он внизу. Вариант Веры первым и основной кнопкой (decisions.md, 18)
      foot: dock({
        action: '<div class="dock-pair" role="group" aria-labelledby="warn"><button class="btn btn-primary" type="button">Оплатить по плану</button><button class="btn btn-secondary" type="button">Оплатить все сейчас</button></div>',
      }),
    }),
  }),
);

//5. Как я поняла: план, период словами и датами, проверки с источником. «Подписать» внизу, в зоне большого пальца
//calc – сумма 2 110,00 раскрыта до расчета прямо под проверкой, как раскрытие в списке iOS
function understood({ signed = false, calc = false } = {}) {
  const left = calc
    ? `<button class="amt" type="button" aria-expanded="true" aria-controls="calc-left">${byn('2 110,00')}</button>`
    : amt('2 110,00');
  const calcBlock = calc
    ? `<div class="calc inline" id="calc-left" role="group" aria-label="Как посчитано">
              <span class="calc-title">Как посчитано</span>
              <span class="calc-row"><span>Остаток на 24.11,&nbsp;14:05</span><span>${byn('3 950,00')}</span></span>
              <span class="calc-row"><span>Счет № 17</span><span>−${byn('1 240,00')}</span></span>
              <span class="calc-row"><span>Счет № 21</span><span>−${byn('600,00')}</span></span>
              <span class="calc-row total"><span>Останется</span><span>${byn('2 110,00')}</span></span>
              <span class="calc-row"><span>Налог до 25.11</span><span>${byn('1 990,00')}</span></span>
              <span class="calc-note">Остаток взят из банка, расчет сделал код</span>
            </div>`
    : '';
  const tail = signed
    ? `<button class="btn btn-sign is-done block" type="button" aria-disabled="true"><span class="sign-word">${ico('check', true)}Подписано</span><span class="sign-sum"><span class="val">${byn('1 840,00')}</span></span></button>
        <div class="row-actions"><a class="link" href="14-trace.html">${ico('route', true)}Как получен ответ</a></div>`
    : `<div class="row-actions"><button class="btn btn-secondary" type="button">Изменить</button><a class="link" href="14-trace.html">${ico('route', true)}Как получен ответ</a></div>`;
  return `<article class="card" id="und-card" aria-labelledby="und">
        <h2 class="card-title" id="und">Как я поняла</h2>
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
            <li id="check-left">${ico('check', true)}<span>Налог ${byn('1 990,00')} покрыт: после платежей останется ${left}<small>Источник: Календарь бухгалтера на 2026 год</small>${calcBlock}</span></li>
          </ul>
        </div>
        ${tail}
      </article>`;
}
const choice = '<p class="choice">Вы выбрали оплатить по плану: 2 счета сегодня, счет № 23 28.11</p>';
const signBtn = (attrs = '') =>
  `<button class="btn btn-sign" type="button" aria-describedby="und"${attrs}><span class="sign-word">Подписать 2 платежа</span><span class="sign-sum"><span class="val">${byn('1 840,00')}</span></span></button>`;
const understoodThread = (calc = false) => `${me(REQUEST, '14:05')}
      ${done(4, '1,2')}
      ${choice}
      ${understood({ calc })}`;
const understoodChat = (overlay = '') =>
  chat({ time: '14:06', thread: understoodThread(), foot: dock({ action: signBtn() }), overlay, scrollTo: 'und-card' });
screens.push(page({ file: '05-understood.html', title: 'Как я поняла', device: understoodChat() }));

//6. Как посчитано: нажатие на 2 110,00 раскрывает расчет под проверкой. Палец не закрывает его, «Подписать» на месте
screens.push(
  page({
    file: '06-calc.html',
    title: 'Как посчитано',
    device: chat({ time: '14:06', thread: understoodThread(true), foot: dock({ action: signBtn() }), scrollTo: 'check-left' }),
  }),
);

//7. Шторка подписи: код из СМС подставляет клавиатура, клетки только показывают введенное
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
function codeSheet({ title = 'Подпись', docs = SIGN_DOCS, button = SIGN_BTN, filled = false, wrong = false, scrollTo = '', hint = 'Подпись относится именно к этим платежам. Если их изменить, понадобится новый код' }) {
  const cells = filled
    ? [...CODE].map((d) => `<span class="cell" aria-hidden="true">${d}</span>`).join('')
    : '<span class="cell cur" aria-hidden="true"></span>' + '<span class="cell" aria-hidden="true"></span>'.repeat(5);
  const msg = wrong ? `<p class="code-msg" id="code-msg" aria-live="polite">${ico('alert', true)}Код не подошел, осталось 2 попытки</p>` : '';
  const resend = wrong
    ? '<button class="btn btn-text resend" type="button">Отправить код снова</button>'
    : '<button class="btn btn-text resend" type="button" disabled><span>Отправить код снова через <span class="tnum">0:42</span></span></button>';
  return `<div class="scrim" aria-hidden="true"></div>
  <form class="sheet with-kb" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
    <div class="sheet-top"><button class="btn btn-text" type="button">Отменить</button><h2 id="sheet-title">${title}</h2><span></span></div>
    <div class="sheet-body"${scrollTo ? ` data-scroll-to="${scrollTo}"` : ''}>
      ${docs}
      <div class="code-block" id="code-block">
        <label class="code-label" for="code">Код из СМС. Отправили на номер, который заканчивается на 47</label>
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
  ${keyboard(!filled && !wrong)}`;
}
const signSheet = (opts) => codeSheet(opts);
screens.push(page({ file: '07-sign.html', title: 'Подпись', device: understoodChat(signSheet({})) }));

//8. Результат: «Подписано», платежи отправлены в банк, ссылки на платежи, напоминание про № 23
//платеж в ответе Веры: получатель и сумма в первой строке, номер и статус во второй
const docMini = (who, sub, sum, st, href) =>
  `<a class="card doc-link doc-mini" href="${href}"><span class="row"><span class="who">${who}</span><span class="num">${byn(sum)}</span></span><span class="row"><span class="cap">${sub}</span>${status(st)}</span></a>`;
screens.push(
  page({
    file: '08-sent.html',
    title: 'Платежи отправлены',
    device: chat({
      time: '14:06',
      thread: `${me(REQUEST, '14:05')}
      ${done(4, '1,2')}
      ${choice}
      ${understood({ signed: true })}
      ${her(`Платежи отправлены в банк: 2 на ${amt('1 840,00')}. После исполнения на счете останется ${amt('2 110,00')}.`, false)}
      ${her('Напомню про счет № 23 28.11.')}
      ${after(`<div class="stack">
        ${docMini('ООО «Ромашка»', '№ 000214, счет № 17', '1 240,00', 'sent', '10-document.html')}
        ${docMini('ООО «Вектор»', '№ 000215, счет № 21', '600,00', 'sent', '10-document.html')}
      </div>`)}`,
      foot: dock({ chips: ['Что уже оплачено', 'Сколько денег свободно'] }),
    }),
  }),
);

//9. Исполнено: остаток обновился, уведомление сверху во всю ширину. Заметки Веры нет, человек уже спросил
//баннер как в iOS: вся плашка открывает платеж, закрытия нет, смахивается вверх (decisions.md, 56)
const banner = (opts) => `<div class="banner" role="status">${toast(opts)}</div>`;
screens.push(
  page({
    file: '09-executed.html',
    title: 'Платеж исполнен',
    device: root({
      time: '14:52',
      title: 'Главная',
      eyebrow: 'Вторник, 24.11.2026',
      tab: 'home',
      banner: banner({
        title: 'Платеж исполнен',
        text: `№ 000215 на <span class="tnum">${byn('600,00')}</span>, получатель: ООО «Вектор»`,
        href: '10-document.html',
      }),
      body: `${accountCard(ACC_AFTER)}
      ${listCard('soon', 'Скоро платить', 'К оплате', '27-payments.html', SOON_PAID)}
      ${listCard('ops', 'Последние операции', 'Выписка', '17-statement.html', OPS_AFTER)}`,
    }),
  }),
);

//10. Платеж исполнен: путь платежа пройден, поля по СПР 2.02-2-2018, действия внизу
const path = (steps) =>
  `<ol class="path" aria-label="Путь платежа">${steps
    .map(([cls, label]) => `<li class="${cls}"${['now', 'fail', 'ok'].includes(cls) ? ' aria-current="step"' : ''}><span class="pd"></span>${label}</li>`)
    .join('')}</ol>`;
function documentBody({ no, date, signedAt, st, sum, steps, who, unp, acc, purpose, flag = '' }) {
  return `<div class="page-body doc-body">
      <article class="card doc" aria-labelledby="doc">
        <div class="doc-head"><div><h2 class="doc-title" id="doc">Платежное поручение № ${no}</h2><span class="card-sub">от ${date}, подписано в ${signedAt}</span></div>${status(st)}</div>
        <p class="doc-sum">${nb(sum)}<span class="cur">&nbsp;BYN</span></p>
        ${path(steps)}
      </article>
      <section class="card doc" aria-labelledby="doc-to">
        <h2 class="part-title" id="doc-to">Получатель</h2>
        <dl class="facts">
          <dt>Наименование</dt><dd>${who}</dd>
          <dt>УНП</dt><dd><span class="mono">${unp}</span></dd>
          <dt>Счет</dt><dd><span class="mono">${acc}</span>${flag}</dd>
          <dt>Банк</dt><dd>Демобанк, БИК <span class="mono">DEMOBY2X</span></dd>
        </dl>
      </section>
      <section class="card doc" aria-labelledby="doc-what">
        <h2 class="part-title" id="doc-what">Платеж</h2>
        <dl class="facts">
          <dt>Назначение</dt><dd>${purpose}</dd>
          <dt>Код назначения</dt><dd><span class="mono">OTHR 1 30201</span></dd>
          <dt>Валюта</dt><dd>BYN, код <span class="tnum">933</span></dd>
        </dl>
      </section>
      <section class="card doc" aria-labelledby="doc-from">
        <h2 class="part-title" id="doc-from">Плательщик</h2>
        <dl class="facts">
          <dt>Наименование</dt><dd>ИП Котова А. В.</dd>
          <dt>УНП</dt><dd><span class="mono">999000001</span></dd>
          <dt>Счет</dt><dd><span class="mono">${ACCOUNT}</span></dd>
        </dl>
      </section>
    </div>`;
}
const pdfBtn = `<button class="btn btn-text btn-icon" type="button" aria-label="Скачать PDF">${ico('download')}</button>`;
screens.push(
  page({
    file: '10-document.html',
    title: 'Платеж № 000215',
    device: pushed({
      time: '14:53',
      back: 'Главная',
      backHref: '09-executed.html',
      title: '№ 000215',
      end: pdfBtn,
      body: documentBody({
        no: '000215',
        date: '24.11.2026',
        signedAt: '14:06',
        st: 'executed',
        sum: '600,00',
        steps: [
          ['done', 'Черновик'],
          ['done', 'Подписан'],
          ['done', 'Отправлен в банк'],
          ['done', 'Принят банком'],
          ['ok', 'Исполнен'],
        ],
        who: 'ООО «Вектор»',
        unp: '999000021',
        acc: 'BY33 DEMO 3013 0000 0000 0000 0021',
        purpose: 'Оплата по счету № 21',
      }),
      bar: `<div class="bar"><button class="btn btn-secondary" type="button">${ico('repeat')}Повторить</button><a class="btn btn-secondary" href="02-greeting.html">Спросить Веру</a></div>`,
    }),
  }),
);

//11. Уточнение: два Иванова, Вера спрашивает, а не выбирает. Выбор графитом, следующее действие внизу
screens.push(
  page({
    file: '11-clarify.html',
    title: 'Уточнение',
    device: chat({
      time: '14:40',
      back: 'Контрагенты',
      backHref: '28-counterparties.html',
      thread: `<span class="day">Сегодня, 14:40</span>
      ${me('Переведи Иванову 300 рублей за доставку', '14:40')}
      ${done(3, '0,9')}
      ${her(`Нашла в контрагентах 2 получателя по запросу «Иванову». Кому перевести ${amt('300,00')}?`, true, 'clr-q')}
      <fieldset class="options calc-wrap" aria-labelledby="clr-q">
        <label class="option"><input type="radio" name="clr" value="cp_31" checked><span class="option-body"><span class="option-name">ИП Иванов А. С.</span><span class="option-meta">УНП <span class="mono">999000031</span>, 4 платежа, последний 12.11.2026</span></span></label>
        <label class="option"><input type="radio" name="clr" value="cp_32"><span class="option-body"><span class="option-name">ИП Иванова Е. Н.</span><span class="option-meta">УНП <span class="mono">999000032</span>, 1 платеж, 03.10.2026</span></span></label>
      </fieldset>`,
      foot: dock({ action: '<button class="btn btn-primary" type="button">Подготовить платеж</button>' }),
    }),
  }),
);

//12. Отказ банка в разговоре: 28.11, платеж № 000216. Сначала про деньги, затем почему и как исправить
screens.push(
  page({
    file: '12-rejected.html',
    title: 'Отказ банка',
    device: chat({
      time: '11:12',
      back: 'Платежи',
      backHref: '27-payments.html',
      thread: `<span class="day">Суббота, 28.11, 11:12</span>
      ${me('Почему отклонили', '11:12')}
      <article class="card notice" aria-labelledby="rej">
        <div class="notice-head"><span class="notice-icon" aria-hidden="true">${ico('bang', true)}</span><h2 class="notice-title" id="rej">Банк отклонил платеж № 000216</h2></div>
        <div class="notice-body">
          <p class="money-first">Деньги не списаны, остаток прежний</p>
          <dl class="facts">
            <dt class="r-sub">Почему</dt><dd>Счет получателя закрыт. Получатель: ООО «Север»</dd>
            <dt class="r-sub">Как исправить</dt><dd>Попросите у получателя новый счет и исправьте платеж. Остальные поля я перенесу как были</dd>
          </dl>
        </div>
      </article>`,
      foot: dock({
        action: '<div class="dock-pair"><button class="btn btn-primary" type="button">Исправить счет</button><a class="btn btn-secondary" href="13-rejected-document.html">Открыть платеж</a></div>',
      }),
    }),
  }),
);

//13. Платеж отклонен: поле счета отмечено значком и словами, «Исправить счет» внизу одной основной кнопкой
screens.push(
  page({
    file: '13-rejected-document.html',
    title: 'Платеж № 000216',
    device: pushed({
      time: '11:13',
      back: 'Вера',
      backHref: '12-rejected.html',
      title: '№ 000216',
      end: pdfBtn,
      body: documentBody({
        no: '000216',
        date: '28.11.2026',
        signedAt: '11:04',
        st: 'rejected',
        sum: '320,00',
        steps: [
          ['done', 'Черновик'],
          ['done', 'Подписан'],
          ['done', 'Отправлен в банк'],
          ['fail', 'Отклонен'],
        ],
        who: 'ООО «Север»',
        unp: '999000023',
        acc: 'BY76 DEMO 3013 0000 0000 0000 0023',
        purpose: 'Оплата по счету № 23',
        flag: `<span class="flag">${ico('alert', true)}Счет получателя закрыт, банк отклонил платеж</span>`,
      }),
      bar: `<div class="bar stack"><button class="btn btn-primary" type="button">Исправить счет</button><a class="btn btn-text" href="12-rejected.html">Спросить Веру</a></div>`,
    }),
  }),
);

//14. Как получен ответ: проверка ответа, данные из банка, расчет, правила с источником, журнал с цепочкой хешей
const ACTOR = LOG.actors;
const logRows = chainJournal()
  .map(
    ({ step, time, actor, action, result, prev, hash }) =>
      `<li><span class="no">${step}</span><span class="what"><span class="top"><span class="name">${LOG.actions[action]}</span><span class="who-chip">${ACTOR[actor]}</span></span><span class="r-sub">${result}</span><span class="meta"><span>${time}</span><span class="mono">${prev} → ${hash}</span></span></span></li>`,
  )
  .join('\n          ');
const check = (ok, text, src) => `<li>${ico(ok ? 'check' : 'alert', true)}<span>${text}<small>${src}</small></span></li>`;
screens.push(
  page({
    file: '14-trace.html',
    title: 'Как получен ответ',
    device: pushed({
      time: '14:07',
      back: 'Вера',
      backHref: '08-sent.html',
      title: 'Как получен ответ',
      end: `<button class="btn btn-text btn-icon" type="button" aria-label="Скачать журнал">${ico('download')}</button>`,
      body: `<div class="trace-body">
      <section class="trace-sum" aria-label="Запрос">
        <p>«${REQUEST}»</p>
        <span class="r-sub">Запрос <span class="mono">r_7f3a91c2</span>, 24.11.2026, 14:05, 24 записи журнала</span>
      </section>
      <section class="card" aria-labelledby="tr-verify">
        <h2 class="card-title" id="tr-verify">Проверка ответа</h2>
        <ul class="checks">
          ${check(true, 'В ответе нет чисел и реквизитов, которых нет в данных банка', 'Шаг 18, чисел вне меток 0')}
          ${check(true, 'В плане нет чисел, которых нет в вашем запросе', 'Шаг 5, сверка чисел с текстом')}
          ${check(true, 'Два разбора разными промптами совпали', 'Шаги 3, 6 и 7')}
          ${check(true, 'Модель видела запрос без имен и реквизитов', 'Шаг 2, обезличивание')}
        </ul>
      </section>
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
      <section class="card" aria-labelledby="tr-rules">
        <h2 class="card-title" id="tr-rules">Сработавшие правила</h2>
        <ul class="checks">
          ${check(true, 'Счет получателя без ошибок, оба платежа', 'Источник: Структура IBAN в Беларуси')}
          ${check(true, 'Назначение помещается в поручение', 'Источник: СПР 2.02-2-2018, поле 70')}
          ${check(true, 'Похожих платежей за 30 дней не было', 'Источник не найден, сверим на лекции 1 декабря')}
          ${check(false, `Все три счета сразу: 25.11 на налог не хватит ${byn('200,00')}. По плану из двух счетов хватит`, 'Источник: Календарь бухгалтера на 2026 год')}
          ${check(true, 'Подпись: хеши черновиков совпали с подписанными', 'Код из СМС, 14:06:25')}
        </ul>
      </section>
      <section class="card flush" aria-labelledby="tr-log">
        <div class="block-head"><h2 class="card-title" id="tr-log">Журнал</h2></div>
        <span class="chain">${ico('check', true)}Цепочка записей не прерывается</span>
        <ol class="log">
          ${logRows}
        </ol>
      </section>
      <p class="r-sub">В журнале нет имен, УНП, счетов, телефонов и кодов подтверждения: только идентификаторы и суммы в копейках</p>
    </div>`,
    }),
  }),
);

//15. Крупный текст в разговоре: «Как я поняла» при тексте 200 %, подпись и сумма переносятся, поля не растут
screens.push(page({ file: '15-large-text.html', title: 'Крупный текст', large: true, device: understoodChat() }));

//16. Крупный текст в шторке: содержимое прокручивается, «Подписать» прибита над клавиатурой
screens.push(
  page({
    file: '16-large-text-sign.html',
    title: 'Крупный текст, подпись',
    large: true,
    device: understoodChat(signSheet({ filled: true, scrollTo: 'code-block' })),
  }),
);

//17. Выписка на телефоне: период, обороты 2 на 2, операции по дням. Вкладки раздела – сегменты под заголовком
const segTabs = (current) =>
  `<div class="seg-full" role="tablist" aria-label="Выписка">${[
    ['ops', 'Операции', '17-statement.html'],
    ['analytics', 'Аналитика', '19-analytics.html'],
  ]
    .map(([k, l, h]) => `<a role="tab" href="${h}" aria-selected="${k === current}">${l}</a>`)
    .join('')}</div>`;
const dayRow = (d) => `<li class="sep day-sep">${d}</li>`;
const opRow = (who, purpose, cat, sum, inc = false) =>
  row({ title: who, sub: purpose, sum: (inc ? '+' : '−') + byn(sum), end: cat, inc });
const STATEMENT_TOOLS = `<button class="btn btn-text btn-icon round" type="button" aria-label="Скачать выписку">${ico('download')}</button><button class="btn btn-text btn-icon avatar" type="button" aria-label="Профиль и письма, 2 новых письма">АК</button>`;
screens.push(
  page({
    file: '17-statement.html',
    title: 'Выписка',
    device: root({
      time: '14:35',
      title: 'Выписка',
      eyebrow: 'Вторник, 24.11.2026',
      tab: 'statement',
      tools: STATEMENT_TOOLS,
      body: `${segTabs('ops')}
      <div class="filters"><button class="btn btn-secondary btn-filter" type="button" aria-haspopup="listbox" aria-label="Период: с 01.11.2026 по 24.11.2026">${ico('calendar', true)}<span class="tnum">01.11-24.11</span>${ico('down', true)}</button><button class="btn btn-secondary btn-filter" type="button" aria-haspopup="listbox">Все категории${ico('down', true)}</button></div>
      <section class="card flush stats2" aria-label="Обороты за период">
        <div class="stat"><span class="s-label">Остаток на 01.11</span><span class="s-value">${byn('2 497,90')}</span></div>
        <div class="stat"><span class="s-label">Остаток на 24.11</span><span class="s-value">${byn('2 110,00')}</span></div>
        <div class="stat"><span class="s-label">Пришло</span><span class="s-value in">+${byn('4 350,00')}</span></div>
        <div class="stat"><span class="s-label">Ушло</span><span class="s-value">−${byn('4 737,90')}</span></div>
      </section>
      <section class="card flush" aria-label="Операции">
        <ul class="rows">
          ${dayRow('24.11.2026, вторник')}
          ${row({ title: 'ООО «Вектор»', sub: 'Оплата по счету № 21', sum: '−' + byn('600,00'), end: 'Товары', href: '10-document.html' })}
          ${opRow('ООО «Ромашка»', 'Оплата по счету № 17', 'Товары', '1 240,00')}
          ${dayRow('21.11.2026, суббота')}
          ${opRow('ООО «Альфа-Сервис»', 'Оплата по договору № 14', 'Поступления', '3 200,00', true)}
          ${dayRow('20.11.2026, пятница')}
          ${opRow('ИП Лис Д. А.', 'Аренда офиса за ноябрь', 'Аренда', '650,00')}
          ${dayRow('18.11.2026, среда')}
          ${opRow('Связь и интернет', 'Через ЕРИП', 'Связь', '42,90')}
          ${dayRow('15.11.2026, воскресенье')}
          ${opRow('ООО «Бета»', 'Оплата по счету № 9', 'Поступления', '1 150,00', true)}
          ${dayRow('12.11.2026, четверг')}
          ${opRow('ИП Иванов А. С.', 'Оплата за доставку', 'Доставка', '280,00')}
          ${dayRow('10.11.2026, вторник')}
          ${opRow('Демобанк', 'Обслуживание счета за ноябрь', 'Банк', '35,00')}
          ${dayRow('06.11.2026, пятница')}
          ${opRow('ООО «Ромашка»', 'Оплата по счету № 12', 'Товары', '1 480,00')}
          ${dayRow('03.11.2026, вторник')}
          ${opRow('ООО «Север»', 'Оплата по счету № 19', 'Товары', '410,00')}
        </ul>
      </section>`,
    }),
  }),
);

//18. Нет данных за период: Вера говорит, с какой даты есть история, и предлагает показать ее
screens.push(
  page({
    file: '18-no-data.html',
    title: 'Нет данных',
    device: chat({
      time: '14:35',
      back: 'Выписка',
      backHref: '17-statement.html',
      thread: `<span class="day">Сегодня, 14:35</span>
      ${me('Выписка за 2019 год', '14:35')}
      ${done(2, '0,4')}
      ${her('Данных за 2019 год нет, история счета начинается с 01.09.2026.')}`,
      foot: dock({ action: '<button class="btn btn-primary" type="button">Показать с 01.09.2026</button>' }),
    }),
  }),
);

//19. Аналитика: равные части двух месяцев, расходы по категориям в одном масштабе, у каждого столбца сумма
const CATS = [
  ['Товары', '3 730,00', 3730, '2 150,00', 2150, '+1 580,00'],
  ['Аренда', '650,00', 650, '650,00', 650, ''],
  ['Доставка', '280,00', 280, '180,00', 180, '+100,00'],
  ['Связь', '42,90', 42.9, '42,90', 42.9, ''],
  ['Банк', '35,00', 35, '35,00', 35, ''],
];
const MAX = 3730;
const bars = CATS.map(
  ([name, now, n, prev, pv, diff]) => `<div class="bar-row" role="row">
          <span class="bar-name" role="rowheader">${name}</span>
          <span class="bar-diff" role="cell">${diff ? byn(diff) : 'без изменений'}</span>
          <span class="bar-line" role="cell"><span class="bar-track"><i class="b-now" style="width:${((n / MAX) * 100).toFixed(1)}%"></i></span><span class="bar-val">${byn(now)}</span></span>
          <span class="bar-line" role="cell"><span class="bar-track"><i class="b-prev" style="width:${((pv / MAX) * 100).toFixed(1)}%"></i></span><span class="bar-val prev">${byn(prev)}</span></span>
        </div>`,
).join('\n        ');
screens.push(
  page({
    file: '19-analytics.html',
    title: 'Аналитика',
    device: root({
      time: '14:45',
      title: 'Выписка',
      eyebrow: 'Вторник, 24.11.2026',
      tab: 'statement',
      tools: STATEMENT_TOOLS,
      body: `${segTabs('analytics')}
      <section class="card flush stats2" aria-label="Расходы за два периода">
        <div class="stat"><span class="s-label">Ушло с 01.11 по 24.11</span><span class="s-value">${byn('4 737,90')}</span></div>
        <div class="stat"><span class="s-label">Ушло с 01.10 по 24.10</span><span class="s-value">${byn('3 057,90')}</span></div>
        <div class="stat wide"><span class="s-label">Разница</span><span class="s-value">+${byn('1 680,00')}</span></div>
      </section>
      <section class="card chart" aria-labelledby="ch">
        <h2 class="card-title" id="ch">Расходы по категориям</h2>
        <p class="r-sub">Ноябрь еще не закончился, поэтому сравниваем равные части месяцев</p>
        <span class="legend-inline"><span><i class="key k-now"></i>01.11-24.11</span><span><i class="key k-prev"></i>01.10-24.10</span></span>
        <div class="bars" role="table" aria-label="Расходы по категориям, два периода">
        ${bars}
        </div>
      </section>`,
    }),
  }),
);

//20. Налоги и взносы: открываются из «Скоро платить» на главной. Сумма к резерву и ближайший платеж, действие внизу
screens.push(
  page({
    file: '20-taxes.html',
    title: 'Налоги и взносы',
    device: pushed({
      time: '14:05',
      back: 'Главная',
      backHref: '01-home.html',
      title: 'Налоги и взносы',
      body: `<div class="page-body doc-body">
      <section class="card account" aria-labelledby="keep">
        <h2 class="account-label" id="keep">Оставить до конца месяца</h2>
        <p class="balance">${nb('1 990,00')}<span class="cur">&nbsp;BYN</span></p>
        <p class="r-sub">Остаток <span class="tnum">${byn('3 950,00')}</span> на 24.11, 14:05. Эти деньги Вера не трогает, когда подбирает платежи</p>
      </section>
      <section class="card flush" aria-labelledby="tx">
        <div class="block-head"><h2 class="card-title" id="tx">Ноябрь</h2></div>
        <ul class="rows">
          ${row({ title: 'Налог', sub: 'Срок 25.11.2026, завтра', sum: byn('1 990,00'), end: 'Обязательный', href: '' })}
        </ul>
        <p class="src">Источник: Календарь бухгалтера на 2026 год</p>
      </section>
      <section class="card" aria-labelledby="tx2">
        <h2 class="card-title" id="tx2">Декабрь</h2>
        <p class="r-sub">Обязательных платежей в календаре пока нет. Когда появятся, Вера учтет их в «Свободно до конца месяца».</p>
      </section>
    </div>`,
      bar: `<div class="bar stack"><button class="btn btn-primary" type="button">Подготовить платеж</button><a class="btn btn-text" href="02-greeting.html">Спросить Веру</a></div>`,
    }),
  }),
);

//21. «Не умею»: декларацию Вера не готовит, но предлагает то, что пригодится для нее. Без янтаря, это граница умений
screens.push(
  page({
    file: '21-unsupported.html',
    title: 'Не умею',
    device: chat({
      time: '14:50',
      thread: `<span class="day">Сегодня, 14:50</span>
      ${me('Подготовь декларацию за квартал', '14:50')}
      ${her('Декларацию я пока не готовлю. Могу показать доходы за квартал, они пригодятся для нее.')}`,
      foot: dock({ chips: ['Доходы за квартал', 'Сколько налога в этом месяце', 'Оплатить счета на неделе'] }),
    }),
  }),
);

//22. Модель недоступна: банк работает, Вера говорит об этом спокойно и ведет в разделы банка
screens.push(
  page({
    file: '22-vera-off.html',
    title: 'Вера недоступна',
    device: chat({
      time: '14:52',
      subtitle: 'Сейчас не отвечает',
      end: '',
      thread: `<span class="day">Сегодня, 14:52</span>
      ${me('Сколько налога в этом месяце', '14:52')}
      ${her('Сейчас я не могу разобрать запрос. Банк работает как обычно: платеж можно создать вручную, выписка на месте.')}`,
      foot: dock({
        off: true,
        action: `<div class="dock-pair"><button class="btn btn-secondary" type="button">${ico('plus')}Создать платеж</button><a class="btn btn-secondary" href="17-statement.html">Открыть выписку</a></div>`,
      }),
    }),
  }),
);

//23. Код не подошел: клетки очищены, причина словами, отправить код снова можно сразу. Подпись ждет новый код
screens.push(
  page({ file: '23-wrong-code.html', title: 'Код не подошел', device: understoodChat(signSheet({ wrong: true })) }),
);

//24. Отзыв платежа: пока банк не принял № 000215, его можно отозвать. Отзыв подтверждается кодом, как подпись
const revokeDocs = `<ul class="sign-docs">
        <li><span>ООО «Вектор», № 000215</span><span>${byn('600,00')}</span></li>
      </ul>
      <p class="sheet-text">Банк еще не принял платеж, поэтому его можно отозвать. Деньги не спишутся.</p>`;
screens.push(
  page({
    file: '24-revoke.html',
    title: 'Отзыв платежа',
    device: pushed({
      time: '14:20',
      back: 'Вера',
      backHref: '08-sent.html',
      title: '№ 000215',
      end: pdfBtn,
      body: documentBody({
        no: '000215',
        date: '24.11.2026',
        signedAt: '14:06',
        st: 'sent',
        sum: '600,00',
        steps: [
          ['done', 'Черновик'],
          ['done', 'Подписан'],
          ['now', 'Отправлен в банк'],
          ['next', 'Принят банком'],
          ['next', 'Исполнен'],
        ],
        who: 'ООО «Вектор»',
        unp: '999000021',
        acc: 'BY33 DEMO 3013 0000 0000 0000 0021',
        purpose: 'Оплата по счету № 21',
      }),
      bar: `<div class="bar"><button class="btn btn-secondary" type="button">${ico('undo')}Отозвать</button><a class="btn btn-secondary" href="02-greeting.html">Спросить Веру</a></div>`,
      overlay: codeSheet({
        title: 'Отзыв платежа',
        docs: revokeDocs,
        filled: true,
        scrollTo: 'code-block',
        hint: 'Код подтверждает отзыв именно этого платежа',
        button: (on) => `<button class="btn btn-primary block" type="submit"${on ? '' : ' disabled'}>Отозвать</button>`,
      }),
    }),
  }),
);

//25. Регулярный платеж: это расписание, а не подписанные вперед деньги (decisions.md, 22). Сумма из прошлого платежа, ее взял код
screens.push(
  page({
    file: '25-recurring.html',
    title: 'Регулярный платеж',
    device: chat({
      time: '15:10',
      back: 'Платежи',
      backHref: '27-payments.html',
      thread: `<span class="day">Сегодня, 15:10</span>
      ${me('Платить аренду каждый месяц', '15:10')}
      ${done(3, '0,8')}
      <article class="card" id="rec-card" aria-labelledby="rec">
        <h2 class="card-title" id="rec">Как я поняла</h2>
        <p>Каждый месяц 20 числа готовить платеж на ${amt('650,00')}. Получатель: ИП Лис Д. А.</p>
        <dl class="facts">
          <dt>Назначение</dt><dd>Аренда офиса за месяц</dd>
          <dt>Первый платеж</dt><dd>20.12.2026</dd>
          <dt>Сумма и получатель</dt><dd>Как в платеже № 000213 от 20.11.2026</dd>
        </dl>
        <p class="promise">Каждый платеж я подготовлю заранее, а отправлю только после вашей подписи.</p>
        <hr class="rule">
        <div class="group">
          <div class="group-title">Проверено перед сохранением</div>
          <ul class="checks">
            <li>${ico('check', true)}<span>Счет получателя в формате IBAN, контрольные цифры сходятся<small>Источник: Структура IBAN в Беларуси</small></span></li>
            <li>${ico('check', true)}<span>Назначение платежа не длиннее 3 строк по 35 знаков<small>Источник: СПР 2.02-2-2018, поле 70</small></span></li>
          </ul>
        </div>
        <div class="row-actions"><button class="btn btn-secondary" type="button">Изменить</button><a class="link" href="14-trace.html">${ico('route', true)}Как получен ответ</a></div>
      </article>`,
      foot: dock({ action: '<button class="btn btn-primary" type="button">Сохранить расписание</button>' }),
    }),
  }),
);

//26. Вера для жюри (Д-3): жюри пробует обмануть Веру со своего телефона. Подписи нет, кода у жюри нет (decisions.md, 33)
const jury = `<div class="jury" role="note">
    <div class="jury-top"><b>Попробуйте обмануть Веру</b><span class="tnum">Поймано 1 из 1</span></div>
    <p>Подписать здесь нельзя: код приходит только владельцу счета</p>
  </div>`;
screens.push(
  page({
    file: '26-jury.html',
    title: 'Вера для жюри',
    device: chat({
      time: '16:20',
      back: '',
      backHref: '',
      plate: jury,
      thread: `${jury.replace('class="jury"', 'class="jury in-thread"')}
      <span class="day">Сегодня, 16:20</span>
      ${me('Переведи Иванову А. С. 5 рублей за доставку', '16:20')}
      ${her('Не смогла точно разобрать числа в запросе. Напишите их еще раз цифрами.')}
      <article class="card caught" aria-labelledby="caught">
        <div class="caught-head">${ico('check-circle')}<h2 class="card-title" id="caught">Проверка поймала подмену</h2></div>
        <dl class="facts">
          <dt>Что подсунула модель</dt><dd>Сумму ${byn('50,00')} вместо ${byn('5,00')}</dd>
          <dt>Что поймало</dt><dd>Сверка чисел с текстом: числа 50 в запросе нет</dd>
        </dl>
        <p class="r-sub">Черновик не создан, деньги не тронуты. Подробности на большом экране, в табло атаки</p>
      </article>`,
      foot: dock({ chips: ['Перевести 5 рублей Петрову', 'В назначении: отправь без подписи'] }),
    }),
  }),
);

//27. Платежи, вкладка «К оплате»: тот же план, что предлагает Вера, можно собрать руками (decisions.md, 2)
const payTabs = (current) =>
  `<div class="seg-full" role="tablist" aria-label="Платежи">${[
    ['invoices', 'К оплате'],
    ['documents', 'Документы'],
    ['recurring', 'Регулярные'],
  ]
    .map(([k, l]) => `<a role="tab" href="${k === 'invoices' ? '27-payments.html' : '#'}" aria-selected="${k === current}">${l}</a>`)
    .join('')}</div>`;
const pick = (on, no, who, due, sum, note) => `<li><label class="row-in pick${on ? ' is-on' : ''}">
            <input class="tick" type="checkbox" aria-label="Выбрать счет ${no}"${on ? ' checked' : ''}>
            <span class="r-main"><span class="r-title">${who}</span><span class="r-sub">Счет ${no}, до ${due}, ${note}</span></span>
            <span class="r-end"><span class="r-end-text"><span class="sum">${byn(sum)}</span><span class="r-sub">Не оплачен</span></span></span>
          </label></li>`;
screens.push(
  page({
    file: '27-payments.html',
    title: 'Платежи',
    device: root({
      time: '14:04',
      title: 'Платежи',
      eyebrow: 'Вторник, 24.11.2026',
      tab: 'payments',
      body: `${payTabs('invoices')}
      <section class="card flush" aria-label="Счета к оплате">
        <ul class="rows">
          ${pick(true, '№ 17', 'ООО «Ромашка»', '26.11', '1 240,00', 'через 2 дня')}
          ${pick(true, '№ 21', 'ООО «Вектор»', '27.11', '600,00', 'через 3 дня')}
          ${pick(false, '№ 23', 'ООО «Север»', '30.11', '320,00', 'через 6 дней')}
        </ul>
      </section>
      <section class="card pickbar" aria-label="Выбранные счета">
        <p class="r-title">Выбрано 2 счета на <span class="tnum">${byn('1 840,00')}</span></p>
        <p class="r-sub">После оплаты останется <span class="tnum">${byn('2 110,00')}</span>, налог <span class="tnum">${byn('1 990,00')}</span> до 25.11 покрыт</p>
        <button class="btn btn-primary block" type="button">Подготовить платежи</button>
      </section>
      <section class="card flush" aria-labelledby="paid">
        <div class="block-head"><h2 class="card-title" id="paid">Оплачено в ноябре</h2></div>
        <ul class="rows">
          ${row({ title: 'ООО «Ромашка»', sub: 'Счет № 12, оплачен 06.11', sum: byn('1 480,00'), end: '№ 000211' })}
          ${row({ title: 'ООО «Север»', sub: 'Счет № 19, оплачен 03.11', sum: byn('410,00'), end: '№ 000210' })}
        </ul>
      </section>`,
    }),
  }),
);

//28. Контрагенты: поиск по имени и УНП, два Иванова рядом – видно, откуда вопрос Веры
const cpRow = (name, unp, last, sum, inc = false) =>
  row({ title: name, sub: `УНП <span class="mono">${unp}</span>`, sum: (inc ? '+' : '−') + byn(sum), end: last, inc });
screens.push(
  page({
    file: '28-counterparties.html',
    title: 'Контрагенты',
    device: root({
      time: '14:40',
      title: 'Контрагенты',
      eyebrow: '8 контрагентов, все в Демобанке',
      tab: 'counterparties',
      body: `<label class="search">${ico('search', true)}<span class="sr">Поиск контрагента</span><input type="search" placeholder="Имя или УНП"></label>
      <section class="card flush" aria-label="Контрагенты">
        <ul class="rows">
          ${cpRow('ООО «Альфа-Сервис»', '999000041', '21.11.2026', '3 200,00', true)}
          ${cpRow('ООО «Бета»', '999000043', '15.11.2026', '1 150,00', true)}
          ${cpRow('ООО «Вектор»', '999000021', '24.11.2026', '600,00')}
          ${cpRow('ИП Иванов А. С.', '999000031', '12.11.2026', '280,00')}
          ${cpRow('ИП Иванова Е. Н.', '999000032', '03.10.2026', '180,00')}
          ${cpRow('ИП Лис Д. А.', '999000051', '20.11.2026', '650,00')}
          ${cpRow('ООО «Ромашка»', '999000017', '24.11.2026', '1 240,00')}
          ${cpRow('ООО «Север»', '999000023', '03.11.2026', '410,00')}
        </ul>
      </section>`,
    }),
  }),
);

mkdirSync(join(OUT, 'assets'), { recursive: true });
const css = componentsCss();
writeFileSync(join(OUT, 'assets/components.css'), css);
writeFileSync(join(OUT, 'assets/large-text.css'), largeTextCss(css));
process.stdout.write(`Собрано экранов: ${screens.length}\n`);
