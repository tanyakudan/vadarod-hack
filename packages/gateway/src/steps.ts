//шаги банка в журнал Веры, contracts/log-format.md, раздел 3: шлюз пишет запись, когда получает ответ.
//В запись идут только идентификаторы, суммы в копейках, даты и коды, без имен и реквизитов
import { isBankError, type JsonValue } from '@vera/domain';
import type { LogAction, LogResult, StepSink } from '@vera/log';
import type { BankName } from './gateway.ts';

export type StepData = { [key: string]: JsonValue };
export type StepSummary = { output?: StepData; result?: LogResult; reason?: string };

//ошибки банка, у которых в журнале свой итог (log-format.md, раздел 2), остальные – error
const ERROR_RESULTS: Partial<Record<string, LogResult>> = {
  wrong_code: 'wrong_code',
  hash_mismatch: 'hash_mismatch',
  revoke_too_late: 'too_late',
  rule_blocked: 'block',
};

export async function bankStep<T>(
  sink: StepSink | undefined,
  bank: BankName,
  action: LogAction,
  input: StepData,
  run: () => Promise<T>,
  summarize: (value: T) => StepSummary,
): Promise<T> {
  const started = Date.now();
  const write = (summary: StepSummary) =>
    sink?.write({
      actor: 'bank',
      bank,
      action,
      input,
      result: 'ok',
      ...summary,
      durationMs: Date.now() - started,
    });
  try {
    const value = await run();
    write(summarize(value));
    return value;
  } catch (error) {
    const code = isBankError(error) ? error.code : 'internal';
    write({ result: ERROR_RESULTS[code] ?? 'error', reason: code });
    throw error;
  }
}
