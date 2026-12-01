//выписка: обороты, операции по дням и сравнение расходов двух периодов
//(docs/design/screens/desktop/08-statement.html, 15-analytics.html, mobile/18-no-data.html)
import type { Statement as StatementData } from '@vera/domain';
import { useEffect, useState } from 'react';
import { AppBar } from '../components/Shell.tsx';
import { bank } from '../lib/api.ts';
import { t } from '../lib/copy.ts';
import {
  addDaysIso,
  dateRu,
  formatMoney,
  monthEnd,
  monthStart,
  signedMoney,
  weekdayLong,
} from '../lib/format.ts';
import { href } from '../lib/router.ts';
import { useBank } from '../state/bank.tsx';
import { TableSkeleton } from './Payments.tsx';

type Period = 'periodThisMonth' | 'periodLastMonth' | 'periodQuarter';
const PERIODS: Period[] = ['periodThisMonth', 'periodLastMonth', 'periodQuarter'];
const money = (kopecks: number) => ({ kopecks, currency: 'BYN' as const });
//налоги в сравнение расходов не входят: у них свой раздел (contracts/commands.md, compare_periods)
const NOT_EXPENSE = new Set(['income', 'taxes']);

function range(period: Period, today: string): [string, string] {
  const first = monthStart(today);
  if (period === 'periodThisMonth') return [first, today];
  const prevEnd = addDaysIso(first, -1);
  if (period === 'periodLastMonth') return [monthStart(prevEnd), monthEnd(prevEnd)];
  //квартал – текущий месяц и два прошлых: столько истории у счета и есть (история с 01.09.2026)
  return [monthStart(addDaysIso(monthStart(prevEnd), -1)), today];
}

export function Statement({ tab }: { tab: 'operations' | 'analytics' }) {
  return (
    <>
      <AppBar title={t('nav.statement')} />
      <div className="content">
        <div className="toolbar-row">
          <div className="segmented" role="tablist" aria-label={t('nav.statement')}>
            {(['operations', 'analytics'] as const).map((x) => (
              <a
                key={x}
                role="tab"
                aria-selected={x === tab}
                href={href({ name: 'statement', tab: x })}
                className="seg"
              >
                {t(`tabs.${x}`)}
              </a>
            ))}
          </div>
        </div>
        {tab === 'operations' ? <Operations /> : <Analytics />}
      </div>
    </>
  );
}

function Operations() {
  const { data, counterparty } = useBank();
  const [period, setPeriod] = useState<Period>('periodThisMonth');
  const [st, setSt] = useState<StatementData | null>(null);
  const today = data?.account.bankDay.date;

  useEffect(() => {
    if (!today) return;
    setSt(null);
    const [from, to] = range(period, today);
    void bank
      .statement(from, to)
      .then(setSt)
      .catch(() => setSt(null));
  }, [period, today, data?.documents]);

  const days = new Map<string, StatementData['operations']>();
  for (const o of [...(st?.operations ?? [])].reverse())
    days.set(o.date, [...(days.get(o.date) ?? []), o]);

  return (
    <>
      <div className="segmented filters" role="group" aria-label={t('labels.statement.period')}>
        {PERIODS.map((p) => (
          <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}>
            {t(`buttons.${p}.label`)}
          </button>
        ))}
      </div>
      {!st ? (
        <TableSkeleton />
      ) : (
        <>
          <section className="card flush stats appear" aria-label={t('labels.statement.period')}>
            <Stat
              label={t('labels.statement.openingOn', { demoDate: st.from })}
              value={st.openingBalance ? formatMoney(st.openingBalance) : '\u2013'}
            />
            <Stat
              label={t('labels.statement.income')}
              value={`+${formatMoney(st.income)}`}
              positive
            />
            <Stat label={t('labels.statement.expense')} value={`−${formatMoney(st.expense)}`} />
            <Stat
              label={t('labels.statement.closingOn', { demoDate: st.to })}
              value={st.closingBalance ? formatMoney(st.closingBalance) : '\u2013'}
            />
          </section>
          <section className="card flush appear" aria-label={t('tabs.operations')}>
            {st.operations.length === 0 ? (
              <p className="empty-line">
                {st.from < st.historyStart
                  ? t('empty.statementBeforeHistory', {
                      periodLabel: dateRu(st.from),
                      historyStart: st.historyStart,
                    })
                  : t('empty.statementPeriod', { periodStart: st.from, periodEnd: st.to })}
              </p>
            ) : (
              <div
                className="table st-table"
                role="table"
                style={{ ['--cols' as string]: 'minmax(0, 1fr) 9rem 9.5rem' }}
              >
                {[...days.entries()].map(([day, ops]) => (
                  <div key={day} role="rowgroup">
                    <div className="t-row t-day" role="row">
                      {dateRu(day)}, {weekdayLong(day).toLowerCase()}
                    </div>
                    {ops.map((o) => (
                      <div key={o.id} className="t-row" role="row">
                        <span className="t-cell">
                          <span className="t-name">
                            {counterparty(o.counterpartyId)?.name ?? o.purpose}
                          </span>
                          <span className="r-sub block">{o.purpose}</span>
                        </span>
                        <span className="t-cell r-sub">
                          {t(`labels.statement.categories.${o.category}`)}
                        </span>
                        <span
                          className={
                            o.direction === 'incoming' ? 't-cell end sum in' : 't-cell end sum'
                          }
                        >
                          {signedMoney(o.amount, o.direction)}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

function Stat({
  label,
  value,
  positive = false,
}: {
  label: string;
  value: string;
  positive?: boolean;
}) {
  return (
    <div className="stat">
      <span className="s-label">{label}</span>
      <span className={positive ? 's-value in' : 's-value'}>{value}</span>
    </div>
  );
}

//равные части месяцев: месяц еще не кончился, поэтому с 1-го по сегодняшнее число и то же в прошлом месяце
function Analytics() {
  const { data } = useBank();
  const [pair, setPair] = useState<[StatementData, StatementData] | null>(null);
  const today = data?.account.bankDay.date;

  useEffect(() => {
    if (!today) return;
    const from = monthStart(today);
    const prevFrom = monthStart(addDaysIso(from, -1));
    const prevTo = `${prevFrom.slice(0, 8)}${today.slice(8, 10)}`;
    void Promise.all([bank.statement(from, today), bank.statement(prevFrom, prevTo)])
      .then(([a, b]) => setPair([a, b]))
      .catch(() => setPair(null));
  }, [today]);

  if (!pair) return <TableSkeleton />;
  const [now, prev] = pair;
  const byCat = (st: StatementData) => {
    const m = new Map<string, number>();
    for (const o of st.operations) {
      if (o.direction !== 'outgoing' || NOT_EXPENSE.has(o.category)) continue;
      m.set(o.category, (m.get(o.category) ?? 0) + o.amount.kopecks);
    }
    return m;
  };
  const a = byCat(now);
  const b = byCat(prev);
  const total = (m: Map<string, number>) => [...m.values()].reduce((s, x) => s + x, 0);
  const cats = [...new Set([...a.keys(), ...b.keys()])].sort(
    (x, y) => (a.get(y) ?? 0) - (a.get(x) ?? 0),
  );
  const max = Math.max(1, ...a.values(), ...b.values());
  const diff = total(a) - total(b);

  return (
    <>
      <section
        className="card flush stats three appear"
        aria-label={t('labels.statement.byCategory')}
      >
        <Stat
          label={t('labels.statement.expenseFor', { periodStart: now.from, periodEnd: now.to })}
          value={formatMoney(money(total(a)))}
        />
        <Stat
          label={t('labels.statement.expenseFor', { periodStart: prev.from, periodEnd: prev.to })}
          value={formatMoney(money(total(b)))}
        />
        <Stat
          label={t('labels.statement.diff')}
          value={`${diff >= 0 ? '+' : '−'}${formatMoney(money(Math.abs(diff)))}`}
        />
      </section>
      <section className="card chart appear" aria-labelledby="ch">
        <div className="block-head">
          <h2 className="card-title" id="ch">
            {t('labels.statement.byCategory')}
          </h2>
          <span className="legend-inline">
            <span>
              <i className="key k-now" />
              {now.from.slice(8, 10)}.{now.from.slice(5, 7)}-{now.to.slice(8, 10)}.
              {now.to.slice(5, 7)}
            </span>
            <span>
              <i className="key k-prev" />
              {prev.from.slice(8, 10)}.{prev.from.slice(5, 7)}-{prev.to.slice(8, 10)}.
              {prev.to.slice(5, 7)}
            </span>
          </span>
        </div>
        <p className="r-sub">{t('labels.statement.equalParts')}</p>
        {cats.length === 0 ? (
          <p className="empty-line">{t('empty.analytics')}</p>
        ) : (
          <div className="bars" role="table" aria-label={t('labels.statement.byCategory')}>
            {cats.map((c, i) => {
              const x = a.get(c) ?? 0;
              const y = b.get(c) ?? 0;
              const d = x - y;
              return (
                <div key={c} className="bar-row" role="row">
                  <span className="bar-name">{t(`labels.statement.categories.${c}`)}</span>
                  <span className="bar-pair">
                    <span className="bar-line">
                      <span className="bar-track">
                        <i
                          className="b-now grow"
                          style={{
                            width: `${(x / max) * 100}%`,
                            animationDelay: `calc(var(--duration-step-stagger) * ${i})`,
                          }}
                        />
                      </span>
                      <span className="bar-val">{formatMoney(money(x))}</span>
                    </span>
                    <span className="bar-line">
                      <span className="bar-track">
                        <i
                          className="b-prev grow"
                          style={{
                            width: `${(y / max) * 100}%`,
                            animationDelay: `calc(var(--duration-step-stagger) * ${i})`,
                          }}
                        />
                      </span>
                      <span className="bar-val prev">{formatMoney(money(y))}</span>
                    </span>
                  </span>
                  <span className="bar-diff">{`${d >= 0 ? '+' : '−'}${formatMoney(money(Math.abs(d)))}`}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
