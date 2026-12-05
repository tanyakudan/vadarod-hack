"""Рисует img/ceiling_ru.png и img/ceiling_en.png для краткой теории.

Данные из примера 1 (с 1 по 6 декабря 2026, суммы в копейках).
Каждый столбец показывает остаток F(t) без учета счетов, разложенный на три части:
  P(t)         оплачено по оптимальному плану (снизу),
  L(t) - P(t)  еще можно потратить, не нарушив потолок,
  F(t) - L(t)  заморожено под будущий обязательный платеж (сверху).
Части не перекрываются: их сумма равна F(t), верх средней части равен L(t).

Запуск: python3 tools/draw_ceiling.py  (нужны Node и Playwright с Chromium).
"""

import json
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "form" / "img"

F = [100_000, 100_000, 250_000, 250_000, 250_000, 130_000]
L = [min(F[i:]) for i in range(len(F))]
P = [0, 100_000, 100_000, 100_000, 130_000, 130_000]

COLORS = {"paid": "#00b894", "free": "#257de0", "frozen": "#f47230"}
TEXT_PRIMARY, TEXT_SECONDARY, GRID, AXIS = "#191919", "#666666", "#ebebeb", "#bdbdbd"

TEXT = {
    "ru": {
        "title": "Пример 1: куда уходит остаток в каждый день",
        "subtitle": "копейки на конец дня; высота столбца равна F(t), верх синей части равен потолку L(t)",
        "days": ["1 дек", "2 дек", "3 дек", "4 дек", "5 дек", "6 дек"],
        "events": {2: "+150 000", 5: "налог −120 000"},
        "legend": [("frozen", "заморожено под будущий налог, F(t) − L(t)"),
                   ("free", "еще можно потратить, L(t) − P(t)"),
                   ("paid", "оплачено по плану, P(t)")],
    },
    "en": {
        "title": "Example 1: where the balance goes on each day",
        "subtitle": "kopecks at end of day; column height is F(t), top of the blue part is the ceiling L(t)",
        "days": ["Dec 1", "Dec 2", "Dec 3", "Dec 4", "Dec 5", "Dec 6"],
        "events": {2: "+150 000", 5: "tax −120 000"},
        "legend": [("frozen", "frozen for a future tax, F(t) − L(t)"),
                   ("free", "still available, L(t) − P(t)"),
                   ("paid", "paid by the plan, P(t)")],
    },
}

W, H = 960, 560
LEFT, RIGHT, TOP, BOTTOM = 96, 40, 150, 84
PLOT_W, PLOT_H = W - LEFT - RIGHT, H - TOP - BOTTOM
Y_MAX = 300_000
BAND = PLOT_W / len(F)
BAR_W = 24
GAP = 2
RADIUS = 4


def y(v):
    return TOP + PLOT_H * (1 - v / Y_MAX)


def fmt(v):
    return f"{v:,}".replace(",", " ")


def segment(x, y_top, y_bottom, color, rounded_top):
    """Прямоугольник; при rounded_top верхние углы скруглены на RADIUS."""
    h = y_bottom - y_top
    if h <= 0:
        return ""
    if not rounded_top or h < RADIUS:
        return f'<rect x="{x:.1f}" y="{y_top:.1f}" width="{BAR_W}" height="{h:.1f}" fill="{color}"/>'
    r = RADIUS
    return (f'<path d="M{x:.1f},{y_bottom:.1f} L{x:.1f},{y_top + r:.1f} '
            f'Q{x:.1f},{y_top:.1f} {x + r:.1f},{y_top:.1f} L{x + BAR_W - r:.1f},{y_top:.1f} '
            f'Q{x + BAR_W:.1f},{y_top:.1f} {x + BAR_W:.1f},{y_top + r:.1f} '
            f'L{x + BAR_W:.1f},{y_bottom:.1f} Z" fill="{color}"/>')


def svg(lang):
    t = TEXT[lang]
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
           f'font-family="Inter, Segoe UI, Arial, sans-serif">',
           f'<rect width="{W}" height="{H}" fill="#ffffff"/>',
           f'<text x="{LEFT}" y="36" font-size="20" font-weight="600" fill="{TEXT_PRIMARY}">{t["title"]}</text>',
           f'<text x="{LEFT}" y="60" font-size="13" fill="{TEXT_SECONDARY}">{t["subtitle"]}</text>']

    # легенда: одна колонка, порядок сверху вниз как у частей столбца
    for i, (key, name) in enumerate(t["legend"]):
        ly = 88 + i * 20
        out.append(f'<rect x="{LEFT}" y="{ly - 10}" width="12" height="12" rx="2" fill="{COLORS[key]}"/>')
        out.append(f'<text x="{LEFT + 20}" y="{ly}" font-size="13" fill="{TEXT_PRIMARY}">{name}</text>')

    # сетка и подписи оси Y
    for v in range(0, Y_MAX + 1, 50_000):
        out.append(f'<line x1="{LEFT}" x2="{LEFT + PLOT_W}" y1="{y(v):.1f}" y2="{y(v):.1f}" '
                   f'stroke="{GRID if v else AXIS}" stroke-width="1"/>')
        out.append(f'<text x="{LEFT - 12}" y="{y(v) + 4:.1f}" font-size="12" fill="{TEXT_SECONDARY}" '
                   f'text-anchor="end">{fmt(v)}</text>')

    for i in range(len(F)):
        cx = LEFT + BAND * (i + 0.5)
        x = cx - BAR_W / 2
        parts = [("paid", 0, P[i]), ("free", P[i], L[i]), ("frozen", L[i], F[i])]
        parts = [p for p in parts if p[2] > p[1]]
        for k, (key, lo, hi) in enumerate(parts):
            is_top = k == len(parts) - 1
            y_bottom = y(lo) - (GAP if k > 0 else 0)  # 2px зазор цвета фона между частями
            out.append(segment(x, y(hi), y_bottom, COLORS[key], is_top))
        out.append(f'<text x="{cx:.1f}" y="{y(F[i]) - 8:.1f}" font-size="12" fill="{TEXT_PRIMARY}" '
                   f'text-anchor="middle">{fmt(F[i])}</text>')
        out.append(f'<text x="{cx:.1f}" y="{TOP + PLOT_H + 22}" font-size="13" fill="{TEXT_PRIMARY}" '
                   f'text-anchor="middle">{t["days"][i]}</text>')
        if i in t["events"]:
            out.append(f'<text x="{cx:.1f}" y="{TOP + PLOT_H + 42}" font-size="12" '
                       f'fill="{TEXT_SECONDARY}" text-anchor="middle">{t["events"][i]}</text>')
    out.append("</svg>")
    return "\n".join(out)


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
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp())
    jobs = []
    for lang in ("ru", "en"):
        src = tmp / f"ceiling_{lang}.html"
        src.write_text('<!DOCTYPE html><html><head><meta charset="utf-8"></head>'
                       '<body style="margin:0">' + svg(lang) + "</body></html>", encoding="utf-8")
        jobs.append([str(src), str(OUT_DIR / f"ceiling_{lang}.png")])
    js = tmp / "shot.js"
    js.write_text(SHOT_JS)
    subprocess.run(["node", str(js), json.dumps(jobs)], check=True)
    print("form/img/ceiling_ru.png, form/img/ceiling_en.png")
