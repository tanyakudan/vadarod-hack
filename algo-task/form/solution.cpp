// Эталонное решение задачи "Оплата счетов в срок без кассового разрыва".
//
// 1. F(t): остаток на конец дня t без счетов (начальный остаток, поступления,
//    обязательные платежи). Если F(t) < 0 хотя бы в один день, ответ "-1 t".
// 2. L(t) = min F(t') по всем t' >= t. Это потолок: столько всего можно
//    потратить на счета со сроком <= t, не уйдя в минус ни в какой день.
// 3. Идем по счетам в порядке срока и кладем суммы в max-кучу. Если сумма
//    в куче стала больше L(срока), убираем самый дорогой счет
//    (алгоритм Мура-Ходжсона).
//
// Время O(D + m + n log n), память O(D + n), где D = MAX_DAY + 1.

#include <algorithm>
#include <iostream>
#include <queue>
#include <utility>
#include <vector>

constexpr int MAX_DAY = 100000;  // дни нумеруются от 0 до MAX_DAY

struct Invoice {
    int day;           // последний день, когда счет еще оплачен в срок
    long long amount;  // сумма в копейках, больше нуля
};

struct CashEvent {
    int day;           // день движения денег
    long long amount;  // больше нуля: поступление, меньше нуля: обязательный платеж
};

// Возвращает два числа в том виде, в каком их нужно вывести:
//   {-1, t}: разрыв в день t даже без оплаты счетов;
//   {k, S}:  максимум счетов в срок и минимальная сумма среди таких планов.
std::pair<long long, long long> planPayments(long long balance,
                                             std::vector<Invoice> invoices,
                                             const std::vector<CashEvent>& events) {
    // Шаг 1. Движение денег по дням, затем остаток F(t).
    std::vector<long long> ceiling(MAX_DAY + 1, 0);
    for (const CashEvent& e : events) ceiling[e.day] += e.amount;

    long long current = balance;
    for (int t = 0; t <= MAX_DAY; ++t) {
        current += ceiling[t];
        if (current < 0) return {-1, t};
        ceiling[t] = current;  // здесь ceiling[t] = F(t)
    }

    // Шаг 2. Суффиксный минимум, после него ceiling[t] = L(t).
    for (int t = MAX_DAY - 1; t >= 0; --t) {
        ceiling[t] = std::min(ceiling[t], ceiling[t + 1]);
    }

    // Шаг 3. Жадный выбор с max-кучей.
    std::sort(invoices.begin(), invoices.end(),
              [](const Invoice& a, const Invoice& b) { return a.day < b.day; });

    std::priority_queue<long long> paid;  // суммы счетов, которые платим в срок
    long long total = 0;                  // сумма всех счетов в куче
    for (const Invoice& inv : invoices) {
        paid.push(inv.amount);
        total += inv.amount;
        // До добавления total <= L(предыдущего срока) <= L(inv.day),
        // поэтому одного удаления самого дорогого счета хватает.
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
