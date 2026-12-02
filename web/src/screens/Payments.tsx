//платежи, «К оплате», «Документы», «Регулярные» (docs/design/screens/desktop/12-invoices.html, 07-documents.html, 19-recurring.html).
//Все, что делает Вера, можно сделать и руками, счета отмечаются флажками и уходят на ту же подпись
import type { DocumentStatus, Invoice } from '@vera/domain';
import { useState } from 'react';
import { AppBar } from '../components/Shell.tsx';
import { Icon, Status } from '../components/ui.tsx';
import { ApiError, bank } from '../lib/api.ts';
import { t } from '../lib/copy.ts';
import { dateRu, formatMoney } from '../lib/format.ts';
import { href } from '../lib/router.ts';
import { useBank } from '../state/bank.tsx';
import { useSign } from '../state/sign.tsx';
import { useToasts } from '../state/toasts.tsx';

type Tab = 'invoices' | 'documents' | 'recurring';
const TABS: Tab[] = ['invoices', 'documents', 'recurring'];

export function Payments({ tab }: { tab: Tab }) {
  return (
    <>
      <AppBar
        title={t('nav.payments')}
        tools={
          <a className="btn btn-secondary" href={href({ name: 'payments', tab: 'invoices' })}>
            <Icon id="plus" />
            {t('buttons.createPayment.label')}
          </a>
        }
      />
      <div className="content">
        <div className="toolbar-row">
          <div className="segmented" role="tablist" aria-label={t('nav.payments')}>
            {TABS.map((x) => (
              <a
                key={x}
                role="tab"
                aria-selected={x === tab}
                href={href({ name: 'payments', tab: x })}
                className="seg"
              >
                {t(`tabs.${x}`)}
              </a>
            ))}
          </div>
        </div>
        {tab === 'invoices' && <Invoices />}
        {tab === 'documents' && <Documents />}
        {tab === 'recurring' && <Recurring />}
      </div>
    </>
  );
}

type Payable = Extract<Invoice, { direction: 'payable' }>;

function Invoices() {
  const { data, counterparty, refresh } = useBank();
  const sign = useSign();
  const toasts = useToasts();
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  if (!data) return <TableSkeleton />;
  const payable = data.invoices.filter((i): i is Payable => i.direction === 'payable');
  const open = payable
    .filter((i) => i.status === 'unpaid')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const paid = payable
    .filter((i) => i.status !== 'unpaid')
    .sort((a, b) => b.dueDate.localeCompare(a.dueDate));
  const chosen = open.filter((i) => picked.includes(i.id));
  const total = {
    kopecks: chosen.reduce((s, i) => s + i.amount.kopecks, 0),
    currency: 'BYN' as const,
  };

  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  //черновики создает банк по счету, потом та же подпись, что у Веры, хеши тех черновиков, что человек увидит в окне
  const prepare = async () => {
    setBusy(true);
    try {
      const drafts = [];
      for (const inv of chosen) {
        drafts.push(
          await bank.createDraft({
            accountId: data.account.id,
            type: 'invoice',
            invoiceId: inv.id,
          }),
        );
      }
      void refresh();
      sign.open({
        action: 'sign',
        documents: drafts.map((d) => ({
          id: d.document.id,
          hash: d.hash,
          title: d.document.beneficiary.name,
          note: d.document.purpose.join(' '),
          amount: d.document.amount,
        })),
        onDone: (outcome) => {
          if (outcome.ok) setPicked([]);
          void refresh();
        },
      });
    } catch (err) {
      toasts.show({
        tone: 'fail',
        title: t(
          err instanceof ApiError && err.code === 'rule_blocked'
            ? 'statuses.checks.block'
            : 'errors.system.bankUnavailable',
        ),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="card flush appear" aria-label={t('tabs.invoices')}>
        {open.length === 0 ? (
          <p className="empty-line">{t('empty.invoices')}</p>
        ) : (
          <div
            className="table"
            role="table"
            style={{ ['--cols' as string]: '2.25rem minmax(0, 1fr) 7rem 8rem 9.5rem' }}
          >
            <div className="t-row t-head" role="row">
              <span />
              <span>{t('labels.invoice.number')}</span>
              <span>{t('labels.invoice.due')}</span>
              <span className="end">{t('labels.invoice.amount')}</span>
              <span />
            </div>
            {open.map((i) => (
              <label key={i.id} className={picked.includes(i.id) ? 't-row is-picked' : 't-row'}>
                <span className="t-cell">
                  <input
                    className="tick"
                    type="checkbox"
                    checked={picked.includes(i.id)}
                    onChange={() => toggle(i.id)}
                  />
                </span>
                <span className="t-cell">
                  <span className="t-name">
                    {t('labels.invoice.number')} №{' '}
                    {i.number}
                  </span>
                  <span className="r-sub block">{counterparty(i.counterpartyId)?.name}</span>
                </span>
                <span className="t-cell tnum">{dateRu(i.dueDate)}</span>
                <span className="t-cell end sum">{formatMoney(i.amount)}</span>
                <span className="t-cell">
                  <span className="status">{t('statuses.invoice.unpaid')}</span>
                </span>
              </label>
            ))}
          </div>
        )}
      </section>
      {open.length > 0 && (
        <section className="card pickbar appear" aria-live="polite">
          <div className="pick-text">
            {chosen.length > 0 ? (
              <span className="t-name">
                {t('labels.invoice.picked', { count: chosen.length, total })}
              </span>
            ) : (
              <span className="r-sub">{t('labels.invoice.pickHint')}</span>
            )}
          </div>
          <button
            className="btn btn-primary"
            type="button"
            disabled={chosen.length === 0 || busy}
            onClick={() => void prepare()}
          >
            {busy && <span className="spinner" aria-hidden="true" />}
            {busy ? t('buttons.preparePayments.pending') : t('buttons.preparePayments.label')}
          </button>
        </section>
      )}
      {paid.length > 0 && (
        <section className="card flush appear" aria-labelledby="paid">
          <div className="block-head">
            <h2 className="card-title" id="paid">
              {t('labels.invoice.paidTitle')}
            </h2>
          </div>
          <div
            className="table"
            role="table"
            style={{ ['--cols' as string]: 'minmax(0, 1fr) 7rem 8rem 9.5rem' }}
          >
            {paid.map((i) => (
              <div key={i.id} className="t-row" role="row">
                <span className="t-cell">
                  <span className="t-name">
                    {t('labels.invoice.number')} №{' '}
                    {i.number}
                  </span>
                  <span className="r-sub block">{counterparty(i.counterpartyId)?.name}</span>
                </span>
                <span className="t-cell tnum">{dateRu(i.dueDate)}</span>
                <span className="t-cell end sum">{formatMoney(i.amount)}</span>
                <span className="t-cell">
                  <span className={i.status === 'paid' ? 'status executed' : 'status'}>
                    {t(
                      i.status === 'paid' ? 'statuses.invoice.paid' : 'statuses.invoice.inProgress',
                    )}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

//фильтр документов по статусу, те же слова, что в ui.json, statuses.documentFilters
const FILTERS: Record<string, DocumentStatus[] | null> = {
  all: null,
  toSign: ['draft'],
  inBank: ['signed', 'sent', 'accepted'],
  executed: ['executed'],
  rejected: ['rejected'],
  revoked: ['revoked'],
};

function Documents() {
  const { data } = useBank();
  const [filter, setFilter] = useState('all');
  if (!data) return <TableSkeleton />;
  const allowed = FILTERS[filter];
  const docs = data.documents
    .filter((d) => !allowed || allowed.includes(d.status))
    .sort((a, b) => b.number.localeCompare(a.number));
  return (
    <>
      <div className="segmented filters" role="group" aria-label={t('labels.document.statusPath')}>
        {Object.keys(FILTERS).map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {t(`statuses.documentFilters.${f}`)}
          </button>
        ))}
      </div>
      <section className="card flush appear" aria-label={t('tabs.documents')}>
        {docs.length === 0 ? (
          <p className="empty-line">
            {t(filter === 'all' ? 'empty.documents' : 'empty.documentsFiltered')}
          </p>
        ) : (
          <div
            className="table"
            role="table"
            style={{ ['--cols' as string]: '7rem minmax(0, 1fr) 8rem 11rem' }}
          >
            <div className="t-row t-head" role="row">
              <span>{t('labels.document.number')}</span>
              <span>{t('labels.document.recipient')}</span>
              <span className="end">{t('labels.document.amount')}</span>
              <span>{t('labels.document.statusPath')}</span>
            </div>
            {docs.map((d) => (
              <a key={d.id} className="t-row" href={href({ name: 'document', id: d.id })}>
                <span className="t-cell">
                  <span className="t-name tnum">
                    №{' '}
                    {d.number}
                  </span>
                  <span className="r-sub tnum block">{dateRu(d.date)}</span>
                </span>
                <span className="t-cell">
                  <span className="t-name">{d.beneficiary.name}</span>
                  <span className="r-sub block">{d.purpose.join(' ')}</span>
                </span>
                <span className="t-cell end sum">{formatMoney(d.amount)}</span>
                <span className="t-cell">
                  <Status status={d.status} />
                </span>
              </a>
            ))}
          </div>
        )}
      </section>
      <p className="r-sub">{t('labels.document.revokeHint')}</p>
    </>
  );
}

function Recurring() {
  const { data, counterparty } = useBank();
  if (!data) return <TableSkeleton />;
  if (data.schedules.length === 0) {
    return (
      <section className="card empty-card appear">
        <p className="empty-line">{t('empty.recurring')}</p>
      </section>
    );
  }
  return (
    <section className="card flush appear" aria-label={t('tabs.recurring')}>
      <ul className="rows">
        {data.schedules.map((s) => (
          <li key={s.id}>
            <span className="r-main">
              <span className="r-title">{counterparty(s.counterpartyId)?.name}</span>
              <span className="r-sub">
                {s.purpose.join(' ')}, {t('labels.document.schedule', { dayOfMonth: s.dayOfMonth })}
              </span>
            </span>
            <span className="r-end">
              <span className="sum">{formatMoney(s.amount)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TableSkeleton() {
  return (
    <section className="card flush" aria-busy="true">
      <ul className="rows">
        {[0, 1, 2].map((i) => (
          <li key={i}>
            <span className="skel" style={{ width: `${60 - i * 10}%` }} />
          </li>
        ))}
      </ul>
    </section>
  );
}
