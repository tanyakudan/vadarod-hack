#!/usr/bin/env bash
# Полная проверка задачи:
#   1) генерирует tests/*.in;
#   2) собирает C++ и Java, считает tests/*.out эталоном C++;
#   3) сверяет вывод C++, Java и Python на всех 10 тестах, печатает время;
#   4) сверяет тесты 01-07 с полным перебором и динамикой O(n^2);
#   5) запускает стресс-тест: случайные входы, эталон против перебора и динамики.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="$(mktemp -d)"
trap 'rm -rf "$BUILD"' EXIT

python3 "$ROOT/tools/gen_tests.py"
g++ -O2 -std=c++17 -Wall -Wextra -o "$BUILD/sol" "$ROOT/form/solution.cpp"
javac -d "$BUILD" "$ROOT/other-languages/Solution.java"

for f in "$ROOT"/form/tests/*.in; do
  base="${f%.in}"
  name="$(basename "$base")"
  "$BUILD/sol" < "$f" > "$base.out"
  TIMEFORMAT="%R"
  t_cpp=$( { time "$BUILD/sol" < "$f" > /dev/null; } 2>&1 )
  t_java=$( { time java -cp "$BUILD" Solution < "$f" > "$BUILD/java.out" 2>/dev/null; } 2>&1 )
  t_py=$( { time python3 "$ROOT/other-languages/solution.py" < "$f" > "$BUILD/py.out"; } 2>&1 )
  cmp -s "$base.out" "$BUILD/java.out" || { echo "Java mismatch on $name"; exit 1; }
  cmp -s "$base.out" "$BUILD/py.out" || { echo "Python mismatch on $name"; exit 1; }
  printf "%s  out=%-28s cpp=%ss java=%ss python=%ss\n" "$name" "$(cat "$base.out")" "$t_cpp" "$t_java" "$t_py"
done

python3 "$ROOT/tools/stress.py" "$BUILD/sol"
