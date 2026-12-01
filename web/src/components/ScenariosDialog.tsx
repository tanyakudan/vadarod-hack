//экран «Сценарии» поверх интерфейса: 4 колонки карточек на компьютере (moves/09-scenarios.html),
//высокая шторка со строками на телефоне (moves/phone/01-scenarios.html). Критерии оценки не пишем
import { useEffect, useRef } from 'react';
import { DEMO_SCENARIOS } from '../lib/demo.ts';
import { useDemo } from '../state/demo.tsx';
import { Icon } from './ui.tsx';

export function ScenariosDialog({ mobile }: { mobile: boolean }) {
  const demo = useDemo();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (demo.scenariosOpen && !el.open) el.showModal();
    else if (!demo.scenariosOpen && el.open) el.close();
  }, [demo.scenariosOpen]);

  if (!demo.demoMode || !demo.scenariosOpen) return null;

  return (
    <dialog
      ref={ref}
      className={mobile ? 'scenarios-sheet' : 'scenarios-dialog'}
      aria-labelledby="sc-t"
      aria-describedby="sc-lead"
      onCancel={(e) => {
        e.preventDefault();
        demo.closeScenarios();
      }}
      onClick={(e) => {
        if (e.target === ref.current) demo.closeScenarios();
      }}
    >
      {mobile ? (
        <section className="dialog scenarios-mobile-body">
          <div className="sheet-top">
            <span />
            <h2 id="sc-t">
              Сценарии<span className="demo-tag">Демо</span>
            </h2>
            <button className="btn btn-text end" type="button" onClick={demo.closeScenarios}>
              Закрыть
            </button>
          </div>
          <div className="sheet-body">
            <div className="sc-lead" id="sc-lead">
              <span>
                «Запустить» подготовит данные и подставит запрос в поле Веры. «Отправить» нажимаете
                вы, дальше все по-настоящему
              </span>
            </div>
            <ul className="sc-list">
              {DEMO_SCENARIOS.map((sc, i) => (
                <li key={sc.id} className="sc-row">
                  <span className="r-main">
                    <span className="r-title">{sc.title}</span>
                    <span className="r-sub" id={`scm-${i}`}>
                      {sc.see}
                    </span>
                  </span>
                  <button
                    className={`btn ${sc.primary ? 'btn-primary' : 'btn-secondary'} sc-run`}
                    type="button"
                    aria-describedby={`scm-${i}`}
                    disabled={demo.busy}
                    onClick={() => void demo.runScenario(sc, { mobile: true })}
                  >
                    Запустить
                  </button>
                </li>
              ))}
            </ul>
            <div className="sc-foot">
              <span>У этого устройства своя копия данных, другие устройства она не трогает</span>
              <button
                className="btn btn-text"
                type="button"
                disabled={demo.busy}
                onClick={() => void demo.resetSandbox()}
              >
                <Icon id="undo" />
                Начать заново
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="dialog scenarios">
          <div className="dialog-top">
            <h2 id="sc-t">
              Сценарии<span className="demo-tag">Демо</span>
            </h2>
            <button className="btn btn-text" type="button" onClick={demo.closeScenarios}>
              Закрыть
            </button>
          </div>
          <p className="sc-lead" id="sc-lead">
            «Запустить» подготовит данные и подставит запрос в поле Веры. «Отправить» нажимаете вы,
            дальше все по-настоящему: модель, проверки, правила, подпись
          </p>
          <ul className="sc-grid">
            {DEMO_SCENARIOS.map((sc, i) => (
              <li key={sc.id} className="sc-card">
                <h3 className="sc-title">{sc.title}</h3>
                <p className="sc-see" id={`sc-${i}`}>
                  {sc.see}
                </p>
                <button
                  className={`btn ${sc.primary ? 'btn-primary' : 'btn-secondary'} sc-run`}
                  type="button"
                  aria-describedby={`sc-${i}`}
                  disabled={demo.busy}
                  onClick={() => void demo.runScenario(sc, { mobile: false })}
                >
                  Запустить
                </button>
              </li>
            ))}
          </ul>
          <div className="sc-foot">
            <span>У этого устройства своя копия данных, другие устройства она не трогает</span>
            <button
              className="btn btn-text"
              type="button"
              disabled={demo.busy}
              onClick={() => void demo.resetSandbox()}
            >
              <Icon id="undo" />
              Начать заново
            </button>
          </div>
        </section>
      )}
    </dialog>
  );
}
