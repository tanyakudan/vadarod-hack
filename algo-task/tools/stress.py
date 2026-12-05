"""Сверка эталона с медленными решениями.

1) Тесты 01-07 (маленькие): эталон == brute == dp; печатает, что на них
   выдают неправильные стратегии.
2) Стресс: случайные маленькие входы (эталон == brute == dp) и средние
   (эталон == dp).

Запуск: python3 tools/stress.py <путь к собранному solution.cpp>
"""

import random
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from reference_checks import (brute, dp, first_fit_by_deadline, prefix_only,  # noqa: E402
                              read_test, reserve_all_mandatory)

ROOT = Path(__file__).resolve().parent.parent
BIN = sys.argv[1]


def run_ref(text):
    out = subprocess.run([BIN], input=text.encode(), capture_output=True, check=True)
    a, b = map(int, out.stdout.split())
    return (a, b)


def fmt(balance, invoices, events):
    lines = [f"{len(invoices)} {len(events)} {balance}"]
    lines += [f"{d} {a}" for d, a in invoices] + [f"{d} {c}" for d, c in events]
    return "\n".join(lines) + "\n"


def check_small_tests():
    print("\nTests 01-07 vs brute force and O(n^2) DP; wrong strategies for reference:")
    for i in range(1, 8):
        text = (ROOT / "form" / "tests" / f"{i:02d}.in").read_text()
        balance, invoices, events = read_test(text)
        expected = tuple(map(int, (ROOT / "form" / "tests" / f"{i:02d}.out").read_text().split()))
        d = dp(balance, invoices, events)
        assert d == expected, (i, d, expected)
        if len(invoices) <= 16:
            b = brute(balance, invoices, events)
            assert b == expected, (i, b, expected)
            brute_note = "brute=ok"
        else:
            brute_note = "brute=skip(n>16)"
        print(f"  {i:02d}: answer={expected} dp=ok {brute_note} | "
              f"first_fit={first_fit_by_deadline(balance, invoices, events)} "
              f"prefix_only={prefix_only(balance, invoices, events)} "
              f"reserve_all={reserve_all_mandatory(balance, invoices, events)}")


def random_case(rnd, n_max, day_max, amt_max):
    n = rnd.randint(1, n_max)
    m = rnd.randint(0, n_max // 2 + 1)
    balance = rnd.randint(0, amt_max * 2)
    invoices = [(rnd.randint(0, day_max), rnd.randint(1, amt_max)) for _ in range(n)]
    events = []
    for _ in range(m):
        c = rnd.randint(1, amt_max) * rnd.choice([1, 1, -1])
        events.append((rnd.randint(0, day_max), c))
    return balance, invoices, events


def stress():
    rnd = random.Random(2026)
    small = 3000
    for _ in range(small):
        case = random_case(rnd, 9, rnd.choice([3, 10, 100_000]), rnd.choice([10, 1000, 10**9]))
        ref = run_ref(fmt(*case))
        assert ref == brute(*case) == dp(*case), (case, ref)
    medium = 150
    for _ in range(medium):
        case = random_case(rnd, 400, rnd.choice([30, 100_000]), rnd.choice([100, 10**9]))
        ref = run_ref(fmt(*case))
        assert ref == dp(*case), (case, ref)
    print(f"\nStress: {small} small cases == brute == dp, {medium} medium cases == dp. OK")


if __name__ == "__main__":
    check_small_tests()
    stress()
