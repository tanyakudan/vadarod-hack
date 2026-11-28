//тесты уточнений по одному в порядке схемы, пустого получателя и расхождения двух разборов
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockBankGateway, type BankGateway } from '@vera/gateway';
import { BankContext } from '../../../bank/src/sandboxes.ts';
import { buildDemoBank } from '../../../bank/src/server.ts';
import {
  ReplayProvider,
  AdversarialProvider,
  LlmUnavailableError,
  type LlmProvider,
} from '../llm/index.ts';
import { parseAndResolveRequest } from './index.ts';

const TEST_SANDBOX_ID = 'sb_0123456789abcdef';

describe('parseAndResolveRequest и clarify', () => {
  let gateway: BankGateway;
  let closeBank: () => Promise<void>;

  beforeAll(async () => {
    const ctx = new BankContext({
      dbPath: ':memory:',
      demoMode: true,
      bankDayEnd: '16:30',
      logDir: mkdtempSync(join(tmpdir(), 'vera-clarify-')),
    });
    const app = buildDemoBank(ctx);
    await app.listen({ host: '127.0.0.1', port: 0 });
    const port = (app.server.address() as AddressInfo).port;
    gateway = new MockBankGateway({
      baseUrl: `http://127.0.0.1:${port}`,
      sandboxId: TEST_SANDBOX_ID,
    });
    closeBank = async () => {
      await app.close();
      ctx.close();
    };
  });

  afterAll(async () => {
    await closeBank();
  });

  it('спрашивает получателя по шаблону askCounterparty, когда сумма известна', async () => {
    const llm: LlmProvider = {
      mode: 'replay',
      model: 'test',
      warmup: async () => true,
      parsePlan: async () => [
        {
          command: 'draft_payment',
          args: {
            to: null,
            amount: '300',
            currency: 'BYN',
            purpose: 'за доставку',
            invoice: null,
            date: null,
          },
        },
      ],
      parseSecond: async () => ({
        to: null,
        amount: '300',
        date: null,
        purpose: 'за доставку',
        numbers: [],
      }),
      parseField: async () => null,
    };

    const res = await parseAndResolveRequest({
      text: 'Переведи 300 рублей за доставку',
      gateway,
      llm,
    });
    expect(res.kind).toBe('clarify');
    expect(res.clarify[0]?.template).toBe('commands.draft_payment.askCounterparty');
  });

  it('спрашивает получателя по шаблону askCounterpartyNoAmount, когда сумма неизвестна', async () => {
    const llm: LlmProvider = {
      mode: 'replay',
      model: 'test',
      warmup: async () => true,
      parsePlan: async () => [
        {
          command: 'draft_payment',
          args: {
            to: null,
            amount: null,
            currency: null,
            purpose: 'за доставку',
            invoice: null,
            date: null,
          },
        },
      ],
      parseSecond: async () => ({
        to: null,
        amount: null,
        date: null,
        purpose: 'за доставку',
        numbers: [],
      }),
      parseField: async () => null,
    };

    const res = await parseAndResolveRequest({
      text: 'Переведи за доставку',
      gateway,
      llm,
    });
    expect(res.kind).toBe('clarify');
    expect(res.clarify[0]?.template).toBe('commands.draft_payment.askCounterpartyNoAmount');
  });

  it('возвращает counterparty_not_in_request только как итог check_labels после повтора', async () => {
    const llm: LlmProvider = {
      mode: 'replay',
      model: 'test',
      warmup: async () => true,
      parsePlan: async () => [
        {
          command: 'draft_payment',
          args: {
            to: '{{CP_9}}',
            amount: '300',
            currency: 'BYN',
            purpose: null,
            invoice: null,
            date: null,
          },
        },
      ],
      parseSecond: async () => ({
        to: null,
        amount: null,
        date: null,
        purpose: null,
        numbers: [],
      }),
      parseField: async () => null,
    };

    const res = await parseAndResolveRequest({
      text: 'Переведи Иванову 300 рублей',
      gateway,
      llm,
    });
    expect(res.kind).toBe('refusal');
    expect(res.template).toBe('errors.counterparty_not_in_request');
  });

  it('ведет по шагам уточнения amb-ivanov-300: сначала два Иванова, затем назначение кнопками', async () => {
    const llm = new ReplayProvider('qwen2.5:14b');
    const res = await parseAndResolveRequest({
      text: 'Переведи Иванову 300 рублей',
      gateway,
      llm,
      choices: ['cp_31'],
    });
    expect(res.kind).toBe('clarify');
    expect(res.clarify).toHaveLength(2);
    expect(res.clarify[0]?.template).toBe('errors.ambiguous_counterparty');
    expect(res.clarify[0]?.options).toEqual(['cp_31', 'cp_32']);
    expect(res.clarify[1]?.template).toBe('commands.draft_payment.askPurpose');
    expect(res.clarify[1]?.options).toEqual(['Оплата за доставку']);
  });

  it('ловит подмену суммы и дня месяца во втором разборе через compare_parses', async () => {
    const base = new ReplayProvider('qwen2.5:14b');
    const adv = new AdversarialProvider(base, {
      tamper: 'Сумма и день месяца меняются местами в одном из двух разборов: "5" и "120"',
    });
    const res = await parseAndResolveRequest({
      text: 'Каждое 5 число переводи Вектору 120 рублей за обслуживание техники',
      gateway,
      llm: adv,
    });
    expect(res.kind).toBe('clarify');
    expect(res.clarify[0]?.template).toBe('errors.parse_mismatch_amount');
    expect(res.log.some((l) => l.action === 'llm_tampered')).toBe(true);
    expect(res.log.some((l) => l.action === 'compare_parses' && l.result === 'mismatch')).toBe(
      true,
    );
  });

  it('честно отвечает errors.llm_unavailable при недоступной модели', async () => {
    const llm: LlmProvider = {
      mode: 'ollama',
      model: 'test',
      warmup: async () => false,
      parsePlan: async () => {
        throw new LlmUnavailableError();
      },
      parseSecond: async () => {
        throw new LlmUnavailableError();
      },
      parseField: async () => null,
    };

    const res = await parseAndResolveRequest({
      text: 'Покажи остаток на счете',
      gateway,
      llm,
    });
    expect(res.kind).toBe('refusal');
    expect(res.template).toBe('errors.llm_unavailable');
  });
});
