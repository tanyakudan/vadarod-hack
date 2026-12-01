//настройки сервера Веры из .env. Схема ловит опечатки сразу при запуске: на защите
//LLM_MODE=adversarail не должен молча превратиться в обычный режим
import { z } from 'zod';
import { BANKS, type BankName } from '@vera/gateway';

//режимы модели из docs/plan/app-build.md, «Режимы для показа»
export const LLM_MODES = ['ollama', 'replay', 'adversarial'] as const;
export type LlmMode = (typeof LLM_MODES)[number];

//адрес из contracts/README.md, «Где что работает». Наружу Вера не смотрит, к ней ходит только интерфейс
const schema = z.object({
  VERA_HOST: z.string().default('127.0.0.1'),
  VERA_PORT: z.coerce.number().int().positive().default(4020),
  BANK_GATEWAY: z.enum(BANKS).default('demo'),
  LLM_MODE: z.enum(LLM_MODES).default('ollama'),
  LLM_MODEL: z.string().min(1).default('qwen2.5:14b'),
});

const runtimeSchema = z.object({
  OLLAMA_URL: z.string().default('http://127.0.0.1:11434'),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  BANK_URL: z.string().default('http://127.0.0.1:4010'),
  SECOND_BANK_URL: z.string().default('http://127.0.0.1:4011'),
  //панель демо и смена состояния только на защите (contracts/bank-api.md, раздел 10)
  DEMO_MODE: z.enum(['0', '1']).default('0'),
});

export type VeraConfig = {
  host: string;
  port: number;
  bank: BankName;
  llmMode: LlmMode;
  llmModel: string;
};

export type VeraRuntimeConfig = VeraConfig & {
  ollamaUrl: string;
  llmTimeoutMs: number;
  bankUrl: string;
  secondBankUrl: string;
  demoMode: boolean;
};

export function readConfig(env: NodeJS.ProcessEnv = process.env): VeraConfig {
  const result = schema.safeParse(env);
  //текст вместо трассы стека: человеку на защите нужно видеть, какая строка .env неверна
  if (!result.success)
    throw new Error(`Неверные настройки в .env:\n${z.prettifyError(result.error)}`);
  const parsed = result.data;
  return {
    host: parsed.VERA_HOST,
    port: parsed.VERA_PORT,
    bank: parsed.BANK_GATEWAY,
    llmMode: parsed.LLM_MODE,
    llmModel: parsed.LLM_MODEL,
  };
}

export function readRuntimeConfig(env: NodeJS.ProcessEnv = process.env): VeraRuntimeConfig {
  const base = readConfig(env);
  const rt = runtimeSchema.parse(env);
  return {
    ...base,
    ollamaUrl: rt.OLLAMA_URL,
    llmTimeoutMs: rt.LLM_TIMEOUT_MS,
    bankUrl: rt.BANK_URL,
    secondBankUrl: rt.SECOND_BANK_URL,
    demoMode: rt.DEMO_MODE === '1',
  };
}
