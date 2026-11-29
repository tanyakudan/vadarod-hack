//снимает макеты docs/design/screens/mobile/ в светлой и темной теме, 390 на 844, плотность 2, и проверяет их
//проверки: контраст каждой надписи к ее фону, текст не мельче 13, цели касания от 44, нет прокрутки вбок, нет ошибок в консоли,
//и каждый экран еще раз на крупном тексте 200 %: ничего не вылезает за край и не обрезается
//запуск: npm run design:shots:mobile. Нужен Playwright с Chromium, в package.json его нет: ставится отдельно, как инструмент дизайна
import { createServer } from 'node:http';
import { readFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
//папку можно передать первым аргументом: так же снимаются экраны демо-режима на телефоне (moves/phone)
const DIR = process.argv[2] || 'docs/design/screens/mobile';
const TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
};
//длинные экраны снимаем еще и целиком, одной лентой. 01-scenarios – список сценариев в демо-режиме
const FULL = ['10-document', '13-rejected-document', '14-trace', '01-scenarios'];
//пороги из design-system.md: текст 4,5:1, текст от 13, цель касания от 44
const MIN_CONTRAST = 4.5;
const MIN_TEXT = 13;
const MIN_TOUCH = 44;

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

//проверка внутри страницы. Системные элементы iOS (строка состояния, клавиатура) и экран под шторкой не проверяем:
//первые рисует система, второй закрыт затемнением и недоступен
function audit({ minContrast, minText, minTouch }) {
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const [r, g, b, a = 1] = m[1]
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number);
    return { r, g, b, a };
  };
  const lum = ({ r, g, b }) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const over = (top, under) => ({
    r: top.r * top.a + under.r * (1 - top.a),
    g: top.g * top.a + under.g * (1 - top.a),
    b: top.b * top.a + under.b * (1 - top.a),
    a: 1,
  });
  const bgOf = (el) => {
    const layers = [];
    for (let n = el; n; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0) {
        layers.push(c);
        if (c.a === 1) break;
      }
    }
    return layers.reverse().reduce((acc, c) => over(c, acc), { r: 255, g: 255, b: 255, a: 1 });
  };
  const skip = (el) => el.closest('.sb, .kb, [inert], [aria-hidden="true"], .sr');
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const out = { low: [], small: [], touch: [], minContrast: 99, texts: 0 };
  for (const el of document.querySelectorAll('body *')) {
    if (skip(el) || !visible(el)) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const ph = (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') && el.placeholder;
    if (!own && !ph) continue;
    const cs = getComputedStyle(el);
    const fg = parse(ph ? getComputedStyle(el, '::placeholder').color : cs.color);
    const bg = bgOf(el);
    const l1 = lum(over(fg, bg));
    const l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const text = (ph || el.textContent).trim().slice(0, 40);
    out.texts++;
    out.minContrast = Math.min(out.minContrast, ratio);
    //недоступная кнопка и подсказка WCAG не требуют контраста, но мы держим 4,5 и для них
    if (ratio < minContrast) out.low.push(`${ratio.toFixed(2)} «${text}»`);
    if (parseFloat(cs.fontSize) < minText) out.small.push(`${cs.fontSize} «${text}»`);
  }
  //цели касания: кнопки, ссылки, вкладки, варианты. Сумма в тексте и ссылка в строке расширены невидимо, это исключение WCAG 2.5.8
  for (const el of document.querySelectorAll('button, a, .option, input')) {
    //радиокнопку, флажок и поле нажимают вместе с подписью вокруг них, поэтому меряем подпись
    const insideOption = el.tagName === 'INPUT' && el.closest('.option, label');
    const inline = el.classList.contains('amt') || (el.tagName === 'A' && el.closest('p'));
    if (skip(el) || !visible(el) || insideOption || inline) continue;
    const r = el.getBoundingClientRect();
    //невидимое расширение области нажатия через ::before, как у кнопки отправки в С3
    const b = getComputedStyle(el, '::before');
    const grow = (side) =>
      b.content !== 'none' && b.position === 'absolute'
        ? Math.max(0, -parseFloat(b[side]) || 0)
        : 0;
    const w = r.width + grow('left') + grow('right');
    const h = r.height + grow('top') + grow('bottom');
    if (Math.round(h) < minTouch || Math.round(w) < minTouch)
      out.touch.push(
        `${Math.round(w)}x${Math.round(h)} «${el.textContent.trim().slice(0, 30) || el.getAttribute('aria-label')}»`,
      );
  }
  out.overflowX = document.documentElement.scrollWidth > window.innerWidth;
  return out;
}

//крупный текст на каждом экране: включаем шкалу ×2 и ищем текст, который вылез за край экрана или обрезан многоточием
function largeTextAudit() {
  const out = [];
  const dev = document.querySelector('.device').getBoundingClientRect();
  for (const el of document.querySelectorAll('.device *')) {
    if (el.closest('.chips, .sb, .kb, svg, .sr, [inert]')) continue;
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const text = el.textContent.trim().slice(0, 30);
    //пустые декоративные слои, как свет под стеклом карточки счета, нарочно шире карточки и обрезаны ею, текста в них нет
    if (!text) continue;
    if (r.right > dev.right + 0.5 || r.left < dev.left - 0.5) out.push(`за край экрана «${text}»`);
    if (own && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible')
      out.push(`обрезано «${text}»`);
  }
  return [...new Set(out)];
}

const pages = readdirSync(join(ROOT, DIR)).filter((f) => /^\d\d-.+\.html$/.test(f));
const full = FULL.filter((name) => pages.includes(`${name}.html`));
const browser = await chromium.launch();
const problems = [];
const report = [];
for (const theme of ['light', 'dark']) {
  mkdirSync(join(ROOT, DIR, 'shots', theme), { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: theme,
    hasTouch: true,
    isMobile: true,
  });
  //Google Fonts не ждем: те же шрифты лежат в репозитории, так снимки не зависят от сети
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  for (const file of pages) {
    const name = file.replace('.html', '');
    const page = await context.newPage();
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
    //каретку в клетке кода останавливаем видимой, иначе снимок ловит ее то есть, то нет
    await page.addStyleTag({
      content:
        '.cell.cur:empty::after { animation: none !important; opacity: 1 !important; } .step-now .dot::before { animation: none !important; }',
    });
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(ROOT, DIR, 'shots', theme, `${name}.png`) });
    const a = await page.evaluate(audit, {
      minContrast: MIN_CONTRAST,
      minText: MIN_TEXT,
      minTouch: MIN_TOUCH,
    });
    report.push({ theme, name, ...a });
    a.low.forEach((s) => problems.push(`${theme} ${file}: контраст ${s}`));
    a.small.forEach((s) => problems.push(`${theme} ${file}: мелкий текст ${s}`));
    a.touch.forEach((s) => problems.push(`${theme} ${file}: цель касания ${s}`));
    if (a.overflowX) problems.push(`${theme} ${file}: прокрутка вбок`);
    if (theme === 'light') {
      await page.evaluate(() => {
        if (document.body.classList.contains('ax')) return;
        //крупный текст лежит рядом с CSS компонентов: у экранов демо это папка экранов телефона
        const base = document.querySelector('link[href$="components.css"]').getAttribute('href');
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = base.replace('components.css', 'large-text.css');
        document.head.append(link);
        document.body.classList.add('ax');
      });
      await page.waitForTimeout(200);
      (await page.evaluate(largeTextAudit)).forEach((s) =>
        problems.push(`крупный текст ${file}: ${s}`),
      );
    }
    if (FULL.includes(name)) {
      await page.goto(`${base}${file}?theme=${theme}&full=1`, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(150);
      await page.screenshot({
        path: join(ROOT, DIR, 'shots', theme, `${name}-full.png`),
        fullPage: true,
      });
    }
    await page.close();
  }
  await context.close();
}
await browser.close();
server.close();

for (const theme of ['light', 'dark']) {
  const rows = report.filter((r) => r.theme === theme);
  const min = Math.min(...rows.map((r) => r.minContrast));
  const texts = rows.reduce((s, r) => s + r.texts, 0);
  process.stdout.write(`${theme}: надписей ${texts}, самый низкий контраст ${min.toFixed(2)}\n`);
}
if (problems.length) {
  process.stderr.write(problems.join('\n') + '\n');
  process.exit(1);
}
process.stdout.write(
  `Снято экранов: ${pages.length * 2}, целиком: ${full.length * 2}. Нарушений нет\n`,
);
