//контрагенты, поиск по имени или УНП и последний платеж (docs/design/screens/desktop/09-counterparties.html)
import { useState } from 'react';
import { AppBar } from '../components/Shell.tsx';
import { Icon } from '../components/ui.tsx';
import { t } from '../lib/copy.ts';
import { dateRu, formatMoney, ibanGroups } from '../lib/format.ts';
import { useBank } from '../state/bank.tsx';
import { TableSkeleton } from './Payments.tsx';

export function Counterparties() {
  const { data } = useBank();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const list = (data?.counterparties ?? []).filter(
    (c) => !q || c.name.toLowerCase().includes(q) || c.unp.includes(q),
  );
  return (
    <>
      <AppBar title={t('nav.counterparties')} />
      <div className="content">
        <div className="toolbar-row">
          <label className="field">
            <Icon id="search" />
            <span className="sr">{t('labels.counterparties.search')}</span>
            <input
              type="search"
              placeholder={t('labels.counterparties.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {data && (
            <span className="r-sub">{t('labels.statement.count', { count: list.length })}</span>
          )}
        </div>
        {!data ? (
          <TableSkeleton />
        ) : (
          <section className="card flush appear" aria-label={t('nav.counterparties')}>
            {list.length === 0 ? (
              <p className="empty-line">{t('empty.counterpartiesSearch', { query })}</p>
            ) : (
              <div
                className="table cp-table"
                role="table"
                style={{ ['--cols' as string]: 'minmax(0, 1fr) 18rem 10rem' }}
              >
                <div className="t-row t-head" role="row">
                  <span>{t('labels.invoice.counterparty')}</span>
                  <span>{t('labels.document.recipientAccount')}</span>
                  <span className="end">{t('labels.counterparties.history')}</span>
                </div>
                {list.map((c) => (
                  <div key={c.id} className="t-row" role="row">
                    <span className="t-cell">
                      <span className="t-name">{c.name}</span>
                      <span className="r-sub block">
                        УНП <span className="mono">{c.unp}</span>
                      </span>
                    </span>
                    <span className="t-cell mono">{ibanGroups(c.iban)}</span>
                    <span className="t-cell end">
                      {c.lastPayment ? (
                        <>
                          <span className="tnum">{dateRu(c.lastPayment.date)}</span>
                          <span className="r-sub sum block">
                            {formatMoney(c.lastPayment.amount)}
                          </span>
                        </>
                      ) : (
                        <span className="r-sub">{t('empty.counterpartyHistory')}</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </>
  );
}
