//общая HTTP-обвязка тестовых банков на node:http: маршруты, тело JSON, ключ идемпотентности,
//переключатели «банк недоступен» и «банк молчит». Fastify здесь не нужен: банк настоящий будет в С17
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isBankError, type BankError } from '@vera/domain';
import type { FakeBank } from './core.ts';

export type Reply = { status: number; body?: unknown };
export type Route = {
  method: string;
  path: RegExp;
  handle: (ctx: {
    params: string[];
    query: URLSearchParams;
    body: unknown;
    headers: IncomingMessage['headers'];
  }) => Promise<Reply> | Reply;
};
export type Seen = { method: string; path: string; headers: IncomingMessage['headers'] };

export type FakeServer = { url: string; seen: Seen[]; close: () => Promise<void> };

export type ServerOptions = {
  routes: Route[];
  bank: FakeBank;
  idempotencyHeader: string;
  //как банк говорит «я недоступен» и как отвечает на ошибку домена – у банков по-разному
  unavailable: () => Reply;
  error: (error: BankError) => Reply;
  //в демо-режиме без X-Sandbox-Id – ошибка sandbox_required (bank-api.md, раздел 1)
  requireSandbox?: () => Reply;
};

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text === '' ? undefined : (JSON.parse(text) as unknown);
}

function send(res: ServerResponse, reply: Reply) {
  if (reply.body === undefined) {
    res.writeHead(reply.status).end();
    return;
  }
  res
    .writeHead(reply.status, { 'content-type': 'application/json' })
    .end(JSON.stringify(reply.body));
}

export async function startServer(options: ServerOptions): Promise<FakeServer> {
  const seen: Seen[] = [];
  //повтор с тем же ключом возвращает тот же ответ и не создает второй документ
  const replies = new Map<string, { body: string; reply: Reply }>();
  const silent: ServerResponse[] = [];

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://fake');
    seen.push({ method: req.method ?? '', path: url.pathname, headers: req.headers });
    const body = await readBody(req);
    if (options.bank.silentNext > 0) {
      options.bank.silentNext -= 1;
      silent.push(res);
      return;
    }
    if (options.bank.unavailableNext > 0) {
      options.bank.unavailableNext -= 1;
      return send(res, options.unavailable());
    }
    if (options.requireSandbox && !req.headers['x-sandbox-id'])
      return send(res, options.requireSandbox());
    const key = req.headers[options.idempotencyHeader.toLowerCase()];
    const keyId = typeof key === 'string' ? `${req.method} ${url.pathname} ${key}` : null;
    const bodyText = JSON.stringify(body ?? null);
    const cached = keyId ? replies.get(keyId) : undefined;
    if (cached) return send(res, cached.reply);
    const route = options.routes.find((r) => r.method === req.method && r.path.test(url.pathname));
    if (!route) return send(res, { status: 404, body: { error: { code: 'not_found' } } });
    const params = route.path.exec(url.pathname)?.slice(1) ?? [];
    let reply: Reply;
    try {
      reply = await route.handle({ params, query: url.searchParams, body, headers: req.headers });
    } catch (error) {
      if (!isBankError(error)) throw error;
      reply = options.error(error);
    }
    if (keyId) replies.set(keyId, { body: bodyText, reply });
    send(res, reply);
  };

  const server: Server = createServer((req, res) => {
    handle(req, res).catch(() => send(res, { status: 500 }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    close: async () => {
      silent.forEach((res) => res.destroy());
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
