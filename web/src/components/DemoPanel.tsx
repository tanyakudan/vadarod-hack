//панель демо (/demo) и полноэкранный QR-код (/demo/qr) по макетам 03-demo-panel.html и 12-qr.html
import { useState } from 'react';
import { formatDate } from '../lib/format.ts';
import { apiFetch } from '../lib/sandbox.ts';
import type { Account, VeraHealth } from '../lib/types.ts';
import { QrCode } from './QrCode.tsx';

export function DemoPanel({
  fullscreenQr,
  health,
  account,
  onNavigate,
  onRefresh,
}: {
  fullscreenQr: boolean;
  health: VeraHealth | null;
  account: Account | null;
  onNavigate: (path: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [rejectNext, setRejectNext] = useState(false);
  const [bankDown, setBankDown] = useState(false);
  const [copied, setCopied] = useState(false);

  const siteUrl = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
  const displayHost = siteUrl.replace(/^https?:\/\//, '');

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(siteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const input = document.createElement('input');
      input.value = siteUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const switchMode = async (patch: {
    bank?: 'demo' | 'second';
    llmMode?: 'ollama' | 'replay' | 'adversarial';
    llmAvailable?: boolean;
  }) => {
    setBusy(true);
    try {
      await apiFetch('/api/vera/demo/mode', {
        method: 'POST',
        body: JSON.stringify(patch),
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/vera/demo/reset', { method: 'POST', body: '{}' });
      setRejectNext(false);
      setBankDown(false);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleClock = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/vera/demo/clock', {
        method: 'POST',
        body: JSON.stringify({ date: '2026-11-28', time: '11:00' }),
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const toggleRejectNext = async (checked: boolean) => {
    setRejectNext(checked);
    await apiFetch('/api/vera/demo/reject-next', {
      method: 'POST',
      body: JSON.stringify({ code: checked ? 'account_closed' : null }),
    });
  };

  const toggleBankDown = async (checked: boolean) => {
    setBankDown(checked);
    await apiFetch('/api/vera/demo/unavailable', {
      method: 'POST',
      body: JSON.stringify({ on: checked }),
    });
  };

  if (fullscreenQr) {
    return (
      <main className="qr-full">
        <div className="qr-full-top">
          <span className="pill">
            <span className="demo-tag">Демо</span>Панель демо
          </span>
          <button className="btn btn-secondary" type="button" onClick={() => onNavigate('/demo')}>
            Закрыть
          </button>
        </div>
        <h1 className="qr-full-title">Откройте Демобанк с Верой на своем телефоне</h1>
        <QrCode value={siteUrl} className="qr" />
        <p className="qr-full-url">{displayHost}</p>
        <p className="qr-full-note">
          Наведите камеру телефона на код. У каждого телефона своя копия данных, пробуйте что
          угодно: показ это не сломает
        </p>
      </main>
    );
  }

  const currentModelTab = !health?.llmAvailable ? 'off' : (health?.llmMode ?? 'ollama');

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
          {account && (
            <span className="pill">
              <span className="dot" aria-hidden="true" />В банке {formatDate(account.bankDay.date)},{' '}
              {account.bankDay.time}
            </span>
          )}
          <button className="btn btn-secondary" type="button" disabled={busy} onClick={handleReset}>
            Начать заново
          </button>
          <button className="btn btn-text" type="button" onClick={() => onNavigate('/')}>
            В банк
          </button>
        </div>
      </header>

      <div className="demo-layout">
        <section className="card" aria-label="Настройки демо">
          <div className="setting">
            <h2>Банк</h2>
            <div className="segmented seg-wide" role="tablist" aria-label="Банк">
              <button
                type="button"
                role="tab"
                aria-selected={health?.bank !== 'second'}
                disabled={busy}
                onClick={() => switchMode({ bank: 'demo' })}
              >
                Демобанк
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={health?.bank === 'second'}
                disabled={busy}
                onClick={() => switchMode({ bank: 'second' })}
              >
                Второй банк
              </button>
            </div>
            <p className="r-sub">
              Вера работает с банком через один интерфейс BankGateway. Переключатель меняет
              реализацию под ним, алгоритмы Веры не меняются.
            </p>
          </div>

          <div className="setting">
            <h2>Модель</h2>
            <div className="segmented seg-wide" role="tablist" aria-label="Модель">
              <button
                type="button"
                role="tab"
                aria-selected={currentModelTab === 'ollama'}
                disabled={busy}
                onClick={() => switchMode({ llmMode: 'ollama', llmAvailable: true })}
              >
                Обычная
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={currentModelTab === 'replay'}
                disabled={busy}
                onClick={() => switchMode({ llmMode: 'replay', llmAvailable: true })}
              >
                Запись
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={currentModelTab === 'adversarial'}
                disabled={busy}
                onClick={() => switchMode({ llmMode: 'adversarial', llmAvailable: true })}
              >
                Нечестная
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={currentModelTab === 'off'}
                disabled={busy}
                onClick={() => switchMode({ llmAvailable: false })}
              >
                Выключена
              </button>
            </div>
            <p className="r-sub">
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
                checked={rejectNext}
                onChange={(e) => void toggleRejectNext(e.target.checked)}
              />
              Следующий платеж банк отклонит
            </label>
            <label className="switch">
              <input
                type="checkbox"
                role="switch"
                checked={bankDown}
                onChange={(e) => void toggleBankDown(e.target.checked)}
              />
              Банк не отвечает
            </label>
            <div className="card-actions">
              <button
                className="btn btn-secondary"
                type="button"
                disabled={busy}
                onClick={handleClock}
              >
                Перейти к 28.11
              </button>
            </div>
            <p className="r-sub">
              «Начать заново» вернет сид: остаток 3 950,00 BYN на 23.11, три счета, налоги до 23.11.
              Другие устройства не затронет.
            </p>
          </div>
        </section>

        <section className="card qr-panel" aria-labelledby="qr-t">
          <QrCode value={siteUrl} className="qr" />
          <div className="qr-text">
            <h2 className="card-title" id="qr-t">
              Адрес для телефонов
            </h2>
            <p className="qr-url">{displayHost}</p>
            <p className="r-sub">
              Адрес взят из того, по которому открыта эта страница, руками его не вводим. Туннель не
              перезапускаем до конца защиты, иначе адрес сменится.
            </p>
            <div className="card-actions">
              <button
                className="btn btn-secondary"
                type="button"
                onClick={() => onNavigate('/demo/qr')}
              >
                Во весь экран
              </button>
              <button className="btn btn-text" type="button" onClick={copyAddress}>
                {copied ? 'Скопировано' : 'Скопировать адрес'}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
