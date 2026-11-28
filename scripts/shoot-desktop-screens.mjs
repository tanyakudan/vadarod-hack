//снимает макеты docs/design/screens/desktop/ или другой папки в светлой и темной теме, 1440 на 900, плотность 2
//запуск: npm run design:shots. Нужен Playwright с Chromium, в package.json его нет: ставится отдельно, как инструмент дизайна
import { createServer } from 'node:http';
import { readFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
//папку можно передать первым аргументом: так же снимаются макеты пяти ходов
const DIR = process.argv[2] || 'docs/design/screens/desktop';
const TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
};

let chromium;
try {
  //глобальный Playwright виден только через require, import ищет пакет рядом с проектом
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  process.stderr.write('Нужен Playwright: npm i -g playwright и npx playwright install chromium\n');
  process.exit(1);
}

//шрифты отдаем с диска через локальный сервер: с адреса file:// браузер их не грузит
const server = createServer((req, res) => {
  const path = join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!path.startsWith(ROOT) || !existsSync(path)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise((ok) => server.listen(0, ok));
const base = `http://127.0.0.1:${server.address().port}/${DIR}/`;

const pages = readdirSync(join(ROOT, DIR)).filter((f) => /^\d\d-.+\.html$/.test(f));
const browser = await chromium.launch();
const problems = [];
for (const theme of ['light', 'dark']) {
  mkdirSync(join(ROOT, DIR, 'shots', theme), { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: theme,
  });
  //Google Fonts не ждем: те же шрифты лежат в репозитории, так снимки не зависят от сети
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  for (const file of pages) {
    const page = await context.newPage();
    //ширину окна экран задает сам: так снимается и узкое окно 1180
    const width = Number(
      (readFileSync(join(ROOT, DIR, file), 'utf8').match(/name="shot-width" content="(\d+)"/) ||
        [])[1] || 1440,
    );
    await page.setViewportSize({ width, height: 900 });
    //отказ Google Fonts мы устроили сами, остальные потерянные файлы считаем ошибкой
    page.on(
      'requestfailed',
      (r) => !/fonts\.(googleapis|gstatic)/.test(r.url()) && problems.push(`${file}: ${r.url()}`),
    );
    page.on(
      'console',
      (m) =>
        m.type() === 'error' &&
        !/Failed to load resource/.test(m.text()) &&
        problems.push(`${file}: ${m.text()}`),
    );
    page.on('pageerror', (e) => problems.push(`${file}: ${e.message}`));
    await page.goto(`${base}${file}?theme=${theme}`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);
    await page.screenshot({ path: join(ROOT, DIR, 'shots', theme, file.replace('.html', '.png')) });
    await page.close();
  }
  await context.close();
}
await browser.close();
server.close();

if (problems.length) {
  process.stderr.write(problems.join('\n') + '\n');
  process.exit(1);
}
process.stdout.write(`Снято экранов: ${pages.length * 2}\n`);
