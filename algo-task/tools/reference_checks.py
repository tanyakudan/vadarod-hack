"""Независимые (медленные) решения для проверки эталона и тестов.

brute()  — полный перебор подмножеств счетов с прямой посуточной симуляцией
           остатка. Не использует ни суффиксный минимум, ни кучу. n <= ~16.
dp()     — точная динамика O(n^2): dp[r] = минимальная сумма допустимого набора
           из r счетов среди уже рассмотренных. n <= ~3000.

Плюс «неправильные» стратегии, чтобы документировать, какой тест что ловит:
first_fit_by_deadline() — как в MVP хакатона: по сроку, берём, если влезает;
prefix_only()           — куча, но потолок F(t) вместо суффиксного минимума L(t);
reserve_all_mandatory() — сначала откладываем все обязательные платежи целиком,
                          поступления не учитываем (резерв «до конца месяца»).
"""

import heapq
from itertools import combinations


def read_test(text: str):
    data = list(map(int, text.split()))
    n, m, balance = data[0], data[1], data[2]
    pos = 3
    invoices = [(data[pos + 2 * i], data[pos + 2 * i + 1]) for i in range(n)]
    pos += 2 * n
    events = [(data[pos + 2 * j], data[pos + 2 * j + 1]) for j in range(m)]
    return balance, invoices, events


def _simulate(balance, chosen, events):
    """Первый день с отрицательным остатком на конец дня или None.

    Каждый выбранный счёт оплачивается ровно в день своего срока.
    """
    delta = {}
    for day, amount in events:
        delta[day] = delta.get(day, 0) + amount
    for day, amount in chosen:
        delta[day] = delta.get(day, 0) - amount
    current = balance
    for day in sorted(delta):
        current += delta[day]
        if current < 0:
            return day
    return None


def brute(balance, invoices, events):
    gap = _simulate(balance, [], events)
    if gap is not None:
        return (-1, gap)
    for k in range(len(invoices), -1, -1):
        sums = [sum(a for _, a in c) for c in combinations(invoices, k)
                if _simulate(balance, list(c), events) is None]
        if sums:
            return (k, min(sums))
    raise AssertionError("пустой набор всегда допустим")


def ceilings(balance, events):
    """Словарь day -> L(day) по всем дням, где что-то происходит, или ('gap', t)."""
    delta = {}
    for day, amount in events:
        delta[day] = delta.get(day, 0) + amount
    days = sorted(delta)
    current = balance
    f = []
    for day in days:
        current += delta[day]
        if current < 0:
            return ("gap", day)
        f.append(current)
    # L(t) для произвольного t = min(F(t') по t' >= t), где F меняется только в days
    suffix = f[:]
    for i in range(len(suffix) - 2, -1, -1):
        suffix[i] = min(suffix[i], suffix[i + 1])
    return days, f, suffix


def ceiling_at(day, days, f, suffix, balance, use_suffix=True):
    import bisect
    # F на день `day`: последнее событие с днём <= day
    i = bisect.bisect_right(days, day) - 1
    f_here = balance if i < 0 else f[i]
    if not use_suffix:
        return f_here
    rest = suffix[i + 1] if i + 1 < len(suffix) else None
    return f_here if rest is None else min(f_here, rest)


def dp(balance, invoices, events):
    c = ceilings(balance, events)
    if c[0] == "gap":
        return (-1, c[1])
    days, f, suffix = c
    inf = float("inf")
    best = [0] + [inf] * len(invoices)
    for day, amount in sorted(invoices):
        cap = ceiling_at(day, days, f, suffix, balance)
        for r in range(len(invoices), 0, -1):
            cand = best[r - 1] + amount
            if cand <= cap and cand < best[r]:
                best[r] = cand
    k = max(r for r in range(len(best)) if best[r] != inf)
    return (k, best[k])


def heap_with_cap(invoices, cap_of):
    paid, total = [], 0
    for day, amount in sorted(invoices):
        heapq.heappush(paid, -amount)
        total += amount
        while total > cap_of(day) and paid:
            total += heapq.heappop(paid)
    return (len(paid), total)


def prefix_only(balance, invoices, events):
    c = ceilings(balance, events)
    if c[0] == "gap":
        return (-1, c[1])
    days, f, suffix = c
    return heap_with_cap(invoices, lambda d: ceiling_at(d, days, f, suffix, balance, False))


def first_fit_by_deadline(balance, invoices, events):
    c = ceilings(balance, events)
    if c[0] == "gap":
        return (-1, c[1])
    chosen = []
    for inv in sorted(invoices):
        if _simulate(balance, chosen + [inv], events) is None:
            chosen.append(inv)
    return (len(chosen), sum(a for _, a in chosen))


def reserve_all_mandatory(balance, invoices, events):
    """Резерв «как в MVP»: все обязательные платежи вычитаются сразу,
    поступления не учитываются, счета берутся по сроку, пока влезают."""
    c = ceilings(balance, events)
    if c[0] == "gap":
        return (-1, c[1])
    free = balance + sum(a for _, a in events if a < 0)
    chosen, total = 0, 0
    for _, amount in sorted(invoices):
        if total + amount <= free:
            chosen += 1
            total += amount
    return (chosen, total)
