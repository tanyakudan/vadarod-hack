import { describe, expect, test } from 'vitest';
import { buildDemoBank } from './server.ts';
import { buildSecondBank } from './second/server.ts';
import { readConfig } from './config.ts';

//inject гоняет запрос без сети: тест не зависит от того, свободны ли порты на ноутбуке
describe('банки отвечают на /health', () => {
  test('Демобанк', async () => {
    const res = await buildDemoBank().inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', service: 'demo-bank' });
  });

  test('Второй банк', async () => {
    const res = await buildSecondBank().inject({ method: 'GET', url: '/health' });
    expect(res.json()).toEqual({ status: 'ok', service: 'second-bank' });
  });
});

describe('настройки банка', () => {
  test('без .env берутся порты из contracts/README.md', () => {
    expect(readConfig({})).toEqual({ host: '127.0.0.1', port: 4010, secondPort: 4011 });
  });

  test('опечатка в порте роняет запуск', () => {
    expect(() => readConfig({ BANK_PORT: '40l0' })).toThrow();
  });
});
