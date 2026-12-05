# Эталонное решение задачи «Оплата счетов в срок без кассового разрыва» (Python 3).
# Алгоритм тот же, что в solution.cpp: F(t) -> суффиксный минимум L(t) -> max-куча.
# Время O(D + n log n + m), память O(D + n), где D = MAX_DAY + 1.

import heapq
import sys

MAX_DAY = 100_000  # дни нумеруются 0..MAX_DAY


def plan_payments(balance: int,
                  invoices: list[tuple[int, int]],
                  events: list[tuple[int, int]]) -> tuple[int, int]:
    """Возвращает (-1, t) при кассовом разрыве без счетов, иначе (k, S)."""
    # Шаг 1. Остаток F(t) без учёта счетов.
    ceiling = [0] * (MAX_DAY + 1)
    for day, amount in events:
        ceiling[day] += amount

    current = balance
    for t in range(MAX_DAY + 1):
        current += ceiling[t]
        if current < 0:
            return -1, t
        ceiling[t] = current  # ceiling[t] = F(t)

    # Шаг 2. Суффиксный минимум: ceiling[t] = L(t).
    for t in range(MAX_DAY - 1, -1, -1):
        if ceiling[t + 1] < ceiling[t]:
            ceiling[t] = ceiling[t + 1]

    # Шаг 3. Счета по возрастанию срока; heapq — min-куча, поэтому храним -amount.
    paid: list[int] = []
    total = 0
    for day, amount in sorted(invoices):
        heapq.heappush(paid, -amount)
        total += amount
        # Одного удаления всегда достаточно: до добавления total <= L(срока).
        if total > ceiling[day]:
            total += heapq.heappop(paid)  # прибавляем отрицательное = вычитаем максимум
    return len(paid), total


def main() -> None:
    data = sys.stdin.buffer.read().split()
    n, m, balance = int(data[0]), int(data[1]), int(data[2])
    pos = 3
    invoices = []
    for _ in range(n):
        invoices.append((int(data[pos]), int(data[pos + 1])))
        pos += 2
    events = []
    for _ in range(m):
        events.append((int(data[pos]), int(data[pos + 1])))
        pos += 2
    first, second = plan_payments(balance, invoices, events)
    print(first, second)


if __name__ == "__main__":
    main()
