//Второй банк по contracts/second-bank-api.md: те же данные, нарочно другой формат ответов.
//Нужен для хода «смена банка вживую». Методы под /v2 появятся в С17, /health вне API для проверки запуска
import Fastify, { type FastifyInstance } from 'fastify';

export function buildSecondBank(): FastifyInstance {
  const app = Fastify({ logger: false });
  app.get('/health', async () => ({ status: 'ok', service: 'second-bank' }));
  return app;
}
