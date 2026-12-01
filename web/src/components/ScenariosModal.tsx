//окно и шторка «Сценарии» с меткой Демо (docs/design/screens/moves/09-scenarios.html)
import { DEMO_SCENARIOS, type DemoScenario } from '../lib/scenarios.ts';

export function ScenariosModal({
  open,
  busy,
  onClose,
  onRun,
  onReset,
}: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onRun: (scenario: DemoScenario) => void;
  onReset: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="overlay"
      role="presentation"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        className="dialog scenarios"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sc-title"
        aria-describedby="sc-lead"
      >
        <div className="dialog-top">
          <h2 id="sc-title">
            Сценарии<span className="demo-tag">Демо</span>
          </h2>
          <button className="btn btn-text" type="button" onClick={onClose}>
            Закрыть
          </button>
        </div>
        <p className="sc-lead" id="sc-lead">
          «Запустить» подготовит данные и подставит запрос в поле Веры. «Отправить» нажимаете вы,
          дальше все по-настоящему: модель, проверки, правила, подпись
        </p>
        <ul className="sc-grid">
          {DEMO_SCENARIOS.map((sc) => (
            <li key={sc.id} className="sc-card">
              <div className="sc-card-text">
                <h3 className="sc-title">{sc.title}</h3>
                <p className="sc-see" id={`sc-see-${sc.id}`}>
                  {sc.see}
                </p>
              </div>
              <button
                className={`btn ${sc.primary ? 'btn-primary' : 'btn-secondary'} sc-run`}
                type="button"
                disabled={busy}
                aria-describedby={`sc-see-${sc.id}`}
                onClick={() => onRun(sc)}
              >
                Запустить
              </button>
            </li>
          ))}
        </ul>
        <div className="sc-foot">
          <span>У этого устройства своя копия данных, другие устройства она не трогает</span>
          <button className="btn btn-text" type="button" disabled={busy} onClick={onReset}>
            Начать заново
          </button>
        </div>
      </section>
    </div>
  );
}
