"""Генератор входных файлов tests/01.in ... tests/10.in.

Детерминирован (фиксированные seed), повторный запуск дает те же файлы.
Выходы (*.out) считает эталон из form/solution.cpp: см. tools/verify.sh.

Даты: номер дня от 1970-01-01 (epoch day): 20788 = 2026-12-01.
Суммы: в копейках.
"""

import random
from pathlib import Path

TESTS = Path(__file__).resolve().parent.parent / "form" / "tests"
MAX_N = 200_000
MAX_M = 200_000
MAX_DAY = 100_000
MAX_AMOUNT = 10**9
MAX_BALANCE = 10**14

DEC_1 = 20788  # 2026-12-01


def write(num, balance, invoices, events):
    assert 1 <= len(invoices) <= MAX_N and 0 <= len(events) <= MAX_M
    assert 0 <= balance <= MAX_BALANCE
    for d, a in invoices:
        assert 0 <= d <= MAX_DAY and 1 <= a <= MAX_AMOUNT
    for d, c in events:
        assert 0 <= d <= MAX_DAY and c != 0 and abs(c) <= MAX_AMOUNT
    lines = [f"{len(invoices)} {len(events)} {balance}"]
    lines += [f"{d} {a}" for d, a in invoices]
    lines += [f"{d} {c}" for d, c in events]
    (TESTS / f"{num:02d}.in").write_text("\n".join(lines) + "\n")


def test01():
    """Пример 1 из условия: будущий налог и ловушка жадности MVP."""
    invoices = [(DEC_1, 90_000), (DEC_1 + 1, 50_000), (DEC_1 + 1, 50_000),
                (DEC_1 + 3, 70_000), (DEC_1 + 4, 30_000)]
    events = [(DEC_1 + 2, 150_000), (DEC_1 + 5, -120_000)]
    write(1, 100_000, invoices, events)


def test02():
    """Пример 2 из условия: разрыв из-за обязательных платежей."""
    invoices = [(DEC_1, 10_000)]
    events = [(DEC_1 + 1, -30_000), (DEC_1 + 3, 10_000), (DEC_1 + 4, -40_000)]
    write(2, 50_000, invoices, events)


def test03():
    """Минимальный вход: один счет, нет событий, нулевой остаток."""
    write(3, 0, [(DEC_1, 1)], [])


def test04():
    """Границы: дни 0 и 10^5, сумма 1, сумма ровно равна потолку,
    поступление в день срока, выбор минимальной суммы при равном k."""
    invoices = [(0, 1), (5, 500), (MAX_DAY, 1), (MAX_DAY, 499)]
    events = [(5, 700), (MAX_DAY, -200)]
    write(4, 0, invoices, events)


def test05():
    """Ловушка «по сроку, пока влезает» (MVP хакатона) на неделе платежей."""
    invoices = [(DEC_1, 900_000),
                (DEC_1 + 1, 200_000), (DEC_1 + 1, 200_000),
                (DEC_1 + 1, 200_000), (DEC_1 + 1, 200_000),
                (DEC_1 + 3, 150_000), (DEC_1 + 4, 600_000),
                (DEC_1 + 5, 100_000), (DEC_1 + 5, 100_000)]
    events = [(DEC_1 + 2, 400_000), (DEC_1 + 7, -300_000)]
    write(5, 1_000_000, invoices, events)


def test06():
    """Ловушка «будущий налог»: обязательный платеж позже всех сроков;
    поступление приходит раньше налога, поэтому «резерв целиком» тоже неверен."""
    invoices = [(DEC_1 + 2, 30_000), (DEC_1 + 7, 20_000),
                (DEC_1 + 11, 40_000), (DEC_1 + 14, 10_000)]
    events = [(DEC_1 + 12, 100_000), (DEC_1 + 17, -150_000)]
    write(6, 100_000, invoices, events)


def test07():
    """Дубликаты: одинаковые счета в один день, несколько событий в один день,
    взаимно гасящиеся события (+x и -x в один день)."""
    rnd = random.Random(7)
    invoices = []
    for day in range(DEC_1, DEC_1 + 5):
        for _ in range(12):
            invoices.append((day, rnd.choice([10_000, 10_000, 25_000, 25_000, 40_000])))
    rnd.shuffle(invoices)
    events = [(DEC_1, 50_000), (DEC_1, 50_000), (DEC_1, -30_000),
              (DEC_1 + 2, -70_000), (DEC_1 + 2, 70_000),
              (DEC_1 + 3, 120_000), (DEC_1 + 4, -20_000), (DEC_1 + 4, -20_000)]
    write(7, 40_000, invoices, events)


def test08():
    """Максимум, все оплачивается: S = 2 * 10^14, не помещается в 32 бита."""
    rnd = random.Random(8)
    invoices = [(rnd.randint(50_000, MAX_DAY), MAX_AMOUNT) for _ in range(MAX_N)]
    events = [(rnd.randint(0, 49_999), MAX_AMOUNT) for _ in range(MAX_M)]
    write(8, MAX_BALANCE, invoices, events)


def test09():
    """Максимум, случайные данные: даты по всему диапазону, смесь
    поступлений и обязательных платежей, оплачивается часть счетов."""
    rnd = random.Random(9)
    invoices = [(rnd.randint(0, MAX_DAY), rnd.randint(1, MAX_AMOUNT)) for _ in range(MAX_N)]
    events = []
    for _ in range(MAX_M):
        day = rnd.randint(0, MAX_DAY)
        if rnd.random() < 0.75:
            events.append((day, rnd.randint(1, MAX_AMOUNT)))
        else:
            events.append((day, -rnd.randint(1, MAX_AMOUNT)))
    # минимальный начальный остаток, при котором обязательные платежи не дают разрыва
    delta = {}
    for d, c in events:
        delta[d] = delta.get(d, 0) + c
    current, lowest = 0, 0
    for d in sorted(delta):
        current += delta[d]
        lowest = min(lowest, current)
    write(9, -lowest, invoices, events)


def test10():
    """Максимум, худший случай для кучи: счета дешевеют со временем,
    почти каждый новый счет вытесняет самый дорогой из уже выбранных."""
    invoices = []
    for i in range(MAX_N):
        day = i // 2
        amount = MAX_AMOUNT - i * 4_000  # от 10^9 до ~2 * 10^8
        invoices.append((day, amount))
    invoices.reverse()  # порядок во входе не по сроку
    events = []
    for day in range(MAX_M // 2):
        events.append((day, 300_000_000))
        events.append((day, -100_000_000))
    write(10, 0, invoices, events)


if __name__ == "__main__":
    TESTS.mkdir(exist_ok=True)
    for gen in (test01, test02, test03, test04, test05, test06, test07, test08, test09, test10):
        gen()
    print("tests/*.in generated")
