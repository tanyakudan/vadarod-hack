// Эталонное решение задачи «Оплата счетов в срок без кассового разрыва».
//
// Идея:
//   1. F(t) — остаток на конец дня t без учёта счетов поставщиков
//      (начальный остаток + поступления − обязательные платежи).
//      Если F(t) < 0 хотя бы в один день — разрыв неизбежен, ответ "-1 t".
//   2. L(t) = min F(t') по всем t' >= t — «потолок»: сколько всего можно
//      потратить на счета со сроком <= t, не уйдя в минус ни сегодня, ни позже.
//   3. Счета по возрастанию срока кладём в max-кучу; если сумма в куче
//      превысила L(срока), выкидываем самый дорогой счёт (алгоритм Мура–Ходжсона).
//
// Время O(D + n log n + m), память O(D + n), где D = MAX_DAY + 1.

#include <algorithm>
#include <iostream>
#include <queue>
#include <utility>
#include <vector>

constexpr int MAX_DAY = 100000;  // дни нумеруются 0..MAX_DAY

struct Invoice {
    int day;           // крайний срок оплаты
    long long amount;  // сумма в копейках, > 0
};

struct CashEvent {
    int day;           // день движения денег
    long long amount;  // > 0 — поступление, < 0 — обязательный платёж
};

// Возвращает пару ровно в том виде, в каком она печатается:
//   {-1, t}  — кассовый разрыв в день t даже без оплаты счетов;
//   {k, S}   — максимум счетов в срок и минимальная сумма среди таких планов.
std::pair<long long, long long> planPayments(long long balance,
                                             std::vector<Invoice> invoices,
                                             const std::vector<CashEvent>& events) {
    // Шаг 1. Чистое движение денег по дням и остаток F(t).
    std::vector<long long> ceiling(MAX_DAY + 1, 0);
    for (const CashEvent& e : events) ceiling[e.day] += e.amount;

    long long current = balance;
    for (int t = 0; t <= MAX_DAY; ++t) {
        current += ceiling[t];
        if (current < 0) return {-1, t};
        ceiling[t] = current;  // теперь ceiling[t] = F(t)
    }

    // Шаг 2. Суффиксный минимум: ceiling[t] = L(t) = min F(t'), t' >= t.
    for (int t = MAX_DAY - 1; t >= 0; --t) {
        ceiling[t] = std::min(ceiling[t], ceiling[t + 1]);
    }

    // Шаг 3. Жадный выбор с max-кучей.
    std::sort(invoices.begin(), invoices.end(),
              [](const Invoice& a, const Invoice& b) { return a.day < b.day; });

    std::priority_queue<long long> paid;  // суммы счетов, которые оплачиваем в срок
    long long total = 0;                  // сумма всех счетов в куче
    for (const Invoice& inv : invoices) {
        paid.push(inv.amount);
        total += inv.amount;
        // До добавления total <= L(предыдущего срока) <= L(inv.day),
        // поэтому одного удаления самого дорогого счёта всегда достаточно.
        if (total > ceiling[inv.day]) {
            total -= paid.top();
            paid.pop();
        }
    }
    return {static_cast<long long>(paid.size()), total};
}

int main() {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);

    int n = 0, m = 0;
    long long balance = 0;
    std::cin >> n >> m >> balance;

    std::vector<Invoice> invoices(n);
    for (Invoice& inv : invoices) std::cin >> inv.day >> inv.amount;

    std::vector<CashEvent> events(m);
    for (CashEvent& e : events) std::cin >> e.day >> e.amount;

    const auto [first, second] = planPayments(balance, std::move(invoices), events);
    std::cout << first << ' ' << second << '\n';
    return 0;
}
