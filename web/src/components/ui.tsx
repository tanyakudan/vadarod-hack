//мелкие общие части интерфейса: значки, знак Веры, статус документа, сумма из банка с расчетом
import type { DocumentStatus } from '@vera/domain';
import { useId, useState, type ReactNode } from 'react';
import { t, type Segment } from '../lib/copy.ts';
import { SPRITE, type IconId } from './sprite.ts';

export function Sprite() {
  return (
    <svg
      width="0"
      height="0"
      style={{ position: 'absolute' }}
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: SPRITE }}
    />
  );
}

export function Icon({ id, small = false }: { id: IconId; small?: boolean }) {
  return (
    <svg className={small ? 'ico s' : 'ico'} aria-hidden="true">
      <use href={`#i-${id}`} />
    </svg>
  );
}

//знак Веры – только чернилами: по нему человек отличает слова Веры от интерфейса банка (design-system.md, принцип 2).
//Собственная векторная геометрия из docs/design/brand/vera-mark.svg, без зависимости от чужих шрифтов
const VERA_GLYPH =
  'M86 58H165.5A33.25 33.25 0 0 1 165.5 124.5C153 124.5 130.5 105 130.5 76C130.5 105 108 124.5 95.5 124.5H67Z' +
  'M65.57 129.5H95.5C108 129.5 130.5 149 130.5 178C130.5 149 153 129.5 165.5 129.5H168.5A34.25 34.25 0 0 1 168.5 198H46Z';

export function Mark({ className = '' }: { className?: string }) {
  return (
    <span className={`mark ${className}`} aria-hidden="true">
      <svg viewBox="0 0 256 256" width="100%" height="100%" focusable="false">
        <path fill="currentColor" d={VERA_GLYPH} />
      </svg>
    </span>
  );
}

const STATUS_ICON: Record<DocumentStatus, IconId> = {
  draft: 'draft',
  signed: 'pen',
  sent: 'arrow',
  accepted: 'check',
  executed: 'check-circle',
  rejected: 'alert',
  revoked: 'undo',
};

//статус всегда назван словом, цвет только помогает: исполнен – positive, отклонен – signal, остальные серые
export function Status({ status }: { status: DocumentStatus }) {
  return (
    <span className={`status ${status}`}>
      <Icon id={STATUS_ICON[status]} small />
      {t(`statuses.document.${status}`)}
    </span>
  );
}

export type CalcRow = { label: string; value: string; total?: boolean };
export type Calc = { rows: CalcRow[]; note?: string };

//расчет суммы раскрывается прямо под текстом, из которого его открыли: видно, откуда взялось число (design-system.md, «Движение»)
export function CalcBox({ id, calc }: { id: string; calc: Calc }) {
  return (
    <div className="calc inline calc-open" id={id} role="group" aria-label={t('labels.vera.calc')}>
      <span className="calc-title">{t('labels.vera.calc')}</span>
      {calc.rows.map((r, i) => (
        <span key={i} className={r.total ? 'calc-row total' : 'calc-row'}>
          <span>{r.label}</span>
          <span>{r.value}</span>
        </span>
      ))}
      {calc.note && <span className="calc-note">{calc.note}</span>}
    </div>
  );
}

//текст Веры из кусков: значения из банка отдельно от слов шаблона. Сумма – чернилами с линией-росчерком,
//у суммы с известным расчетом – кнопка, которая раскрывает расчет под абзацем
export function SegmentsText({
  segments,
  calcs = {},
  after,
}: {
  segments: Segment[];
  calcs?: Record<string, Calc>;
  after?: ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const base = useId();
  const openCalc = open ? calcs[open] : undefined;
  return (
    <>
      <span>
        {segments.map((s, i) => {
          if (s.kind === 'text') return <span key={i}>{s.text}</span>;
          if (s.type === 'money' && calcs[s.name]) {
            const expanded = open === s.name;
            return (
              <button
                key={i}
                type="button"
                className="amt"
                aria-expanded={expanded}
                aria-controls={`${base}-calc`}
                onClick={() => setOpen(expanded ? null : s.name)}
              >
                {s.text}
              </button>
            );
          }
          if (s.type === 'money')
            return (
              <span key={i} className="amt amt-static">
                {s.text}
              </span>
            );
          if (s.type === 'requisite')
            return (
              <span key={i} className="mono">
                {s.text}
              </span>
            );
          return (
            <span key={i} className="val">
              {s.text}
            </span>
          );
        })}
        {after}
      </span>
      {openCalc && <CalcBox id={`${base}-calc`} calc={openCalc} />}
    </>
  );
}
