//проверка контраста пар цветов из docs/design/tokens.json по формуле WCAG 2.1
//запуск, npm run check,contrast. С флагом --md печатает таблицу для design-system.md
//падает с кодом 1, если хоть одна пара ниже порога в любой теме
import { readFileSync } from 'node:fs';

const TOKENS_PATH = new URL('../docs/design/tokens.json', import.meta.url);
//пороги из WCAG 2.1, 1.4.3 для текста, 1.4.11 для границ элементов и значков
const MIN = { text: 4.5, ui: 3, decor: 0 };
const KIND_LABEL = { text: 'текст, 4,5', ui: 'граница, 3', decor: 'декор' };
const THEMES = ['light', 'dark'];

const tokens = JSON.parse(readFileSync(TOKENS_PATH, 'utf8'));

//переводим канал sRGB в линейный свет, как велит определение относительной яркости
function channel(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`цвет ${hex} не в формате #RRGGBB, контраст для него не считаем`);
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(fg, bg) {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

function color(name, theme) {
  const token = tokens.color[name];
  if (!token) throw new Error(`в tokens.json нет цвета ${name}`);
  return token[theme];
}

//округляем вниз до сотых, 4,499 не должно превратиться в 4,50 и пройти
const floor2 = (x) => Math.floor(x * 100) / 100;
const fmt = (x) => floor2(x).toFixed(2).replace('.', ',');

const rows = tokens.contrast.pairs.map((pair) => {
  const values = THEMES.map((theme) => {
    const fg = color(pair.fg, theme);
    const bg = color(pair.bg, theme);
    const r = ratio(fg, bg);
    return { theme, fg, bg, r, ok: floor2(r) >= MIN[pair.kind] };
  });
  return { ...pair, values };
});

const failed = rows.filter((row) => row.values.some((v) => !v.ok));

if (process.argv.includes('--md')) {
  const lines = [
    '| Текст или элемент | Фон | Где | Порог | Светлая | Темная |',
    '|---|---|---|---|---|---|',
  ];
  for (const row of rows) {
    const cells = row.values.map((v) => `${fmt(v.r)}${v.ok ? '' : ' (ниже порога)'}`);
    lines.push(
      `| \`${row.fg}\` | \`${row.bg}\` | ${row.use} | ${KIND_LABEL[row.kind]} | ${cells.join(' | ')} |`,
    );
  }
  process.stdout.write(`${lines.join('\n')}\n`);
} else {
  for (const row of failed) {
    for (const v of row.values.filter((x) => !x.ok)) {
      process.stderr.write(
        `${v.theme}: ${row.fg} ${v.fg} на ${row.bg} ${v.bg} = ${fmt(v.r)}, нужно ${MIN[row.kind]}\n`,
      );
    }
  }
  if (!failed.length)
    process.stdout.write(`Контраст в порядке, пар проверено: ${rows.length} в двух темах\n`);
}

if (failed.length) process.exit(1);
