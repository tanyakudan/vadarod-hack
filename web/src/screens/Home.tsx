//главная, карточка счета, «Вера заметила», «Скоро платить» и последние операции (docs/design/screens/desktop/01-home.html)
import type { Invoice, Statement } from '@vera/domain';
import { useEffect, useState } from 'react';
import { AppBar } from '../components/Shell.tsx';
import { Icon, Mark, SegmentsText } from '../components/ui.tsx';
import { bank } from '../lib/api.ts';
import { answer, t } from '../lib/copy.ts';
import {
  addDaysIso,
  dateRu,
  formatMoney,
  ibanGroups,
  moneyNumber,
  monthEnd,
  monthStart,
  shortDate,
  signedMoney,
  weekdayLong,
} from '../lib/format.ts';
import { href, navigate } from '../lib/router.ts';
import { useBank, type BankData } from '../state/bank.tsx';
import { useVera } from '../state/vera.tsx';

const money = (kopecks: number) => ({ kopecks, currency: 'BYN' as const });
//«неделя» для заметки Веры, семь дней от сегодняшнего банковского дня, как период «на этой неделе» у Веры
const WEEK_DAYS = 7;
//сколько операций на главной, остальное в выписке
const RECENT_COUNT = 4;

//деньги, которые нужно оставить до конца месяца, обязательные платежи календаря, еще не оплаченные
function reserveOf(data: BankData) {
  const end = monthEnd(data.account.bankDay.date);
  const due = data.taxes.filter((x) => x.status === 'due' && x.dueDate <= end);
  return { due, kopecks: due.reduce((s, x) => s + x.amount.kopecks, 0) };
}

const payable = (data: BankData) =>
  data.invoices.filter(
    (i): i is Extract<Invoice, { direction: 'payable' }> =>
      i.direction === 'payable' && i.status === 'unpaid',
  );

export function Home({ mobile }: { mobile: boolean }) {
  const { data } = useBank();
  const [statement, setStatement] = useState<Statement | null>(null);
  const today = data?.account.bankDay.date;

  useEffect(() => {
    if (!today) return;
    void bank
      .statement(monthStart(today), today)
      .then(setStatement)
      .catch(() => setStatement(null));
  }, [today, data?.documents]);

  if (!data || !today) return <HomeSkeleton />;
  return (
    <>
      <AppBar title={t('nav.home')} sub={`${weekdayLong(today)}, ${dateRu(today)}`} />
      <div className="content">
        <AccountCard data={data} mobile={mobile} />
        <Noticed data={data} mobile={mobile} />
        <div className="cols">
          <DueSoon data={data} />
          <Recent statement={statement} />
        </div>
      </div>
    </>
  );
}

function AccountCard({ data, mobile }: { data: BankData; mobile: boolean }) {
  const balance = data.balance.balance.kopecks;
  const reserve = reserveOf(data);
  const free = Math.max(0, balance - reserve.kopecks);
  const share = balance > 0 ? (free / balance) * 100 : 0;
  const firstDue = reserve.due.map((x) => x.dueDate).sort()[0];
  const [copied, setCopied] = useState(false);
  const asOf = t('labels.home.asOf', {
    demoDate: data.balance.asOf.slice(0, 10),
    time: data.balance.asOf.slice(11, 16),
  });
  const keepLabel = firstDue
    ? t(mobile ? 'labels.home.keepShort' : 'labels.home.keep', { dueDate: firstDue })
    : t('labels.home.reserve');
  const freeLabel = t(mobile ? 'labels.home.freeShort' : 'labels.home.free');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(data.account.iban);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="card account account-glass t-dark appear" aria-labelledby="acc">
      <span className="account-glow" aria-hidden="true">
        <i className="g1" />
        <i className="g2" />
        <i className="g3" />
        <i className="g4" />
      </span>
      <span className="account-sheen" aria-hidden="true" />
      <div className="account-top">
        <div>
          <h2 className="account-label" id="acc">
            {asOf}
          </h2>
          <p className="balance">
            {moneyNumber(data.balance.balance)}
            <span className="cur">{' '}BYN</span>
          </p>
        </div>
        {!mobile && (
          <div className="free">
            <span className="account-label">{t('labels.home.free')}</span>
            <p className="free-sum">{formatMoney(money(free))}</p>
          </div>
        )}
      </div>
      <div
        className="meter"
        role="img"
        aria-label={`${t('labels.home.free')} ${formatMoney(money(free))}, ${keepLabel} ${formatMoney(money(reserve.kopecks))}`}
      >
        <span className="m-free" style={{ width: `${share}%` }} />
        <span className="m-keep" />
      </div>
      <div className="legend">
        <span>
          <i className="key k-free" />
          {freeLabel} <b>{formatMoney(money(free))}</b>
        </span>
        <span>
          <i className="key k-keep" />
          {keepLabel} <b>{formatMoney(money(reserve.kopecks))}</b>
        </span>
      </div>
      <div className="account-foot">
        <span className="mono">{ibanGroups(data.account.iban)}</span>
        <span className="appbar-tools">
          <button
            className="btn btn-text"
            type="button"
            onClick={() => void copy()}
            aria-live="polite"
          >
            <Icon id={copied ? 'check' : 'copy'} />
            {!mobile && (copied ? t('buttons.copy.done') : t('buttons.copy.label'))}
          </button>
        </span>
      </div>
    </section>
  );
}

//заметка Веры на главной, если оплатить все счета недели, на налог не хватит. Числа считает код из данных банка
function Noticed({ data, mobile }: { data: BankData; mobile: boolean }) {
  const vera = useVera();
  const reserve = reserveOf(data);
  const today = data.account.bankDay.date;
  const weekEnd = addDaysIso(today, WEEK_DAYS);
  const week = payable(data).filter((i) => i.dueDate <= weekEnd);
  const weekTotal = week.reduce((s, i) => s + i.amount.kopecks, 0);
  const shortage = weekTotal - (data.balance.balance.kopecks - reserve.kopecks);
  const firstDue = reserve.due.map((x) => x.dueDate).sort()[0];
  if (shortage <= 0 || !firstDue) return null;
  const segments = answer('greeting.noticed', {
    taxDueDate: firstDue,
    taxName: reserve.due.length === 1 ? (reserve.due[0]?.name ?? '') : t('labels.home.taxes'),
    taxAmount: money(reserve.kopecks),
    shortage: money(shortage),
  });
  if (!segments) return null;
  const ask = () => {
    vera.send(t('suggestions.suggestPayInvoices'));
    if (mobile) navigate({ name: 'vera' });
  };
  return (
    <section className="card noticed appear" aria-labelledby="noticed">
      <Mark />
      <div className="noticed-body">
        <h2 className="noticed-title" id="noticed">
          {t('labels.home.veraNoticed')}
        </h2>
        <p>
          <SegmentsText segments={segments} />
        </p>
      </div>
      <button className="btn btn-secondary" type="button" onClick={ask} disabled={vera.busy}>
        {t('buttons.askVeraPlan.label')}
      </button>
    </section>
  );
}

function DueSoon({ data }: { data: BankData }) {
  const { counterparty } = useBank();
  const today = data.account.bankDay.date;
  const taxes = reserveOf(data).due;
  const invoices = payable(data).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const expected = data.invoices.filter(
    (i) => i.direction === 'receivable' && i.status === 'expected',
  );
  return (
    <section className="card flush appear" aria-labelledby="soon">
      <div className="block-head">
        <h2 className="card-title" id="soon">
          {t('labels.home.dueSoon')}
        </h2>
        <a className="link" href={href({ name: 'payments', tab: 'invoices' })}>
          {t('tabs.invoices')}
        </a>
      </div>
      <ul className="rows">
        {taxes.map((x) => (
          <li key={x.id}>
            <a className="row-in" href={href({ name: 'taxes' })}>
              <span className="r-main">
                <span className="r-title">{x.name}</span>
                <span className="r-sub">
                  {t(x.dueDate === today ? 'labels.home.dueToday' : 'labels.home.dueBy', {
                    dueDate: x.dueDate,
                  })}
                </span>
              </span>
              <span className="r-end">
                <span className="sum">{formatMoney(x.amount)}</span>
              </span>
            </a>
          </li>
        ))}
        {invoices.map((i) => (
          <li key={i.id}>
            <a className="row-in" href={href({ name: 'payments', tab: 'invoices' })}>
              <span className="r-main">
                <span className="r-title">
                  {t('labels.invoice.number')} №{' '}
                  {i.number}, {counterparty(i.counterpartyId)?.name}
                </span>
                <span className="r-sub">{t('labels.home.dueBy', { dueDate: i.dueDate })}</span>
              </span>
              <span className="r-end">
                <span className="sum">{formatMoney(i.amount)}</span>
                <span className="r-sub">{t('statuses.invoice.unpaid')}</span>
              </span>
            </a>
          </li>
        ))}
        {expected.length > 0 && (
          <li className="sep">
            <span>{t('labels.home.expected')}</span>
          </li>
        )}
        {expected.map((i) => (
          <li key={i.id}>
            <div className="row-in">
              <span className="r-main">
                <span className="r-title">{counterparty(i.counterpartyId)?.name}</span>
                <span className="r-sub">{shortDate(i.dueDate)}</span>
              </span>
              <span className="r-end">
                <span className="sum in">+{formatMoney(i.amount)}</span>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Recent({ statement }: { statement: Statement | null }) {
  const { counterparty } = useBank();
  const ops = (statement?.operations ?? []).slice(-RECENT_COUNT).reverse();
  return (
    <section className="card flush appear" aria-labelledby="ops">
      <div className="block-head">
        <h2 className="card-title" id="ops">
          {t('labels.home.recentOperations')}
        </h2>
        <a className="link" href={href({ name: 'statement', tab: 'operations' })}>
          {t('nav.statement')}
        </a>
      </div>
      <ul className="rows">
        {!statement &&
          Array.from({ length: RECENT_COUNT }, (_, i) => (
            <li key={i}>
              <div className="row-in">
                <span className="skel" style={{ width: '60%' }} />
              </div>
            </li>
          ))}
        {ops.map((o) => (
          <li key={o.id}>
            <div className="row-in">
              <span className="r-main">
                <span className="r-title">{counterparty(o.counterpartyId)?.name ?? o.purpose}</span>
                <span className="r-sub">
                  {shortDate(o.date)}, {o.purpose}
                </span>
              </span>
              <span className="r-end">
                <span className={o.direction === 'incoming' ? 'sum in' : 'sum'}>
                  {signedMoney(o.amount, o.direction)}
                </span>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HomeSkeleton() {
  return (
    <div className="content" aria-busy="true">
      <section className="card account account-glass t-dark">
        <span className="skel" style={{ width: '40%' }} />
        <span className="skel" style={{ width: '60%', height: '2.25rem' }} />
      </section>
    </div>
  );
}
