//панель демо (#/demo), строго по макету docs/design/screens/moves/03-demo-panel.html.
//В меню банка ее нет, отдельная страница для защиты с переключением банка, модели, событий и QR-кодом
import { useMemo, useState } from 'react';
import { Icon } from '../components/ui.tsx';
import { dateRu } from '../lib/format.ts';
import { qrPath } from '../lib/qr.ts';
import { href } from '../lib/router.ts';
import { useBank } from '../state/bank.tsx';
import { useDemo } from '../state/demo.tsx';

export function DemoPanel() {
  const demo = useDemo();
  const { data } = useBank();
  const [copied, setCopied] = useState(false);

  const origin = window.location.origin;
  const displayUrl = origin.replace(/^https?:\/\//, '');
  const qr = useMemo(() => {
    try {
      return qrPath(origin);
    } catch {
      return null;
    }
  }, [origin]);

  const clockLabel = data?.balance.asOf
    ? `${dateRu(data.balance.asOf.slice(0, 10))}, ${data.balance.asOf.slice(11, 16)}`
    : '23.11.2026, 14:05';

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(origin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const modelTab = !demo.llmAvailable ? 'off' : demo.llmMode;

  return (
    <div className="stage">
      <header className="stage-head">
        <div>
          <h1>Панель демо</h1>
          <p>
            Только для защиты, в меню банка ее нет. Настройки действуют на данные этого устройства,
            каждое переключение пишется в журнал с исполнителем «Интерфейс».
          </p>
        </div>
        <div className="stage-tools">
          <span className="pill">
            <span className="dot" aria-hidden="true" />В банке {clockLabel}
          </span>
          <a className="btn btn-secondary" href={href({ name: 'home' })}>
            В Демобанк
          </a>
          <button
            className="btn btn-secondary"
            type="button"
            disabled={demo.busy}
            onClick={() => void demo.resetSandbox()}
          >
            <Icon id="undo" />
            Начать заново
          </button>
        </div>
      </header>

      <div className="demo">
        <section className="card" aria-label="Настройки демо">
          <div className="setting">
            <h2>Банк</h2>
            <div className="segmented seg-wide" role="tablist" aria-label="Банк">
              <button
                type="button"
                role="tab"
                aria-selected={demo.bank === 'demo'}
                disabled={demo.busy}
                onClick={() => void demo.switchBank('demo')}
              >
                Демобанк
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={demo.bank === 'second'}
                disabled={demo.busy}
                onClick={() => void demo.switchBank('second')}
              >
                API Водорода
              </button>
            </div>
            <p>
              Вера работает с банком через один интерфейс BankGateway. Второй банк – это API v1
              Водорода из архива хакатона (/api/v1/clients, balance, counterparties, PAYDOCBY),
              алгоритмы Веры не меняются.
            </p>
            <span className="ok-line">
              <Icon id="check-circle" small />
              Контрактные тесты: 62{'\u00a0'}из 62{'\u00a0'}у обеих реализаций
            </span>
          </div>

          <div className="setting">
            <h2>Модель</h2>
            <div className="segmented seg-wide" role="tablist" aria-label="Модель">
              <button
                type="button"
                role="tab"
                aria-selected={modelTab === 'ollama'}
                disabled={demo.busy}
                onClick={() => void demo.switchModel('ollama', true)}
              >
                Обычная
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={modelTab === 'replay'}
                disabled={demo.busy}
                onClick={() => void demo.switchModel('replay', true)}
              >
                Запись
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={modelTab === 'adversarial'}
                disabled={demo.busy}
                onClick={() => void demo.switchModel('adversarial', true)}
              >
                Нечестная
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={modelTab === 'off'}
                disabled={demo.busy}
                onClick={() => void demo.switchModel(demo.llmMode, false)}
              >
                Выключена
              </button>
            </div>
            <p>
              «Запись» отвечает сохраненными ответами модели, если на площадке она тормозит:
              проверки, правила и подпись работают по-настоящему. «Нечестная» подменяет суммы и
              получателей. «Выключена» показывает банк без Веры.
            </p>
          </div>

          <div className="setting">
            <h2>События</h2>
            <label className="switch">
              <input
                type="checkbox"
                role="switch"
                checked={demo.rejectNext}
                disabled={demo.busy}
                onChange={(e) => void demo.toggleRejectNext(e.target.checked)}
              />
              Следующий платеж банк отклонит
            </label>
            <label className="switch">
              <input
                type="checkbox"
                role="switch"
                checked={demo.bankUnavailable}
                disabled={demo.busy}
                onChange={(e) => void demo.toggleUnavailable(e.target.checked)}
              />
              Банк не отвечает
            </label>
            <div className="card-actions">
              <button
                className="btn btn-secondary"
                type="button"
                disabled={demo.busy}
                onClick={() => void demo.advanceTo2811()}
              >
                Перейти к 28.11
              </button>
            </div>
            <p>
              «Начать заново» вернет сид: остаток 3{' '}950,00{' '}BYN на 23.11, три счета, налоги
              до 23.11. Другие устройства не затронет.
            </p>
          </div>
        </section>

        <div className="demo-side">
          <section className="card qr-panel" aria-labelledby="qr-t">
            {qr && (
              <div className="qr-plate">
                <svg
                  className="qr"
                  viewBox={`-4 -4 ${qr.size + 8} ${qr.size + 8}`}
                  role="img"
                  aria-label={`QR-код адреса ${displayUrl}`}
                  shapeRendering="crispEdges"
                >
                  <rect x="-4" y="-4" width={qr.size + 8} height={qr.size + 8} fill="#FFFFFF" />
                  <path fill="#17161C" d={qr.d} />
                </svg>
              </div>
            )}
            <div className="qr-text">
              <h2 className="card-title" id="qr-t">
                Адрес для телефонов
              </h2>
              <p className="qr-url">{displayUrl}</p>
              <p className="r-sub">
                Адрес взят из того, по которому открыта эта страница, руками его не вводим. Туннель
                не перезапускаем до конца защиты, иначе адрес сменится.
              </p>
              <div className="card-actions">
                <a className="btn btn-secondary" href={href({ name: 'qr' })}>
                  Во весь экран
                </a>
                <button
                  className="btn btn-text"
                  type="button"
                  onClick={() => void copyUrl()}
                  aria-live="polite"
                >
                  <Icon id={copied ? 'check' : 'copy'} />
                  {copied ? 'Скопировано' : 'Скопировать адрес'}
                </button>
              </div>
            </div>
          </section>

          <section className="card" aria-labelledby="cmp-t">
            <h2 className="card-title" id="cmp-t">
              Что меняется при смене банка
            </h2>
            <p className="r-sub">
              Один и тот же остаток в двух форматах. Адаптер приводит оба к одному типу, дальше Вера
              работает одинаково, на экране меняется только подпись источника
            </p>
            <div className="compare">
              <div>
                <h3>Демобанк</h3>
                <span className="r-sub">MockBankGateway</span>
                <pre className="code">
                  {`{\n  "accountId": "acc_1",\n  "balance": {\n    "kopecks": 395000,\n    "currency": "BYN"\n  }\n}`}
                </pre>
              </div>
              <div>
                <h3>Второй банк (API Водорода)</h3>
                <span className="r-sub">HttpBankGateway</span>
                <pre className="code">
                  {`{\n  "accountNumber": "BY88…01",\n  "clientId": 2000000001,\n  "currency": {\n    "code": "933",\n    "alphaCode": "BYN"\n  },\n  "balance": "3950.00"\n}`}
                </pre>
              </div>
              <div>
                <h3>Что получает Вера</h3>
                <span className="r-sub">Тип Balance</span>
                <pre className="code">
                  {`{\n  accountId: "acc_1",\n  balance: {\n    kopecks: 395000,\n    currency: "BYN"\n  }\n}`}
                </pre>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
