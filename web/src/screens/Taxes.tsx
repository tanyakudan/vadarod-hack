//налоги и взносы, сколько оставить до конца месяца и платежи календаря (docs/design/screens/desktop/14-taxes.html).
//«Подготовить платеж» отдает задачу Вере, реквизиты бюджета и проверку check_budget_fields делает она с банком
import { AppBar } from '../components/Shell.tsx';
import { t } from '../lib/copy.ts';
import { dateRu, formatMoney, moneyNumber, monthEnd } from '../lib/format.ts';
import { navigate } from '../lib/router.ts';
import { useBank } from '../state/bank.tsx';
import { useVera } from '../state/vera.tsx';
import { TableSkeleton } from './Payments.tsx';

export function Taxes() {
  const { data } = useBank();
  const vera = useVera();
  if (!data) {
    return (
      <>
        <AppBar title={t('screens.taxes')} />
        <div className="content">
          <TableSkeleton />
        </div>
      </>
    );
  }
  const end = monthEnd(data.account.bankDay.date);
  const due = data.taxes.filter((x) => x.status === 'due' && x.dueDate <= end);
  const paid = data.taxes.filter((x) => x.status !== 'due');
  const reserve = {
    kopecks: due.reduce((s, x) => s + x.amount.kopecks, 0),
    currency: 'BYN' as const,
  };
  const mobile = document.documentElement.classList.contains('mobile');
  const ask = (name: string) => {
    vera.send(`${t('buttons.preparePayment.label')}: ${name.toLowerCase()}`);
    if (mobile) navigate({ name: 'vera' });
  };
  return (
    <>
      <AppBar title={t('screens.taxes')} />
      <div className="content">
        <section className="card account appear" aria-labelledby="keep">
          <div className="account-top">
            <div>
              <h2 className="account-label" id="keep">
                {t('labels.taxes.reserve')}
              </h2>
              <p className="balance">
                {moneyNumber(reserve)}
                <span className="cur">{' '}BYN</span>
              </p>
            </div>
            <div className="free">
              <span className="account-label">{t('labels.home.balance')}</span>
              <p className="free-sum">{formatMoney(data.balance.balance)}</p>
            </div>
          </div>
          <p className="r-sub">{t('labels.taxes.reserveNote')}</p>
        </section>
        <section className="card flush appear" aria-labelledby="tx">
          {due.length === 0 ? (
            <p className="empty-line">{t('empty.taxes')}</p>
          ) : (
            <ul className="rows">
              {due.map((x) => (
                <li key={x.id} className="tax-row">
                  <span className="r-main">
                    <span className="r-title">{x.name}</span>
                    <span className="r-sub">{t('labels.taxes.dueOn', { dueDate: x.dueDate })}</span>
                  </span>
                  <span className="tax-end">
                    <span className="sum">{formatMoney(x.amount)}</span>
                    <button
                      className="btn btn-secondary"
                      type="button"
                      disabled={vera.busy}
                      onClick={() => ask(x.name)}
                    >
                      {t('buttons.preparePayment.label')}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {paid.length > 0 && (
          <section className="card flush appear" aria-labelledby="tx2">
            <div className="block-head">
              <h2 className="card-title" id="tx2">
                {t('labels.taxes.paid')}
              </h2>
            </div>
            <ul className="rows">
              {paid.map((x) => (
                <li key={x.id}>
                  <span className="r-main">
                    <span className="r-title">{x.name}</span>
                    <span className="r-sub">{x.paidDate ? dateRu(x.paidDate) : ''}</span>
                  </span>
                  <span className="r-end">
                    <span className="sum">{formatMoney(x.amount)}</span>
                    <span className="status executed">{t('statuses.document.executed')}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
