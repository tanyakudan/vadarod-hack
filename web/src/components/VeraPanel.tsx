//панель Веры: разговор, поток шагов SSE с кнопкой Остановить, карточки ответа, уточнения,
//подсказка после запуска сценария и подпись черновиков
import { useEffect, useRef, useState } from 'react';
import { formatMoney } from '../lib/format.ts';
import { apiFetch } from '../lib/sandbox.ts';
import type { ClarifyOption, ClarifyView, PaymentDocument, VeraHealth } from '../lib/types.ts';
import uiJson from '../copy/ui.json' with { type: 'json' };

export type VeraCard = {
  template: string;
  kind: string;
  text: string;
  actions: string[];
  values?: Record<string, unknown>;
};

export type VeraMessage = {
  id: string;
  role: 'user' | 'vera' | 'demo';
  text?: string;
  cards?: VeraCard[];
  drafts?: PaymentDocument[];
  requestId?: string;
  clarifyOptions?: ClarifyOption[];
  baseText?: string;
  choices?: string[];
  demoTag?: string;
};

type ProgressState = {
  requestId: string;
  step: number;
  steps: number;
  action: string;
};

const ACTION_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(uiJson.buttons).map(([k, v]) => [k, (v as { label: string }).label]),
);

//коды ошибок человеку не показываем: текст из ui.json, а подробности в журнале
const ERROR_TEXTS: Record<string, string> = {
  bank_unavailable: uiJson.errors.system.bankUnavailable,
};
const ERROR_FALLBACK = uiJson.errors.system.veraUnavailable;

//формат номера запроса из contracts/log-format.md: r_ и 8 hex-знаков
function newRequestId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return `r_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function VeraPanel({
  health,
  inputText,
  onInputChange,
  demoLine,
  showSendHint,
  onClearSendHint,
  onResult,
  onOpenSign,
  onOpenTrace,
  onNavigateTab,
  externalMessage,
}: {
  health: VeraHealth | null;
  inputText: string;
  onInputChange: (v: string) => void;
  demoLine: string | null;
  showSendHint: boolean;
  onClearSendHint: () => void;
  onResult: (requestId: string | null) => Promise<void>;
  onOpenSign: (
    docs: PaymentDocument[],
    action: 'sign' | 'revoke',
    requestId?: string | null,
  ) => void;
  onOpenTrace: (requestId: string) => void;
  onNavigateTab: (tab: string) => void;
  externalMessage: VeraMessage | null;
}) {
  const [messages, setMessages] = useState<VeraMessage[]>([
    {
      id: 'welcome',
      role: 'vera',
      text: 'Здравствуйте, Анна. Помогаю с платежами, выпиской и налогами. Деньги уходят только после вашей подписи.',
    },
  ]);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (showSendHint && inputRef.current) {
      inputRef.current.focus();
    }
  }, [showSendHint]);

  useEffect(() => {
    if (externalMessage) {
      setMessages((prev) => [...prev, externalMessage]);
    }
  }, [externalMessage]);

  useEffect(() => {
    if (threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
  }, [messages, progress, demoLine]);

  const sendQuery = async (
    text: string,
    opts?: { choices?: string[]; baseText?: string; displayLabel?: string },
  ) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    onClearSendHint();
    if (!opts?.choices) {
      onInputChange('');
    }

    const userMsg: VeraMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: opts?.displayLabel ?? trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setSending(true);
    //номер запроса создаем сами: временный туннель Cloudflare может придержать поток SSE до конца,
    //и без него кнопка «Остановить» не знала бы, какой запрос остановить
    const ownRequestId = newRequestId();
    setProgress({ requestId: ownRequestId, step: 0, steps: 4, action: 'Разбираю запрос' });

    try {
      const res = await apiFetch('/api/vera/chat?stream=1', {
        method: 'POST',
        headers: { Accept: 'text/event-stream' },
        body: JSON.stringify({
          text: opts?.baseText ?? trimmed,
          requestId: ownRequestId,
          ...(opts?.choices ? { choices: opts.choices } : {}),
        }),
      });

      if (!res.ok || !res.body) {
        setMessages((prev) => [
          ...prev,
          { id: `e_${Date.now()}`, role: 'vera', text: 'Не удалось связаться с сервером Веры.' },
        ]);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let activeRequestId: string | null = ownRequestId;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';

        for (const chunk of chunks) {
          const lines = chunk.split('\n');
          const eventLine = lines.find((l) => l.startsWith('event: '));
          const dataLine = lines.find((l) => l.startsWith('data: '));
          if (!eventLine || !dataLine) continue;
          const eventName = eventLine.slice(7).trim();
          const data = JSON.parse(dataLine.slice(6)) as Record<string, unknown>;

          if (eventName === 'started' && typeof data.requestId === 'string') {
            activeRequestId = data.requestId;
            setProgress({
              requestId: activeRequestId,
              step: 0,
              steps: 4,
              action: 'Разбираю запрос',
            });
          } else if (eventName === 'step') {
            setProgress({
              requestId: activeRequestId ?? '',
              step: Number(data.step ?? 1),
              steps: Number(data.steps ?? 4),
              action: String(data.action ?? ''),
            });
          } else if (eventName === 'result') {
            const reqId = typeof data.requestId === 'string' ? data.requestId : activeRequestId;
            const cards = Array.isArray(data.answer) ? (data.answer as VeraCard[]) : [];
            const draftsRaw = Array.isArray(data.drafts)
              ? (data.drafts as { document: PaymentDocument }[])
              : [];
            const docs = draftsRaw.map((d) => d.document).filter(Boolean);

            //вопрос и подписи вариантов собирает сервер Веры по шаблонам, здесь только показываем
            const clarifyView = (data.clarifyView ?? null) as ClarifyView | null;
            if (clarifyView) {
              cards.push({
                template: clarifyView.template,
                kind: clarifyView.kind,
                text: clarifyView.text,
                actions: [],
              });
            }
            const clarifyOptions =
              clarifyView && clarifyView.options.length > 0 ? clarifyView.options : undefined;

            const veraMsg: VeraMessage = {
              id: `v_${Date.now()}`,
              role: 'vera',
              cards: cards.length > 0 ? cards : undefined,
              text: cards.length === 0 ? (data.stopped ? 'Остановлено' : 'Готово') : undefined,
              drafts: docs.length > 0 ? docs : undefined,
              requestId: reqId ?? undefined,
              clarifyOptions,
              baseText: opts?.baseText ?? trimmed,
              choices: opts?.choices ?? [],
            };
            setMessages((prev) => [...prev, veraMsg]);
            await onResult(reqId ?? null);
          } else if (eventName === 'error') {
            setMessages((prev) => [
              ...prev,
              {
                id: `err_${Date.now()}`,
                role: 'vera',
                text: ERROR_TEXTS[String(data.code)] ?? ERROR_FALLBACK,
              },
            ]);
          }
        }
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: `e_${Date.now()}`, role: 'vera', text: 'Соединение прервано.' },
      ]);
    } finally {
      setSending(false);
      setProgress(null);
    }
  };

  const handleStop = async () => {
    if (!progress?.requestId) return;
    await apiFetch('/api/vera/stop', {
      method: 'POST',
      body: JSON.stringify({ requestId: progress.requestId }),
    });
  };

  const handleActionClick = (action: string, msg: VeraMessage) => {
    if (
      (action === 'sign' ||
        action === 'signMany' ||
        action === 'payByPlan' ||
        action === 'payNow') &&
      msg.drafts?.length
    ) {
      onOpenSign(msg.drafts, 'sign', msg.requestId);
      return;
    }
    if (action === 'revoke' && msg.drafts?.length) {
      onOpenSign(msg.drafts, 'revoke', msg.requestId);
      return;
    }
    if (action === 'howAnswerMade' && msg.requestId) {
      onOpenTrace(msg.requestId);
      return;
    }
    if (action === 'openStatement') {
      onNavigateTab('statement');
      return;
    }
    if (action === 'openDocument' || action === 'openDocuments') {
      onNavigateTab('payments');
      return;
    }
    if (action === 'openTaxes') {
      onNavigateTab('taxes');
      return;
    }
  };

  const modelBadge =
    health?.llmAvailable === false
      ? 'Модель выключена'
      : health?.llmMode === 'adversarial'
        ? 'Режим: Нечестная'
        : health?.llmMode === 'replay'
          ? 'Режим: Запись'
          : 'ИИ-помощница в банке';

  return (
    <aside className="vera" aria-label="Вера">
      <div className="vera-head">
        <span className="mark" aria-hidden="true">
          В
        </span>
        <span className="who">
          <b>Вера</b>
          <span>{modelBadge}</span>
        </span>
      </div>

      <div className="vera-thread" ref={threadRef} role="log" aria-label="Разговор с Верой">
        {demoLine && (
          <div className="demo-line">
            <span className="demo-tag">Демо</span>
            <span>{demoLine}</span>
          </div>
        )}

        {messages.map((msg) => {
          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="msg me">
                <p className="bubble me">{msg.text}</p>
              </div>
            );
          }
          return (
            <div key={msg.id} className="msg">
              <span className="mark" aria-hidden="true">
                В
              </span>
              <div className="vera-cards">
                {msg.requestId && (
                  <div className="work-line">
                    <span>Готово</span>
                    <button
                      className="link-btn"
                      type="button"
                      onClick={() => msg.requestId && onOpenTrace(msg.requestId)}
                    >
                      Как получен ответ
                    </button>
                  </div>
                )}

                {msg.text && <p className="bubble">{msg.text}</p>}

                {msg.cards?.map((card, idx) => (
                  <div key={`${msg.id}-${idx}`} className={`bubble card-kind-${card.kind}`}>
                    <p className="card-text">{card.text}</p>
                    {card.actions.length > 0 && (
                      <div className="card-actions">
                        {card.actions.map((act) => (
                          <button
                            key={act}
                            className={`btn ${act === 'sign' || act === 'signMany' || act === 'payByPlan' ? 'btn-sign' : 'btn-secondary'}`}
                            type="button"
                            onClick={() => handleActionClick(act, msg)}
                          >
                            {ACTION_LABELS[act] ?? act}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                {msg.drafts && msg.drafts.length > 0 && (
                  <div className="draft-summary">
                    {msg.drafts.map((d) => (
                      <div key={d.id} className="draft-row">
                        <span>{d.beneficiary.name}</span>
                        <span className="tnum">
                          {formatMoney(d.amount.kopecks, d.amount.currency)}
                        </span>
                      </div>
                    ))}
                    <button
                      className="btn btn-sign block"
                      type="button"
                      onClick={() => msg.drafts && onOpenSign(msg.drafts, 'sign', msg.requestId)}
                    >
                      <span>Подписать ({msg.drafts.length})</span>
                      <span className="tnum">
                        {formatMoney(msg.drafts.reduce((s, d) => s + d.amount.kopecks, 0))}
                      </span>
                    </button>
                  </div>
                )}

                {msg.clarifyOptions && msg.clarifyOptions.length > 0 && (
                  <div className="chips">
                    {msg.clarifyOptions.map((opt) => (
                      <button
                        key={opt.id}
                        className="chip"
                        type="button"
                        disabled={sending}
                        onClick={() =>
                          void sendQuery(msg.baseText ?? '', {
                            baseText: msg.baseText,
                            choices: [...(msg.choices ?? []), opt.id],
                            displayLabel: opt.title,
                          })
                        }
                      >
                        <span>{opt.title}</span>
                        {opt.details && <span className="chip-details">{opt.details}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {progress && (
          <div className="work-progress">
            <span>
              Шаг {progress.step} из {progress.steps}: {progress.action}
            </span>
            <button className="btn btn-text" type="button" onClick={handleStop}>
              Остановить
            </button>
          </div>
        )}
      </div>

      <div className="vera-foot">
        {showSendHint && (
          <div className="demo-hint">
            <span>Запрос в поле. Нажмите «Отправить», дальше все по-настоящему</span>
          </div>
        )}
        <div className="chips" role="group" aria-label="Подсказки Веры">
          <button
            className="chip"
            type="button"
            disabled={sending}
            onClick={() => onInputChange('Оплати счета на этой неделе, чтобы хватило на налог')}
          >
            Оплатить счета на неделе
          </button>
          <button
            className="chip"
            type="button"
            disabled={sending}
            onClick={() => onInputChange('Сколько денег свободно до конца месяца')}
          >
            Сколько свободно
          </button>
        </div>
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuery(inputText);
          }}
        >
          <textarea
            ref={inputRef}
            rows={2}
            placeholder="Напишите Вере"
            value={inputText}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendQuery(inputText);
              }
            }}
          />
          <button
            className="btn btn-primary send"
            type="submit"
            disabled={sending || !inputText.trim()}
            aria-label="Отправить"
          >
            Отправить
          </button>
        </form>
        <p className="composer-note">
          Вера – ИИ-помощница и может ошибаться. Деньги уходят только после вашей подписи
        </p>
      </div>
    </aside>
  );
}
