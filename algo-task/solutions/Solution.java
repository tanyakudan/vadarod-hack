// Эталонное решение задачи «Оплата счетов в срок без кассового разрыва» (Java 17+).
// Алгоритм тот же, что в solution.cpp: F(t) -> суффиксный минимум L(t) -> max-куча.
// Время O(D + n log n + m), память O(D + n), где D = MAX_DAY + 1.

import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.PriorityQueue;

public class Solution {

    static final int MAX_DAY = 100_000; // дни нумеруются 0..MAX_DAY

    /**
     * @param balance     начальный остаток, копейки
     * @param invoiceDay  сроки оплаты счетов
     * @param invoiceSum  суммы счетов, копейки (> 0)
     * @param eventDay    дни движения денег
     * @param eventSum    > 0 поступление, < 0 обязательный платёж
     * @return {-1, t} при кассовом разрыве без счетов, иначе {k, S}
     */
    static long[] planPayments(long balance, int[] invoiceDay, long[] invoiceSum,
                               int[] eventDay, long[] eventSum) {
        // Шаг 1. Остаток F(t) без учёта счетов.
        long[] ceiling = new long[MAX_DAY + 1];
        for (int j = 0; j < eventDay.length; j++) ceiling[eventDay[j]] += eventSum[j];

        long current = balance;
        for (int t = 0; t <= MAX_DAY; t++) {
            current += ceiling[t];
            if (current < 0) return new long[] {-1, t};
            ceiling[t] = current; // ceiling[t] = F(t)
        }

        // Шаг 2. Суффиксный минимум: ceiling[t] = L(t).
        for (int t = MAX_DAY - 1; t >= 0; t--) {
            ceiling[t] = Math.min(ceiling[t], ceiling[t + 1]);
        }

        // Шаг 3. Счета по возрастанию срока, max-куча по сумме.
        Integer[] order = new Integer[invoiceDay.length];
        for (int i = 0; i < order.length; i++) order[i] = i;
        Arrays.sort(order, Comparator.comparingInt(i -> invoiceDay[i]));

        PriorityQueue<Long> paid = new PriorityQueue<>(Collections.reverseOrder());
        long total = 0;
        for (int i : order) {
            paid.add(invoiceSum[i]);
            total += invoiceSum[i];
            // Одного удаления всегда достаточно: до добавления total <= L(срока).
            if (total > ceiling[invoiceDay[i]]) {
                total -= paid.poll();
            }
        }
        return new long[] {paid.size(), total};
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int m = in.nextInt();
        long balance = in.nextLong();

        int[] invoiceDay = new int[n];
        long[] invoiceSum = new long[n];
        for (int i = 0; i < n; i++) {
            invoiceDay[i] = in.nextInt();
            invoiceSum[i] = in.nextLong();
        }
        int[] eventDay = new int[m];
        long[] eventSum = new long[m];
        for (int j = 0; j < m; j++) {
            eventDay[j] = in.nextInt();
            eventSum[j] = in.nextLong();
        }

        long[] answer = planPayments(balance, invoiceDay, invoiceSum, eventDay, eventSum);
        System.out.println(answer[0] + " " + answer[1]);
    }

    /** Быстрое чтение целых чисел: на 4 * 10^5 строк Scanner слишком медленный. */
    static final class FastReader {
        private final DataInputStream stream;
        private final byte[] buffer = new byte[1 << 16];
        private int length = 0;
        private int pointer = 0;

        FastReader(InputStream input) {
            stream = new DataInputStream(input);
        }

        private int read() throws IOException {
            if (pointer == length) {
                length = stream.read(buffer, 0, buffer.length);
                pointer = 0;
                if (length <= 0) return -1;
            }
            return buffer[pointer++];
        }

        long nextLong() throws IOException {
            int c = read();
            while (c != '-' && (c < '0' || c > '9')) c = read();
            boolean negative = c == '-';
            if (negative) c = read();
            long result = 0;
            while (c >= '0' && c <= '9') {
                result = result * 10 + (c - '0');
                c = read();
            }
            return negative ? -result : result;
        }

        int nextInt() throws IOException {
            return (int) nextLong();
        }
    }
}
