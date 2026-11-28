//проверка текстов и комментариев по правилам из AGENTS.md, раздел 11
//запуск: npm run check:text. Падает с кодом 1 и списком мест, если нашлось нарушение
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const TEXT_EXT = /\.(md|ts|tsx|js|mjs|cjs|json|jsonl|css|html|txt|yml|yaml)$/;
const CODE_EXT = /\.(ts|tsx|js|mjs|cjs)$/;
//официальные документы не трогаем: в них текст как есть
const SKIP = [/^docs\/sources\//, /^node_modules\//, /package-lock\.json$/];
const IGNORE_MARK = 'check-text-ignore';

const rules = [
  { re: /[\u0451\u0401]/, msg: 'буква е с точками, пишем е без них' },
  { re: /\u2014/, msg: 'длинное тире, нужно среднее' },
  { re: /\u00B7/, msg: 'средняя точка запрещена' },
  { re: /\d\s?\u2013\s?\d/, msg: 'диапазон через тире, нужен дефис без пробелов: 8-9' },
];
//ловим комментарий с пробелом после двойного слэша, адреса сайтов не считаем
const spacedComment = /(^|[^:])\/\/ \S/;

//берем и новые файлы, которые еще не добавлены в git: иначе проверка молча пропускает свежую работу
const files = execSync('git ls-files --cached --others --exclude-standard', { encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && TEXT_EXT.test(f) && !SKIP.some((s) => s.test(f)));

const problems = [];
for (const file of files) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (line.includes(IGNORE_MARK)) return;
    for (const r of rules) if (r.re.test(line)) problems.push(`${file}:${i + 1} ${r.msg}`);
    if (CODE_EXT.test(file) && spacedComment.test(line)) {
      problems.push(`${file}:${i + 1} комментарий пишем слитно: //комментарий`);
    }
  });
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\nНарушений: ${problems.length}`);
  process.exit(1);
}
console.log(`Тексты в порядке, проверено файлов: ${files.length}`);
