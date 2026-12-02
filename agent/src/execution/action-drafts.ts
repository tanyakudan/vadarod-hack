//баги 6 и 7, серверное хранилище черновиков (защита от UI tampering) и TOCTOU-перепроверка при confirm
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export const ConfirmRequestSchema = z
  .object({
    action_id: z.string().uuid(),
    otp: z.string().min(4).max(12).nullable().optional(),
  })
  .strict();

export type ConfirmRequest = z.infer<typeof ConfirmRequestSchema>;

export interface DraftParams {
  amountMinor: number;
  currency: 'BYN' | 'USD' | 'EUR' | 'RUB';
  recipientId: string;
  comment?: string;
  fxRate?: number;
}

export interface ClientDraftPreview {
  action_id: string;
  summary: string;
  expires_at: number;
}

export interface DeviceContext {
  sessionId: string;
  deviceFingerprint: string;
  ip?: string;
}

interface StoredDraft {
  action_id: string;
  user_id: string;
  params: DraftParams;
  summary: string;
  status: 'PENDING' | 'USED' | 'EXPIRED';
  created_at: number;
  expires_at: number;
  device?: DeviceContext;
}

export interface LiveAccountState {
  balanceMinor: number;
  remainingDailyLimitMinor: number;
  currentFxRate?: number;
}

export type ConfirmResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code:
        | 'NOT_FOUND'
        | 'FORBIDDEN'
        | 'DEVICE_MISMATCH'
        | 'EXPIRED'
        | 'ALREADY_USED'
        | 'INSUFFICIENT_FUNDS'
        | 'LIMIT_EXCEEDED'
        | 'RECONFIRM_REQUIRED';
      message: string;
      newDraft?: ClientDraftPreview;
    };

export const DEFAULT_DRAFT_TTL_MS = 5 * 60 * 1000;
export const DEFAULT_FX_DRIFT_PCT = 0.01;

export class ActionDraftStore {
  private readonly drafts = new Map<string, StoredDraft>();
  private readonly nowFn: () => number;

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn;
  }

  //сохраняет параметры на бэкенде и возвращает клиенту ТОЛЬКО action_id и summary
  createDraft(
    userId: string,
    params: DraftParams,
    summary: string,
    ttlMs: number = DEFAULT_DRAFT_TTL_MS,
    device?: DeviceContext,
  ): ClientDraftPreview {
    const now = this.nowFn();
    const action_id = randomUUID();
    const expires_at = now + ttlMs;
    this.drafts.set(action_id, {
      action_id,
      user_id: userId,
      params: { ...params },
      summary,
      status: 'PENDING',
      created_at: now,
      expires_at,
      device,
    });
    return { action_id, summary, expires_at };
  }

  //подтверждение строго по action_id, проверка владельца, устройства, TTL, TOCTOU, атомарная пометка USED до вызова executor
  async confirmAction<T>(
    userId: string,
    rawRequest: unknown,
    getLiveState: (params: DraftParams) => Promise<LiveAccountState>,
    executor: (params: DraftParams, actionId: string) => Promise<T>,
    maxFxDriftPct: number = DEFAULT_FX_DRIFT_PCT,
    device?: DeviceContext,
  ): Promise<ConfirmResult<T>> {
    const req = ConfirmRequestSchema.parse(rawRequest);
    const draft = this.drafts.get(req.action_id);
    if (!draft) {
      return { ok: false, code: 'NOT_FOUND', message: 'Черновик операции не найден.' };
    }
    if (draft.user_id !== userId) {
      return { ok: false, code: 'FORBIDDEN', message: 'Нет доступа к этому черновику.' };
    }
    if (
      draft.device &&
      (!device ||
        device.sessionId !== draft.device.sessionId ||
        device.deviceFingerprint !== draft.device.deviceFingerprint)
    ) {
      return {
        ok: false,
        code: 'DEVICE_MISMATCH',
        message: 'Подтверждение с другого устройства или сессии заблокировано.',
      };
    }
    if (draft.status === 'USED') {
      return { ok: false, code: 'ALREADY_USED', message: 'Операция уже была подтверждена.' };
    }

    const now = this.nowFn();
    if (now > draft.expires_at || draft.status === 'EXPIRED') {
      draft.status = 'EXPIRED';
      return {
        ok: false,
        code: 'EXPIRED',
        message: 'Срок действия черновика истек. Начните операцию заново.',
      };
    }

    //TOCTOU-перепроверка актуального баланса, дневного лимита и курса
    const live = await getLiveState(draft.params);
    if (live.balanceMinor < draft.params.amountMinor) {
      return {
        ok: false,
        code: 'INSUFFICIENT_FUNDS',
        message: 'Недостаточно средств на счете на момент подтверждения.',
      };
    }
    if (live.remainingDailyLimitMinor < draft.params.amountMinor) {
      return {
        ok: false,
        code: 'LIMIT_EXCEEDED',
        message: 'Превышен дневной лимит операций.',
      };
    }
    if (
      draft.params.fxRate !== undefined &&
      live.currentFxRate !== undefined &&
      draft.params.fxRate > 0
    ) {
      const drift = (live.currentFxRate - draft.params.fxRate) / draft.params.fxRate;
      if (drift > maxFxDriftPct) {
        draft.status = 'EXPIRED';
        const updatedParams: DraftParams = {
          ...draft.params,
          fxRate: live.currentFxRate,
        };
        const newDraft = this.createDraft(
          userId,
          updatedParams,
          `${draft.summary} (курс ${live.currentFxRate})`,
        );
        return {
          ok: false,
          code: 'RECONFIRM_REQUIRED',
          message: 'Параметры изменились, вот актуальные – подтвердите заново.',
          newDraft,
        };
      }
    }

    //атомарно помечаем USED ДО вызова executor, чтобы исключить race condition при повторе
    draft.status = 'USED';
    const data = await executor(draft.params, draft.action_id);
    return { ok: true, data };
  }
}
