# Paying Invoices on Time Without a Cash Gap

## Context

This problem grew out of a banking-assistant prototype for small businesses that our team built at a hackathon. One of its key features handles requests like "pay this week's invoices, but keep enough for the tax". The prototype selected invoices naively: it sorted them by due date, paid the next one if there was enough money, and reserved all taxes in full from day one. That was enough for a demo but not for production:

* the greedy rule "by due date, while it fits" loses invoices: one expensive early invoice can eat money that would cover several later ones;
* reserving "all taxes at once" ignores customer payments that arrive before the tax is due, while a mandatory payment far in the future must, on the contrary, limit spending already today.

The same rules apply in the treasury of a large client, such as a distributor with thousands of suppliers. There the planning horizon covers all open obligations, the number of invoices reaches $2 \cdot 10^5$, and the payment calendar is recomputed on every new invoice or incoming payment. Exhaustive search, and even an exact $O(n^2)$ dynamic programming solution (about $4 \cdot 10^{10}$ operations), does not fit into the time budget at this scale, so an $O(n \log n)$ algorithm is needed.

The goal is to pay **as many invoices on time as possible**. Every overdue invoice means a late fee, a claim, and the risk that the supplier stops shipments, and the share of invoices paid within terms is a standard measure of payment discipline. The balance must never go negative on any day: there is no overdraft. If several plans pay the maximum number of invoices, choose the one that spends the least money, i.e. leaves the most free cash on the account.

## Model

Days are integers: the number of days since 1970-01-01 (*epoch day*, as `LocalDate.toEpochDay()` in Java). For example, $20788$ is December 1, 2026. All days $t$ from $0$ to $10^5$ are considered. All amounts are integers in kopecks.

* Before day $0$ the account holds $B$ kopecks.
* There are $m$ **known cash movements**: on day $t_j$ the balance changes by $c_j$. If $c_j > 0$, it is a confirmed incoming payment from a customer. If $c_j < 0$, it is a mandatory payment (tax, social contributions, salary): it is debited exactly on day $t_j$ and cannot be skipped.
* There are $n$ **supplier invoices**. Invoice $i$ for amount $a_i$ must be paid no later than day $d_i$. A plan chooses a set $S$ of invoices paid on time and, for each $i \in S$, a payment day $p_i \le d_i$. An invoice is paid in full by a single payment. An invoice not in $S$ is not paid at all in this plan and spends no money.

The balance at the end of day $t$ is

$$
R(t) = B + \sum_{j:\ t_j \le t} c_j \;-\; \sum_{i \in S:\ p_i \le t} a_i .
$$

All operations of the same day are counted together, and their order within the day does not matter. In particular, money received on day $t$ can be spent on the same day $t$. A plan is **feasible** if $R(t) \ge 0$ for every day $t \in [0, 10^5]$.

**Required:**

1. If even with $S = \varnothing$ (no invoices paid) there is a day with $R(t) < 0$, the cash gap is unavoidable because of mandatory payments. In this case output `-1` and the first such day $t$.
2. Otherwise find the maximum number $k$ of invoices that a feasible plan can pay on time, and the minimum total amount $S_{\min} = \sum_{i \in S} a_i$ over all feasible plans with exactly $k$ invoices.

**We assume that** (these caveats are deliberately left out of the model):

* incoming payments are confirmed and arrive exactly on the given day;
* there are no fees, interest or exchange-rate differences: everything is in one currency;
* partial payment of an invoice is not allowed;
* all invoices are equally important: there are no supplier-specific priorities or penalties;
* due dates have already been moved from weekends to working days, so every day in the input is a banking day.

## Input format

The first line contains three integers $n$, $m$, $B$.

Each of the next $n$ lines contains two integers $d_i$ and $a_i$: the due day and the amount of an invoice.

Each of the next $m$ lines contains two integers $t_j$ and $c_j$: the day and the amount of a cash movement.

Invoice lines and movement lines come in arbitrary order, not necessarily sorted by day. Days may repeat. Identical invoices (same due day and amount) are different invoices.

## Output format

A single line with two integers separated by a space:

* `-1 t` if a cash gap is unavoidable even without paying any invoice, where $t$ is the first day with $R(t) < 0$;
* otherwise `k S`, where $k$ is the maximum number of invoices paid on time and $S$ is the minimum total amount of these invoices among plans with $k$ invoices. If no invoice can be paid, output `0 0`.

## Constraints

* $1 \le n \le 2 \cdot 10^5$, $0 \le m \le 2 \cdot 10^5$;
* $0 \le B \le 10^{14}$;
* $0 \le d_i, t_j \le 10^5$;
* $1 \le a_i \le 10^9$, $1 \le |c_j| \le 10^9$ (that is, $c_j \ne 0$);
* all numbers are integers. Sums and balances reach $3 \cdot 10^{14}$ in absolute value, so a 64-bit type is required (`long long`, `long`);
* time limit is 2 seconds, memory limit is 256 MB.

## Examples

**Example 1**

Input:
```
5 2 100000
20788 90000
20789 50000
20789 50000
20791 70000
20792 30000
20790 150000
20793 -120000
```

Output:
```
3 130000
```

Explanation. Days $20788 \ldots 20793$ are December 1–6, 2026. The account holds 100 000. Invoice due dates: December 1 — 90 000; December 2 — 50 000 and 50 000; December 4 — 70 000; December 5 — 30 000. On December 3, 150 000 comes in; on December 6, a tax of 120 000 is debited.

All due dates are no later than December 5, and by the end of December 6 the total spent on all invoices cannot exceed $100\,000 + 150\,000 - 120\,000 = 130\,000$. The four cheapest invoices cost $200\,000$, so four invoices cannot be paid. Among sets of three, only $50\,000 + 50\,000 + 30\,000$ fits into $130\,000$. It is feasible: the balance at the end of December 1–6 is $100\,000,\ 0,\ 150\,000,\ 150\,000,\ 120\,000,\ 0$.

The greedy rule "by due date, while it fits" would pay 90 000 on December 1, and then there would be no money for either invoice of December 2: only 2 invoices in total. Forgetting the December 6 tax, one could wrongly pay 4 invoices and end up at $-70\,000$.

**Example 2**

Input:
```
1 3 50000
20788 10000
20789 -30000
20791 10000
20792 -40000
```

Output:
```
-1 20792
```

Explanation. Even if the invoice is not paid, the balance at the end of days $20788, 20789, 20791, 20792$ is $50\,000,\ 20\,000,\ 30\,000,\ -10\,000$. Mandatory payments are not covered, and the first gap day is $20792$.
