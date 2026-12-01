//окно подписи и отзыва документа кодом подтверждения (в демо-режиме показывает код с меткой Демо)
import { useEffect, useState } from 'react';
import { purposeText } from '../lib/bank-view.ts';
import { formatMoney } from '../lib/format.ts';
import { apiFetch } from '../lib/sandbox.ts';
import type { PaymentDocument } from '../lib/types.ts';

export function SignModal({
  open,
  action,
  documents,
  demoMode,
  requestId,
  onClose,
  onDone,
}: {
  open: boolean;
  action: 'sign' | 'revoke';
  documents: PaymentDocument[];
  demoMode: boolean;
  requestId?: string | null;
  onClose: () => void;
  onDone: (resultText: string) => void;
}) {
  const [signRequestId, setSignRequestId] = useState<string | null>(null);
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || documents.length === 0) return;
    let cancelled = false;
    setCode('');
    setError(null);
    setDemoCode(null);
    setSignRequestId(null);

    const initSign = async () => {
      try {
        const srRes = await apiFetch('/api/bank/sign-requests', {
          method: 'POST',
          body: JSON.stringify({
            action,
            documents: documents.map((d) => ({ id: d.id, hash: d.hash })),
            ...(requestId ? { requestId } : {}),
          }),
        });
        if (!srRes.ok) {
          if (!cancelled) setError('Не удалось подготовить подпись');
          return;
        }
        const srData = (await srRes.json()) as { id: string };
        if (!cancelled) setSignRequestId(srData.id);

        if (demoMode) {
          const codeRes = await apiFetch('/api/vera/demo/sign-code');
          if (codeRes.ok) {
            const codeData = (await codeRes.json()) as { code: string };
            if (!cancelled) setDemoCode(codeData.code);
          }
        }
      } catch {
        if (!cancelled) setError('Нет связи с банком');
      }
    };
    void initSign();
    return () => {
      cancelled = true;
    };
  }, [open, action, documents, demoMode, requestId]);

  if (!open || documents.length === 0) return null;

  const totalKopecks = documents.reduce((acc, d) => acc + d.amount.kopecks, 0);
  const title = action === 'revoke' ? 'Отзыв платежа' : 'Подпись';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signRequestId || code.trim().length < 4) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/bank/sign-requests/${signRequestId}/confirm`, {
        method: 'POST',
        body: JSON.stringify({
          code: code.trim(),
          action,
          ...(action === 'revoke' && documents[0] ? { documentId: documents[0].id } : {}),
          ...(requestId ? { requestId } : {}),
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
        setError(
          errBody.error?.code === 'wrong_sign_code'
            ? 'Код не подошел. Проверьте цифры и попробуйте снова'
            : 'Не удалось подтвердить операцию',
        );
        setCode('');
        return;
      }
      onDone(
        action === 'revoke'
          ? `Платеж ${documents[0]?.number ?? ''} отозван`
          : `Подписано: ${documents.length} на ${formatMoney(totalKopecks)}`,
      );
    } catch {
      setError('Нет связи с банком');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="overlay"
      role="presentation"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        className="dialog sign-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sign-title"
        onSubmit={handleSubmit}
      >
        <div className="dialog-top">
          <h2 id="sign-title">{title}</h2>
          <button className="btn btn-text" type="button" onClick={onClose}>
            Отменить
          </button>
        </div>

        <ul className="sign-docs">
          {documents.map((doc) => (
            <li key={doc.id}>
              <span>
                {doc.beneficiary.name}
                <span className="r-sub">{purposeText(doc) || `Платеж № ${doc.number}`}</span>
              </span>
              <span className="tnum">{formatMoney(doc.amount.kopecks, doc.amount.currency)}</span>
            </li>
          ))}
          {documents.length > 1 && (
            <li className="total">
              <span>Всего</span>
              <span className="tnum">{formatMoney(totalKopecks)}</span>
            </li>
          )}
        </ul>

        <div className="code-block">
          <label className="code-label" htmlFor="sign-code-input">
            {demoMode ? 'Код подтверждения' : 'Код из СМС'}
          </label>
          {demoMode && demoCode && (
            <div className="demo-code" role="note" aria-labelledby="demo-code-t">
              <span className="demo-tag">Демо</span>
              <span className="demo-code-text" id="demo-code-t">
                СМС на показе не отправляем. Код для этой подписи
              </span>
              <span className="demo-code-value">{demoCode}</span>
              <button className="btn btn-secondary" type="button" onClick={() => setCode(demoCode)}>
                Вставить код
              </button>
            </div>
          )}
          <input
            id="sign-code-input"
            className="code-input"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          />
          {error && <p className="field-error">{error}</p>}
        </div>

        <p className="hint">
          Подпись относится именно к этим платежам. Если их изменить, понадобится новый код. В банке
          код приходит в СМС владельцу счета.
        </p>

        <button
          className="btn btn-sign block"
          type="submit"
          disabled={submitting || !signRequestId || code.length < 4}
        >
          <span>
            {action === 'revoke'
              ? 'Отозвать'
              : `Подписать ${documents.length > 1 ? documents.length : ''}`.trim()}
          </span>
          <span className="tnum">{formatMoney(totalKopecks)}</span>
        </button>
      </form>
    </div>
  );
}
