//сервер Веры. Интерфейс ходит сюда за всем: /api/vera – чат с Верой, /api/bank – экраны банка через шлюз.
//Экраны банка идут через Веру, а не в bank/ напрямую, иначе при смене банка на защите главная
//показывала бы Демобанк, а Вера – Второй банк (contracts/README.md, «Где что работает»)
import Fastify, { type FastifyInstance } from 'fastify';
import type { VeraConfig } from './config.ts';

export function buildServer(config: VeraConfig): FastifyInstance {
  //шаги пишет packages/log, у Fastify свой логгер выключен, чтобы не было второго журнала
  const app = Fastify({ logger: false });

  app.get('/health', async () => ({ status: 'ok', service: 'vera' }));

  //модель здесь пока не вызывается: режим и имя видны, чтобы на запуске сразу было ясно, что включено
  app.get('/api/vera/health', async () => ({
    status: 'ok',
    service: 'vera',
    llmMode: config.llmMode,
    llmModel: config.llmModel,
  }));

  //методы шлюза появятся в С16 и С19. Пока отвечаем, какой банк выбран настройкой BANK_GATEWAY
  app.get('/api/bank/health', async () => ({
    status: 'ok',
    service: 'gateway',
    bank: config.bank,
  }));

  return app;
}
