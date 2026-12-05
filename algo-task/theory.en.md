## 1. From the balance to the "ceiling"

Let $F(t)$ be the balance at the end of day $t$ **ignoring invoices**:

$$
F(t) = B + \sum_{j:\ t_j \le t} c_j .
$$

If $F(t) < 0$ on at least one day, a gap is unavoidable under any plan, and the answer is `-1` with the first such day. From now on $F(t) \ge 0$ for all $t$.

Define the **ceiling** as the suffix minimum of $F$:

$$
L(t) = \min_{t' \ge t} F(t').
$$

Meaning of the ceiling: $L(t)$ is how much can be spent in total on invoices due no later than $t$ without going negative today or on any future day. A future mandatory payment "freezes" part of the money already today. $L$ is non-decreasing and $L(t) \ge 0$.

For a set of invoices $T$, let $P_T(t) = \sum_{i \in T,\ d_i \le t} a_i$ be the total of invoices in $T$ due no later than $t$.

**Lemma 1 (feasibility criterion).** A set $T$ can be paid on time by a feasible plan if and only if $P_T(t) \le L(t)$ for all $t$. Moreover, it is enough to pay every invoice exactly on its due day.

*Proof.* ($\Rightarrow$) Take any feasible plan and a day $t' \ge t$. By the end of day $t'$ all invoices of $T$ due no later than $t$ are already paid, so $0 \le R(t') \le F(t') - P_T(t)$. Hence $P_T(t) \le F(t')$ for all $t' \ge t$, i.e. $P_T(t) \le L(t)$.
($\Leftarrow$) Pay every invoice on its due day. Then $R(t) = F(t) - P_T(t) \ge L(t) - P_T(t) \ge 0$. $\blacksquare$

![Balance F(t), ceiling L(t) and payments P(t) for example 1](img/ceiling_en.png)

| Day (Dec 2026) | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|
| $F(t)$ | 100 000 | 100 000 | 250 000 | 250 000 | 250 000 | 130 000 |
| $L(t)$ | 100 000 | 100 000 | 130 000 | 130 000 | 130 000 | 130 000 |
| $P(t)$ of the optimal plan | 0 | 100 000 | 100 000 | 100 000 | 130 000 | 130 000 |

Sort the invoices by due day (equal due days in any order). Since $P_T$ grows only on due days and $L$ is non-decreasing, Lemma 1 is equivalent to the condition: **for every invoice $i \in T$, the total of invoices of $T$ that come no later than $i$ in this order does not exceed $L(d_i)$.** This is the classic deadline scheduling problem $1\,||\,\sum U_j$, "complete as many jobs on time as possible". It is solved by the Moore–Hodgson algorithm (1968), except that here money plays the role of time and $L(d_i)$ plays the role of the deadline.

## 2. Why simple ideas fail

| Strategy | Example 1 | Problem |
|---|---|---|
| By due date, take it if it fits (the hackathon prototype) | 2 invoices | an expensive early invoice crowds out two cheap ones |
| Ceiling $F(t)$ instead of $L(t)$ (ignore the future) | 4 invoices, balance $-70\,000$ | the plan is infeasible |
| Reserve all mandatory payments at once, ignore incoming payments | 0 invoices | too cautious |
| **Heap with ceiling $L(t)$** | **3 invoices, 130 000** | — |

An exact dynamic programming solution exists: in due-date order keep $dp_r$, the minimum total of a feasible set of $r$ invoices, with the transition $dp_r \leftarrow \min(dp_r,\ dp_{r-1} + a_i)$ if $dp_{r-1} + a_i \le L(d_i)$. But it is $O(n^2)$: for $n = 2 \cdot 10^5$ that is about $2 \cdot 10^{10}$ transitions. A careful C++ implementation takes 3–10 seconds on the maximum tests, while the time limit is 2 seconds.

## 3. Algorithm

```
compute F(t) for t = 0..10^5; if F(t) < 0 somewhere → print "-1 t"
L(t) = suffix minimum of F
sort invoices by due day
heap = empty max-heap, total = 0
for each invoice (d, a) in increasing d:
    heap.push(a); total += a
    if total > L(d):
        total -= heap.pop_max()          // drop the most expensive one
print heap.size(), total
```

**Lemma 2 (one removal is enough).** Before invoice $i$ is added, $\text{total} \le L(d_{\text{prev}}) \le L(d_i)$, where $d_{\text{prev}}$ is the due day of the previous invoice. After adding $a_i$ and removing the maximum $M \ge a_i$, the total is not larger than before, so it is again $\le L(d_i)$.

## 4. Invariant and correctness

Let $H_j$ be the heap content after the first $j$ invoices are processed, and let $\sigma_r(H)$ be the total of the $r$ cheapest invoices in $H$.

**Invariant.** For every $j$:

1. $H_j$ is a feasible set;
2. no feasible set of the first $j$ invoices has more than $|H_j|$ invoices;
3. for every $r \le |H_j|$, every feasible set of $r$ invoices among the first $j$ costs at least $\sigma_r(H_j)$.

*Step $j-1 \to j$.* Let $H' = H_{j-1} \cup \{j\}$ and $k = |H_{j-1}|$.

* *Item 1.* If nothing was removed, the only new constraint is the one for invoice $j$, and it holds: $\text{total} \le L(d_j)$. If something was removed, the totals before the other invoices only decreased, and Lemma 2 covers invoice $j$.
* *Items 2 and 3.* Take a feasible set $T$ of the first $j$ invoices, $|T| = r$.
    * If $j \notin T$, then by the invariant $\text{sum}(T) \ge \sigma_r(H_{j-1}) \ge \sigma_r(H')$: adding an element does not increase the total of the $r$ cheapest.
    * If $j \in T$, then $T \setminus \{j\}$ is a feasible set of $r-1$ of the first invoices, so $\text{sum}(T) \ge a_j + \sigma_{r-1}(H_{j-1}) \ge \sigma_r(H')$.

    So every feasible set of size $r$ costs at least $\sigma_r(H')$. If nothing was removed, $H_j = H'$ and we are done: a set of size $k+2$ cannot exist, otherwise the first $j-1$ invoices would contain a set of size $k+1$. If something was removed, then $\sigma_k(H_{j-1}) + a_j = \text{sum}(H') > L(d_j)$. A set of size $k+1$ must contain $j$ (otherwise it violates item 2 for $j-1$) and costs at least $\sigma_k(H_{j-1}) + a_j > L(d_j)$, so it is infeasible. Hence the maximum is $k = |H_j|$. Finally, $H_j$ is $H'$ without its maximum, so $\sigma_r(H_j) = \sigma_r(H')$ for $r \le k$. $\blacksquare$

For $j = n$: $k = |H_n|$ is the maximum, and $\text{sum}(H_n) = \sigma_k(H_n)$ is the minimum total among feasible sets of $k$ invoices. The answer is unique even though the set itself may not be.

As a by-product, the heap is a compressed form of the DP table from section 2: $dp_r = \sigma_r(H_j)$ for all $r$ at once, which is why $O(\log n)$ per invoice is enough instead of $O(n)$.

## 5. Complexity

* Time: $O(D + m + n \log n)$, where $D = 10^5 + 1$ is the number of days. The balance and the ceiling are computed in an array over days, the invoices are sorted, and each invoice enters the heap once and leaves it at most once.
* Memory: $O(D + n)$.
* If days are unbounded (e.g. timestamps), sort the movements and invoices together instead of using an array over days: $O((n + m) \log (n + m))$.
* Types: totals reach $2 \cdot 10^{14}$ and balances reach $3 \cdot 10^{14}$, so 64-bit integers are required.

## 6. Common mistakes

* Checking each day's $F(t) - P(t)$ "for today" without accounting for future mandatory payments. Use the suffix minimum $L$ instead.
* Simply skipping a new invoice that does not fit instead of dropping the most expensive of the already chosen ones. This is the prototype's greedy rule, and it loses invoices: example 1 gives 2 instead of 3.
* Forgetting the `-1 t` case, or looking for the gap day with invoices included: the gap is determined only by incoming and mandatory payments.
* Computing totals in a 32-bit `int`.
* Reading $4 \cdot 10^5$ lines with slow input (`Scanner` in Java).
