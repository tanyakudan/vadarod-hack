//панель «Как получен ответ» из журнала шагов (открыта по умолчанию в демо-режиме)
import type { TraceResponse } from '../lib/types.ts';

export function TracePanel({
  trace,
  open,
  onToggle,
}: {
  trace: TraceResponse | null;
  open: boolean;
  onToggle: () => void;
}) {
  if (!trace || trace.records.length === 0) return null;

  return (
    <section className="card trace-card" aria-labelledby="trace-title">
      <div className="block-head">
        <div>
          <h2 className="card-title" id="trace-title">
            Как получен ответ
          </h2>
          <p className="r-sub">
            Запрос {trace.requestId} ({trace.records.length} шагов)
          </p>
        </div>
        <button className="btn btn-text" type="button" onClick={onToggle}>
          {open ? 'Свернуть' : 'Открыть'}
        </button>
      </div>

      {open && (
        <div className="trace-body">
          <ol className="trace-list">
            {trace.records.map((rec) => (
              <li key={`${rec.requestId}-${rec.step}`} className={`trace-row trace-${rec.result}`}>
                <span className="trace-time tnum">+{(rec.offsetMs / 1000).toFixed(3)} с</span>
                <span className={`actor-badge actor-${rec.actor}`}>{rec.actorLabel}</span>
                <div className="trace-main">
                  <span className="trace-action">{rec.actionLabel}</span>
                  {rec.reason && <span className="r-sub">Причина: {rec.reason}</span>}
                  {rec.ruleRef && <span className="r-sub">Источник: {rec.ruleRef}</span>}
                </div>
                <span className="trace-result">{rec.resultLabel}</span>
                <span className="trace-hash mono" title={rec.shortHash}>
                  {rec.shortHash}
                </span>
              </li>
            ))}
          </ol>
          <p className="trace-chain">
            {trace.chain.ok
              ? `Цепочка хешей SHA-256 не прерывается (${trace.chain.count} записей)`
              : 'Нарушена целостность цепочки хешей'}
          </p>
        </div>
      )}
    </section>
  );
}
