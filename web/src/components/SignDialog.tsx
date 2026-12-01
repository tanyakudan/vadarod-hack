//подпись кодом из СМС. На компьютере – окно по центру, на телефоне – шторка снизу (app-map.md, «Подпись»).
//Окно – нативный <dialog>: браузер сам держит фокус внутри, закрывает по Esc и делает фон недоступным
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { ApiError, bank } from '../lib/api.ts';
import { t } from '../lib/copy.ts';
import { demoApi } from '../lib/demo.ts';
import { formatMoney } from '../lib/format.ts';
import { useBank } from '../state/bank.tsx';
import { useDemo } from '../state/demo.tsx';
import { useSign, type SignTask } from '../state/sign.tsx';
import { useToasts } from '../state/toasts.tsx';
import { Icon } from './ui.tsx';

//через сколько можно запросить код снова. Источника нет, решение для демо: как у СМС-подписи в интернет-банках
const RESEND_SECONDS = 60;
//сколько держим «Подписано» на кнопке, прежде чем закрыть окно: человек видит, что действие прошло (токен duration-slow)
const DONE_HOLD_MS = 700;
//шторку на телефоне закрывает свайп вниз дальше этой доли ее высоты (decisions.md, 49)
const SWIPE_CLOSE_SHARE = 0.25;

type Phase = 'requesting' | 'ready' | 'checking' | 'done' | 'failed';

const ERROR_TEXT: Record<string, string> = {
  code_expired: 'errors.sign.codeExpired',
  attempts_exceeded: 'errors.sign.noAttempts',
  hash_mismatch: 'errors.sign.changed',
  bank_unavailable: 'errors.system.bankUnavailable',
};

export function SignDialog({ sheet }: { sheet: boolean }) {
  const { task } = useSign();
  if (!task) return null;
  return <SignWindow key={task.documents.map((d) => d.id).join()} task={task} sheet={sheet} />;
}

function SignWindow({ task, sheet }: { task: SignTask; sheet: boolean }) {
  const { close } = useSign();
  const { refresh } = useBank();
  const demo = useDemo();
  const toasts = useToasts();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>('requesting');
  const [request, setRequest] = useState<{ id: string; length: number; requestId?: string } | null>(
    null,
  );
  const [code, setCode] = useState('');
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(RESEND_SECONDS);
  const [leaving, setLeaving] = useState(false);
  const [drag, setDrag] = useState(0);
  const dragStart = useRef<number | null>(null);

  const total = {
    kopecks: task.documents.reduce((s, d) => s + d.amount.kopecks, 0),
    currency: 'BYN' as const,
  };
  const count = task.documents.length;

  const ask = async () => {
    setPhase('requesting');
    setError(null);
    setCode('');
    setDemoCode(null);
    try {
      const sr = await bank.requestSignCode(
        task.documents.map((d) => ({ id: d.id, hash: d.hash })),
        task.action,
        task.requestId,
      );
      setRequest({ id: sr.id, length: sr.codeLength, requestId: sr.requestId ?? task.requestId });
      setWait(RESEND_SECONDS);
      setPhase('ready');
      if (demo.demoMode) {
        void demoApi
          .signCode()
          .then(setDemoCode)
          .catch(() => setDemoCode(null));
      }
      if (!sheet) requestAnimationFrame(() => input.current?.focus());
    } catch (err) {
      setPhase('failed');
      setError(errorText(err));
    }
  };

  useEffect(() => {
    dialog.current?.showModal();
    void ask();
  }, []);

  useEffect(() => {
    if (phase !== 'ready' || wait <= 0) return;
    const timer = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [phase, wait]);

  //уход окна: сначала анимация выхода (токен duration-base), потом настоящее закрытие
  const finish = (ok: boolean, docIds: string[] = []) => {
    setLeaving(true);
    window.setTimeout(() => {
      dialog.current?.close();
      close(ok ? { ok: true, docIds } : { ok: false });
    }, 240);
  };

  const submit = async (value: string, e?: FormEvent) => {
    e?.preventDefault();
    if (!request || value.length < request.length || phase === 'checking') return;
    setPhase('checking');
    setError(null);
    try {
      const res = await bank.confirmSign(request.id, value, {
        requestId: request.requestId,
        action: task.action,
        documentId: task.action === 'revoke' ? task.documents[0]?.id : undefined,
      });
      setPhase('done');
      const docIds = res.documents.map((d) => d.id);
      void refresh();
      toasts.show({
        tone: 'ok',
        title:
          task.action === 'revoke'
            ? t('notifications.paymentRevoked.title')
            : t('notifications.paymentsSent.title', { count }),
        text:
          task.action === 'revoke'
            ? undefined
            : t('notifications.paymentsSent.text', { count, total }),
      });
      window.setTimeout(() => finish(true, docIds), DONE_HOLD_MS);
    } catch (err) {
      setPhase(err instanceof ApiError && err.code === 'wrong_code' ? 'ready' : 'failed');
      setError(errorText(err));
      setCode('');
      requestAnimationFrame(() => input.current?.focus());
    }
  };

  const onCode = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, request?.length ?? 6);
    setCode(digits);
    setError(null);
    //код целиком – подписываем сразу, как при автоподстановке кода из СМС на телефоне
    if (request && digits.length === request.length) void submit(digits);
  };

  //свайп вниз за верх шторки: шторка идет за пальцем и закрывается, если ее утянули дальше четверти
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!sheet) return;
    dragStart.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragStart.current === null) return;
    setDrag(Math.max(0, e.clientY - dragStart.current));
  };
  const onUp = () => {
    if (dragStart.current === null) return;
    dragStart.current = null;
    const height = dialog.current?.offsetHeight ?? 1;
    if (drag > height * SWIPE_CLOSE_SHARE) finish(false);
    else setDrag(0);
  };

  const length = request?.length ?? 6;
  const cells = Array.from({ length }, (_, i) => code[i] ?? '');
  const disabled = phase !== 'ready';
  const label = task.action === 'revoke' ? t('buttons.revoke.label') : t('buttons.sign.label');
  const pending =
    task.action === 'revoke' ? t('buttons.revoke.pending') : t('buttons.sign.pending');
  const done = task.action === 'revoke' ? t('buttons.revoke.done') : t('buttons.sign.done');

  return (
    <dialog
      ref={dialog}
      className={`${sheet ? 'sign-sheet' : 'sign-dialog'}${leaving ? ' is-leaving' : ''}${drag ? ' is-dragging' : ''}`}
      style={drag ? { transform: `translateY(${drag}px)` } : undefined}
      aria-labelledby="sign-title"
      onCancel={(e) => {
        e.preventDefault();
        finish(false);
      }}
      onClick={(e) => {
        //нажатие по затемнению вокруг окна закрывает его, как «Отменить»
        if (e.target === dialog.current) finish(false);
      }}
    >
      <form className="dialog" onSubmit={(e) => void submit(code, e)}>
        <div
          className="dialog-top"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <h2 id="sign-title">
            {task.action === 'revoke' ? t('screens.revoke') : t('screens.sign')}
          </h2>
          <button className="btn btn-text" type="button" onClick={() => finish(false)}>
            {t('buttons.cancel.label')}
          </button>
        </div>
        <ul className="sign-docs">
          {task.documents.map((d) => (
            <li key={d.id}>
              <span>
                {d.title}
                {d.note && <span className="r-sub">{d.note}</span>}
              </span>
              <span>{formatMoney(d.amount)}</span>
            </li>
          ))}
          <li className="total">
            <span>{t('labels.sign.total')}</span>
            <span className="amt amt-static">{formatMoney(total)}</span>
          </li>
        </ul>
        <div className="code-block">
          <label className="code-label" htmlFor="sign-code">
            {demo.demoMode ? 'Код подтверждения' : t('labels.sign.code')}
          </label>
          {demo.demoMode && demoCode && (
            <div className="demo-code" role="note" aria-labelledby="demo-code-t">
              <span className="demo-tag">Демо</span>
              <span className="demo-code-text" id="demo-code-t">
                СМС на показе не отправляем. Код для этой подписи
              </span>
              <span className="demo-code-value">{demoCode}</span>
              <button
                className="btn btn-secondary"
                type="button"
                disabled={disabled}
                onClick={() => onCode(demoCode)}
              >
                Вставить код
              </button>
            </div>
          )}
          <div
            className={`code${error && phase === 'ready' ? ' err' : ''}${disabled ? ' off' : ''}`}
          >
            <input
              id="sign-code"
              ref={input}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={length}
              value={code}
              disabled={disabled}
              aria-describedby="sign-hint sign-error"
              aria-invalid={Boolean(error)}
              onChange={(e) => onCode(e.target.value)}
            />
            {cells.map((c, i) => (
              <span
                key={i}
                className={i === code.length && !disabled ? 'cell cur' : c ? 'cell filled' : 'cell'}
                aria-hidden="true"
              >
                {c}
              </span>
            ))}
          </div>
          <p className="code-msg" id="sign-error" role="alert">
            {error && (
              <>
                <Icon id="alert" small />
                {error}
              </>
            )}
          </p>
          {!demo.demoMode && phase !== 'done' && (
            <button
              className="btn btn-text resend"
              type="button"
              disabled={phase === 'ready' && wait > 0}
              onClick={() => void ask()}
            >
              {phase === 'ready' && wait > 0
                ? t('buttons.resendCode.wait', { seconds: wait })
                : t('buttons.resendCode.label')}
            </button>
          )}
        </div>
        <p className="hint" id="sign-hint">
          {t('labels.sign.hint')}
        </p>
        <button
          className={`btn btn-sign block${phase === 'done' ? ' is-done' : ''}${phase === 'checking' ? ' is-loading' : ''}`}
          type="submit"
          disabled={phase !== 'ready' && phase !== 'checking' && phase !== 'done'}
          aria-disabled={phase === 'done' || phase === 'checking'}
          aria-label={
            phase === 'ready'
              ? `${label}, ${t('labels.sign.summary', { count, total })}`
              : undefined
          }
        >
          <span className="sign-word">
            {phase === 'checking' && <span className="spinner" aria-hidden="true" />}
            {phase === 'done' && <Icon id="check" small />}
            {phase === 'checking' ? pending : phase === 'done' ? done : label}
          </span>
          <span className="sign-sum">
            <span className="val">{formatMoney(total)}</span>
          </span>
        </button>
      </form>
    </dialog>
  );
}

function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'wrong_code') {
      const left = err.details.attemptsLeft;
      return typeof left === 'number' && left > 0
        ? t('errors.sign.wrongCode', { attempts: left })
        : t('errors.sign.noAttempts');
    }
    const key = ERROR_TEXT[err.code];
    if (key) return t(key);
  }
  return t('errors.system.bankUnavailable');
}
