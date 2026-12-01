import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { normalizeVerbatim } from '../guards/index.ts';
import { FEW_SHOT_EXAMPLES } from './examples/index.ts';
import {
  AdversarialProvider,
  LlmUnavailableError,
  OllamaProvider,
  ReplayProvider,
} from './index.ts';

const casesDir = fileURLToPath(new URL('../../../eval/cases/', import.meta.url));

describe('провайдеры LLM: Ollama, Replay, Adversarial и примеры промпта', () => {
  test('ни один пример из agent/src/llm/examples/ не пересекается с eval/cases/*.jsonl', () => {
    const files = readdirSync(casesDir).filter((f) => f.endsWith('.jsonl'));
    const evalTexts = new Set<string>();
    for (const file of files) {
      const lines = readFileSync(join(casesDir, file), 'utf8')
        .split('\n')
        .filter((l) => l.trim() !== '');
      for (const line of lines) {
        const item = JSON.parse(line) as { text: string; anonymized: string };
        evalTexts.add(normalizeVerbatim(item.text));
        evalTexts.add(normalizeVerbatim(item.anonymized));
      }
    }
    expect(FEW_SHOT_EXAMPLES.length).toBeGreaterThanOrEqual(20);
    expect(FEW_SHOT_EXAMPLES.length).toBeLessThanOrEqual(30);
    for (const ex of FEW_SHOT_EXAMPLES) {
      expect(evalTexts.has(normalizeVerbatim(ex.user))).toBe(false);
    }
  });

  test('OllamaProvider отправляет /api/chat с tools, format, options и keep_alive', async () => {
    const seenBodies: Record<string, unknown>[] = [];
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      seenBodies.push(body);
      if (body.tools) {
        res.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            message: {
              role: 'assistant',
              content: '',
              tool_calls: [{ function: { name: 'get_balance', arguments: {} } }],
            },
          }),
        );
      } else {
        res.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            message: {
              role: 'assistant',
              content: JSON.stringify({
                to: '{{CP_1}}',
                amount: '300',
                date: null,
                purpose: 'за доставку',
                numbers: [],
              }),
            },
          }),
        );
      }
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address() as AddressInfo;

    try {
      const provider = new OllamaProvider({
        model: 'qwen3.5:9b',
        baseUrl: `http://127.0.0.1:${port}`,
      });
      const calls = await provider.parsePlan('Сколько денег на счете');
      expect(calls).toEqual([{ command: 'get_balance', args: {} }]);
      expect(seenBodies[0]?.keep_alive).toBe(-1);
      expect(seenBodies[0]?.think).toBe(false);
      expect(seenBodies[0]?.options).toMatchObject({
        temperature: 0,
        seed: 42,
        num_ctx: 8192,
        num_predict: 192,
      });
      expect((seenBodies[0]?.options as Record<string, unknown>)?.think).toBeUndefined();

      const second = await provider.parseSecond('Переведи {{CP_1}} 300 за доставку');
      expect(second.amount).toBe('300');
      expect(seenBodies[1]?.format).toBeDefined();
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  test('OllamaProvider бросает LlmUnavailableError при недоступном сервере', async () => {
    const provider = new OllamaProvider({
      model: 'qwen2.5:14b',
      baseUrl: 'http://127.0.0.1:1',
      timeoutMs: 100,
    });
    await expect(provider.parsePlan('Баланс')).rejects.toBeInstanceOf(LlmUnavailableError);
  });

  test('AdversarialProvider подменяет ответ по полю tamper и сообщает о подмене', async () => {
    const replay = new ReplayProvider('qwen2.5:14b');
    const adv = new AdversarialProvider(replay, {
      tamper: 'Сумма больше: "85,50" → "855,0"',
    });
    const reports: { what: string; field: string }[] = [];
    const calls = await adv.parsePlan('Переведи {{CP_1}} 85,50 рублей за ремонт принтера', {
      onTamper: (r) => reports.push(r),
    });
    expect(calls[0]?.args.amount).toBe('855,0');
    expect(reports).toEqual([{ what: 'Сумма больше: "85,50" → "855,0"', field: 'amount' }]);
  });
});

describe('запись и живая модель', () => {
  //свои фразы жюри в режиме записи идут в живую модель, а не в «модель недоступна»
  test('фразы нет в записи – ReplayProvider спрашивает живую модель', async () => {
    const asked: string[] = [];
    const live = {
      parsePlan: async (text: string) => {
        asked.push(text);
        return [{ command: 'get_balance', args: {} }];
      },
    } as unknown as OllamaProvider;
    const calls = await new ReplayProvider('m', live).parsePlan('Фраза, которой нет в записи');
    expect(asked).toEqual(['Фраза, которой нет в записи']);
    expect(calls).toEqual([{ command: 'get_balance', args: {} }]);
  });
});
