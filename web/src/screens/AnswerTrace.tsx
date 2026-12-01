//«Как получен ответ»: экран строится только из журнала (AGENTS.md, раздел 9). Кто сделал шаг, какое правило сработало
//и по какому документу, сколько прошло времени, и что цепочка хешей не прервана (docs/design/screens/desktop/16-answer-trace.html)
import { useEffect, useState } from 'react';
import { AppBar } from '../components/Shell.tsx';
import { Icon } from '../components/ui.tsx';
import { t } from '../lib/copy.ts';
import { href } from '../lib/router.ts';
import { readLog, type RequestLog } from '../lib/vera.ts';

export function AnswerTrace({ requestId }: { requestId: string }) {
  const [log, setLog] = useState<RequestLog | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLog(null);
    setFailed(false);
    readLog(requestId)
      .then(setLog)
      .catch(() => setFailed(true));
  }, [requestId]);

  const rules = (log?.records ?? []).filter((r) => r.actor === 'rules' && r.ruleRef);
  return (
    <>
      <AppBar title={t('screens.howAnswerMade')} sub={requestId} />
      <div className="content">
        <a className="btn btn-text back" href={href({ name: 'home' })}>
          <Icon id="left" />
          {t('labels.howAnswerMade.back')}
        </a>
        {failed && (
          <section className="card empty-card">
            <p className="empty-line">{t('labels.howAnswerMade.notReady')}</p>
          </section>
        )}
        {log && (
          <>
            {rules.length > 0 && (
              <section className="card appear" aria-labelledby="tr-rules">
                <h2 className="card-title" id="tr-rules">
                  {t('labels.howAnswerMade.rules')}
                </h2>
                <ul className="checks">
                  {rules.map((r) => (
                    <li key={r.step} className={`check-${r.result}`}>
                      <Icon id={r.result === 'ok' ? 'check' : 'alert'} small />
                      <span>
                        {r.actionLabel}: {r.resultLabel}
                        <small>
                          {t('labels.howAnswerMade.source')}: {r.ruleRef}
                        </small>
                        {r.citation && (
                          <small className="block">
                            {r.citation.docTitle} ({r.citation.section}): «{r.citation.quote}»
                          </small>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="card flush appear" aria-labelledby="tr-log">
              <div className="block-head">
                <h2 className="card-title" id="tr-log">
                  {t('labels.howAnswerMade.log')}
                </h2>
                <span className={log.chain.ok ? 'chain r-sub' : 'chain r-sub fail'}>
                  <Icon id={log.chain.ok ? 'check' : 'alert'} small />
                  {log.chain.ok
                    ? t('labels.howAnswerMade.hashChain')
                    : t('labels.howAnswerMade.hashBroken')}
                </span>
              </div>
              <div
                className="table"
                role="table"
                style={{ ['--cols' as string]: '3rem 7rem minmax(0, 1fr) 5rem 6rem' }}
              >
                <div className="t-row t-head" role="row">
                  <span>{t('labels.howAnswerMade.step')}</span>
                  <span>{t('labels.howAnswerMade.actor')}</span>
                  <span />
                  <span className="end">{t('labels.howAnswerMade.time')}</span>
                  <span className="end">#</span>
                </div>
                {log.records.map((r, i) => (
                  <div
                    key={r.step}
                    className="t-row log-row step-in"
                    role="row"
                    style={{ ['--i' as string]: Math.min(i, 12) / 2 }}
                  >
                    <span className="t-cell tnum r-sub">{r.step}</span>
                    <span className="t-cell">
                      <span className="who-chip">{r.actorLabel}</span>
                    </span>
                    <span className="t-cell">
                      <span className="t-name">{r.actionLabel}</span>
                      <span className="r-sub block">
                        {r.resultLabel}
                        {r.ruleRef ? `, ${r.ruleRef}` : ''}
                        {r.bank ? `, ${r.bank}` : ''}
                      </span>
                    </span>
                    <span className="t-cell end tnum r-sub">
                      {t('labels.howAnswerMade.offset', { count: r.offsetMs ?? 0 })}
                    </span>
                    <span className="t-cell end mono r-sub">{r.shortHash}</span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </>
  );
}
