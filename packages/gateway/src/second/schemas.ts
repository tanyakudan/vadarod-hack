//Zod-схемы ответов API v1 (спецификация из архива организаторов Хакатон.rar)
import { z } from 'zod';
import type { HeaderNames } from '../http.ts';

export const MAX_PAGE_SIZE = 50;
export const DEFAULT_VADAROD_CLIENT_ID = 2000000001;
export const DEFAULT_VADAROD_CREATOR_ID = 30700001;

export function vadarodHeaders(authToken = 'vadarod-demo-token'): HeaderNames {
  return {
    requestId: 'x-request-id',
    idempotencyKey: 'x-idempotency-key',
    sandboxId: 'x-sandbox-id',
    defaultHeaders: { authorization: `Bearer ${authToken}` },
    alwaysRequestId: true,
  };
}

export const VadarodClient = z.object({
  id: z.number().int(),
  name: z.string(),
  branch: z.object({
    id: z.number().int(),
    bic: z.string(),
    nameBic: z.string(),
  }),
  unp: z.string(),
  type: z.object({
    id: z.number().int().nullable(),
    nameShort: z.string(),
    description: z.string(),
  }),
  contacts: z
    .object({
      chiefName: z.string().optional(),
      chiefPhone: z.string().optional(),
    })
    .optional(),
  accounts: z.array(z.string()),
  meta: z
    .object({
      historyStart: z.string(),
      bankDay: z.object({
        date: z.string(),
        end: z.string(),
        isOpen: z.boolean(),
        next: z.string(),
      }),
    })
    .optional(),
});

export const VadarodBalance = z.object({
  accountNumber: z.string(),
  clientId: z.number().int(),
  currency: z.object({
    code: z.string(),
    alphaCode: z.string(),
  }),
  balance: z.string(),
  pending: z.string().optional(),
  asOf: z.string().optional(),
});

export const VadarodCounterparty = z.object({
  counterparty_id: z.string(),
  name: z.string(),
  unp: z.string(),
  account: z.string(),
  bank: z.string(),
  bic: z.string(),
  meta: z
    .object({
      type: z.enum(['IP', 'UL']),
      fullName: z.string().nullable(),
      paymentKind: z.string().nullable(),
      sign: z.enum(['0', '1']).nullable(),
      knp: z.string().nullable(),
      paymentCount: z.number().int(),
      lastPaymentDate: z.string().nullable(),
      lastPaymentAmount: z.string().nullable(),
      lastPaymentDocId: z.number().int().nullable(),
    })
    .optional(),
});

export const VadarodAttribute = z.object({
  enumName: z.string(),
  value: z.string().nullable(),
});

export const VadarodStatus = z.object({
  id: z.number().int(),
  name: z.string(),
  businessDescription: z.string().nullable().optional(),
  iconName: z.string().nullable().optional(),
  statusColor: z.string().nullable().optional(),
});

export const VadarodValidation = z.object({
  rule: z.string(),
  level: z.enum(['INFO', 'WARN', 'ERROR']),
  code: z.string().nullable(),
  vars: z.record(z.string(), z.string()),
});

export const VadarodDocument = z.object({
  id: z.number().int(),
  docType: z.string(),
  attributes: z.array(VadarodAttribute),
  status: VadarodStatus,
  customerCreatorId: z.number().int(),
  postClientCreatorId: z.number().int().nullable().optional(),
  serviceType: z.string(),
  isFavorite: z.boolean(),
  checksum: z.string().optional(),
  canSign: z.boolean().optional(),
  validation: z.array(VadarodValidation).optional(),
  meta: z
    .object({
      title: z.string(),
      type: z.enum(['counterparty', 'invoice', 'budget', 'repeat']),
      amountInWords: z.string(),
      payerName: z.string(),
      payerFullName: z.string().nullable(),
      payerStatus: z.enum(['ip', 'legal']),
      payerBankBic: z.string(),
      payerBankName: z.string(),
      beneficiaryFullName: z.string().nullable(),
      beneficiaryStatus: z.enum(['ip', 'legal']),
      purposeCode: z
        .object({
          paymentKind: z.string().nullable(),
          sign: z.enum(['0', '1']),
          knp: z.string(),
        })
        .nullable(),
      urgency: z.enum(['non_urgent', 'urgent', 'instant']),
      priority: z.string().nullable(),
      charges: z.string().nullable(),
      valueDate: z.string().nullable(),
      budget: z
        .object({
          budgetPaymentCode: z.string().nullable(),
          operationTypeCode: z.string().nullable(),
        })
        .nullable(),
      invoiceId: z.number().int().nullable(),
      taxItemId: z.number().int().nullable(),
      repeatOf: z.number().int().nullable(),
      scheduleId: z.number().int().nullable(),
      batchId: z.string().nullable(),
      hash: z.string(),
      createdAt: z.string(),
      signedAt: z.string().nullable(),
      sentAt: z.string().nullable(),
      acceptedAt: z.string().nullable(),
      executedAt: z.string().nullable(),
      rejectedAt: z.string().nullable(),
      revokedAt: z.string().nullable(),
      decline: z
        .object({
          no: z.number().int(),
          code: z.string(),
          field: z.string().nullable(),
          rawField: z.string().nullable(),
        })
        .nullable(),
      statusHistory: z
        .array(
          z.object({
            from: z
              .enum(['draft', 'signed', 'sent', 'accepted', 'executed', 'rejected', 'revoked'])
              .nullable(),
            to: z.enum(['draft', 'signed', 'sent', 'accepted', 'executed', 'rejected', 'revoked']),
            at: z.string(),
          }),
        )
        .optional(),
    })
    .optional(),
});

export const VadarodCreatedDoc = z.object({
  id: z.number().int(),
});

export const VadarodDeleted = z.object({
  deleted: z.boolean(),
});

export const VadarodOtp = z.object({
  otpId: z.number().int(),
  action: z.enum(['sign', 'revoke']),
  documentIds: z.array(z.number().int()),
  codeLength: z.number().int(),
  attemptsLeft: z.number().int(),
  expiresAt: z.string(),
  total: z.string(),
  currencyCode: z.string(),
});

export const VadarodSignResponse = VadarodDocument.extend({
  signedDocuments: z
    .array(
      z.object({
        id: z.number().int(),
        statusId: z.number().int(),
        checksum: z.string(),
      }),
    )
    .optional(),
});

export const VadarodRevokeResponse = z.object({
  id: z.number().int(),
  statusId: z.number().int(),
  checksum: z.string(),
});

export const VadarodStatement = z.object({
  accountNumber: z.string(),
  dateFrom: z.string(),
  dateTo: z.string(),
  historyStart: z.string(),
  beforeHistoryStart: z.boolean(),
  currencyCode: z.string(),
  openingBalance: z.string().nullable(),
  closingBalance: z.string().nullable(),
  income: z.string(),
  expense: z.string(),
  operations: z.array(
    z.object({
      id: z.number().int(),
      date: z.string(),
      direction: z.enum(['outgoing', 'incoming']),
      amount: z.string(),
      counterpartyId: z.string().nullable(),
      purpose: z.string(),
      category: z.string(),
      documentId: z.number().int().nullable(),
    }),
  ),
  totalCount: z.number().int(),
});

export const VadarodInvoice = z.object({
  id: z.number().int(),
  number: z.string().nullable(),
  direction: z.enum(['payable', 'receivable']),
  counterpartyId: z.string(),
  amount: z.string(),
  currencyCode: z.string(),
  dueDate: z.string(),
  status: z.enum(['unpaid', 'in_payment', 'paid', 'expected', 'received']),
  purpose: z.string().nullable(),
  purposeCode: z
    .object({
      paymentKind: z.string().nullable(),
      sign: z.enum(['0', '1']),
      knp: z.string(),
    })
    .nullable(),
  documentIds: z.array(z.number().int()),
});

export const VadarodTaxItem = z.object({
  id: z.number().int(),
  name: z.string(),
  amount: z.string(),
  currencyCode: z.string(),
  dueDate: z.string(),
  status: z.enum(['due', 'paid']),
  paidDate: z.string().nullable(),
  documentId: z.number().int().nullable(),
  beneficiary: z.object({
    name: z.string(),
    unp: z.string(),
    account: z.string(),
    bic: z.string(),
    bankName: z.string(),
  }),
  budgetPaymentCode: z.string().nullable(),
  operationTypeCode: z.string().nullable(),
  purposeCode: z.object({
    paymentKind: z.string().nullable(),
    sign: z.enum(['0', '1']),
    knp: z.string(),
  }),
  purpose: z.string(),
});

export const VadarodSchedule = z.object({
  id: z.number().int(),
  status: z.enum(['active', 'stopped']),
  accountNumber: z.string(),
  counterpartyId: z.string(),
  amount: z.string(),
  currencyCode: z.string(),
  purpose: z.array(z.string()),
  purposeCode: z.object({
    paymentKind: z.string().nullable(),
    sign: z.enum(['0', '1']),
    knp: z.string(),
  }),
  dayOfMonth: z.number().int(),
  nextDate: z.string(),
  createdAt: z.string(),
});
