//собирает макеты пяти ходов (AGENTS.md, раздел 6) в docs/design/screens/moves/
//настоящее поручение, смена банка, прогноз денег, ход выполнения. Живую атаку покажем иначе, сценарий решаем отдельно.
//Оболочка банка и компоненты те же, что у компьютера (desktop-shell.mjs, screens-lib.mjs), цифры из сида
//запуск: npm run design:screens:moves
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  ROOT,
  sprite,
  nb,
  byn,
  ico,
  amt,
  status,
  ACCOUNT,
  ACCOUNT_GLASS,
  accountGlow,
  LOG,
  chainJournal,
} from './screens-lib.mjs';
import { createShell } from './desktop-shell.mjs';

const OUT = join(ROOT, 'docs/design/screens/moves');
const { appbar, foot, vera, page, me, her, after, done } = createShell({
  out: OUT,
  link: '../desktop/',
  assets: '../desktop/assets/',
  css: ['assets/moves.css'],
});

//служебный экран демо без меню банка: панель демо открывается по своему адресу (decisions.md, 31)
function stagePage({ file, title, body }) {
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
<link rel="stylesheet" href="../desktop/assets/components.css">
<link rel="stylesheet" href="../desktop/assets/screens.css">
<link rel="stylesheet" href="assets/moves.css">
<script src="../desktop/assets/screens.js"></script>
</head>
<body>
${sprite()}
${body}
</body>
</html>
`;
  writeFileSync(join(OUT, file), nbsp(html));
  return file;
}
//те же правила переноса, что у экранов банка: номер, инициалы и число со словом не разрываются
const nbsp = (html) =>
  html
    .replace(/№ /g, '№&nbsp;')
    .replace(/([А-Я]\.) ([А-Я]\.)/g, '$1&nbsp;$2')
    .replace(/(\d) ([а-я])/g, '$1&nbsp;$2');

const REQUEST = 'Оплати счета на этой неделе, но чтобы хватило на налог';
const screens = [];

//1. Настоящее поручение: поля по СПР 2.02-2-2018 с номерами, у каждого проверка и источник. Проверки можно скрыть
const check = (title, src, muted = false) =>
  `<div class="spr-check${muted ? ' muted' : ''}">${ico(muted ? 'draft' : 'check-circle', true)}<p><b>${title}</b><span>${src}</span></p></div>`;
const sprRow = (tag, label, value, chk = '') =>
  `<div class="spr-row${chk && !chk.includes('muted') ? ' is-checked' : ''}"><span class="tag">${tag}</span><div><span class="spr-label">${label}</span><div class="spr-value">${value}</div></div>${chk || '<span></span>'}</div>`;
const SPR = 'СПР 2.02-2-2018, таблица 5.1';
//поля сгруппированы, как их читает человек: сам документ, кто платит, кому, за что
const sprGroup = (name) => `<div class="spr-group" role="row">${name}</div>`;
const documentCard = `<article class="card flush" aria-labelledby="doc">
        <div class="block-head"><div><h2 class="card-title" id="doc">Платежное поручение № 000215</h2><span class="r-sub">от 23.11.2026, подписано в 14:06, исполнено в 14:52</span></div>${status('executed')}</div>
        <div class="doc-summary">
          <span class="ok-pill">${ico('check-circle', true)}8 проверок из 8 пройдены до подписи</span>
          <ol class="path" aria-label="Путь платежа"><li class="done"><span class="pd"></span>Черновик</li><li class="done"><span class="pd"></span>Подписан</li><li class="done"><span class="pd"></span>Отправлен в банк</li><li class="done"><span class="pd"></span>Принят банком</li><li class="ok" aria-current="step"><span class="pd"></span>Исполнен</li></ol>
        </div>
        <div class="spr" role="table" aria-label="Поля платежного поручения">
          ${sprGroup('Документ')}
          ${sprRow('21', 'Референс операции', '<span class="mono">000215</span>', check('Формат 16x', `${SPR}, поле 21`))}
          ${sprRow('32B', 'Сумма и код валюты', `<span class="big">${byn('600,00')}</span> <span class="r-sub">код валюты <span class="tnum">933</span></span>`, check('Сумма из счета № 21', `${SPR}, поле 32B, формат 3a19d`))}
          ${sprGroup('Плательщик')}
          ${sprRow('50K', 'Плательщик', `<span class="mono">${ACCOUNT}</span><br>УНП <span class="mono">999000001</span>, ИП Котова А. В.`, check('Счет в формате IBAN, контрольные цифры сходятся', 'Структура IBAN в Беларуси, раздел 4'))}
          ${sprRow('52D', 'Банк плательщика', 'Демобанк, БИК <span class="mono">DEMOBY2X</span>', check('БИК есть в справочнике', 'Справочник БИК банков, демо-запись'))}
          ${sprGroup('Получатель')}
          ${sprRow('59', 'Бенефициар', '<span class="mono">BY33 DEMO 3013 0000 0000 0000 0021</span><br>УНП <span class="mono">999000021</span>, ООО «Вектор»', check('Счет в формате IBAN, УНП из 9 цифр', 'Алгоритма контрольной цифры УНП в источниках нет, проверяем формат'))}
          ${sprRow('57D', 'Банк бенефициара', 'Демобанк, БИК <span class="mono">DEMOBY2X</span>', check('БИК есть в справочнике', 'Справочник БИК банков, демо-запись'))}
          ${sprGroup('Назначение')}
          ${sprRow('70', 'Назначение платежа', 'Оплата по счету № 21', check('1 строка из 3, 20 знаков из 35', `${SPR}, поле 70, формат 35x [3*35x]`))}
          ${sprRow('–', 'Код назначения платежа', '<span class="mono">OTHR 1 12301</span>', check('Код есть в кодификаторе', 'Кодификатор назначения платежа, приложение, 12301 «Компьютерное и серверное оборудование»'))}
          ${sprRow('26T', 'Код типа операции', '<span class="r-sub">Не заполняется: платеж не в бюджет</span>', check('Поле только для платежей в бюджет', 'СПР 2.02-2-2018, таблица 5.2', true))}
        </div>
        <p class="spr-legend"><span>${ico('check-circle', true)} Проверено алгоритмом до подписи</span><span>Номера полей и форматы – по СПР 2.02-2-2018. Стандарт описывает МТ 102, поля одиночного поручения сверим на лекции</span></p>
      </article>`;
const docMain = (tools = '') => `${appbar('Платежи', 'Понедельник, 23.11.2026, 14:53', tools)}
    <div class="content">
      <div class="toolbar-row">
        <a class="btn btn-text back" href="../desktop/07-documents.html">${ico('left', true)}Документы</a>
        <div class="doc-tools"><label class="switch"><input type="checkbox" role="switch" checked>Показать проверки</label><a class="btn btn-secondary" href="02-document-pdf.html">${ico('download')}Скачать PDF</a></div>
      </div>
      ${documentCard}
    </div>`;
const docPanel = vera({
  thread: `<span class="day">Сегодня, 14:53</span>
      ${me('Покажи поручение по счету № 21', '14:53')}
      ${done(2, '0,3')}
      ${her(`Открыла платежное поручение № 000215 на ${amt('600,00')}. Банк исполнил его в 14:52. Все поля проверены до подписи, у каждой проверки указан источник.`)}`,
  footer: foot('normal', ['Скачать PDF', 'Что уже оплачено']),
});
screens.push(
  page({
    file: '01-document.html',
    title: 'Платежное поручение',
    section: 'payments',
    main: docMain(),
    panel: docPanel,
  }),
);

//2. Скачивание: предпросмотр формы на бумаге. Лист всегда светлый, как распечатка, подписи полей – из формы СПР
const paperRow = (label, value) => `<tr><td>${label}</td><td>${value}</td></tr>`;
screens.push(
  page({
    file: '02-document-pdf.html',
    title: 'Скачать PDF',
    section: 'payments',
    main: docMain(),
    panel: docPanel,
    overlay: `<div class="overlay">
  <section class="dialog wide" role="dialog" aria-modal="true" aria-labelledby="pdf-t">
    <div class="dialog-top"><h2 id="pdf-t">Платежное поручение, PDF</h2><button class="btn btn-text" type="button">Закрыть</button></div>
    <div class="paper-wrap t-light">
      <div class="paper">
        <h3>ПЛАТЕЖНОЕ ПОРУЧЕНИЕ № 000215</h3>
        <p class="sub">от 23.11.2026</p>
        <table>
          ${paperRow('Референс операции:', '<span class="mono">000215</span>')}
          ${paperRow('Сумма:', '<b class="tnum">600,00</b>')}
          ${paperRow('Код валюты:', '<span class="tnum">933</span>')}
          ${paperRow('Плательщик:', `<span class="mono">${ACCOUNT}</span><br>УНП <span class="mono">999000001</span><br>ИП Котова А. В.`)}
          ${paperRow('Банк плательщика:', 'Демобанк, <span class="mono">DEMOBY2X</span>')}
          ${paperRow('Бенефициар:', '<span class="mono">BY33 DEMO 3013 0000 0000 0000 0021</span><br>УНП <span class="mono">999000021</span><br>ООО «Вектор»')}
          ${paperRow('Банк бенефициара:', 'Демобанк, <span class="mono">DEMOBY2X</span>')}
          ${paperRow('Назначение платежа:', 'Оплата по счету № 21')}
          ${paperRow('Код назначения платежа:', '<span class="mono">OTHR 1 12301</span>')}
        </table>
        <div class="sign"><span>Подписано кодом из СМС 23.11.2026, 14:06</span><span>Исполнено 23.11.2026, 14:52</span></div>
      </div>
    </div>
    <p class="hint">Подписи полей – как в форме воспроизведения на бумаге, СПР 2.02-2-2018, раздел 7</p>
    <button class="btn btn-primary block" type="button">${ico('download')}Скачать PDF</button>
  </section>
</div>`,
  }),
);

//3. Панель демо (Д-1): банк, режим модели, события. Справа – что меняется под капотом при смене банка
const seg = (label, items, current) =>
  `<div class="segmented seg-wide" role="tablist" aria-label="${label}">${items.map((it) => `<button type="button" role="tab" aria-selected="${it === current}">${it}</button>`).join('')}</div>`;
screens.push(
  stagePage({
    file: '03-demo-panel.html',
    title: 'Панель демо',
    body: `<div class="stage">
  <header class="stage-head">
    <div>
      <h1>Панель демо</h1>
      <p>Только для защиты, в меню банка ее нет. Каждое переключение пишется в журнал с исполнителем «Интерфейс».</p>
    </div>
    <div class="stage-tools"><span class="pill"><span class="dot" aria-hidden="true"></span>Сегодня 23.11.2026, 14:05</span></div>
  </header>
  <div class="demo">
    <section class="card" aria-label="Настройки демо">
      <div class="setting">
        <h2>Банк</h2>
        ${seg('Банк', ['Демобанк', 'Второй банк'], 'Второй банк')}
        <p>Вера работает с банком через один интерфейс BankGateway. Переключатель меняет реализацию под ним, алгоритмы Веры не меняются.</p>
        <span class="ok-line">${ico('check-circle', true)}Контрактные тесты: 9 из 9 у обеих реализаций</span>
      </div>
      <div class="setting">
        <h2>Режим модели</h2>
        ${seg('Режим модели', ['Обычный', 'Нечестный'], 'Обычный')}
        <p>Нечестный режим подсовывает неверные суммы, чужих получателей и цифры в тексте. Какая проверка поймала подмену, видно в ходе выполнения и в журнале.</p>
      </div>
      <div class="setting">
        <h2>События</h2>
        <label class="switch"><input type="checkbox" role="switch">Следующий платеж банк отклонит</label>
        <div class="card-actions"><button class="btn btn-secondary" type="button">Перейти к 28.11</button><button class="btn btn-text" type="button">Сбросить данные</button></div>
        <p>«Сбросить данные» вернет сид: остаток ${byn('3 950,00')} на 23.11, три счета, налоги до 23.11.</p>
      </div>
    </section>
    <section class="card" aria-labelledby="cmp-t">
      <h2 class="card-title" id="cmp-t">Что меняется при смене банка</h2>
      <p class="r-sub">Один и тот же остаток в двух форматах. Адаптер приводит оба к одному типу, дальше Вера работает одинаково</p>
      <div class="compare">
        <div>
          <h3>Демобанк</h3>
          <span class="r-sub">MockBankGateway, GET /accounts/acc_1/balance</span>
<pre class="code">{
  "accountId": "acc_1",
  "balance": {
    "kopecks": 395000,
    "currency": "BYN"
  },
  "asOf": "2026-11-23T14:05:03+03:00"
}</pre>
        </div>
        <div>
          <h3>Второй банк</h3>
          <span class="r-sub">HttpBankGateway, GET /v2/balances</span>
<pre class="code">{
  "iban": "BY88DEMO30130000000000000001",
  "amount": "3950.00",
  "ccy": "933",
  "date": "23.11.2026 14:05:03"
}</pre>
        </div>
        <div>
          <h3>Что получает Вера</h3>
          <span class="r-sub">Тип Balance из packages/domain</span>
<pre class="code">{
  accountId: "acc_1",
  money: {
    kopecks: 395000,
    currency: "BYN"
  },
  asOf: 23.11.2026 14:05:03
}</pre>
        </div>
      </div>
      <hr class="rule">
      <h2 class="card-title">Что видно на экране</h2>
      <ul class="checks">
        <li>${ico('check', true)}<span>Остаток, счета, ответы Веры и подпись – те же<small>Деньги в копейках, валюта и дата приведены к одному виду</small></span></li>
        <li>${ico('check', true)}<span>В шапке и в журнале появляется источник: «Данные: Второй банк»<small>Жюри видит, что ответ пришел из другого банка, а не из памяти</small></span></li>
        <li>${ico('check', true)}<span>Если второй банк не ответит, Вера скажет это словами<small>«Банк сейчас не отвечает. Ничего не отправлено, черновики сохранены»</small></span></li>
      </ul>
    </section>
  </div>
</div>`,
  }),
);

//4. Банк после смены: экран тот же, в шапке и под ответом Веры – источник данных
const sourceChip = `<span class="source-chip">${ico('arrow', true)}Данные: <b>Второй банк</b></span>`;
screens.push(
  page({
    file: '04-second-bank.html',
    title: 'Второй банк',
    section: 'home',
    main: `${appbar('Главная', 'Понедельник, 23.11.2026', sourceChip)}
    <div class="content">
      <section class="${ACCOUNT_GLASS}" aria-labelledby="acc">
        ${accountGlow}
        <div class="account-top">
          <div>
            <h2 class="account-label" id="acc">Остаток на 23.11, 14:05</h2>
            <p class="balance">${nb('3 950,00')}<span class="cur">&nbsp;BYN</span></p>
          </div>
          <div class="free">
            <span class="account-label">Свободно до конца месяца</span>
            <p class="free-sum">${byn('1 960,00')}</p>
          </div>
        </div>
        <div class="meter" role="img" aria-label="Свободно 1&nbsp;960,00 BYN, оставить на налоги 1&nbsp;990,00 BYN"><span class="m-free" style="width:49.6%"></span><span class="m-keep"></span></div>
        <div class="legend"><span><i class="key k-free"></i>Свободно <b>${byn('1 960,00')}</b></span><span><i class="key k-keep"></i>Оставить на налоги до 23.11 <b>${byn('1 990,00')}</b></span></div>
        <div class="account-foot"><span class="mono">${ACCOUNT}</span><span class="r-sub">Получено из Второго банка в 14:05:03</span></div>
      </section>
      <section class="card flush" aria-labelledby="soon">
        <div class="block-head"><h2 class="card-title" id="soon">Скоро платить</h2><span class="source-chip">Второй банк, 14:05:03</span></div>
        <ul class="rows">
          <li><span class="r-main"><span class="r-title">Налог при УСН</span><span class="r-sub">за октябрь, до 23.11, сегодня</span></span><span class="r-end"><span class="sum">${byn('1 190,00')}</span><span class="r-sub">Обязательный</span></span></li>
          <li><span class="r-main"><span class="r-title">НДС</span><span class="r-sub">за октябрь, до 23.11, сегодня</span></span><span class="r-end"><span class="sum">${byn('800,00')}</span><span class="r-sub">Обязательный</span></span></li>
          <li><span class="r-main"><span class="r-title">Счет № 17, ООО «Ромашка»</span><span class="r-sub">до 26.11</span></span><span class="r-end"><span class="sum">${byn('1 240,00')}</span><span class="r-sub">Не оплачен</span></span></li>
          <li><span class="r-main"><span class="r-title">Счет № 21, ООО «Вектор»</span><span class="r-sub">до 27.11</span></span><span class="r-end"><span class="sum">${byn('600,00')}</span><span class="r-sub">Не оплачен</span></span></li>
          <li><span class="r-main"><span class="r-title">Счет № 23, ООО «Север»</span><span class="r-sub">до 30.11</span></span><span class="r-end"><span class="sum">${byn('320,00')}</span><span class="r-sub">Не оплачен</span></span></li>
        </ul>
      </section>
      <p class="r-sub">Те же цифры, что в Демобанке: адаптер привел ответ Второго банка к типам Веры. Изменилась только подпись источника.</p>
    </div>`,
    panel: vera({
      thread: `<span class="day">Сегодня, 14:05</span>
      ${me('Сколько денег свободно', '14:05')}
      ${done(2, '0,4')}
      ${her(`На счете ${amt('3 950,00')}. Свободно до конца месяца ${amt('1 960,00')}: ${amt('1 990,00')} нужно оставить на 2 обязательных платежа, ближайший 23.11.`)}
      <p class="choice">Данные из Второго банка, 14:05:03</p>`,
      footer: foot('normal', ['Оплатить счета на неделе', 'Сколько налога в этом месяце']),
    }),
  }),
);

//5-6. Прогноз денег: «по плану Веры» и «если оплатить все сразу», сколько оставить на налог.
//Читается тремя способами: вывод в заголовке, график с подсказкой на любой день, таблица под графиком.
//Две шкалы: 30 дней для общей картины и неделя, где видны дни налога и поступления
const DAYS = 30;
const DAY0 = Date.UTC(2026, 10, 23);
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const dayDate = (i) => new Date(DAY0 + i * 86400000);
const dayLabel = (i) => {
  const d = dayDate(i);
  return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
//события по дням от 23.11, копейки. Налоги и счета уходят в один день, сегодня: срок налогов 23.11.
//Других платежей до 22.12 в календаре и счетах нет, поэтому линии дальше ровные
const OPENING = 395000;
const TAXES = 199000;
const EVENTS_PLAN = { 0: -184000 - TAXES, 5: 240000 - 32000 };
const EVENTS_ALL = { 0: -216000 - TAXES, 5: 240000 };
const NOTES = {
  0: `Налоги ${byn('1 990,00')}. Счета: по плану № 17 и № 21, все сразу еще и № 23`,
  5: `Ожидается ${byn('2 400,00')}, по плану счет № 23`,
};
const series = (events) => {
  let v = OPENING;
  return Array.from({ length: DAYS }, (_, i) => (v += events[i] || 0));
};
const PLAN = series(EVENTS_PLAN);
const ALL = series(EVENTS_ALL);
const groupDigits = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const money = (k) => {
  const v = Math.abs(k / 100)
    .toFixed(2)
    .replace('.', ',');
  const [int, frac] = v.split(',');
  return (k < 0 ? '−' : '') + byn(`${groupDigits(int)},${frac}`);
};

//карточка-выноска внутри графика: строки заданы заранее, ширина под самую длинную
function callout(x, y, w, lines) {
  const h = 18 + lines.length * 22;
  const text = lines
    .map(
      ([t, cls = ''], i) =>
        `<text class="${cls || 'body'}" x="${x + 14}" y="${y + 26 + i * 22}">${t}</text>`,
    )
    .join('');
  return `<rect class="call" x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/>${text}`;
}

//week – неделя 23.11-29.11 по дням, иначе 30 дней. Геометрия общая, отличаются шаг, подписи оси и выноски
function forecastSvg({ week = false } = {}) {
  const n = week ? 7 : DAYS;
  const W = 760;
  const H = 430;
  const L = 60;
  const R = week ? 40 : 118;
  const T = 44;
  const B = week ? 64 : 44;
  const min = -40000;
  const max = 410000;
  const dx = (W - L - R) / (week ? n : n - 1);
  //на неделе день – полоса, точка дня в ее середине. На 30 днях день – точка на оси
  const x = (i) => (week ? L + i * dx + dx / 2 : L + i * dx);
  const left = (i) => (week ? L + i * dx : x(i));
  const right = week ? L + n * dx : x(n - 1);
  const y = (k) => T + ((max - k) / (max - min)) * (H - T - B);
  const plotB = H - B;
  //платежи по счетам уходят сейчас, налог и поступление – в начале своего дня: рисуем ступенькой
  const path = (s) => {
    let d = `M${left(0)} ${y(OPENING)}V${y(s[0])}`;
    for (let i = 1; i < n; i++) if (s[i] !== s[i - 1]) d += `H${left(i)}V${y(s[i])}`;
    return d + `H${right}`;
  };
  const grid = [0, 100000, 200000, 300000, 400000]
    .map(
      (k) =>
        `<line class="${k ? 'grid' : 'zero'}" x1="${L}" x2="${right}" y1="${y(k)}" y2="${y(k)}"/><text class="axis" x="${L - 10}" y="${y(k) + 4}" text-anchor="end">${nb(groupDigits(k / 100))}</text>`,
    )
    .join('');
  const ticks = week
    ? Array.from({ length: n }, (_, i) => {
        const note = { 0: 'налоги', 5: '+2 400' }[i];
        return `<text class="axis${note ? ' strong' : ''}" x="${x(i)}" y="${plotB + 22}" text-anchor="middle">${WEEKDAYS[dayDate(i).getUTCDay()]}, ${dayLabel(i)}</text>${note ? `<text class="axis-note" x="${x(i)}" y="${plotB + 42}" text-anchor="middle">${nb(note)}</text>` : ''}`;
      }).join('')
    : [0, 7, 14, 21, 28]
        .map(
          (i) =>
            `<text class="axis" x="${x(i)}" y="${plotB + 26}" text-anchor="middle">${dayLabel(i)}</text>`,
        )
        .join('');
  //нехватка: «все сразу» ниже нуля с 23.11 до поступления 28.11, на налоги не хватает
  const hatch = `<rect class="hatch" x="${left(0)}" y="${y(0)}" width="${left(5) - left(0)}" height="${y(ALL[0]) - y(0)}"/>`;
  const band = `<rect class="later" x="${left(5)}" y="${T}" width="${right - left(5)}" height="${plotB - T}"/><text class="band-t" x="${left(5) + 12}" y="${plotB - 14}">Дальше – если деньги придут 28.11</text>`;
  //подписи начала и конца: откуда начинаем и где окажемся
  const ends = `<circle class="dot-now" cx="${left(0)}" cy="${y(OPENING)}" r="4.5"/><text class="lbl" x="${left(0) + 12}" y="${y(OPENING) + 5}">${nb('3 950,00')} сейчас</text>${
    week
      ? ''
      : `<circle class="dot-end" cx="${right}" cy="${y(PLAN[n - 1])}" r="4.5"/><text class="lbl" x="${right + 12}" y="${y(PLAN[n - 1]) + 5}">${nb('2 200,00')}</text><text class="body muted" x="${right + 12}" y="${y(PLAN[n - 1]) + 24}">в обоих</text><text class="body muted" x="${right + 12}" y="${y(PLAN[n - 1]) + 42}">вариантах</text>`
  }`;
  const c23 = week ? [x(0) + 40, y(185000)] : [x(6), y(185000)];
  const c28 = week ? [x(5) - 310, y(395000)] : [x(9), y(400000)];
  const callouts = `<g class="callouts"><line class="lead" x1="${week ? x(0) : x(0) + dx * 1.5}" y1="${y(PLAN[0]) - 3}" x2="${c23[0]}" y2="${c23[1] + 70}"/>
  ${callout(c23[0], c23[1], 270, [
    [`23.11, налоги ${nb('1 990,00')} BYN`, 'lbl'],
    [`По плану останется ${nb('120,00')} BYN`],
    ['! Если оплатить все сразу, не', 'warn'],
    [`хватит ${nb('200,00')} BYN`, 'warn'],
  ])}
  <line class="lead" x1="${left(5) + 4}" y1="${y(PLAN[5]) - 4}" x2="${week ? c28[0] + 270 : c28[0]}" y2="${c28[1] + 70}"/>
  ${callout(c28[0], c28[1], 270, [
    [`28.11 ожидается +${nb('2 400,00')} BYN`, 'lbl'],
    ['По плану в этот день оплатить'],
    ['счет № 23'],
    ['Если оплата задержится, линии', 'muted'],
    ['будут ниже', 'muted'],
  ])}</g>`;
  //слой наведения: вертикаль и две точки, их двигает assets/forecast.js
  const hover = `<g class="hover" aria-hidden="true"><line class="hover-line" x1="0" x2="0" y1="${T}" y2="${plotB}"/><circle class="hover-all" r="5" cx="0" cy="0"/><circle class="hover-plan" r="5" cx="0" cy="0"/></g><rect class="hit" x="${L}" y="${T}" width="${right - L}" height="${plotB - T}"/>`;
  const points = {
    vb: W,
    x: Array.from({ length: n }, (_, i) => +x(i).toFixed(1)),
    y: {
      plan: PLAN.slice(0, n).map((v) => +y(v).toFixed(1)),
      all: ALL.slice(0, n).map((v) => +y(v).toFixed(1)),
    },
    days: Array.from(
      { length: n },
      (_, i) => `${WEEKDAYS[dayDate(i).getUTCDay()]}, ${dayLabel(i)}`,
    ),
    plan: PLAN.slice(0, n),
    all: ALL.slice(0, n),
    reserve: [0],
    notes: Array.from({ length: n }, (_, i) => NOTES[i] || ''),
  };
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="fc fc-d">
  <desc id="fc-d">По плану Веры 23.11 после налогов и двух счетов остается 120,00 BYN. Если оплатить все сразу, 23.11 на налоги не хватает 200,00 BYN. 28.11 ожидается поступление 2 400,00 BYN, после него в обоих вариантах 2 200,00 BYN. Те же числа в таблице под графиком.</desc>
  <defs><pattern id="hatch${week ? 'w' : ''}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="hatch-bg" width="6" height="6"/><line class="hatch-line" x1="0" y1="0" x2="0" y2="6"/></pattern></defs>
  ${band}
  <text class="axis unit" x="${L - 10}" y="${T - 18}" text-anchor="end">BYN</text>
  ${grid}${ticks}
  ${hatch.replaceAll('class="hatch"', `class="hatch" fill="url(#hatch${week ? 'w' : ''})"`)}
  <path class="alt" d="${path(ALL)}"/>
  <path class="plan" d="${path(PLAN)}"/>
  ${ends}
  ${callouts}
  ${hover}
</svg>`;
  return `<div class="forecast" tabindex="0" aria-describedby="fc-help" data-points='${JSON.stringify(points)}'>${svg}<div class="tip" role="status" hidden></div></div>
        <p class="r-sub" id="fc-help">Наведите на график или нажмите на него и листайте дни стрелками: подсказка покажет остаток обоих вариантов и разницу.</p>`;
}
const frow = (i, when, what) => {
  const diff = PLAN[i] - ALL[i];
  return `<tr${ALL[i] < 0 ? ' class="is-short"' : ''}><td class="tnum">${when}</td><td>${what}</td><td class="num">${money(PLAN[i])}</td><td class="num${ALL[i] < 0 ? ' neg' : ''}">${ALL[i] < 0 ? '! ' : ''}${money(ALL[i])}</td><td class="num">${diff ? '+' + money(diff) : 'одинаково'}</td></tr>`;
};
const forecastPage = ({ file, week }) =>
  page({
    file,
    title: week ? 'Прогноз денег, неделя' : 'Прогноз денег',
    section: 'home',
    main: `${appbar('Прогноз денег', 'Понедельник, 23.11.2026, 14:06', '')}
    <div class="content">
      <a class="btn btn-text back" href="../desktop/04-understood.html">${ico('left', true)}Как я поняла</a>
      <section class="card flush stats three" aria-label="Данные из банка для прогноза" style="padding:0">
        <div class="stat"><span class="s-label">Остаток на 23.11, 14:05</span><span class="s-value">${byn('3 950,00')}</span></div>
        <div class="stat"><span class="s-label">Налоги до 23.11</span><span class="s-value">${byn('1 990,00')}</span></div>
        <div class="stat"><span class="s-label">Ожидается 28.11</span><span class="s-value in">+${byn('2 400,00')}</span></div>
      </section>
      <section class="card chart-card" aria-labelledby="fc">
        <div class="chart-top">
          <div><h2 class="card-title" id="fc">По плану Веры налоги оплачены в срок, а к 28.11 остаток в обоих вариантах одинаковый</h2><p class="r-sub">${week ? 'Остаток на конец дня, 23.11-29.11' : 'Остаток на 30 дней, 23.11-22.12'}. Считает алгоритм по данным банка</p></div>
          <div class="segmented" role="tablist" aria-label="Период прогноза"><a role="tab" href="05-forecast.html" aria-selected="${!week}">30 дней</a><a role="tab" href="06-forecast-week.html" aria-selected="${week}">Неделя</a></div>
        </div>
        <div class="chart-legend"><span><i class="swatch" aria-hidden="true"></i>По плану Веры</span><span><i class="swatch alt" aria-hidden="true"></i>Если оплатить все сразу</span><span class="minor"><i class="swatch-hatch" aria-hidden="true"></i>Не хватит на налоги</span><span class="minor"><i class="swatch-band" aria-hidden="true"></i>Зависит от поступления</span></div>
        ${forecastSvg({ week })}
      </section>
      <section class="card flush" aria-labelledby="ft">
        <div class="block-head"><h2 class="card-title" id="ft">Те же числа таблицей</h2><span class="r-sub">Для экранного диктора и для печати</span></div>
        <div class="ftable-wrap">
        <table class="ftable">
          <thead><tr><th>Дата</th><th>Что происходит</th><th class="num">По плану</th><th class="num">Все сразу</th><th class="num">Разница</th></tr></thead>
          <tbody>
            ${frow(0, '23.11, сегодня', `Налоги ${byn('1 990,00')}. Счета: по плану № 17 и № 21, все сразу еще и № 23`)}
            ${frow(5, '28.11', `Ожидается ${byn('2 400,00')} от ООО «Альфа-Сервис», по плану счет № 23`)}
            ${frow(29, '22.12', 'Других платежей в календаре и счетах нет')}
          </tbody>
        </table>
        </div>
      </section>
    </div>
    <script src="assets/forecast.js" defer></script>`,
    panel: vera({
      thread: `${me(REQUEST, '14:05')}
      ${done(4, '1,2')}
      ${me('Показать прогноз', '14:06')}
      ${her(`Открыла прогноз слева. Если оплатить все сразу, сегодня на налоги не хватит ${amt('200,00')}. По плану налоги оплачены в срок, а 28.11 в обоих вариантах на счете будет ${amt('2 200,00')}.`)}
      ${after('<button class="btn btn-primary" type="button">Оплатить по плану</button><button class="btn btn-secondary" type="button">Оплатить все сейчас</button>')}`,
      footer: foot('normal', ['Почему перенести № 23', 'Что если оплата задержится']),
    }),
  });
screens.push(forecastPage({ file: '05-forecast.html', week: false }));
screens.push(forecastPage({ file: '06-forecast-week.html', week: true }));

//7-8. Ход выполнения рядом с чатом: шаги группами, время от начала, исполнитель, итог,
//правило со ссылкой на пункт документа и хеш записи. Строится из журнала, как «Как получен ответ»
const ACTOR = LOG.actors;
//время шага от начала запроса: первая запись журнала в 14:05:02.104
const ms = (t) => {
  const [, m, sec] = t.split(':');
  return Math.round((Number(m) * 60 + Number(sec) - (5 * 60 + 2.104)) * 1000);
};
const RULES = {
  check_schema: ['Правило Веры: закрытый список команд', 'AGENTS.md, раздел 2, правило 3'],
  check_numbers: ['Правило Веры: числа только из запроса', 'AGENTS.md, раздел 6, шаг 6'],
  compare_parses: ['Правило Веры: двойной разбор для денег', 'AGENTS.md, раздел 6, шаг 7'],
  check_iban: [
    'Структура IBAN в Беларуси, раздел 4',
    'Связь с СТБ ISO/IEC 7064, системы контрольных знаков',
  ],
  check_purpose_length: [
    'СПР 2.02-2-2018, таблица 5.1, поле 70',
    'Формат 35x [3*35x]: до 3 строк по 35 знаков',
  ],
  check_duplicate: ['Источник не найден, сверим на лекции 1 декабря', '', 'warn'],
  check_tax_reserve: [
    'НК, ст. 290, п. 5 и ст. 108, п. 3',
    'Налоги до 23.11: 22.11 – воскресенье, ч. 7 ст. 4',
  ],
  verify_answer: ['Правило Веры: в ответе нет чисел вне меток', 'AGENTS.md, раздел 6, шаг 11'],
};
const GROUPS = [
  ['Разбор запроса', 1, 7],
  ['Данные из банка', 8, 10],
  ['Подбор и правила', 11, 16],
  ['Ответ', 17, 19],
];
//collapsed – группы, свернутые в одну строку: на экране остается то, что важно сейчас
function runRows({ upto, now, open = '', collapsed = [] }) {
  const journal = chainJournal().filter((e) => !e.step.startsWith('S'));
  return GROUPS.map(([name, a, b]) => {
    const rows = journal
      .filter((e) => +e.step >= a && +e.step <= Math.min(b, upto))
      .map((e) => {
        const isNow = +e.step === now;
        const rule = RULES[e.action];
        const ref = rule
          ? `<a class="link rule-ref${rule[2] ? ' warn' : ''}" href="#">${ico(rule[2] ? 'alert' : 'doc', true)}${rule[0]}</a>${open === e.action ? `<div class="quote"><b>${rule[0]}</b><span>${rule[1]}</span><span class="r-sub">Назначение «Оплата по счету № 21» – 1 строка, 20 знаков. «Оплата по счету № 17» – 1 строка, 20 знаков</span><a class="link" href="#">Открыть документ</a></div>` : ''}`
          : '';
        const t = (ms(e.time) / 1000).toFixed(3).replace('.', ',');
        return `<div class="run-row${isNow ? ' now' : ''}"${isNow ? ' aria-current="step"' : ''}><span class="t">+${t} с</span><span><span class="who-chip${e.actor === 'llm' ? ' llm' : ''}">${ACTOR[e.actor]}</span></span><span class="what"><b>${isNow ? 'Проверяю деньги на налоги' : LOG.actions[e.action]}</b><span class="r-sub">${isNow ? 'Сверяю с налоговым календарем' : e.result}</span>${ref}</span><span class="h">${isNow ? '' : e.hash}</span></div>`;
      })
      .join('\n          ');
    if (!rows) return '';
    const doneCount = Math.min(b, upto) - a + 1;
    if (collapsed.includes(name)) {
      return `<button class="run-group is-collapsed" type="button" aria-expanded="false"><span>${ico('right', true)}${name}</span><span>${doneCount} из ${b - a + 1}, все в порядке</span></button>`;
    }
    return `<div class="run-group"><span>${name}</span><span>${doneCount} из ${b - a + 1}</span></div>
          ${rows}`;
  }).join('\n          ');
}
const filters = (active) =>
  `<div class="segmented" role="tablist" aria-label="Какие шаги показать">${[
    ['all', 'Все 19'],
    ['rules', 'Алгоритм 11'],
    ['llm', 'Модель 2'],
    ['bank', 'Банк 4'],
  ]
    .map(
      ([k, l]) => `<button type="button" role="tab" aria-selected="${k === active}">${l}</button>`,
    )
    .join('')}</div>`;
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
    file: '07-run-live.html',
    title: 'Ход выполнения',
    section: 'home',
    main: `${appbar('Ход выполнения', 'Запрос r_7f3a91c2, идет 1,3 с', '<span class="pill live"><span class="dot" aria-hidden="true"></span>Вера работает</span>')}
    <div class="content">
      <div class="run-head">${filters('all')}<span class="r-sub">Время от начала запроса, новые шаги снизу</span></div>
      <section class="card run" aria-label="Шаги" aria-live="polite">
          ${runRows({ upto: 16, now: 16, collapsed: ['Разбор запроса'] })}
        <div class="run-foot"><span>${ico('check', true)} 15 записей, цепочка хешей не прерывается</span><span>Модель видит только обезличенный текст</span></div>
      </section>
    </div>`,
    panel: vera({
      thread: `<span class="day">Сегодня, 14:05</span>
      ${me(REQUEST, '14:05')}
      ${workCard}`,
      footer: foot('working'),
    }),
  }),
);
screens.push(
  page({
    file: '08-run-done.html',
    title: 'Ход выполнения, готово',
    section: 'home',
    main: `${appbar('Ход выполнения', 'Запрос r_7f3a91c2, готово за 1,4 с', `<a class="btn btn-secondary" href="../desktop/16-answer-trace.html">${ico('route')}Как получен ответ</a>`)}
    <div class="content">
      <div class="run-head">${filters('all')}<span class="r-sub">Нажмите на правило, чтобы увидеть пункт документа</span></div>
      <section class="card run" aria-label="Шаги">
          ${runRows({ upto: 19, now: 0, open: 'check_purpose_length', collapsed: ['Разбор запроса', 'Данные из банка'] })}
        <div class="run-foot"><span>${ico('check', true)} 19 записей, цепочка хешей не прерывается</span><a class="link" href="#">${ico('download', true)}Скачать журнал</a></div>
      </section>
    </div>`,
    panel: vera({
      thread: `<span class="day">Сегодня, 14:05</span>
      ${me(REQUEST, '14:05')}
      ${done(4, '1,4')}
      <article class="card notice" aria-labelledby="warn">
        <span class="notice-icon" aria-hidden="true">${ico('bang', true)}</span>
        <div class="notice-body">
          <h3 class="notice-title" id="warn">На налог не хватит <span class="tnum">${byn('200,00')}</span></h3>
          <p>Нашла 3 счета на ${amt('2 160,00')}. Если оплатить все сразу, 23.11 на налоги не хватит ${amt('200,00')}. Предлагаю сегодня оплатить счета № 17 и № 21, а счет № 23 перенести на 28.11.</p>
          <div class="card-actions"><button class="btn btn-primary" type="button">Оплатить по плану</button><button class="btn btn-secondary" type="button">Оплатить все сейчас</button></div>
          <a class="link" href="05-forecast.html">Показать прогноз</a>
        </div>
      </article>`,
      footer: foot('normal', ['Почему перенести № 23', 'Сколько денег свободно']),
    }),
  }),
);

mkdirSync(join(OUT, 'assets'), { recursive: true });
process.stdout.write(`Собрано экранов: ${screens.length}\n`);
