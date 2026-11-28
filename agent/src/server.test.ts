import { describe, expect, test } from 'vitest';
import { buildServer } from './server.ts';
import { readConfig } from './config.ts';

const config = readConfig({});

describe('сервер Веры отвечает', () => {
  test('/health', async () => {
    const res = await buildServer(config).inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', service: 'vera' });
  });

  //эти два пути интерфейс видит через прокси Vite, проверяем, что они живут именно в Вере
  test('/api/vera/health показывает режим модели', async () => {
    const res = await buildServer(config).inject({ method: 'GET', url: '/api/vera/health' });
    expect(res.json()).toMatchObject({ llmMode: 'ollama', llmModel: 'qwen2.5:14b' });
  });

  test('/api/bank/health показывает выбранный банк', async () => {
    const second = readConfig({ BANK_GATEWAY: 'second' });
    const res = await buildServer(second).inject({ method: 'GET', url: '/api/bank/health' });
    expect(res.json()).toEqual({ status: 'ok', service: 'gateway', bank: 'second' });
  });
});

describe('настройки Веры', () => {
  test('без .env берутся адрес и режим по умолчанию', () => {
    expect(readConfig({})).toEqual({
      host: '127.0.0.1',
      port: 4020,
      bank: 'demo',
      llmMode: 'ollama',
      llmModel: 'qwen2.5:14b',
    });
  });

  test('опечатка в режиме модели роняет запуск', () => {
    expect(() => readConfig({ LLM_MODE: 'adversarail' })).toThrow();
  });

  test('неизвестный банк роняет запуск', () => {
    expect(() => readConfig({ BANK_GATEWAY: 'realbank' })).toThrow();
  });
});
