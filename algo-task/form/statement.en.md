# Paying invoices on time without a cash gap

## Context

This problem comes from a hackathon. We built a banking assistant for small businesses, and the main demo scenario was a request like "pay this week's invoices, but keep enough for the tax". The prototype sorted invoices by due date and paid the next one if there was enough money for it. Taxes due before the end of the month were set aside in full on the very first day.

That was fine for a demo. In production this selection has two problems. First, the greedy rule loses invoices, because one expensive early invoice can take the money of several later ones. Second, the reserve ignores customer payments that arrive before the tax is due. A mandatory payment three weeks ahead, on the other hand, has to limit spending today.

The same rules apply in the treasury of a large client, for example a distributor with thousands of suppliers. It can have up to $2 \cdot 10^5$ invoices, and the payment calendar is recomputed on every new invoice or incoming payment. Brute force is out. An exact $O(n^2)$ dynamic programming solution needs about $4 \cdot 10^{10}$ operations at this size and does not fit into the time limit. We need an $O(n \log n)$ algorithm.

The goal is to pay as many invoices on time as possible. A late invoice brings late fees, and the supplier may stop shipments, so companies track the share of invoices paid on time. The balance may not go negative on any day, as there is no overdraft. If several plans pay the maximum number of invoices, we take the one that spends less money.

## Model

A day is an integer: the number of days since 1970-01-01. This format is called *epoch day*, and Java returns it from `LocalDate.toEpochDay()`. For example, $20788$ means December 1, 2026. All days $t$ from $0$ to $10^5$ are considered. Amounts are integers in kopecks of the Belarusian ruble (BYN): 100 kopecks make 1 BYN.

Before day $0$ the account holds $B$ kopecks.

There are $m$ known cash movements. On day $t_j$ the balance changes by $c_j$. A positive $c_j$ is a confirmed incoming payment from a customer. A negative $c_j$ is a mandatory payment, such as a tax or salaries. It is debited exactly on day $t_j$ and cannot be skipped.

There are $n$ supplier invoices. Invoice $i$ for amount $a_i$ must be paid no later than day $d_i$. A plan chooses a set $S$ of invoices paid on time and, for each $i \in S$, a payment day $p_i \le d_i$. An invoice is paid in full with a single payment. An invoice outside $S$ is not paid at all in this plan and spends no money.

The balance at the end of day $t$ is

$$
R(t) = B + \sum_{j:\ t_j \le t} c_j \;-\; \sum_{i \in S:\ p_i \le t} a_i .
$$

All operations of one day are counted together, and their order within the day does not matter. So money received on day $t$ can be spent on the same day. A plan is feasible if $R(t) \ge 0$ for every day $t$ from $0$ to $10^5$.

## What to find

First check the mandatory payments. If even with $S = \varnothing$, that is, with no invoices paid, some day has $R(t) < 0$, the gap cannot be avoided. Then output `-1` and the first such day $t$.

Otherwise find the maximum number $k$ of invoices that a feasible plan pays on time. Over all feasible plans with exactly $k$ invoices, find the minimum total $\sum_{i \in S} a_i$.

## Assumptions

To keep the model simple, we assume the following:

* incoming payments are confirmed and arrive exactly on the given day;
* there are no fees or interest, and all amounts are in BYN;
* an invoice cannot be paid partially;
* all invoices have the same weight, suppliers have no priorities;
* due dates have already been moved from weekends to working days.

## Input format

The first line contains three integers $n$, $m$, $B$.

Then $n$ lines follow. Each has two integers $d_i$ and $a_i$: the due day and the amount of an invoice.

Then $m$ lines follow. Each has two integers $t_j$ and $c_j$: the day and the amount of a cash movement.

The lines are not sorted by day. Days may repeat. Two invoices with the same due day and amount are still two different invoices.

## Output format

One line with two integers separated by a space.

* `-1 t` if the gap cannot be avoided without paying invoices. Here $t$ is the first day with $R(t) < 0$.
* Otherwise `k S`: the maximum number of invoices paid on time and the minimum total of these invoices among plans with $k$ invoices. If no invoice can be paid, the answer is `0 0`.

## Constraints

* $1 \le n \le 2 \cdot 10^5$, $0 \le m \le 2 \cdot 10^5$;
* $0 \le B \le 10^{14}$;
* $0 \le d_i, t_j \le 10^5$;
* $1 \le a_i \le 10^9$, $1 \le |c_j| \le 10^9$, that is, $c_j \ne 0$;
* all numbers are integers. Totals and balances reach $3 \cdot 10^{14}$ in absolute value, so a 64-bit type is needed (`long long` in C++, `long` in Java);
* time limit 2 seconds, memory limit 256 MB.

## Examples

### Example 1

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

Explanation. Days $20788$ to $20793$ are December 1 to December 6, 2026. The account holds 100 000 kopecks, that is, 1 000 BYN. The invoices are 90 000 due December 1, two of 50 000 due December 2, 70 000 due December 4 and 30 000 due December 5. On December 3, 150 000 comes in. On December 6, a tax of 120 000 is debited.

Every due date is December 5 or earlier. By the end of December 6, at most $100\,000 + 150\,000 - 120\,000 = 130\,000$ can be spent on invoices. The four cheapest invoices cost $200\,000$, so four invoices cannot be paid. Of all triples, only $50\,000 + 50\,000 + 30\,000$ fits into $130\,000$. This plan is feasible, and the balance at the end of December 1 to 6 is $100\,000$, $0$, $150\,000$, $150\,000$, $120\,000$, $0$.

The prototype would pay 90 000 on December 1. After that there is not enough money for the December 2 invoices, and the total is only 2 invoices. If the December 6 tax is forgotten, the result is 4 invoices and a balance of $-70\,000$.

### Example 2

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

Explanation. Even without paying the invoice, the balance at the end of days $20788$, $20789$, $20791$, $20792$ is $50\,000$, $20\,000$, $30\,000$, $-10\,000$. The mandatory payments are not covered, and the first gap day is $20792$.
