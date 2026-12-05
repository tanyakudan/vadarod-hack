## 1. Balance and ceiling

Let $F(t)$ be the balance at the end of day $t$ without invoices:

$$
F(t) = B + \sum_{j:\ t_j \le t} c_j .
$$

If $F(t) < 0$ on at least one day, every plan has a gap, and the answer is `-1` with the first such day. From here on, $F(t) \ge 0$ for all $t$.

Call the suffix minimum of $F$ the ceiling:

$$
L(t) = \min_{t' \ge t} F(t').
$$

The ceiling has a simple meaning. Invoices due no later than $t$ can take at most $L(t)$ in total, otherwise the balance goes negative today or on some later day. A future mandatory payment freezes part of the money in advance. $L$ is non-decreasing, and $L(t) \ge 0$.

For a set of invoices $T$, let $P_T(t) = \sum_{i \in T,\ d_i \le t} a_i$, the total of invoices in $T$ due no later than $t$.

*Lemma 1 (feasibility criterion).* A set $T$ can be paid on time by a feasible plan if and only if $P_T(t) \le L(t)$ for all $t$. Paying every invoice on its due day is enough.

*Proof.* Let the plan be feasible, and let $t' \ge t$. By the end of day $t'$, all invoices of $T$ due no later than $t$ are paid, so $0 \le R(t') \le F(t') - P_T(t)$. Hence $P_T(t) \le F(t')$ for every $t' \ge t$, that is, $P_T(t) \le L(t)$.

Conversely, let $P_T(t) \le L(t)$ for all $t$. Pay every invoice on its due day. Then $R(t) = F(t) - P_T(t) \ge L(t) - P_T(t) \ge 0$. $\blacksquare$

The figure shows example 1 from the statement. Each column equals $F(t)$ and is split into three parts: at the bottom, the amount paid by the optimal plan, $P(t)$; above it, the amount that can still be spent, $L(t) - P(t)$; on top, the money frozen for the December 6 tax, $F(t) - L(t)$. The border between the blue and orange parts is at the ceiling $L(t)$.

![Example 1: what the end-of-day balance F(t) is made of](img/ceiling_en.png)

| Day (December 2026) | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|
| $F(t)$ | 100 000 | 100 000 | 250 000 | 250 000 | 250 000 | 130 000 |
| $L(t)$ | 100 000 | 100 000 | 130 000 | 130 000 | 130 000 | 130 000 |
| $P(t)$ | 0 | 100 000 | 100 000 | 100 000 | 130 000 | 130 000 |

Sort the invoices by due day, with equal days in any order. $P_T$ grows only on due days, and $L$ is non-decreasing. So Lemma 1 turns into a condition per invoice: for every $i \in T$, the total of invoices of $T$ that come no later than $i$ in this order is at most $L(d_i)$.

This is the deadline scheduling problem $1\,||\,\sum U_j$: complete as many jobs on time as possible. The Moore-Hodgson algorithm (1968) solves it. There is one difference: money takes the place of time, and the deadline of invoice $i$ is $L(d_i)$.

## 2. Simple approaches and their errors

| Approach | Example 1 | What goes wrong |
|---|---|---|
| By due date, take an invoice if the money is enough (prototype) | 2 invoices | the expensive December 1 invoice pushes out two cheap ones |
| Ceiling $F(t)$ instead of $L(t)$ | 4 invoices, balance $-70\,000$ | the December 6 tax is missed, the plan is infeasible |
| Set aside all mandatory payments at once, ignore incoming payments | 0 invoices | the December 3 income is lost |
| Heap with ceiling $L(t)$ | 3 invoices, 130 000 | correct answer |

There is also an exact dynamic programming solution. Go through the invoices by due date and keep $dp_r$, the minimum total of a feasible set of $r$ invoices. Transition: $dp_r \leftarrow \min(dp_r,\ dp_{r-1} + a_i)$ if $dp_{r-1} + a_i \le L(d_i)$. The problem is speed. For $n = 2 \cdot 10^5$ this is up to $2 \cdot 10^{10}$ transitions, and a careful C++ implementation takes 3.5 and 10.4 seconds on the maximum tests with a 2 second limit.

## 3. Algorithm

```
compute F(t) for t = 0..10^5
if F(t) < 0 on some day: print "-1 t" for the first such day
L(t) = suffix minimum of F
sort invoices by due day
heap = empty max-heap, total = 0
for each invoice (d, a) in increasing d:
    heap.push(a); total += a
    if total > L(d):
        total -= heap.pop_max()      # drop the most expensive invoice
print heap.size(), total
```

*Lemma 2 (one removal is enough).* Before invoice $i$ is added, the heap total is at most $L(d_{\text{prev}})$, where $d_{\text{prev}}$ is the due day of the previous invoice, and $L(d_{\text{prev}}) \le L(d_i)$. After $a_i$ is added, the maximum $M \ge a_i$ is removed. The total is then no larger than before, so it is again at most $L(d_i)$.

## 4. Invariant and correctness

Let $H_j$ be the heap content after the first $j$ invoices are processed, and let $\sigma_r(H)$ be the total of the $r$ cheapest invoices in $H$.

*Invariant.* For every $j$ three conditions hold:

1. the set $H_j$ is feasible;
2. no feasible set of the first $j$ invoices has more than $|H_j|$ invoices;
3. for $r \le |H_j|$, every feasible set of $r$ invoices among the first $j$ costs at least $\sigma_r(H_j)$.

*Step from $j-1$ to $j$.* Let $H' = H_{j-1} \cup \{j\}$ and $k = |H_{j-1}|$.

Condition 1. If nothing was removed, one new constraint appears, for invoice $j$, and it holds because the total is at most $L(d_j)$. If something was removed, the totals before the other invoices only decreased, and Lemma 2 covers invoice $j$.

Conditions 2 and 3. Take a feasible set $T$ of the first $j$ invoices, $|T| = r$.

* If $j \notin T$, the invariant gives $\text{sum}(T) \ge \sigma_r(H_{j-1}) \ge \sigma_r(H')$. The second inequality holds because a new element does not increase the total of the $r$ cheapest.
* If $j \in T$, then $T \setminus \{j\}$ is feasible and consists of $r-1$ of the first invoices. Hence $\text{sum}(T) \ge a_j + \sigma_{r-1}(H_{j-1}) \ge \sigma_r(H')$.

So every feasible set of size $r$ costs at least $\sigma_r(H')$.

If nothing was removed, $H_j = H'$. A set of size $k+2$ cannot exist: without invoice $j$ it would give a set of size $k+1$ among the first $j-1$ invoices.

If something was removed, then $\sigma_k(H_{j-1}) + a_j = \text{sum}(H') > L(d_j)$. A set of size $k+1$ must contain $j$, otherwise condition 2 fails for $j-1$. Its cost is at least $\sigma_k(H_{j-1}) + a_j > L(d_j)$, so it is infeasible, and the maximum is $k = |H_j|$. The heap $H_j$ is $H'$ without its maximum, so $\sigma_r(H_j) = \sigma_r(H')$ for $r \le k$. $\blacksquare$

For $j = n$, the number $k = |H_n|$ is the maximum, and $\text{sum}(H_n) = \sigma_k(H_n)$ is the minimum total among feasible sets of $k$ invoices. The set itself may not be unique, but the pair of numbers in the answer is.

The proof also shows the link with the dynamic programming from section 2: $dp_r = \sigma_r(H_j)$ for all $r$ at once. The heap keeps the whole DP table in compressed form, which is why each invoice costs $O(\log n)$ instead of $O(n)$.

## 5. Complexity

Time is $O(D + m + n \log n)$, where $D = 10^5 + 1$ is the number of days. The balance and the ceiling are computed in an array over days. Each invoice enters the heap once and leaves it at most once.

Memory is $O(D + n)$.

If days were unbounded, for example timestamps in seconds, the array over days would be replaced by sorting events and invoices together. Time would then be $O((n + m) \log (n + m))$.

Totals reach $2 \cdot 10^{14}$ and balances reach $3 \cdot 10^{14}$. 64-bit integers are needed.

## 6. Common mistakes

* Comparing payments with $F(t)$ instead of $L(t)$ and missing future mandatory payments.
* Skipping a new invoice that does not fit instead of dropping the most expensive of the chosen ones. The prototype did this, and in example 1 it pays 2 invoices instead of 3.
* Missing the `-1 t` case, or looking for the gap day with invoices included. The gap depends only on incoming and mandatory payments.
* Storing totals in a 32-bit `int`.
* Reading $4 \cdot 10^5$ lines with slow input, such as `Scanner` in Java.
