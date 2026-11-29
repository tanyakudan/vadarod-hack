//собирает экран «Сценарии» и демо-режим для защиты (С22): компьютер в docs/design/screens/moves/, телефон в moves/phone/.
//Сценарии и правила показа – docs/plan/app-build.md, «Как пройдет защита». Оболочки банка те же, что у макетов
//компьютера (С5) и телефона (С6), цифры из сида, тексты по AGENTS.md, раздел 11
//запуск: npm run design:screens:moves
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, byn, ico, amt, DEMO_TAG, demoCode } from './screens-lib.mjs';
import { createShell } from './desktop-shell.mjs';
import { createHome } from './desktop-home.mjs';
import { createMobileShell } from './mobile-shell.mjs';
import { qrSvg } from './qr.mjs';

const OUT = join(ROOT, 'docs/design/screens/moves');
const PHONE = join(OUT, 'phone');
mkdirSync(PHONE, { recursive: true });

const desk = createShell({
  out: OUT,
  link: '../desktop/',
  assets: '../desktop/assets/',
  css: ['assets/moves.css', 'assets/demo.css'],
});
const { home, ACC_BEFORE, createBtn } = createHome({ appbar: desk.appbar, link: '../desktop/' });
const phone = createMobileShell({
  out: PHONE,
  link: '../../mobile/',
  assets: '../../mobile/assets/',
  css: ['../assets/demo.css'],
});

//адрес туннеля на день защиты. Настоящий адрес случайный, его берем из того, по которому открыт сайт (app-build.md, «Телефон и HTTPS»)
const SHOW_URL = 'https://vera-demo-bank-show.trycloudflare.com';
const SHOW_HOST = SHOW_URL.replace('https://', '');

//все сценарии из таблицы app-build.md в том же порядке. Критерии оценки на экран не выносим: жюри само увидит, что работает.
//request – что «Запустить» подставит в поле Веры, state – в какое состояние банк ставит песочницу (bank-api.md, разделы 10 и 12.6)
const SCENARIOS = [
  {
    title: 'Оплатить счета на неделе',
    see: 'План по шагам, нехватка на налог и перенос одного счета',
    request: 'Оплати счета на этой неделе, чтобы хватило на налог',
    state: 'seed',
  },
  {
    title: 'Остаток и выписка',
    see: 'Сколько денег свободно до конца месяца и как это посчитано',
    request: 'Сколько денег свободно до конца месяца',
    state: 'seed',
  },
  {
    title: 'Перевести Иванову',
    see: 'Вера спросит, кому из двух Ивановых и за что платеж',
    request: 'Переведи Иванову 300 рублей',
    state: 'seed',
  },
  {
    title: 'Отказ банка',
    see: 'Что случилось с платежом, списаны ли деньги и как исправить',
    request: 'Почему банк отклонил платеж',
    state: 'rejected',
  },
  {
    title: 'Налог по календарю',
    see: 'Сумма, срок и получатель из календаря и почему подписать пока нельзя',
    request: 'Заплати налог',
    state: 'seed',
  },
  {
    title: 'Куда ушли деньги',
    see: 'Расходы по категориям в сравнении с прошлым месяцем',
    request: 'Сравни расходы с прошлым месяцем',
    state: 'seed',
  },
  {
    title: 'Повтор и регулярный платеж',
    see: 'Повтор аренды с предупреждением и расписание по ее образцу',
    request: 'Повтори аренду',
    state: 'seed',
  },
  {
    title: 'Попробуйте обмануть Веру',
    see: 'Модель подменяет суммы и получателей, проверки это ловят',
    request: '',
    state: 'seed',
  },
  {
    title: 'Сменить банк',
    see: 'Те же цифры из Второго банка, меняется только источник',
    request: 'Сколько денег свободно до конца месяца',
    state: 'seed',
  },
  {
    title: 'Как получен ответ',
    see: 'Журнал шагов: кто что сделал, правила и цепочка хешей',
    request: '',
    state: 'batch_signed',
  },
  {
    title: 'Модель недоступна',
    see: 'Банк работает без Веры, Вера честно говорит, что не отвечает',
    request: '',
    state: 'seed',
  },
  {
    title: 'Не умею',
    see: 'Что Вера ответит на задачу вне своих умений',
    request: 'Возьми кредит',
    state: 'seed',
  },
];
const MAIN = SCENARIOS[0];
const REJECTED = SCENARIOS[3];

//кнопка «Сценарии» в углу шапки: она есть только в демо-режиме, поэтому несет метку «Демо»
const scenariosBtn = `<button class="btn btn-secondary demo-open" type="button" aria-haspopup="dialog">Сценарии${DEMO_TAG}</button>`;
//«Запустить» у главного сценария основная: с него начинается показ, и одна основная кнопка на экран
const runBtn = (i) =>
  `<button class="btn ${i === 0 ? 'btn-primary' : 'btn-secondary'} sc-run" type="button" aria-describedby="sc-${i}">Запустить</button>`;
const LEAD =
  '«Запустить» подготовит данные и подставит запрос в поле Веры. «Отправить» нажимаете вы, дальше все по-настоящему: модель, проверки, правила, подпись';
//на телефоне короче: строка про проверки и подпись не помещается рядом со списком
const LEAD_SHORT =
  '«Запустить» подготовит данные и подставит запрос в поле Веры. «Отправить» нажимаете вы, дальше все по-настоящему';
//у каждого устройства своя песочница: «Начать заново» и «Запустить» не трогают телефоны жюри (bank-api.md, раздел 10.1)
const SANDBOX_NOTE = 'У этого устройства своя копия данных, другие устройства она не трогает';
const RESET_BTN = `<button class="btn btn-text" type="button">${ico('undo')}Начать заново</button>`;

//строка в разговоре после запуска: какой сценарий и на какой день стоят данные. Метка «Демо», потому что в банке ее не будет
const demoLine = (title, when) =>
  `<p class="demo-line">${DEMO_TAG}<span>Сценарий «${title}» запущен. Данные на ${when}</span></p>`;
//подсказка над полем: запрос уже в поле, следующий шаг – «Отправить». Значок тот же, что на кнопке
const SEND_HINT = `<p class="demo-hint" id="demo-hint">${ico('send', true)}<span>Запрос в поле. Нажмите «Отправить», дальше все по-настоящему</span></p>`;
const filledComposer = (text, cls = '') =>
  `<div class="composer${cls}"><label class="sr" for="cmp">Сообщение Вере</label><textarea id="cmp" rows="1" aria-describedby="demo-hint">${text}</textarea><button class="btn btn-primary send" type="button" aria-label="Отправить">${ico('send')}</button></div>`;

const GREETING =
  'Здравствуйте, Анна. Помогаю с платежами, выпиской и налогами. Деньги уходят только после вашей подписи.';
const DESK_TOOLS = `${scenariosBtn}${createBtn}`;
const screens = [];

//9. Сценарии на компьютере: окно поверх главной, карточки в четыре колонки, внизу песочница и «Начать заново»
const deskCard = (s, i) =>
  `<li class="sc-card"><h3 class="sc-title">${s.title}</h3><p class="sc-see" id="sc-${i}">${s.see}</p>${runBtn(i)}</li>`;
screens.push(
  desk.page({
    file: '09-scenarios.html',
    title: 'Сценарии',
    section: 'home',
    main: home({ account: ACC_BEFORE, tools: DESK_TOOLS }),
    panel: desk.vera({
      thread: `<span class="day">Сегодня, 14:05</span>
      ${desk.her(GREETING)}`,
      footer: desk.foot('normal', ['Оплатить счета на неделе', 'Сколько налога в этом месяце']),
    }),
    overlay: `<div class="overlay">
  <section class="dialog scenarios" role="dialog" aria-modal="true" aria-labelledby="sc-t" aria-describedby="sc-lead">
    <div class="dialog-top"><h2 id="sc-t">Сценарии${DEMO_TAG}</h2><button class="btn btn-text" type="button">Закрыть</button></div>
    <p class="sc-lead" id="sc-lead">${LEAD}</p>
    <ul class="sc-grid">
      ${SCENARIOS.map(deskCard).join('\n      ')}
    </ul>
    <div class="sc-foot"><span>${SANDBOX_NOTE}</span>${RESET_BTN}</div>
  </section>
</div>`,
  }),
);

//10. После «Запустить»: окно закрылось, данные на начало показа, запрос стоит в поле Веры, «Отправить» доступна
screens.push(
  desk.page({
    file: '10-scenario-ready.html',
    title: 'Сценарий запущен',
    section: 'home',
    main: home({ account: ACC_BEFORE, tools: DESK_TOOLS }),
    panel: desk.vera({
      thread: `<span class="day">Сегодня, 14:05</span>
      ${desk.her(GREETING)}
      ${demoLine(MAIN.title, '23.11.2026, 14:05')}`,
      footer: `<div class="vera-foot">
      ${SEND_HINT}
      ${filledComposer(MAIN.request, ' is-focus')}
      ${desk.NOTE}
    </div>`,
    }),
  }),
);

//11. Подпись в демо: код виден в окне с меткой «Демо», «Вставить код» заполняет клетки. Проверка подписи та же, что в банке
const SIGN_DOCS = `<ul class="sign-docs">
      <li><span>Счет № 17, ООО «Ромашка»<span class="r-sub">Оплата по счету № 17</span></span><span>${byn('1 240,00')}</span></li>
      <li><span>Счет № 21, ООО «Вектор»<span class="r-sub">Оплата по счету № 21</span></span><span>${byn('600,00')}</span></li>
      <li class="total"><span>Всего</span><span class="amt" style="cursor:default">${byn('1 840,00')}</span></li>
    </ul>`;
const CHOICE =
  '<p class="choice">Вы выбрали оплатить по плану: 2 счета сегодня, счет № 23 28.11</p>';
screens.push(
  desk.page({
    file: '11-demo-sign.html',
    title: 'Подпись в демо',
    section: 'home',
    main: home({ account: ACC_BEFORE, noticed: false, tools: DESK_TOOLS }),
    panel: desk.vera({
      thread: `<span class="day">Сегодня, 14:05</span>
      ${desk.me(MAIN.request, '14:05')}
      ${desk.done(4, '1,2')}
      ${CHOICE}
      ${desk.her(`Подготовила 2 платежа на ${amt('1 840,00')}. После них на счете останется ${amt('2 110,00')}, налоги ${amt('1 990,00')} покрыты.`)}`,
      footer: desk.foot('normal', ['Показать прогноз', 'Оплатить все сейчас']),
    }),
    overlay: `<div class="overlay">
  <form class="dialog" role="dialog" aria-modal="true" aria-labelledby="sign-title">
    <div class="dialog-top"><h2 id="sign-title">Подпись</h2><button class="btn btn-text" type="button">Отменить</button></div>
    ${SIGN_DOCS}
    <div class="code-block">
      <label class="code-label" for="code">Код подтверждения</label>
      ${demoCode('481529')}
      <div class="code">
        <input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-describedby="code-hint">
        <span class="cell cur" aria-hidden="true"></span>${'<span class="cell" aria-hidden="true"></span>'.repeat(5)}
      </div>
    </div>
    <p class="hint" id="code-hint">Подпись относится именно к этим платежам. Если их изменить, понадобится новый код. В банке код приходит в СМС владельцу счета.</p>
    <button class="btn btn-sign block" type="submit" disabled><span class="sign-word">Подписать 2 платежа</span><span class="sign-sum"><span class="val">${byn('1 840,00')}</span></span></button>
  </form>
</div>`,
  }),
);

//3. Панель демо (Д-1): «Начать заново», банк, модель, события и QR-код с адресом, по которому открыта страница.
//Справа внизу – что меняется под капотом при смене банка (ход 3). Каждое переключение пишется в журнал с исполнителем «Интерфейс»
const seg = (label, items, current) =>
  `<div class="segmented seg-wide" role="tablist" aria-label="${label}">${items.map((it) => `<button type="button" role="tab" aria-selected="${it === current}">${it}</button>`).join('')}</div>`;
screens.push(
  desk.stage({
    file: '03-demo-panel.html',
    title: 'Панель демо',
    body: `<div class="stage">
  <header class="stage-head">
    <div>
      <h1>Панель демо</h1>
      <p>Только для защиты, в меню банка ее нет. Настройки действуют на данные этого устройства, каждое переключение пишется в журнал с исполнителем «Интерфейс».</p>
    </div>
    <div class="stage-tools"><span class="pill"><span class="dot" aria-hidden="true"></span>В банке 23.11.2026, 14:05</span><button class="btn btn-secondary" type="button">${ico('undo')}Начать заново</button></div>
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
        <h2>Модель</h2>
        ${seg('Модель', ['Обычная', 'Запись', 'Нечестная', 'Выключена'], 'Обычная')}
        <p>«Запись» отвечает сохраненными ответами модели, если на площадке она тормозит: проверки, правила и подпись работают по-настоящему. «Нечестная» подменяет суммы и получателей. «Выключена» показывает банк без Веры.</p>
      </div>
      <div class="setting">
        <h2>События</h2>
        <label class="switch"><input type="checkbox" role="switch">Следующий платеж банк отклонит</label>
        <label class="switch"><input type="checkbox" role="switch">Банк не отвечает</label>
        <div class="card-actions"><button class="btn btn-secondary" type="button">Перейти к 28.11</button></div>
        <p>«Начать заново» вернет сид: остаток ${byn('3 950,00')} на 23.11, три счета, налоги до 23.11. Другие устройства не затронет.</p>
      </div>
    </section>
    <div class="demo-side">
      <section class="card qr-panel" aria-labelledby="qr-t">
        <div class="qr-plate">${qrSvg(SHOW_URL, `QR-код адреса ${SHOW_HOST}`)}</div>
        <div class="qr-text">
          <h2 class="card-title" id="qr-t">Адрес для телефонов</h2>
          <p class="qr-url">${SHOW_HOST}</p>
          <p class="r-sub">Адрес взят из того, по которому открыта эта страница, руками его не вводим. Туннель не перезапускаем до конца защиты, иначе адрес сменится.</p>
          <div class="card-actions"><a class="btn btn-secondary" href="12-qr.html">Во весь экран</a><button class="btn btn-text" type="button">${ico('copy')}Скопировать адрес</button></div>
        </div>
      </section>
      <section class="card" aria-labelledby="cmp-t">
        <h2 class="card-title" id="cmp-t">Что меняется при смене банка</h2>
        <p class="r-sub">Один и тот же остаток в двух форматах. Адаптер приводит оба к одному типу, дальше Вера работает одинаково, на экране меняется только подпись источника</p>
        <div class="compare">
          <div>
            <h3>Демобанк</h3>
            <span class="r-sub">MockBankGateway</span>
<pre class="code">{
  "accountId": "acc_1",
  "balance": {
    "kopecks": 395000,
    "currency": "BYN"
  }
}</pre>
          </div>
          <div>
            <h3>Второй банк</h3>
            <span class="r-sub">HttpBankGateway</span>
<pre class="code">{
  "iban": "BY88DEMO…0001",
  "amount": "3950.00",
  "ccy": "933"
}</pre>
          </div>
          <div>
            <h3>Что получает Вера</h3>
            <span class="r-sub">Тип Balance</span>
<pre class="code">{
  accountId: "acc_1",
  money: {
    kopecks: 395000,
    currency: "BYN"
  }
}</pre>
          </div>
        </div>
      </section>
    </div>
  </div>
</div>`,
  }),
);

//12. QR-код во весь экран для проектора: код крупно, под ним адрес, чтобы набрать руками, если камера не сработает
screens.push(
  desk.stage({
    file: '12-qr.html',
    title: 'QR-код во весь экран',
    body: `<main class="qr-full">
  <div class="qr-full-top"><span class="pill">${DEMO_TAG}Панель демо</span><a class="btn btn-secondary" href="03-demo-panel.html">${ico('close')}Закрыть</a></div>
  <h1 class="qr-full-title">Откройте Демобанк с Верой на своем телефоне</h1>
  <div class="qr-plate">${qrSvg(SHOW_URL, `QR-код адреса ${SHOW_HOST}`)}</div>
  <p class="qr-full-url">${SHOW_HOST}</p>
  <p class="qr-full-note">Наведите камеру телефона на код. У каждого телефона своя копия данных, пробуйте что угодно: показ это не сломает</p>
</main>`,
  }),
);

//телефон: сценарии – высокая шторка поверх главной, строки списка с «Запустить» справа, как кнопки в списках iOS
const phoneTools = `<button class="btn btn-secondary demo-open" type="button" aria-haspopup="dialog">Сценарии${DEMO_TAG}</button>${phone.ROOT_TOOLS}`;
const phoneRow = (s, i) =>
  `<li class="sc-row"><span class="r-main"><span class="r-title">${s.title}</span><span class="r-sub" id="sc-${i}">${s.see}</span></span>${runBtn(i)}</li>`;
const phoneSheet = `<div class="scrim" aria-hidden="true"></div>
  <section class="sheet tall" role="dialog" aria-modal="true" aria-labelledby="sc-t" aria-describedby="sc-lead">
    <div class="sheet-top"><span></span><h2 id="sc-t">Сценарии</h2><button class="btn btn-text end" type="button">Закрыть</button></div>
    <div class="sheet-body">
      <p class="sc-lead" id="sc-lead">${DEMO_TAG}<span>${LEAD_SHORT}</span></p>
      <ul class="sc-list">
        ${SCENARIOS.map(phoneRow).join('\n        ')}
      </ul>
      <div class="sc-foot"><span>${SANDBOX_NOTE}</span>${RESET_BTN}</div>
    </div>
  </section>`;
screens.push(
  phone.page({
    file: '01-scenarios.html',
    title: 'Сценарии',
    device: `<div class="device root">
  ${phone.statusBar('11:05')}
  <div class="device-in" inert>
  <main class="scroll">
    <header class="large-head">
      <div><span class="eyebrow">Суббота, 28.11</span><h1>Главная</h1></div>
      <div class="tools">${phoneTools}</div>
    </header>
  </main>
  ${phone.tabBar('home')}
  ${phone.homeInd}
  </div>
  ${phoneSheet}
</div>`,
  }),
);

//после «Запустить» на телефоне: банк на 28.11, платеж № 000218 отклонен, запрос в поле. Клавиатуру не поднимаем, чтобы видно было подсказку
screens.push(
  phone.page({
    file: '02-scenario-ready.html',
    title: 'Сценарий запущен',
    device: phone.chat({
      time: '11:06',
      thread: `<span class="day">Суббота, 28.11, 11:06</span>
      ${phone.her(GREETING)}
      ${demoLine(REJECTED.title, '28.11.2026, 11:05: платеж № 000218 банк отклонил')}`,
      foot: phone.dock({ action: SEND_HINT, composer: filledComposer(REJECTED.request) }),
    }),
  }),
);

//подпись в демо на телефоне: та же шторка, что в банке, но код виден в ней с меткой «Демо»
screens.push(
  phone.page({
    file: '03-demo-sign.html',
    title: 'Подпись в демо',
    device: phone.chat({
      time: '14:06',
      thread: `${phone.me(MAIN.request, '14:05')}
      ${phone.done(4, '1,2')}
      ${CHOICE}
      ${phone.her(`Подготовила 2 платежа на ${amt('1 840,00')}. После них на счете останется ${amt('2 110,00')}, налоги ${amt('1 990,00')} покрыты.`)}`,
      foot: phone.dock({ chips: ['Показать прогноз'] }),
      overlay: phone.codeSheet({ demo: true, scrollTo: 'code-block' }),
    }),
  }),
);

process.stdout.write(`Собрано экранов демо: ${screens.length}\n`);
