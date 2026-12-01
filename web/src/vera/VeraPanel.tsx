//панель Веры: справа на компьютере, отдельный экран на телефоне (app-map.md, «Где живет Вера»)
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Icon, Mark, SegmentsText } from '../components/ui.tsx';
import { answer, t, uiText } from '../lib/copy.ts';
import { href, navigate } from '../lib/router.ts';
import { readLog, type RequestLog } from '../lib/vera.ts';
import { useBank } from '../state/bank.tsx';
import { useDemo } from '../state/demo.tsx';
import { pendingClarify, useVera, visibleCards, type Exchange } from '../state/vera.tsx';
import {
  AnswerCardView,
  ClarifyCard,
  ErrorCard,
  SignedResult,
  UserBubble,
  VeraBubble,
  WorkCard,
  WorkLine,
} from './cards.tsx';
import { buildSteps } from './steps.ts';

//подсказки зависят от раздела, где человек сейчас (app-map.md, таблица подсказок)
const SUGGESTIONS: Record<string, string[]> = {
  home: ['suggestPayInvoices', 'suggestTaxThisMonth', 'suggestWhereMoney'],
  payments: ['suggestPayInvoices', 'suggestPaid'],
  statement: ['suggestLastMonthStatement', 'suggestCompare'],
  analytics: ['suggestCompare', 'suggestWhereMoney'],
  counterparties: ['suggestRepeat', 'suggestRecurring'],
  taxes: ['suggestTaxThisMonth', 'suggestBalance'],
};

//ошибка обмена – шаблон из errors: Вера честно говорит, что случилось, и что можно сделать без нее
const ERROR_TEMPLATE: Record<string, string> = {
  llm_unavailable: 'errors.llm_unavailable',
  bank_unavailable: 'errors.bank_unavailable',
  stopped: 'errors.stopped',
};

//в демо-режиме на телефоне журнал шагов раскрыт прямо под ответом, чтобы не уходить из разговора
function InlineTrace({ requestId }: { requestId: string }) {
  const [log, setLog] = useState<RequestLog | null>(null);
  useEffect(() => {
    let active = true;
    void readLog(requestId)
      .then((res) => {
        if (active) setLog(res);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [requestId]);
  if (!log || log.records.length === 0) return null;
  return (
    <details className="card inline-trace appear" open>
      <summary className="inline-trace-head">
        <span className="inline-trace-title">
          <Icon id="route" small />
          {t('screens.howAnswerMade')}
        </span>
        <span className={log.chain.ok ? 'chain r-sub' : 'chain r-sub fail'}>
          <Icon id={log.chain.ok ? 'check' : 'alert'} small />
          {log.chain.ok
            ? t('labels.howAnswerMade.hashChain')
            : t('labels.howAnswerMade.hashBroken')}
        </span>
      </summary>
      <ol className="inline-trace-list">
        {log.records.map((r) => (
          <li key={r.step} className="inline-trace-row">
            <span className="who-chip">{r.actorLabel}</span>
            <span className="inline-trace-main">
              <b>{r.actionLabel}</b>
              <span className="r-sub">
                {r.resultLabel}
                {r.ruleRef ? `, ${r.ruleRef}` : ''}
              </span>
            </span>
            <span className="mono r-sub">{r.shortHash}</span>
          </li>
        ))}
      </ol>
      <div className="inline-trace-foot">
        <a className="link" href={href({ name: 'trace', requestId })}>
          Открыть целиком
        </a>
      </div>
    </details>
  );
}

function ExchangeView({
  ex,
  latest,
  showInlineTrace,
}: {
  ex: Exchange;
  latest: boolean;
  showInlineTrace: boolean;
}) {
  const steps = ex.result ? buildSteps(ex.result) : [];
  const cards = ex.phase === 'done' ? visibleCards(ex) : [];
  //карточки ответа встают после того, как прошли шаги: на каждый шаг – step-stagger
  const delay = latest ? `calc(var(--duration-step-stagger) * ${steps.length})` : '0ms';
  //ход работы стоит на одном месте дерева: пока сервер думает и когда ответ пришел, это одна карточка, она не мигает
  const work =
    ex.phase === 'running' ? (
      <WorkCard steps={[]} running />
    ) : ex.phase === 'done' && steps.length > 0 ? (
      latest && !ex.signed ? (
        <WorkCard steps={steps} running={false} />
      ) : (
        <WorkLine ex={ex} steps={steps} />
      )
    ) : null;
  return (
    <>
      <UserBubble text={ex.text} time={ex.time} />
      {work}
      {ex.choice && <p className="choice appear">{ex.choice}</p>}
      {cards.map((c, i) => (
        <AnswerCardView key={`${c.template}-${i}`} ex={ex} card={c} delay={delay} />
      ))}
      {ex.phase === 'done' && cards.length === 0 && pendingClarify(ex) && <ClarifyCard ex={ex} />}
      {ex.phase === 'error' && <ErrorAnswer ex={ex} code={ex.errorCode ?? 'llm_unavailable'} />}
      <SignedResult ex={ex} />
      {showInlineTrace && latest && ex.phase === 'done' && ex.requestId && (
        <InlineTrace requestId={ex.requestId} />
      )}
    </>
  );
}

function ErrorAnswer({ ex, code }: { ex: Exchange; code: string }) {
  return <ErrorCard ex={ex} template={ERROR_TEMPLATE[code] ?? 'errors.not_understood'} />;
}

function Thread({ variant }: { variant: 'panel' | 'screen' }) {
  const vera = useVera();
  const demo = useDemo();
  const { data } = useBank();
  const ref = useRef<HTMLDivElement>(null);
  const firstName = data?.account.owner.fullName?.split(' ')[1];
  const hello = firstName ? answer('greeting.hello', { firstName }) : null;

  //разговор держим у последнего сообщения, как в мессенджере. Плавно – только если человек не просил меньше движения
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ top: el.scrollHeight, behavior: calm ? 'auto' : 'smooth' });
  }, [vera.exchanges, demo.activeScenario]);

  const last = vera.exchanges[vera.exchanges.length - 1];
  const showInlineTrace = demo.demoMode && variant === 'screen';
  return (
    <div className="vera-thread" role="log" aria-label={t('labels.vera.plan')} ref={ref}>
      {data && <span className="day">{dayLabel(data.balance.asOf)}</span>}
      {hello && (
        <VeraBubble>
          <SegmentsText segments={hello} />
        </VeraBubble>
      )}
      {demo.activeScenario && (
        <p className="demo-line appear">
          <span className="demo-tag">Демо</span>
          <span>
            Сценарий «{demo.activeScenario.title}» запущен. {demo.activeScenario.note}
          </span>
        </p>
      )}
      {vera.exchanges.map((ex) => (
        <ExchangeView key={ex.id} ex={ex} latest={ex === last} showInlineTrace={showInlineTrace} />
      ))}
    </div>
  );
}

const dayLabel = (asOf: string) => t('labels.vera.today', { time: asOf.slice(11, 16) });

function Composer({ variant, showHint }: { variant: 'panel' | 'screen'; showHint: boolean }) {
  const vera = useVera();
  const demo = useDemo();
  const area = useRef<HTMLTextAreaElement>(null);
  const empty = vera.draft.trim() === '';

  //на компьютере ставим курсор в конец поля; на телефоне клавиатуру не поднимаем, иначе она закроет подсказку
  useEffect(() => {
    const el = area.current;
    if (variant === 'screen' && showHint) return;
    if (el && document.activeElement !== el && vera.draft) {
      el.focus({ preventScroll: true });
      el.setSelectionRange(vera.draft.length, vera.draft.length);
    }
  }, [vera.draft, variant, showHint]);

  const doSend = () => {
    if (empty) return;
    demo.clearPromptHint();
    vera.send(vera.draft);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      doSend();
    }
  };

  return (
    <form
      className={showHint ? 'composer is-focus' : 'composer'}
      onSubmit={(e) => {
        e.preventDefault();
        doSend();
      }}
    >
      <label className="sr" htmlFor="vera-input">
        {t('labels.vera.inputPlaceholder')}
      </label>
      <textarea
        id="vera-input"
        ref={area}
        rows={1}
        placeholder={t('labels.vera.inputPlaceholder')}
        value={vera.draft}
        aria-describedby={showHint ? 'demo-hint' : undefined}
        onChange={(e) => vera.setDraft(e.target.value)}
        onKeyDown={onKey}
        enterKeyHint="send"
      />
      <button
        className="btn btn-primary send"
        type="submit"
        aria-label={t('buttons.send.label')}
        disabled={empty}
      >
        <Icon id="send" />
      </button>
    </form>
  );
}

function Foot({ variant }: { variant: 'panel' | 'screen' }) {
  const vera = useVera();
  const demo = useDemo();
  if (vera.busy) {
    return (
      <div className="vera-foot">
        <button className="btn btn-secondary btn-stop appear" type="button" onClick={vera.stop}>
          <Icon id="stop" />
          {t('buttons.stop.label')}
        </button>
        <p className="composer-note">{t('labels.vera.note')}</p>
      </div>
    );
  }
  const showHint = Boolean(demo.activeScenario?.hasPrompt && vera.draft.trim());
  const keys = SUGGESTIONS[vera.section] ?? SUGGESTIONS.home ?? [];
  const followUp =
    demo.activeScenario?.followUp && vera.exchanges.length > 0
      ? demo.activeScenario.followUp
      : null;
  return (
    <div className="vera-foot">
      {showHint ? (
        <p className="demo-hint" id="demo-hint">
          <Icon id="send" small />
          <span>Запрос в поле. Нажмите «Отправить», дальше все по-настоящему</span>
        </p>
      ) : (
        <div className="chips" role="group" aria-label={t('labels.vera.plan')}>
          {followUp && (
            <button
              className="chip"
              type="button"
              onClick={() => {
                demo.clearPromptHint();
                vera.send(followUp);
              }}
            >
              {followUp}
            </button>
          )}
          {keys.map((k) => {
            const label = uiText(`suggestions.${k}`);
            if (!label) return null;
            return (
              <button
                key={k}
                className="chip"
                type="button"
                onClick={() => {
                  demo.clearPromptHint();
                  vera.send(label);
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
      <Composer variant={variant} showHint={showHint} />
      <p className="composer-note">{t('labels.vera.note')}</p>
    </div>
  );
}

export function VeraPanel({
  variant,
  collapsed,
  onToggle,
  backLabel,
}: {
  variant: 'panel' | 'screen';
  collapsed?: boolean;
  onToggle?: () => void;
  backLabel?: string;
}) {
  const demo = useDemo();
  if (variant === 'panel' && collapsed) {
    return (
      <aside className="vera vera-rail-wrap" aria-label={t('nav.vera')}>
        <div className="vera-collapsed vera-rail">
          <button
            className="btn btn-text btn-icon rail-btn"
            type="button"
            aria-label={t('buttons.expandVera.label')}
            aria-expanded="false"
            onClick={onToggle}
          >
            <Mark />
          </button>
        </div>
      </aside>
    );
  }
  return (
    <aside
      className={variant === 'screen' ? 'vera vera-screen' : 'vera'}
      aria-label={t('nav.vera')}
    >
      {variant === 'screen' ? (
        <div className="nav">
          <button
            className="btn btn-text back"
            type="button"
            onClick={() => (history.length > 1 ? history.back() : navigate({ name: 'home' }))}
          >
            <Icon id="left" />
            <span>{backLabel ?? t('nav.home')}</span>
          </button>
          <span className="title">
            <Mark />
            <span>{t('nav.vera')}</span>
          </span>
          {demo.demoMode ? (
            <button
              className="btn demo-open demo-open-compact end"
              type="button"
              aria-haspopup="dialog"
              onClick={demo.openScenarios}
            >
              Демосценарии
            </button>
          ) : (
            <span className="end" />
          )}
        </div>
      ) : (
        <div className="vera-head">
          <Mark />
          <span className="who">
            <b>{t('nav.vera')}</b>
            <span>{t('labels.vera.role')}</span>
          </span>
          <button
            className="btn btn-text btn-icon"
            type="button"
            aria-label={t('buttons.collapseVera.label')}
            aria-expanded="true"
            onClick={onToggle}
          >
            <Icon id="panel" />
          </button>
        </div>
      )}
      <Thread variant={variant} />
      <Foot variant={variant} />
    </aside>
  );
}
