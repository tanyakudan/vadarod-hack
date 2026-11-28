//настройки имитации банка из .env. Переменные проходят схему: опечатка в порте должна ронять запуск,
//а не поднимать банк на случайном адресе
import { z } from 'zod';

//адреса из contracts/README.md, «Где что работает». Банк смотрит только внутрь ноутбука
const schema = z.object({
  BANK_HOST: z.string().default('127.0.0.1'),
  BANK_PORT: z.coerce.number().int().positive().default(4010),
  SECOND_BANK_PORT: z.coerce.number().int().positive().default(4011),
});

export type BankConfig = { host: string; port: number; secondPort: number };

export function readConfig(env: NodeJS.ProcessEnv = process.env): BankConfig {
  const result = schema.safeParse(env);
  //текст вместо трассы стека: человеку на защите нужно видеть, какая строка .env неверна
  if (!result.success)
    throw new Error(`Неверные настройки в .env:\n${z.prettifyError(result.error)}`);
  const parsed = result.data;
  return { host: parsed.BANK_HOST, port: parsed.BANK_PORT, secondPort: parsed.SECOND_BANK_PORT };
}
