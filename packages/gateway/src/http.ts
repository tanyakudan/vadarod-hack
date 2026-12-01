//общий HTTP-клиент шлюзов: таймаут, один повтор с тем же ключом идемпотентности и запись повтора
//в журнал. Что считать ошибкой, решает адаптер банка: форматы у банков разные
import { randomUUID } from 'node:crypto';
import { BankUnavailableError, isBankError, type BankError } from '@vera/domain';
import type { StepSink } from '@vera/log';
import type { BankName, GatewayOptions } from './gateway.ts';

//contracts/bank-api.md, раздел 10.1, и contracts/log-format.md, раздел 1
const SANDBOX_ID = /^sb_[0-9a-f]{16}$/;
const REQUEST_ID = /^r_[0-9a-f]{8}$/;
//BANK_TIMEOUT_MS в .env.example: 5000 – решение для демо
export const DEFAULT_TIMEOUT_MS = 5000;
//повтор один: «Повтор с тем же ключом идемпотентности, потом честное сообщение» (AGENTS.md, раздел 10)
const MAX_ATTEMPTS = 2;

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';
export type HttpRequest = {
  method: HttpMethod;
  path: string;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  //POST, после которых банк создает что-то новое, идут с ключом: повтор не создаст второй документ
  idempotent?: boolean;
};
export type HttpResponse = { status: number; body: unknown };

//имена заголовков у банков разные: Idempotency-Key и X-Request-Id у Демобанка, X-Idempotency-Key и X-Request-ID у API v1
export type HeaderNames = {
  requestId: string;
  idempotencyKey: string;
  sandboxId: string;
  defaultHeaders?: Record<string, string>;
  alwaysRequestId?: boolean;
};

export class BankHttp {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly headers: Record<string, string>;
  private readonly names: HeaderNames;
  private readonly newKey: () => string;
  private readonly log: StepSink | undefined;
  private readonly bank: BankName;

  constructor(bank: BankName, options: GatewayOptions, names: HeaderNames) {
    if (options.sandboxId !== undefined && !SANDBOX_ID.test(options.sandboxId)) {
      throw new TypeError('gateway_bad_sandbox_id');
    }
    if (options.requestId !== undefined && !REQUEST_ID.test(options.requestId)) {
      throw new TypeError('gateway_bad_request_id');
    }
    this.bank = bank;
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.names = names;
    this.newKey = options.newKey ?? randomUUID;
    this.log = options.log;
    this.headers = { accept: 'application/json', ...(names.defaultHeaders ?? {}) };
    if (options.requestId) this.headers[names.requestId] = options.requestId;
    else if (names.alwaysRequestId) this.headers[names.requestId] = randomUUID();
    if (options.sandboxId) this.headers[names.sandboxId] = options.sandboxId;
  }

  //один вызов метода шлюза: ключ выбирается один раз и уходит в оба запроса, если первый не дошел.
  //decode превращает ответ в данные или в BankError, повтор – только для ошибок с retryable
  async call<T>(request: HttpRequest, decode: (res: HttpResponse) => T): Promise<T> {
    const key = request.idempotent ? this.newKey() : undefined;
    for (let attempt = 1; ; attempt += 1) {
      try {
        return decode(await this.send(request, key));
      } catch (error) {
        if (!isBankError(error) || !error.retryable || attempt >= MAX_ATTEMPTS) throw error;
        this.logRetry(attempt + 1, key, error);
      }
    }
  }

  private logRetry(attempt: number, key: string | undefined, error: BankError) {
    this.log?.write({
      actor: 'bank',
      bank: this.bank,
      action: 'bank_retry',
      input: key === undefined ? { attempt } : { idempotencyKey: key, attempt },
      result: 'retry',
      reason: error.code,
      durationMs: 0,
    });
  }

  private async send(request: HttpRequest, key: string | undefined): Promise<HttpResponse> {
    const headers = { ...this.headers };
    if (key) headers[this.names.idempotencyKey] = key;
    if (request.body !== undefined) headers['content-type'] = 'application/json';
    let res: Response;
    try {
      res = await fetch(this.url(request), {
        method: request.method,
        headers,
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      //нет ответа за BANK_TIMEOUT_MS или соединение не открылось: для Веры банк недоступен (раздел 9)
      throw new BankUnavailableError({ details: { reason: 'no_response' } });
    }
    const text = await res.text().catch(() => '');
    return { status: res.status, body: parseBody(text) };
  }

  private url(request: HttpRequest): string {
    const url = new URL(this.baseUrl + request.path);
    for (const [name, value] of Object.entries(request.query ?? {})) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }
    return url.toString();
  }
}

//пустое тело и не-JSON возвращаем как null: что с этим делать, решает адаптер по статусу
function parseBody(text: string): unknown {
  if (text === '') return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
