//тесты клиента чата Веры: клиентский requestId для «Остановить» и запасной путь без SSE
import { afterEach, describe, expect, test, vi } from 'vitest';
import { chat } from './vera.ts';

const SAMPLE_RESULT = {
  requestId: 'r_1234abcd',
  bank: 'demo',
  kind: 'commands',
  log: [],
  checkLines: [],
  drafts: [],
  reminders: [],
  schedules: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('chat с запасным путем без SSE', () => {
  test('сразу передает requestId в on.started и при обрыве SSE уходит на обычный JSON-запрос', async () => {
    const calls: { url: string; body: string }[] = [];
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const urlStr = String(url);
      calls.push({ url: urlStr, body: String(init?.body ?? '') });
      if (urlStr.includes('stream=1')) {
        //имитируем туннель, который оборвал поток SSE без события result
        return new Response('event: started\ndata: {"requestId":"r_1234abcd"}\n\n', {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }
      return new Response(JSON.stringify(SAMPLE_RESULT), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const startedIds: string[] = [];
    const result = await chat(
      { text: 'Сколько денег свободно' },
      { started: (id) => startedIds.push(id) },
    );

    expect(startedIds[0]).toMatch(/^r_[0-9a-f]{8}$/);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toBe('/api/vera/chat?stream=1');
    expect(calls[1]?.url).toBe('/api/vera/chat');
    expect(calls[0]?.body).toBe(calls[1]?.body);
    expect(result.requestId).toBe('r_1234abcd');
  });

  test('при отмене через AbortSignal запасной запрос не отправляется', async () => {
    const ctrl = new AbortController();
    const fetchMock = vi.fn(async () => {
      ctrl.abort();
      throw new DOMException('Aborted', 'AbortError');
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(chat({ text: 'Оплати счета' }, {}, ctrl.signal)).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
