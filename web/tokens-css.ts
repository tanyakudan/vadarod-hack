//CSS-переменные из docs/design/tokens.json. Токены живут в одном месте, интерфейс берет их отсюда при каждой сборке:
//поменяли цвет в tokens.json – он сразу поменялся в web/, руками в CSS ничего не переписываем (design-system.md, «Как пользоваться в коде»)
import { readFileSync } from 'node:fs';

type Themed = { light: string; dark: string };
type Valued = { value: number | string };
type TypeStyle = { size: number; line: number; weight: number; tracking: string };

type Tokens = {
  color: Record<string, Themed | string>;
  shadow: Record<string, Themed | string>;
  font: { family: Record<string, Valued> };
  type: { desktop: Record<string, TypeStyle>; mobile: Record<string, TypeStyle> };
  space: Record<string, number | string>;
  layout: Record<string, Valued>;
  size: Record<string, Valued>;
  border: Record<string, Valued>;
  radius: Record<string, Valued>;
  motion: { duration: Record<string, Valued>; easing: Record<string, Valued> };
};

//корневой шрифт 16: размеры в rem, чтобы интерфейс рос вместе с размером шрифта в системе
const rem = (px: number): string => (px === 0 ? '0rem' : `${px / 16}rem`);

const isThemed = (v: unknown): v is Themed =>
  typeof v === 'object' && v !== null && 'light' in v && 'dark' in v;

function themed(t: Tokens, theme: 'light' | 'dark'): string[] {
  const out: string[] = [];
  for (const [name, v] of Object.entries(t.color)) {
    if (isThemed(v)) out.push(`--color-${name}: ${v[theme]};`);
  }
  for (const [name, v] of Object.entries(t.shadow)) {
    if (isThemed(v)) out.push(`--shadow-${name}: ${v[theme]};`);
  }
  return out;
}

function typeVars(styles: Record<string, TypeStyle>): string[] {
  const out: string[] = [];
  for (const [name, s] of Object.entries(styles)) {
    out.push(
      `--type-${name}-size: ${rem(s.size)};`,
      `--type-${name}-line: ${rem(s.line)};`,
      `--type-${name}-weight: ${s.weight};`,
      `--type-${name}-tracking: ${s.tracking};`,
    );
  }
  return out;
}

//на телефоне шкала iOS: subhead и footnote там свои, а компоненты зовут их sub и caption, как на компьютере
function mobileAliases(styles: Record<string, TypeStyle>): string[] {
  const out = typeVars(styles);
  const alias = (from: string, to: string) => {
    const s = styles[from];
    if (s) out.push(...typeVars({ [to]: s }));
  };
  alias('footnote', 'caption');
  alias('subhead', 'sub');
  alias('headline', 'body-strong');
  return out;
}

function plain(prefix: string, group: Record<string, Valued>, px = true): string[] {
  return Object.entries(group)
    .filter(([, v]) => typeof v === 'object' && v !== null && 'value' in v)
    .map(([name, v]) => {
      const value = typeof v.value === 'number' && px ? rem(v.value) : String(v.value);
      return `--${prefix}-${name}: ${value};`;
    });
}

export function tokensCss(path: string): string {
  const t = JSON.parse(readFileSync(path, 'utf8')) as Tokens;
  const spaces = Object.entries(t.space)
    .filter(([, v]) => typeof v === 'number')
    .map(([k, v]) => `--space-${k}: ${rem(v as number)};`);
  //толщины линий оставляем в px: волосяная линия в 0,0625rem на экране с крупным шрифтом расплывается
  const borders = Object.entries(t.border).map(([k, v]) => `--border-${k}: ${v.value}px;`);
  const radii = Object.entries(t.radius).map(([k, v]) =>
    k === 'full' ? `--radius-${k}: 9999px;` : `--radius-${k}: ${rem(Number(v.value))};`,
  );
  const durations = Object.entries(t.motion.duration).map(
    ([k, v]) => `--duration-${k}: ${v.value}ms;`,
  );
  const common = [
    ...spaces,
    ...radii,
    ...borders,
    ...plain('size', t.size),
    ...plain('layout', t.layout),
    ...durations,
    ...plain('easing', t.motion.easing, false),
    ...plain('font', t.font.family, false),
    //подзаголовок карточки на компьютере берем по стилю callout: в шкале компьютера своего sub нет
    '--type-sub-size: var(--type-callout-size);',
    '--type-sub-line: var(--type-callout-line);',
    ...typeVars(t.type.desktop),
  ];
  const dark = themed(t, 'dark').join(' ');
  return [
    '/* Собрано из docs/design/tokens.json плагином web/vite.config.ts. Здесь не править */',
    //.t-dark и .t-light – тема для одного блока: карточка счета на главной графитовая в обеих темах (design-system.md)
    `:root, .t-light { ${themed(t, 'light').join(' ')} color-scheme: light; }`,
    `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ${dark} color-scheme: dark; } }`,
    `:root[data-theme="dark"], .t-dark { ${dark} color-scheme: dark; }`,
    `:root { ${common.join(' ')} }`,
    `.mobile { ${mobileAliases(t.type.mobile).join(' ')} }`,
    '',
  ].join('\n');
}
