import { describe, expect, test } from 'vitest';
import {
  AlreadyExecutedError,
  AlreadyRevokedError,
  NotSentError,
  RevokeTooLateError,
  ValidationFailedError,
} from '@vera/domain';
import { SEED_DOCUMENTS } from '../seed/data.ts';
import {
  assertRevocable,
  buildRejectReason,
  canTransition,
  isFinalStatus,
  transitionDocument,
  type DocumentWithHistory,
} from './status.ts';

function sampleDraft(): DocumentWithHistory {
  const base = SEED_DOCUMENTS[0];
  if (!base) throw new Error('missing seed document');
  return {
    ...structuredClone(base),
    id: 'd_214',
    number: '000214',
    status: 'draft',
    bankReference: null,
    createdAt: '2026-11-23T14:05:40+03:00',
    signedAt: null,
    sentAt: null,
    acceptedAt: null,
    executedAt: null,
    rejectedAt: null,
    revokedAt: null,
    rejectReason: null,
    statusHistory: [{ from: null, to: 'draft', at: '2026-11-23T14:05:40+03:00' }],
  };
}

describe('переходы статусов документа', () => {
  test('полный путь draft → signed → sent → accepted → executed', () => {
    let doc = sampleDraft();
    doc = transitionDocument(doc, 'signed', '2026-11-23T14:06:12+03:00');
    expect(doc.status).toBe('signed');
    expect(doc.signedAt).toBe('2026-11-23T14:06:12+03:00');

    doc = transitionDocument(doc, 'sent', '2026-11-23T14:06:12+03:00');
    expect(doc.status).toBe('sent');
    expect(doc.sentAt).toBe('2026-11-23T14:06:12+03:00');
    expect(doc.bankReference).toBe('BR000214');

    doc = transitionDocument(doc, 'accepted', '2026-11-23T14:30:00+03:00');
    expect(doc.status).toBe('accepted');
    expect(doc.acceptedAt).toBe('2026-11-23T14:30:00+03:00');

    doc = transitionDocument(doc, 'executed', '2026-11-23T14:52:00+03:00');
    expect(doc.status).toBe('executed');
    expect(doc.executedAt).toBe('2026-11-23T14:52:00+03:00');
    expect(isFinalStatus(doc.status)).toBe(true);
    expect(doc.statusHistory.map((h) => h.to)).toEqual([
      'draft',
      'signed',
      'sent',
      'accepted',
      'executed',
    ]);
  });

  test('отказ банка sent → rejected проставляет причину и источник', () => {
    let doc = sampleDraft();
    doc = transitionDocument(doc, 'signed', '2026-11-28T11:04:00+03:00');
    doc = transitionDocument(doc, 'sent', '2026-11-28T11:04:00+03:00');
    doc = transitionDocument(
      doc,
      'rejected',
      '2026-11-28T11:05:00+03:00',
      buildRejectReason('account_closed'),
    );
    expect(doc.status).toBe('rejected');
    expect(doc.rejectedAt).toBe('2026-11-28T11:05:00+03:00');
    expect(doc.rejectReason).toEqual({
      code: 'account_closed',
      ruleRef: 'docs/sources/01-platezhi/07, раздел 3',
      field: 'beneficiary.iban',
    });
  });

  test('запрещенные переходы и проверка отзыва', () => {
    let doc = sampleDraft();
    expect(canTransition('draft', 'sent')).toBe(false);
    expect(() => transitionDocument(doc, 'sent', '2026-11-23T14:06:00+03:00')).toThrow(
      ValidationFailedError,
    );
    expect(() => assertRevocable(doc)).toThrow(NotSentError);

    doc = transitionDocument(doc, 'signed', '2026-11-23T14:06:00+03:00');
    doc = transitionDocument(doc, 'sent', '2026-11-23T14:06:00+03:00');
    expect(() => assertRevocable(doc)).not.toThrow();

    const revoked = transitionDocument(doc, 'revoked', '2026-11-23T14:07:00+03:00');
    expect(() => assertRevocable(revoked)).toThrow(AlreadyRevokedError);

    const accepted = transitionDocument(doc, 'accepted', '2026-11-23T14:10:00+03:00');
    expect(() => assertRevocable(accepted)).toThrow(RevokeTooLateError);

    const executed = transitionDocument(accepted, 'executed', '2026-11-23T14:20:00+03:00');
    expect(() => assertRevocable(executed)).toThrow(AlreadyExecutedError);
  });
});
