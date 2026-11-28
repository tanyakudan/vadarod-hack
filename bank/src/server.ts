//HTTP API Демобанка по contracts/bank-api.md. Пока в нем только /health, методы появятся в С17
import Fastify, { type FastifyInstance } from 'fastify';

export function buildDemoBank(): FastifyInstance {
  //журнал банка пишет packages/log, встроенный логгер Fastify выключен, чтобы не было двух журналов
  const app = Fastify({ logger: false });
  app.get('/health', async () => ({ status: 'ok', service: 'demo-bank' }));
  return app;
}
