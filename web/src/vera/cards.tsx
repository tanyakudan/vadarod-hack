//карточки разговора. Текст карточек приходит с сервера готовым из шаблонов, здесь только раскладка, кнопки и расчеты сумм
import type { Money } from '@vera/domain';
import { useState, type ReactNode } from 'react';
import {
  Icon,
  Mark,
  SegmentsText,
  Status as DocStatus,
  type Calc,
  type CalcRow,
} from '../components/ui.tsx';
import {
  answer,
  buttonDone,
  buttonLabel,
  displayValues,
  t,
  uiText,
  type Segment,
  type Values,
} from '../lib/copy.ts';
import { formatMoney } from '../lib/format.ts';
import { href, navigate, type Route } from '../lib/router.ts';
import type { AnswerCard, CheckLine } from '../lib/vera.ts';
import { useBank, type BankData } from '../state/bank.tsx';
import { pendingClarify, useVera, type Exchange } from '../state/vera.tsx';
import templates from '../../../agent/src/answers/templates.json';
import { documentOf, requestFor } from './requests.ts';
import { ServiceApplicationCard, ServiceParamsForm } from './service-form.tsx';
import type { WorkStep } from './steps.ts';

//куда ведут кнопки «Открыть …»: каждый ответ Веры можно проверить в банке (app-map.md, «Навигация»)
const NAV: Record<string, Route> = {
  openStatement: { name: 'statement', tab: 'operations' },
  openAnalytics: { name: 'statement', tab: 'analytics' },
  openPayments: { name: 'payments', tab: 'documents' },
  openPayment: { name: 'payments', tab: 'documents' },
  openInvoices: { name: 'payments', tab: 'invoices' },
  openTaxes: { name: 'taxes' },
  openCounterparties: { name: 'counterparties' },
  openCounterparty: { name: 'counterparties' },
  openRecurring: { name: 'payments', tab: 'recurring' },
  createPayment: { name: 'payments', tab: 'invoices' },
};

const money = (kopecks: number): Money => ({ kopecks, currency: 'BYN' });

//расчет для сумм, которые можно разложить по данным банка: итог черновиков и деньги на налоги до конца месяца
function calcsFor(ex: Exchange, data: BankData | null): Record<string, Calc> {
  const out: Record<string, Calc> = {};
  const drafts = ex.result?.drafts ?? [];
  if (drafts.length > 1) {
    const rows: CalcRow[] = drafts.map((d) => ({
      label: d.document.purpose.join(' '),
      value: formatMoney(d.document.amount),
    }));
    const sum = drafts.reduce((s, d) => s + d.document.amount.kopecks, 0);
    rows.push({ label: t('labels.sign.total'), value: formatMoney(money(sum)), total: true });
    out.total = { rows };
  }
  const taxes = (data?.taxes ?? []).filter((x) => x.status === 'due');
  if (taxes.length > 0) {
    const rows: CalcRow[] = taxes.map((x) => ({ label: x.name, value: formatMoney(x.amount) }));
    const sum = taxes.reduce((s, x) => s + x.amount.kopecks, 0);
    rows.push({ label: t('labels.sign.total'), value: formatMoney(money(sum)), total: true });
    out.reserve = { rows };
    out.taxAmount = { rows };
  }
  return out;
}

//«Как я поняла» приходит одним абзацем: делим его на пункты по предложениям, значения из банка не режем
function sentences(segments: Segment[]): Segment[][] {
  const out: Segment[][] = [[]];
  for (const s of segments) {
    if (s.kind !== 'text') {
      out[out.length - 1]?.push(s);
      continue;
    }
    const parts = s.text.split(/(?<=\.)\s+/);
    parts.forEach((p, i) => {
      if (i > 0) out.push([]);
      if (p) out[out.length - 1]?.push({ kind: 'text', text: p });
    });
  }
  return out.filter((x) => x.some((s) => s.kind === 'value' || s.text.trim()));
}

function useActions(ex: Exchange, card: AnswerCard) {
  const vera = useVera();
  const { data } = useBank();
  return (action: string, label: string) => {
    if (action === 'sign') return vera.sign(ex);
    if (handleDocAction(vera, ex, card, data, action, label)) return;
    if (action === 'cancel' || action === 'saveSchedule')
      return vera.settle(ex, doneLabel(action, label));
    if (action === 'postpone')
      return vera.settle(ex, doneLabel(action, label, card), { dropDrafts: true });
    if (action === 'retry') return vera.retry(ex);
    const request = requestFor(action, card, data);
    if (request) return vera.send(request);
    if (action === 'edit') return vera.edit(ex);
    if (action === 'payByPlan' || action === 'payAllNow') return vera.choose(ex, action, label);
    //«Оплатить сейчас» после предупреждения ведет прямо в подпись, как и записано у кнопки в ui.json (opens: sign)
    if (action === 'payNow' || action === 'pay') return vera.sign(ex);
    if (action === 'howAnswerMade' && ex.requestId)
      return navigate({ name: 'trace', requestId: ex.requestId });
    if (action.startsWith('suggest')) return vera.send(label);
    const route = NAV[action];
    if (route) navigate(route);
  };
}

//кнопки с документом из ответа: отзыв кодом, удаление черновика, «Исправить счет» – открыть отклоненный документ
function handleDocAction(
  vera: ReturnType<typeof useVera>,
  ex: Exchange,
  card: AnswerCard,
  data: BankData | null,
  action: string,
  label: string,
): boolean {
  const doc = documentOf(card, data);
  //«Открыть платеж» с номером в карточке ведет в сам документ, без номера – в список документов
  if (action === 'openPayment') {
    if (!doc) return false;
    navigate({ name: 'document', id: doc.id });
    return true;
  }
  if (action !== 'revoke' && action !== 'deleteDraft' && action !== 'fixAccount') return false;
  if (!doc) return true;
  if (action === 'revoke') vera.revoke(ex, doc);
  else if (action === 'deleteDraft') vera.deleteDraft(ex, doc, doneLabel(action, label));
  else navigate({ name: 'document', id: doc.id });
  return true;
}

//после нажатия кнопка превращается в итог словами из ui.json: «Расписание сохранено», «Перенесено на 28.11»
function doneLabel(action: string, label: string, card?: AnswerCard): string {
  return buttonDone(action, (card?.values ?? {}) as Values) ?? label;
}

//ответ без сервера («Банк не отвечает», «Модель недоступна») собирается здесь же, но кнопки у него те,
//что записаны в шаблоне: «Повторить», «Создать платеж», «Открыть выписку»
export function ErrorCard({ ex, template }: { ex: Exchange; template: string }) {
  const segments = answer(template, {});
  if (!segments) return null;
  const card: AnswerCard = {
    template,
    kind: 'error',
    values: {},
    segments,
    text: segments.map((x) => x.text).join(''),
    actions: templateActions(template),
  };
  return (
    <>
      <VeraBubble>
        <SegmentsText segments={segments} />
      </VeraBubble>
      <Actions ex={ex} card={card} primary={false} />
    </>
  );
}

function templateActions(path: string): string[] {
  let node: unknown = templates;
  for (const key of path.split('.')) node = (node as Record<string, unknown> | undefined)?.[key];
  const actions = (node as { actions?: unknown } | undefined)?.actions;
  return Array.isArray(actions) ? actions.filter((a): a is string => typeof a === 'string') : [];
}

//кнопки, у которых есть путь в этой версии (С25). Прогноз, напоминание и пропуск месяца – ходы 4 и 5
//(AGENTS.md, раздел 6) и расписание с пропусками, их пока не показываем, пустой кнопки на экране нет
const SUPPORTED = new Set([
  ...Object.keys(NAV),
  'sign',
  'edit',
  'payByPlan',
  'payAllNow',
  'payNow',
  'pay',
  'howAnswerMade',
  'revoke',
  'cancel',
  'deleteDraft',
  'fixAccount',
  'saveSchedule',
  'postpone',
  'retry',
  'preparePayment',
  'preparePayments',
  'showFromHistoryStart',
]);
const isSupported = (a: string) => SUPPORTED.has(a) || a.startsWith('suggest');

function Actions({ ex, card, primary }: { ex: Exchange; card: AnswerCard; primary: boolean }) {
  const run = useActions(ex, card);
  const list = (card.actions ?? []).filter(isSupported);
  if (list.length === 0 || ex.superseded || ex.choice) return null;
  return (
    <div className="card-actions calc-wrap">
      {list.map((a, i) => {
        const label = buttonLabel(a, (card.values ?? {}) as Values) ?? uiText(`suggestions.${a}`);
        if (!label) return null;
        return (
          <button
            key={a}
            type="button"
            className={`btn ${primary && i === 0 ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => run(a, label)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function UserBubble({ text, time }: { text: string; time: string }) {
  return (
    <div className="msg me appear">
      <p className="bubble me last">
        {text}
        <span className="time">{time}</span>
      </p>
    </div>
  );
}

export function VeraBubble({ children, mark = true }: { children: ReactNode; mark?: boolean }) {
  return (
    <div className="msg appear">
      {mark ? <Mark /> : <span className="slot" />}
      <div className={mark ? 'bubble last' : 'bubble'}>{children}</div>
    </div>
  );
}

//ход работы. Пока сервер думает – один текущий шаг. Когда пришел ответ – шаги из журнала появляются по очереди
//с задержкой step-stagger: они пришли пачкой, и так видно, что шли по порядку
export function WorkCard({ steps, running }: { steps: WorkStep[]; running: boolean }) {
  const total = running ? 1 : steps.length;
  const done = running ? 0 : steps.length;
  return (
    <article className="card work appear" aria-label={t('labels.vera.plan')}>
      <div className="work-head">
        <div className="work-row">
          <span className="card-title">{t('labels.vera.plan')}</span>
          <span className="cap" aria-live="polite">
            {running ? t('labels.vera.parsing') : t('labels.vera.stepsDone', { count: done })}
          </span>
        </div>
        <div
          className={running ? 'track is-running' : 'track'}
          role="progressbar"
          aria-label={t('labels.vera.plan')}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
        >
          <i style={{ width: running ? '24%' : '100%' }} />
        </div>
      </div>
      <ol className="steps">
        {running ? (
          <li className="step step-now" aria-current="step">
            <span className="dot" />
            <span>{t('labels.vera.parsing')}</span>
          </li>
        ) : (
          steps.map((s, i) => (
            <li key={s.key + i} className="step step-done step-in" style={{ ['--i' as string]: i }}>
              <span className="dot">
                <Icon id="check" small />
              </span>
              <span>{s.label}</span>
            </li>
          ))
        )}
      </ol>
    </article>
  );
}

//свернутый ход работы у прошлых ответов: итог слева, путь к журналу справа
export function WorkLine({ ex, steps }: { ex: Exchange; steps: WorkStep[] }) {
  return (
    <div className="work-line appear">
      <span>
        <Icon id="check" small />
        {t('labels.vera.stepsDone', { count: steps.length })}
      </span>
      {ex.requestId && (
        <a className="link" href={href({ name: 'trace', requestId: ex.requestId })}>
          <Icon id="route" small />
          {t('buttons.howAnswerMade.label')}
        </a>
      )}
    </div>
  );
}

export function AnswerCardView({
  ex,
  card,
  delay,
}: {
  ex: Exchange;
  card: AnswerCard;
  delay: string;
}) {
  const { data } = useBank();
  const calcs = calcsFor(ex, data);
  const style = { animationDelay: delay };
  if (card.kind === 'understood')
    return <Understood ex={ex} card={card} calcs={calcs} delay={delay} />;
  if (card.kind === 'warning' || card.kind === 'error') {
    return (
      <article className="card notice appear" style={style}>
        <span className="notice-icon" aria-hidden="true">
          <Icon id="bang" />
        </span>
        <div className="notice-body">
          <p>
            <SegmentsText segments={card.segments} calcs={calcs} />
          </p>
          {!ex.choice && <Actions ex={ex} card={card} primary />}
        </div>
      </article>
    );
  }
  const isServiceDraft =
    card.template === 'services.json_draft' &&
    ex.result?.serviceJson &&
    ex.result.serviceJson.status === 'draft_ready';
  return (
    <>
      <div className="msg appear" style={style}>
        <Mark />
        <div className="bubble last">
          <SegmentsText segments={card.segments} calcs={calcs} />
        </div>
      </div>
      {isServiceDraft && ex.result?.serviceJson && (
        <ServiceApplicationCard serviceJson={ex.result.serviceJson} signed={Boolean(ex.signed)} />
      )}
      {!ex.signed && <Actions ex={ex} card={card} primary={Boolean(isServiceDraft)} />}
    </>
  );
}

function CheckList({ lines }: { lines: CheckLine[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="group">
      <div className="group-title">{t('labels.vera.checked')}</div>
      <ul className="checks">
        {lines.map((c) => (
          <li key={c.rule} className={`check-${c.result}`}>
            <Icon id={c.result === 'ok' ? 'check' : 'alert'} small />
            <span>
              {c.text}
              <small>{c.sourceLine}</small>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Understood({
  ex,
  card,
  calcs,
  delay,
}: {
  ex: Exchange;
  card: AnswerCard;
  calcs: Record<string, Calc>;
  delay: string;
}) {
  const vera = useVera();
  const drafts = (ex.result?.drafts ?? []).filter((d) => d.signable);
  const total = money(drafts.reduce((s, d) => s + d.document.amount.kopecks, 0));
  const blocked = ex.result?.checkLines.some((c) => c.result === 'block') ?? false;
  const signed = Boolean(ex.signed);
  const canSign = drafts.length > 0 && !blocked && !ex.superseded && card.actions?.includes('sign');
  const signLabel = buttonLabel('signMany', { count: drafts.length, total });
  return (
    <article
      className="card understood appear"
      style={{ animationDelay: delay }}
      aria-label={t('labels.vera.understood')}
    >
      <h3 className="card-title">
        {answer('understood.title', {})?.[0]?.text ?? t('labels.vera.understood')}
      </h3>
      <ol className="plan">
        {sentences(card.segments).map((s, i) => (
          <li key={i}>
            <SegmentsText segments={s} calcs={calcs} />
          </li>
        ))}
      </ol>
      <hr className="rule" />
      <CheckList lines={ex.result?.checkLines ?? []} />
      {(canSign || signed) && (
        <div className="card-actions">
          <button
            type="button"
            className={signed ? 'btn btn-sign is-done' : 'btn btn-sign'}
            aria-disabled={signed}
            aria-label={signed ? undefined : (signLabel ?? undefined)}
            onClick={() => !signed && vera.sign(ex)}
          >
            <span className="sign-word">
              {signed && <Icon id="check" small />}
              {signed ? t('buttons.sign.done') : t('buttons.sign.label')}
            </span>
            <span className="sign-sum">
              <span className="val">{formatMoney(total)}</span>
            </span>
          </button>
        </div>
      )}
      {!signed && <Actions ex={ex} card={withoutSignAndEdit(card)} primary />}
      <div className="row-actions">
        {!signed && !ex.superseded && card.actions?.includes('edit') && (
          <button type="button" className="btn btn-secondary" onClick={() => vera.edit(ex)}>
            {t('buttons.edit.label')}
          </button>
        )}
        {ex.requestId && (
          <a className="link" href={href({ name: 'trace', requestId: ex.requestId })}>
            <Icon id="route" small />
            {t('buttons.howAnswerMade.label')}
          </a>
        )}
      </div>
    </article>
  );
}

//в «Как я поняла» отдельно рисуются только подпись и «Изменить», остальное («Отозвать», «Отменить»,
//«Сохранить расписание») – общими кнопками
const withoutSignAndEdit = (card: AnswerCard): AnswerCard => ({
  ...card,
  actions: (card.actions ?? []).filter((a) => a !== 'sign' && a !== 'edit'),
});

//уточнение: вопрос Веры и варианты из банка кнопками. Вера не выбирает сама (AGENTS.md, раздел 2, правило 8)
export function ClarifyCard({ ex }: { ex: Exchange }) {
  const vera = useVera();
  const { data, counterparty } = useBank();
  const clarify = pendingClarify(ex);
  const [picked, setPicked] = useState<string | null>(null);
  if (!clarify) return null;
  const question = answer(clarify.template, displayValues(clarify.values ?? {}, data));
  const options = (clarify.options ?? []).map((value) => optionView(value, data, counterparty));
  const action =
    ['preparePayment', 'preparePayments'].find((a) => buttonLabel(a)) ?? 'preparePayment';
  const active = !ex.superseded;
  const choice = options.find((o) => o.value === picked);
  const rawMissing = ex.result?.serviceJson?.missingParams;
  const missingServiceParams =
    clarify.template === 'services.ask_params' && Array.isArray(rawMissing)
      ? rawMissing.filter((x): x is string => typeof x === 'string')
      : [];
  //варианты-действия («Подготовить платеж» и «Отменить платеж», «Этот месяц» и «Прошлый месяц») – сразу кнопки:
  //радио с кнопкой «Подготовить платеж» под ними дало бы два одинаковых слова подряд
  const plainButtons = options.length > 0 && options.every((o) => buttonLabel(o.value) !== null);
  return (
    <>
      {question && (
        <VeraBubble>
          <SegmentsText segments={question} />
        </VeraBubble>
      )}
      {missingServiceParams.length > 0 && active && (
        <ServiceParamsForm
          missingParams={missingServiceParams}
          onSubmit={(label, value) => vera.answerClarify(ex, label, value)}
        />
      )}
      {plainButtons && active && (
        <div className="card-actions appear">
          {options.map((o, i) => (
            <button
              key={o.value}
              type="button"
              className={`btn ${i === 0 ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => vera.answerClarify(ex, o.title, o.value)}
            >
              {o.title}
            </button>
          ))}
        </div>
      )}
      {!plainButtons && options.length > 0 && active && (
        <form
          className="card clarify appear"
          onSubmit={(e) => {
            e.preventDefault();
            if (choice) vera.answerClarify(ex, choice.title, choice.value);
          }}
        >
          <fieldset className="options">
            <legend className="sr">{question?.map((s) => s.text).join('')}</legend>
            {options.map((o) => (
              <label key={o.value} className="option">
                <input
                  type="radio"
                  name={`clarify-${ex.id}`}
                  value={o.value}
                  checked={picked === o.value}
                  onChange={() => setPicked(o.value)}
                />
                <span className="option-body">
                  <span className="option-name">{o.title}</span>
                  {o.details && <span className="option-meta">{o.details}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          <button type="submit" className="btn btn-primary" disabled={!choice}>
            {buttonLabel(action)}
          </button>
        </form>
      )}
    </>
  );
}

type OptionView = { value: string; title: string; details?: string };

const segText = (s: Segment[] | null) => (s ? s.map((x) => x.text).join('') : undefined);

function optionView(
  value: string,
  data: BankData | null,
  counterparty: (id: string) => BankData['counterparties'][number] | undefined,
): OptionView {
  if (value.startsWith('cp_')) {
    const c = counterparty(value);
    if (!c) return { value, title: value };
    const details = c.lastPayment
      ? answer('options.counterparty.details', {
          unp: c.unp,
          paymentCount: c.paymentCount,
          lastPaymentDate: c.lastPayment.date,
        })
      : answer('options.counterparty.detailsNoPayments', { unp: c.unp });
    return { value, title: c.name, details: segText(details) };
  }
  if (value.startsWith('tax_')) {
    const tax = data?.taxes.find((x) => x.id === value);
    if (!tax) return { value, title: value };
    const details = answer('options.tax.details', {
      taxAmount: tax.amount,
      taxDueDate: tax.dueDate,
    });
    return { value, title: tax.name, details: segText(details) };
  }
  if (value.startsWith('d_')) {
    const doc = data?.documents.find((d) => d.id === value);
    if (!doc) return { value, title: value };
    return {
      value,
      title: segText(answer('options.document.title', { docNo: doc.number })) ?? doc.number,
      details: `${formatMoney(doc.amount)}, ${doc.beneficiary.name}`,
    };
  }
  //кнопки уточнения (preparePayment, periodThisMonth, useLastDay) – подпись из ui.json, а не ключ
  const label = buttonLabel(value);
  if (label) return { value, title: label };
  //остальное – предложенное назначение платежа, его текст и есть подпись
  return { value, title: value };
}

export function SignedResult({ ex }: { ex: Exchange }) {
  const { data } = useBank();
  const signed = ex.signed;
  if (!signed) return null;
  const docs = (data?.documents ?? []).filter((d) => signed.docIds.includes(d.id));
  return (
    <>
      {signed.segments.map((s, i) => (
        <VeraBubble key={i} mark={i === signed.segments.length - 1}>
          <SegmentsText segments={s} />
        </VeraBubble>
      ))}
      {docs.length > 0 && (
        <div className="stack appear">
          {docs.map((d) => (
            <a
              key={d.id}
              className="card doc-link doc-mini"
              href={href({ name: 'document', id: d.id })}
            >
              <span className="row">
                <span className="who">
                  {d.beneficiary.name}, №{' '}
                  {d.number}
                </span>
                <span className="num">{formatMoney(d.amount)}</span>
              </span>
              <span className="row">
                <span className="cap">{d.purpose.join(' ')}</span>
                <DocStatus status={d.status} />
              </span>
            </a>
          ))}
        </div>
      )}
    </>
  );
}
