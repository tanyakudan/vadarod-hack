"""Рисует img/ceiling_ru.png и img/ceiling_en.png для краткой теории.

Данные — пример 1 из условия (1–6 декабря 2026, суммы в копейках):
  F(t) — остаток без учёта счетов, L(t) — потолок (суффиксный минимум F),
  P(t) — накопленные оплаты оптимального плана (счета 50 000, 50 000, 30 000).
Запуск: python3 tools/draw_ceiling.py  (нужен Node + Playwright с Chromium).
"""

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
F = [100_000, 100_000, 250_000, 250_000, 250_000, 130_000]
L = [min(F[i:]) for i in range(len(F))]
P = [0, 100_000, 100_000, 100_000, 130_000, 130_000]

TEXT = {
    "ru": {
        "title": "Пример 1: остаток, потолок и оплаты по дням",
        "days": ["1 дек", "2 дек", "3 дек", "4 дек", "5 дек", "6 дек"],
        "unit": "копейки, на конец дня",
        "F": "F(t) — остаток без счетов",
        "L": "L(t) — потолок = min F(t'), t' ≥ t",
        "P": "P(t) — оплачено по оптимальному плану",
        "frozen": "заморожено под налог 6 дек",
        "income": "поступление +150 000",
        "tax": "налог −120 000",
    },
    "en": {
        "title": "Example 1: balance, ceiling and payments by day",
        "days": ["Dec 1", "Dec 2", "Dec 3", "Dec 4", "Dec 5", "Dec 6"],
        "unit": "kopecks, end of day",
        "F": "F(t) — balance without invoices",
        "L": "L(t) — ceiling = min F(t'), t' ≥ t",
        "P": "P(t) — paid in the optimal plan",
        "frozen": "frozen for the Dec 6 tax",
        "income": "income +150 000",
        "tax": "tax −120 000",
    },
}

W, H = 900, 470
LEFT, RIGHT, TOP, BOTTOM = 90, 300, 70, 70
PLOT_W, PLOT_H = W - LEFT - RIGHT, H - TOP - BOTTOM
Y_MAX = 300_000
DAY_W = PLOT_W / len(F)


def x(i):
    return LEFT + i * DAY_W


def y(v):
    return TOP + PLOT_H * (1 - v / Y_MAX)


def step_path(values):
    pts = []
    for i, v in enumerate(values):
        pts.append(f"{x(i):.1f},{y(v):.1f}")
        pts.append(f"{x(i + 1):.1f},{y(v):.1f}")
    return "M" + " L".join(pts)


def fmt(v):
    return f"{v:,}".replace(",", " ")


def svg(lang):
    t = TEXT[lang]
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" '
             f'viewBox="0 0 {W} {H}" font-family="Inter, Segoe UI, Arial, sans-serif">',
             f'<rect width="{W}" height="{H}" fill="#ffffff"/>',
             f'<text x="{LEFT}" y="32" font-size="18" font-weight="600" fill="#191919">{t["title"]}</text>',
             f'<text x="{LEFT}" y="54" font-size="13" fill="#666666">{t["unit"]}</text>']
    for v in range(0, Y_MAX + 1, 50_000):
        parts.append(f'<line x1="{LEFT}" x2="{LEFT + PLOT_W}" y1="{y(v):.1f}" y2="{y(v):.1f}" '
                     f'stroke="#e6e6e6" stroke-width="1"/>')
        parts.append(f'<text x="{LEFT - 10}" y="{y(v) + 4:.1f}" font-size="12" fill="#666666" '
                     f'text-anchor="end">{fmt(v)}</text>')
    for i, day in enumerate(t["days"]):
        parts.append(f'<text x="{x(i) + DAY_W / 2:.1f}" y="{TOP + PLOT_H + 22}" font-size="12" '
                     f'fill="#666666" text-anchor="middle">{day}</text>')
        if i:
            parts.append(f'<line x1="{x(i):.1f}" x2="{x(i):.1f}" y1="{TOP + PLOT_H}" '
                         f'y2="{TOP + PLOT_H + 5}" stroke="#bdbdbd"/>')
    # зона «заморожено»: между F и L, где F > L
    for i in range(len(F)):
        if F[i] > L[i]:
            parts.append(f'<rect x="{x(i):.1f}" y="{y(F[i]):.1f}" width="{DAY_W:.1f}" '
                         f'height="{y(L[i]) - y(F[i]):.1f}" fill="#f47230" fill-opacity="0.10"/>')
    parts.append(f'<text x="{x(3.5):.1f}" y="{(y(F[3]) + y(L[3])) / 2 + 4:.1f}" font-size="12" '
                 f'fill="#666666" text-anchor="middle">{t["frozen"]}</text>')
    # события
    parts.append(f'<text x="{x(2) + 6:.1f}" y="{y(F[2]) - 10:.1f}" font-size="12" fill="#666666">'
                 f'{t["income"]}</text>')
    parts.append(f'<text x="{x(5) + DAY_W / 2:.1f}" y="{y(F[5]) + 30:.1f}" font-size="12" '
                 f'fill="#666666" text-anchor="middle">{t["tax"]}</text>')
    series = [("F", F, "#257de0", None), ("P", P, "#00b894", None), ("L", L, "#f47230", "7 6")]
    for _, values, color, dash in series:
        dash_attr = f' stroke-dasharray="{dash}"' if dash else ""
        parts.append(f'<path d="{step_path(values)}" fill="none" stroke="{color}" stroke-width="2.5" '
                     f'stroke-linejoin="round" stroke-linecap="butt"{dash_attr}/>')
    for i, v in enumerate(P):  # точки P(t) на конец каждого дня, с белым кольцом
        parts.append(f'<circle cx="{x(i) + DAY_W / 2:.1f}" cy="{y(v):.1f}" r="5" fill="#00b894" '
                     f'stroke="#ffffff" stroke-width="2"/>')
    # прямые подписи у правого края (с выносками, чтобы не слипались)
    label_y = {"F": y(F[-1]) - 30, "L": y(L[-1]) + 4, "P": y(P[-1]) + 38}
    for key, values, color, dash in series:
        ly = label_y[key]
        ex, ey = x(len(values)), y(values[-1])
        parts.append(f'<line x1="{ex + 2:.1f}" y1="{ey:.1f}" x2="{ex + 14:.1f}" y2="{ly - 4:.1f}" '
                     f'stroke="#bdbdbd" stroke-width="1"/>')
        parts.append(f'<line x1="{ex + 16:.1f}" y1="{ly - 4:.1f}" x2="{ex + 30:.1f}" y2="{ly - 4:.1f}" '
                     f'stroke="{color}" stroke-width="3"' + (' stroke-dasharray="5 3"' if dash else "") + '/>')
        parts.append(f'<text x="{ex + 36:.1f}" y="{ly:.1f}" font-size="13" fill="#191919">'
                     f'{t[key]}</text>')
    parts.append(f'<line x1="{LEFT}" x2="{LEFT + PLOT_W}" y1="{TOP + PLOT_H}" y2="{TOP + PLOT_H}" '
                 f'stroke="#bdbdbd" stroke-width="1"/>')
    parts.append("</svg>")
    return "\n".join(parts)


SHOT_JS = """
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: %d, height: %d }, deviceScaleFactor: 2 });
  for (const [src, dst] of JSON.parse(process.argv[2])) {
    await page.goto('file://' + src);
    await page.screenshot({ path: dst, clip: { x: 0, y: 0, width: %d, height: %d } });
  }
  await browser.close();
})();
""" % (W, H, W, H)

if __name__ == "__main__":
    import json
    import tempfile
    tmp = Path(tempfile.mkdtemp())
    jobs = []
    for lang in ("ru", "en"):
        src = tmp / f"ceiling_{lang}.html"
        src.write_text('<!DOCTYPE html><html><body style="margin:0">' + svg(lang) + "</body></html>",
                       encoding="utf-8")
        jobs.append([str(src), str(ROOT / "img" / f"ceiling_{lang}.png")])
    js = tmp / "shot.js"
    js.write_text(SHOT_JS)
    subprocess.run(["node", str(js), json.dumps(jobs)], check=True)
    print("img/ceiling_ru.png, img/ceiling_en.png")
