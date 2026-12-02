//запуск сервера Веры. Адрес печатает scripts/dev.mjs, здесь только подъем и остановка
import type { FastifyInstance } from 'fastify';
import { readConfig, readRuntimeConfig } from './config.ts';
import { buildServer } from './server.ts';

let app: FastifyInstance | undefined;

try {
  const config = readConfig();
  //адреса банков, Ollama, таймаут модели и демо-режим тоже из .env, иначе сервер молча берет значения
  //по умолчанию, таймаут 15 секунд обрывал живую модель на процессоре ноутбука
  app = buildServer(config, { runtime: readRuntimeConfig() });
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  //сюда попадаем, если неверен .env или занят порт
  process.stderr.write(
    `Вера не запустилась. ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
}

//закрываем порт сами, на Windows брошенный порт иногда держится занятым и мешает следующему запуску
const stop = async () => {
  await app?.close();
  process.exit(0);
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
