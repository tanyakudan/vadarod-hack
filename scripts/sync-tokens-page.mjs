//кладет свежую копию docs/design/tokens.json внутрь docs/design/tokens.html
//страница должна открываться и без сервера, поэтому fetch не подходит, а копия держится в синхроне этим скриптом
//запуск, npm run design,page. С флагом --check только проверяет, что копия совпадает
import { readFileSync, writeFileSync } from 'node:fs';

const JSON_PATH = new URL('../docs/design/tokens.json', import.meta.url);
const PAGE_PATH = new URL('../docs/design/tokens.html', import.meta.url);
const BLOCK = /(<script type="application\/json" id="tokens">\n)[\s\S]*?(\n<\/script>)/;

const tokens = JSON.stringify(JSON.parse(readFileSync(JSON_PATH, 'utf8')));
const page = readFileSync(PAGE_PATH, 'utf8');
if (!BLOCK.test(page))
  throw new Error('в tokens.html нет блока <script id="tokens">, копию некуда положить');

const next = page.replace(BLOCK, (_, open, close) => `${open}${tokens}${close}`);

if (process.argv.includes('--check')) {
  if (next !== page) {
    process.stderr.write('tokens.html отстал от tokens.json, запустите npm run design:page\n');
    process.exit(1);
  }
  process.stdout.write('tokens.html совпадает с tokens.json\n');
} else {
  writeFileSync(PAGE_PATH, next);
  process.stdout.write('tokens.html обновлен\n');
}
