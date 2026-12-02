//npm run log,verify [файлы], проходит по журналам и показывает первую запись, на которой хеш не сошелся.
//Без аргументов проверяет все журналы в logs/, Веры, банка и всех песочниц
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_LOG_DIR, JOURNALS } from './writer.ts';
import { verifyFile, type ChainCheck } from './reader.ts';

const REASONS: Record<Exclude<ChainCheck, { ok: true }>['reason'], string> = {
  not_json: 'строка не читается как JSON',
  bad_record: 'запись не по формату contracts/log-format.md',
  prev_hash: 'prevHash не равен хешу предыдущей записи: запись удалена или переставлена',
  hash: 'хеш не сходится: запись изменена',
};

function defaultFiles(dir: string): string[] {
  return JOURNALS.flatMap((name) => {
    const main = join(dir, `${name}.jsonl`);
    const sandboxes = join(dir, name);
    const perSandbox = existsSync(sandboxes)
      ? readdirSync(sandboxes)
          .filter((f) => f.endsWith('.jsonl'))
          .map((f) => join(sandboxes, f))
      : [];
    return [...(existsSync(main) ? [main] : []), ...perSandbox];
  });
}

const files = process.argv.length > 2 ? process.argv.slice(2) : defaultFiles(DEFAULT_LOG_DIR);
if (files.length === 0) process.stdout.write(`Журналов в ${DEFAULT_LOG_DIR}/ пока нет\n`);

let broken = 0;
for (const file of files) {
  const check = verifyFile(file);
  if (check.ok) {
    process.stdout.write(
      `${file}: цепочка сходится, записей ${check.count}, последний хеш ${check.lastHash.slice(0, 8)}\n`,
    );
  } else {
    broken += 1;
    process.stdout.write(`${file}: строка ${check.line}, ${REASONS[check.reason]}\n`);
  }
}
process.exit(broken === 0 ? 0 : 1);
