//переходы статусов документа в банке, contracts/bank-api.md, раздел 5, и AGENTS.md, раздел 7.
//Таблица разрешенных переходов берется из @vera/domain, а здесь – применение перехода к документу,
//отметки времени, референс банка и проверка возможности отзыва
import {
  AlreadyExecutedError,
  AlreadyRevokedError,
  DOCUMENT_STATUSES,
  INITIAL_STATUS,
  NotSentError,
  POLLED_STATUSES,
  RevokeTooLateError,
  ValidationFailedError,
  canTransition,
  isFinalStatus,
  nextStatuses,
  rejectRefFor,
  type DocumentStatus,
  type PaymentDocument,
  type RejectCode,
  type RejectReason,
  type StatusHistoryEntry,
} from '@vera/domain';

export {
  DOCUMENT_STATUSES,
  INITIAL_STATUS,
  POLLED_STATUSES,
  canTransition,
  isFinalStatus,
  nextStatuses,
  type DocumentStatus,
};

export type DocumentWithHistory = PaymentDocument & {
  statusHistory: StatusHistoryEntry[];
};

const DEFAULT_REJECT_FIELDS: Partial<Record<RejectCode, string>> = {
  account_closed: 'beneficiary.iban',
  insufficient_funds: 'amount',
  payer_unp_mismatch: 'payer.unp',
  budget_code_unknown: 'budget.budgetPaymentCode',
};

export function buildRejectReason(code: RejectCode, field?: string | null): RejectReason {
  return {
    code,
    ruleRef: rejectRefFor(code),
    field: field !== undefined ? field : (DEFAULT_REJECT_FIELDS[code] ?? null),
  };
}

//проверка возможности отзыва, contracts/bank-api.md, разделы 4.11, 4.12 и 5:
//отзывать разрешено только из sent (decisions.md, 84)
export function assertRevocable(doc: Pick<PaymentDocument, 'id' | 'status' | 'acceptedAt'>): void {
  if (doc.status === 'accepted') {
    throw new RevokeTooLateError({
      details: { documentId: doc.id, ...(doc.acceptedAt ? { acceptedAt: doc.acceptedAt } : {}) },
    });
  }
  if (doc.status === 'executed') {
    throw new AlreadyExecutedError({ details: { documentId: doc.id } });
  }
  if (doc.status === 'revoked') {
    throw new AlreadyRevokedError({ details: { documentId: doc.id } });
  }
  if (doc.status !== 'sent') {
    throw new NotSentError({ details: { documentId: doc.id } });
  }
}

export function transitionDocument(
  doc: DocumentWithHistory,
  to: DocumentStatus,
  at: string,
  rejectReason: RejectReason | null = null,
): DocumentWithHistory {
  if (!canTransition(doc.status, to)) {
    throw new ValidationFailedError({
      details: { reason: 'invalid_transition', from: doc.status, to },
    });
  }
  const next: DocumentWithHistory = {
    ...doc,
    status: to,
    statusHistory: [...doc.statusHistory, { from: doc.status, to, at }],
  };
  if (to === 'signed') next.signedAt = at;
  if (to === 'sent') {
    next.sentAt = at;
    next.bankReference = next.bankReference ?? `BR${next.number}`;
  }
  if (to === 'accepted') next.acceptedAt = at;
  if (to === 'executed') next.executedAt = at;
  if (to === 'rejected') {
    next.rejectedAt = at;
    next.rejectReason = rejectReason ?? buildRejectReason('unknown');
  }
  if (to === 'revoked') next.revokedAt = at;
  return next;
}
