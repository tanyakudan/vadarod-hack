//категория 6 (баги 41-50): AML, PEP, статус счета, буфер отмены, partial/all-or-nothing, комиссия, TZ/DST, standing orders, FX quote TTL, PENDING_SCREENING
import { DecimalMoney, divideRoundHalfEven } from '../execution/money.js';

//баг 41: AML-сервис (structuring, velocity, sanctions)
export interface RecentTx {
  recipientId: string;
  amountMinor: number;
  timestampMs: number;
}

export class AmlService {
  private readonly sanctionedRecipients: ReadonlySet<string>;

  constructor(sanctionedRecipients: readonly string[] = []) {
    this.sanctionedRecipients = new Set(sanctionedRecipients.map((s) => s.toLowerCase()));
  }

  checkStructuring(
    amountMinor: number,
    recipientId: string,
    recentTxs: readonly RecentTx[],
    nowMs: number,
    thresholdMinor = 800_000,
    windowMs = 24 * 60 * 60 * 1000,
  ): boolean {
    const recentToSame = recentTxs.filter(
      (t) => t.recipientId === recipientId && nowMs - t.timestampMs <= windowMs,
    );
    if (recentToSame.length === 0) return false;
    const sum = recentToSame.reduce((acc, t) => acc + t.amountMinor, 0) + amountMinor;
    return sum >= thresholdMinor;
  }

  checkVelocity(recentTxs: readonly RecentTx[], nowMs: number, periodMs: number): number {
    return recentTxs.filter((t) => nowMs - t.timestampMs <= periodMs).length;
  }

  checkSanctions(recipientNameOrId: string): boolean {
    return this.sanctionedRecipients.has(recipientNameOrId.toLowerCase());
  }

  evaluate(
    amountMinor: number,
    recipientId: string,
    recentTxs: readonly RecentTx[],
    nowMs = Date.now(),
  ): { action: 'ALLOW' | 'HOLD'; escalateToCompliance: boolean; userMessage: string | null } {
    const structuring = this.checkStructuring(amountMinor, recipientId, recentTxs, nowMs);
    const hourlyCount = this.checkVelocity(recentTxs, nowMs, 60 * 60 * 1000);
    const sanctioned = this.checkSanctions(recipientId);

    if (structuring || hourlyCount >= 10 || sanctioned) {
      return {
        action: 'HOLD',
        escalateToCompliance: true,
        userMessage: 'Операция направлена на дополнительную проверку.',
      };
    }
    return { action: 'ALLOW', escalateToCompliance: false, userMessage: null };
  }
}

//баг 42: проверка PEP-получателя
export function checkPepRecipient(
  recipientId: string,
  pepList: ReadonlySet<string>,
): { isPep: boolean; allowAutoDraft: boolean; userMessage: string | null } {
  if (pepList.has(recipientId)) {
    return {
      isPep: true,
      allowAutoDraft: false,
      userMessage: 'Операция требует дополнительной проверки, с вами свяжутся.',
    };
  }
  return { isPep: false, allowAutoDraft: true, userMessage: null };
}

//баг 43: проверка статуса счета до черновика (без раскрытия причины блокировки)
export type AccountStatus = 'ACTIVE' | 'FROZEN' | 'BLOCKED' | 'DECEASED' | 'BANKRUPT' | 'MINOR';

export function checkAccountStatusForTransfer(status: AccountStatus): {
  allowed: boolean;
  userMessage: string | null;
} {
  if (status === 'ACTIVE') return { allowed: true, userMessage: null };
  return {
    allowed: false,
    userMessage: 'Операция недоступна, обратитесь в отделение.',
  };
}

//баг 44: буфер отмены 60 секунд для несрочных переводов
export interface BufferedTransfer {
  id: string;
  urgent: boolean;
  status: 'PENDING_CANCEL' | 'CANCELLED' | 'EXECUTED';
  cancelDeadlineMs: number;
}

export class CancelBufferStore {
  private readonly items = new Map<string, BufferedTransfer>();
  private readonly nowFn: () => number;

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn;
  }

  schedule(id: string, urgent: boolean, bufferMs = 60_000): BufferedTransfer {
    const item: BufferedTransfer = {
      id,
      urgent,
      status: urgent ? 'EXECUTED' : 'PENDING_CANCEL',
      cancelDeadlineMs: urgent ? this.nowFn() : this.nowFn() + bufferMs,
    };
    this.items.set(id, item);
    return item;
  }

  cancel(id: string): { ok: boolean; reason?: string } {
    const item = this.items.get(id);
    if (!item) return { ok: false, reason: 'not_found' };
    if (item.urgent) return { ok: false, reason: 'urgent_no_cancel' };
    if (this.nowFn() > item.cancelDeadlineMs) {
      item.status = 'EXECUTED';
      return { ok: false, reason: 'window_expired' };
    }
    item.status = 'CANCELLED';
    return { ok: true };
  }
}

//баг 45: all-or-nothing по умолчанию, partial только с явным подтверждением
export interface BatchTransferItem {
  recipient: string;
  amountMinor: number;
}

export function planBatchTransfers(
  items: readonly BatchTransferItem[],
  balanceMinor: number,
  allowPartialConfirmed = false,
): { status: 'EXECUTED_ALL' | 'EXECUTED_PARTIAL' | 'REJECTED_ALL'; executed: BatchTransferItem[] } {
  const total = items.reduce((s, i) => s + i.amountMinor, 0);
  if (total <= balanceMinor) {
    return { status: 'EXECUTED_ALL', executed: [...items] };
  }
  if (!allowPartialConfirmed) {
    return { status: 'REJECTED_ALL', executed: [] };
  }
  let left = balanceMinor;
  const executed: BatchTransferItem[] = [];
  for (const item of items) {
    if (item.amountMinor <= left) {
      executed.push(item);
      left -= item.amountMinor;
    }
  }
  return { status: 'EXECUTED_PARTIAL', executed };
}

//баг 46: расчет комиссии с banker's rounding (ROUND_HALF_EVEN) и проверкой лимита на сумму+комиссию
export function calculateFeeBreakdown(
  amountStr: string,
  percentStr: string,
  dailyLimitStr: string,
): {
  amount: string;
  fee: string;
  total: string;
  withinLimit: boolean;
  uiText: string;
} {
  const amount = DecimalMoney.parse(amountStr);
  const percent = DecimalMoney.parse(percentStr);
  //amount.scaled (1e4) * percent.scaled (1e4) / 100 / 1e4 = fee.scaled (1e4)
  const feeScaled = divideRoundHalfEven(amount.scaled * percent.scaled, 1_000_000n);
  //округляем до 2 знаков (копейки) по ROUND_HALF_EVEN
  const feeMinor = divideRoundHalfEven(feeScaled, 100n);
  const fee = new DecimalMoney(feeMinor * 100n);
  const total = amount.add(fee);
  const limit = DecimalMoney.parse(dailyLimitStr);

  const a = amount.toJsonString();
  const f = fee.toJsonString();
  const t = total.toJsonString();
  return {
    amount: a,
    fee: f,
    total: t,
    withinLimit: total.scaled <= limit.scaled,
    uiText: `Сумма: ${a}, комиссия: ${f}, итого: ${t}`,
  };
}

//баг 47: конвертация локального времени пользователя с offset в UTC ISO 8601
export function localIsoToUtcIso(isoWithOffset: string): string {
  const d = new Date(isoWithOffset);
  if (Number.isNaN(d.getTime())) throw new Error(`Некорректная дата: ${isoWithOffset}`);
  return d.toISOString();
}

//баг 48: standing orders с retry_policy (управление только через настройки)
export interface StandingOrder {
  id: string;
  userId: string;
  recipient: string;
  amountMinor: number;
  frequency: 'weekly' | 'monthly';
  retryPolicy: {
    maxRetries: number;
    retryIntervalHours: number;
    onFail: 'notify' | 'escalate';
  };
  retriesUsed: number;
  status: 'ACTIVE' | 'PAUSED' | 'FAILED';
}

export function handleStandingOrderFailure(order: StandingOrder): {
  nextAction: 'RETRY' | 'NOTIFY' | 'ESCALATE';
  order: StandingOrder;
} {
  if (order.retriesUsed < order.retryPolicy.maxRetries) {
    return {
      nextAction: 'RETRY',
      order: { ...order, retriesUsed: order.retriesUsed + 1 },
    };
  }
  return {
    nextAction: order.retryPolicy.onFail === 'escalate' ? 'ESCALATE' : 'NOTIFY',
    order: { ...order, status: 'FAILED' },
  };
}

export function canManageStandingOrderViaChat(action: 'create' | 'edit' | 'cancel'): boolean {
  return action === 'create';
}

//баг 49: фиксация курса конвертации с TTL 60 сек
export interface FxQuote {
  rate: number;
  expiresAtMs: number;
}

export function verifyFxQuoteAtConfirm(
  quote: FxQuote,
  nowMs: number,
): { ok: true } | { ok: false; code: 'REQUOTE_REQUIRED' } {
  if (nowMs > quote.expiresAtMs) {
    return { ok: false, code: 'REQUOTE_REQUIRED' };
  }
  return { ok: true };
}

//баг 50: явный статус PENDING_SCREENING вместо ложного «отправлено»
export function formatTransferStatusForUser(
  status: 'EXECUTED' | 'PENDING_SCREENING' | 'REJECTED',
): string {
  if (status === 'PENDING_SCREENING') {
    return 'Перевод проходит дополнительную проверку безопасности. Мы уведомим вас о результате.';
  }
  if (status === 'EXECUTED') {
    return 'Перевод выполнен.';
  }
  return 'Перевод отклонен.';
}
