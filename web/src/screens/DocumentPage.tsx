//платежное поручение: сумма, путь платежа, стороны и поля по СПР 2.02-2-2018 (contracts/bank-api.md, раздел 3).
//Отсюда же черновик подписывают, а отправленный платеж отзывают: подпись и отзыв идут через одно окно
import type { DocumentStatus, PaymentDocument } from '@vera/domain';
import { useEffect, useState } from 'react';
import { AppBar } from '../components/Shell.tsx';
import { Icon, Status } from '../components/ui.tsx';
import { ApiError, bank } from '../lib/api.ts';
import { t } from '../lib/copy.ts';
import templates from '../../../agent/src/answers/templates.json';
import { dateRu, formatMoney, ibanGroups, moneyNumber } from '../lib/format.ts';
import { href, navigate } from '../lib/router.ts';
import { useBank } from '../state/bank.tsx';
import { useSign } from '../state/sign.tsx';
import { useVera } from '../state/vera.tsx';

//путь платежа по статусам из AGENTS.md, раздел 7: draft → signed → sent → accepted → executed
const PATH: DocumentStatus[] = ['draft', 'signed', 'sent', 'accepted', 'executed'];

function StatusPath({ status }: { status: DocumentStatus }) {
  const stopAt = status === 'rejected' || status === 'revoked' ? 'sent' : status;
  const reached = PATH.indexOf(stopAt);
  const steps: { key: DocumentStatus; cls: string }[] = PATH.map((s, i) => ({
    key: s,
    //исполненный платеж дошел до конца: последний шаг тоже сделан, а не «сейчас»
    cls:
      i < reached || status === 'executed'
        ? 'done'
        : i === reached
          ? status === stopAt
            ? 'now'
            : 'done'
          : 'next',
  }));
  if (status === 'rejected' || status === 'revoked') {
    const cut = steps.slice(0, reached + 1);
    cut.push({ key: status, cls: status === 'rejected' ? 'fail' : 'now' });
    return <PathList steps={cut} />;
  }
  return <PathList steps={steps} />;
}

function PathList({ steps }: { steps: { key: DocumentStatus; cls: string }[] }) {
  return (
    <ol className="path" aria-label={t('labels.document.statusPath')}>
      {steps.map((s) => (
        <li key={s.key} className={s.cls} aria-current={s.cls === 'now' ? 'step' : undefined}>
          <span className="pd" />
          {t(`statuses.document.${s.key}`)}
        </li>
      ))}
    </ol>
  );
}

function Side({ kind, party }: { kind: 'payer' | 'recipient'; party: PaymentDocument['payer'] }) {
  return (
    <div className="doc-part">
      <span className="group-title">{t(`labels.document.${kind}`)}</span>
      <dl className="facts">
        <dt>{t(`labels.document.${kind}`)}</dt>
        <dd>{party.name}</dd>
        <dt>{t(`labels.document.${kind}Account`)}</dt>
        <dd className="mono">{ibanGroups(party.iban)}</dd>
        <dt>{t(`labels.document.${kind}Unp`)}</dt>
        <dd className="mono">{party.unp}</dd>
        <dt>{t(`labels.document.${kind}Bank`)}</dt>
        <dd>
          {party.bank.name}, {t('labels.document.bic')}{' '}
          <span className="mono">{party.bank.bic}</span>
        </dd>
      </dl>
    </div>
  );
}

export function DocumentPage({ id }: { id: string }) {
  const { data, refresh } = useBank();
  const sign = useSign();
  const vera = useVera();
  const [doc, setDoc] = useState<PaymentDocument | null>(null);
  const [missing, setMissing] = useState(false);
  const fromList = data?.documents.find((d) => d.id === id);

  useEffect(() => {
    bank
      .document(id)
      .then(setDoc)
      .catch((err: unknown) => setMissing(err instanceof ApiError && err.code === 'not_found'));
  }, [id, fromList?.status]);

  const back = (
    <a className="btn btn-text back" href={href({ name: 'payments', tab: 'documents' })}>
      <Icon id="left" />
      {t('tabs.documents')}
    </a>
  );
  if (missing) {
    return (
      <>
        <AppBar title={t('screens.document')} />
        <div className="content">
          {back}
          <p className="empty-line">{t('empty.documentsFiltered')}</p>
        </div>
      </>
    );
  }
  if (!doc) return <AppBar title={t('screens.document')} />;

  const openSign = (action: 'sign' | 'revoke') =>
    sign.open({
      action,
      documents: [
        {
          id: doc.id,
          hash: doc.hash,
          title: doc.beneficiary.name,
          note: doc.purpose.join(' '),
          amount: doc.amount,
        },
      ],
      onDone: () => void refresh(),
    });

  const remove = async () => {
    await bank.deleteDraft(doc.id).catch(() => null);
    await refresh();
    navigate({ name: 'payments', tab: 'documents' });
  };

  const code = doc.purposeCode;
  return (
    <>
      <AppBar title={`${t('screens.document')} №\u00a0${doc.number}`} sub={dateRu(doc.date)} />
      <div className="content">
        {back}
        <section className="card doc-page appear">
          <div className="doc-head">
            <p className="doc-sum">
              {moneyNumber(doc.amount)}
              <span className="cur">{' '}BYN</span>
            </p>
            <Status status={doc.status} />
          </div>
          <StatusPath status={doc.status} />
          {doc.status === 'rejected' && doc.rejectReason && (
            <div className="notice">
              <span className="notice-icon" aria-hidden="true">
                <Icon id="bang" />
              </span>
              <div className="notice-body">
                <p className="money-first">{t('labels.document.rejectReason')}</p>
                <RejectText code={doc.rejectReason.code} />
              </div>
            </div>
          )}
          <hr className="rule" />
          <div className="doc-grid">
            <Side kind="payer" party={doc.payer} />
            <Side kind="recipient" party={doc.beneficiary} />
            <div className="doc-part">
              <dl className="facts">
                <dt>{t('labels.document.purpose')}</dt>
                <dd>{doc.purpose.join(' ')}</dd>
                {code && (
                  <>
                    <dt>{t('labels.document.paymentCode')}</dt>
                    <dd className="mono">
                      {[code.paymentKind, code.sign, code.knp].filter(Boolean).join(' ')}
                    </dd>
                  </>
                )}
                <dt>{t('labels.document.currency')}</dt>
                <dd>{formatMoney(doc.amount)}</dd>
              </dl>
            </div>
          </div>
          <div className="card-actions">
            {doc.status === 'draft' && (
              <>
                <button className="btn btn-sign" type="button" onClick={() => openSign('sign')}>
                  <span className="sign-word">{t('buttons.sign.label')}</span>
                  <span className="sign-sum">
                    <span className="val">{formatMoney(doc.amount)}</span>
                  </span>
                </button>
                <button className="btn btn-secondary" type="button" onClick={() => void remove()}>
                  {t('buttons.deleteDraft.label')}
                </button>
              </>
            )}
            {doc.status === 'sent' && (
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => openSign('revoke')}
              >
                <Icon id="undo" />
                {t('buttons.revoke.label')}
              </button>
            )}
            {doc.status === 'rejected' && (
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => vera.send(t('suggestions.suggestWhyRejected'))}
              >
                <Icon id="pen" />
                {t('buttons.askVera.label')}
              </button>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

//причина отказа словами из тех же шаблонов, что у Веры (templates.json, rejectReasons): что случилось и как исправить
const REASONS = templates.rejectReasons as Record<
  string,
  { reason?: string; fix?: string } | string
>;
function RejectText({ code }: { code: string }) {
  const r = REASONS[code];
  if (!r || typeof r === 'string') return <p>{code}</p>;
  const cap = (s = '') => s.charAt(0).toUpperCase() + s.slice(1);
  return (
    <>
      <p>{cap(r.reason)}</p>
      <p className="r-sub">{cap(r.fix)}</p>
    </>
  );
}
