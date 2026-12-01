//панель Веры: справа на компьютере, отдельный экран на телефоне (app-map.md, «Где живет Вера»)
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { Icon, Mark, SegmentsText } from '../components/ui.tsx';
import { answer, t, uiText } from '../lib/copy.ts';
import { navigate } from '../lib/router.ts';
import { useBank } from '../state/bank.tsx';
import { pendingClarify, useVera, visibleCards, type Exchange } from '../state/vera.tsx';
import {
  AnswerCardView,
  ClarifyCard,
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

function ExchangeView({ ex, latest }: { ex: Exchange; latest: boolean }) {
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
      {ex.phase === 'error' && <ErrorAnswer code={ex.errorCode ?? 'llm_unavailable'} />}
      <SignedResult ex={ex} />
    </>
  );
}

function ErrorAnswer({ code }: { code: string }) {
  const segments = answer(ERROR_TEMPLATE[code] ?? 'errors.not_understood', {});
  if (!segments) return null;
  return (
    <VeraBubble>
      <SegmentsText segments={segments} />
    </VeraBubble>
  );
}

function Thread() {
  const vera = useVera();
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
  }, [vera.exchanges]);

  const last = vera.exchanges[vera.exchanges.length - 1];
  return (
    <div className="vera-thread" role="log" aria-label={t('labels.vera.plan')} ref={ref}>
      {data && <span className="day">{dayLabel(data.balance.asOf)}</span>}
      {hello && (
        <VeraBubble>
          <SegmentsText segments={hello} />
        </VeraBubble>
      )}
      {vera.exchanges.map((ex) => (
        <ExchangeView key={ex.id} ex={ex} latest={ex === last} />
      ))}
    </div>
  );
}

const dayLabel = (asOf: string) => t('labels.vera.today', { time: asOf.slice(11, 16) });

function Composer() {
  const vera = useVera();
  const area = useRef<HTMLTextAreaElement>(null);
  const empty = vera.draft.trim() === '';

  //«Изменить» кладет текст в поле: ставим курсор в конец, чтобы сразу править
  useEffect(() => {
    const el = area.current;
    if (el && document.activeElement !== el && vera.draft) {
      el.focus({ preventScroll: true });
      el.setSelectionRange(vera.draft.length, vera.draft.length);
    }
  }, [vera.draft]);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      vera.send(vera.draft);
    }
  };

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        vera.send(vera.draft);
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

function Foot() {
  const vera = useVera();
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
  const keys = SUGGESTIONS[vera.section] ?? SUGGESTIONS.home ?? [];
  return (
    <div className="vera-foot">
      <div className="chips" role="group" aria-label={t('labels.vera.plan')}>
        {keys.map((k) => {
          const label = uiText(`suggestions.${k}`);
          if (!label) return null;
          return (
            <button key={k} className="chip" type="button" onClick={() => vera.send(label)}>
              {label}
            </button>
          );
        })}
      </div>
      <Composer />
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
          <span className="end" />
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
      <Thread />
      <Foot />
    </aside>
  );
}
