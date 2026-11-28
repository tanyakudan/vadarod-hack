//npm run eval: прогон тестовых запросов из eval/cases/*.jsonl. Раннер с отчетом появится в С18,
//пока команда только считает запросы, чтобы было видно, что папка на месте и строки читаются
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const casesDir = fileURLToPath(new URL('../../../eval/cases/', import.meta.url));
//папку заполняет С9, до нее запросов просто ноль, а не ошибка
const files = existsSync(casesDir) ? readdirSync(casesDir).filter((f) => f.endsWith('.jsonl')) : [];
const cases = files.flatMap((name) =>
  readFileSync(join(casesDir, name), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== ''),
);

process.stdout.write(
  `Тестовых запросов: ${cases.length}, файлов: ${files.length}. Раннер с отчетом появится в С18\n`,
);
