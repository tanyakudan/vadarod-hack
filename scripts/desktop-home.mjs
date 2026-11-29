//главная Демобанка на компьютере: счет, «Вера заметила», скоро платить, последние операции.
//Ей пользуются макеты компьютера (С5) и экран «Сценарии» (С22): главная под окном сценариев та же, что у банка
import { nb, byn, ico, mark, amt, ACCOUNT, ACCOUNT_GLASS, accountGlow } from './screens-lib.mjs';

//appbar – шапка раздела из desktop-shell.mjs, link – путь от страницы до экранов компьютера.
//tools у главной – кнопки справа в шапке: у банка «Создать платеж», в демо еще и «Сценарии»
export function createHome({ appbar, link = '' }) {
  function accountCard({ balance, free, keep, freeShare, time }) {
    return `<section class="${ACCOUNT_GLASS}" aria-labelledby="acc">
      ${accountGlow}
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
      <div class="meter" role="img" aria-label="Свободно ${nb(free)} BYN, оставить на налоги ${nb(keep)} BYN"><span class="m-free" style="width:${freeShare}%"></span><span class="m-keep"></span></div>
      <div class="legend"><span><i class="key k-free"></i>Свободно <b>${byn(free)}</b></span><span><i class="key k-keep"></i>Оставить на налоги до 23.11 <b>${byn(keep)}</b></span></div>
      <div class="account-foot"><span class="mono">${ACCOUNT}</span><span class="appbar-tools"><button class="btn btn-text" type="button">${ico('copy')}Скопировать</button><button class="btn btn-text" type="button">Показать реквизиты</button></span></div>
    </section>`;
  }

  const row = (title, sub, sum, end = '', cls = '') =>
    `<li><span class="r-main"><span class="r-title">${title}</span><span class="r-sub">${sub}</span></span><span class="r-end"><span class="sum${cls}">${sum}</span>${end ? `<span class="r-sub">${end}</span>` : ''}</span></li>`;

  function soonCard(rows) {
    return `<section class="card flush" aria-labelledby="soon">
        <div class="block-head"><h2 class="card-title" id="soon">Скоро платить</h2><a class="link" href="${link}07-documents.html">К оплате</a></div>
        <ul class="rows">
          ${rows.join('\n          ')}
        </ul>
      </section>`;
  }
  function opsCard(rows) {
    return `<section class="card flush" aria-labelledby="ops">
        <div class="block-head"><h2 class="card-title" id="ops">Последние операции</h2><a class="link" href="${link}08-statement.html">Выписка</a></div>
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
    row('Налог при УСН', 'за октябрь, до 23.11, сегодня', byn('1 190,00'), 'Обязательный'),
    row('НДС', 'за октябрь, до 23.11, сегодня', byn('800,00'), 'Обязательный'),
    row('Счет № 17, ООО «Ромашка»', 'до 26.11', byn('1 240,00'), 'Не оплачен'),
    row('Счет № 21, ООО «Вектор»', 'до 27.11', byn('600,00'), 'Не оплачен'),
    row('Счет № 23, ООО «Север»', 'до 30.11', byn('320,00'), 'Не оплачен'),
    '<li class="sep"><span>Ожидается</span></li>',
    row('ООО «Альфа-Сервис»', '28.11, оплата от клиента', '+' + byn('2 400,00'), '', ' in'),
  ];

  const DATE = 'Понедельник, 23.11.2026';
  const createBtn = `<button class="btn btn-secondary" type="button">${ico('plus')}Создать платеж</button>`;

  //«Вера заметила» видна, пока человек не спросил сам: дальше разговор идет в панели, и карточка только повторяла бы его
  function home({
    account,
    noticed = true,
    soon = SOON_BEFORE,
    ops = OPS_BEFORE,
    tools = createBtn,
  }) {
    const note = noticed
      ? `<section class="card noticed" aria-labelledby="noticed">
      ${mark}
      <div class="noticed-body">
        <h2 class="noticed-title" id="noticed">Вера заметила</h2>
        <p>До 23.11 нужно заплатить налоги: ${amt('1 990,00')}. Если оплатить все счета недели, не хватит ${amt('200,00')}.</p>
      </div>
      <button class="btn btn-secondary" type="button">Показать план</button>
    </section>`
      : '';
    return `${appbar('Главная', DATE, tools)}
    <div class="content">
    ${accountCard(account)}
    ${note}
    <div class="cols">
      ${soonCard(soon)}
      ${opsCard(ops)}
    </div>
    </div>`;
  }

  const ACC_BEFORE = {
    balance: '3 950,00',
    free: '1 960,00',
    keep: '1 990,00',
    freeShare: 49.6,
    time: '23.11, 14:05',
  };

  return {
    accountCard,
    row,
    soonCard,
    opsCard,
    OPS_BEFORE,
    SOON_BEFORE,
    DATE,
    createBtn,
    home,
    ACC_BEFORE,
  };
}
