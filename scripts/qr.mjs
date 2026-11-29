//маленький генератор QR-кода для панели демо: байтовый режим, уровень коррекции M, версии 1-6.
//QR-код ведет на адрес туннеля, по которому жюри открывает Демобанк с Верой на своем телефоне.
//Своя реализация, чтобы не тянуть зависимость ради одной картинки. Алгоритм по ISO/IEC 18004:
//данные, коды Рида-Соломона, размещение змейкой, маска с наименьшим штрафом, строка формата
//на выходе – матрица из true и false, без тихой зоны

//емкость уровня M по версиям: число кодовых слов данных, кодов коррекции на блок и блоки
const VERSIONS = {
  1: { data: 16, ecc: 10, blocks: [[1, 16]] },
  2: { data: 28, ecc: 16, blocks: [[1, 28]] },
  3: { data: 44, ecc: 26, blocks: [[1, 44]] },
  4: { data: 64, ecc: 18, blocks: [[2, 32]] },
  5: { data: 86, ecc: 24, blocks: [[2, 43]] },
  6: { data: 108, ecc: 16, blocks: [[4, 27]] },
};
//центры дополнительных узоров выравнивания по версиям
const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34] };

//поле Галуа GF(256) с порождающим многочленом 0x11D, как требует стандарт
const EXP = new Array(512);
const LOG = new Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

//коды коррекции: остаток от деления данных на порождающий многочлен степени n
export function reedSolomon(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((c, j) => {
      next[j] ^= c;
      next[j + 1] ^= mul(c, EXP[i]);
    });
    gen = next;
  }
  const rest = [...data, ...new Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const k = rest[i];
    if (k) gen.forEach((g, j) => (rest[i + j] ^= mul(g, k)));
  }
  return rest.slice(data.length);
}

//биты данных: режим «байты» 0100, длина 8 бит, сами байты, конец, добивка 0xEC 0x11
function encodeData(bytes, version) {
  const { data } = VERSIONS[version];
  const bits = [];
  const put = (value, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, 8);
  bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, data * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const words = [];
  for (let i = 0; i < bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0; words.length < data; pad ^= 1) words.push(pad ? 0x11 : 0xec);
  return words;
}

//делим на блоки, к каждому добавляем коррекцию и перемешиваем по стандарту: сначала данные столбцами, потом коррекция
function interleave(words, version) {
  const { ecc, blocks } = VERSIONS[version];
  const parts = [];
  let at = 0;
  blocks.forEach(([count, size]) => {
    for (let i = 0; i < count; i++) {
      const d = words.slice(at, at + size);
      at += size;
      parts.push({ d, e: reedSolomon(d, ecc) });
    }
  });
  const out = [];
  const maxD = Math.max(...parts.map((p) => p.d.length));
  for (let i = 0; i < maxD; i++) parts.forEach((p) => i < p.d.length && out.push(p.d[i]));
  for (let i = 0; i < ecc; i++) parts.forEach((p) => out.push(p.e[i]));
  return out;
}

//служебные узоры: искатели в трех углах, синхронизация, выравнивание, темный модуль
function baseMatrix(version) {
  const size = version * 4 + 17;
  const m = Array.from({ length: size }, () => new Array(size).fill(null));
  const finder = (r, c) => {
    for (let y = -1; y <= 7; y++)
      for (let x = -1; x <= 7; x++) {
        const yy = r + y;
        const xx = c + x;
        if (yy < 0 || xx < 0 || yy >= size || xx >= size) continue;
        const ring = Math.max(Math.abs(y - 3), Math.abs(x - 3));
        m[yy][xx] = ring !== 2 && ring !== 4;
      }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);
  for (let i = 8; i < size - 8; i++) {
    m[6][i] = i % 2 === 0;
    m[i][6] = i % 2 === 0;
  }
  const centers = ALIGN[version];
  centers.forEach((r) =>
    centers.forEach((c) => {
      if (m[r][c] !== null) return;
      for (let y = -2; y <= 2; y++)
        for (let x = -2; x <= 2; x++) m[r + y][c + x] = Math.max(Math.abs(y), Math.abs(x)) !== 1;
    }),
  );
  m[size - 8][8] = true;
  //место под строку формата резервируем, ее пишем после выбора маски
  for (let i = 0; i < 9; i++) {
    if (m[8][i] === null) m[8][i] = false;
    if (m[i][8] === null) m[i][8] = false;
  }
  for (let i = 0; i < 8; i++) {
    if (m[8][size - 1 - i] === null) m[8][size - 1 - i] = false;
    if (m[size - 1 - i][8] === null) m[size - 1 - i][8] = false;
  }
  return m;
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

//строка формата: уровень M (00) и номер маски, код БЧХ, маска 101010000010010
export function formatBits(mask) {
  const data = (0b00 << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) if (rem & (1 << i)) rem ^= 0x537 << (i - 10);
  return ((data << 10) | rem) ^ 0x5412;
}

function place(base, codewords, mask) {
  const size = base.length;
  const m = base.map((row) => row.slice());
  const free = base.map((row) => row.map((v) => v === null));
  const bits = [];
  codewords.forEach((w) => {
    for (let i = 7; i >= 0; i--) bits.push((w >> i) & 1);
  });
  let k = 0;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let n = 0; n < size; n++) {
      const r = up ? size - 1 - n : n;
      for (const c of [col, col - 1]) {
        if (!free[r][c]) continue;
        const bit = k < bits.length ? bits[k++] === 1 : false;
        m[r][c] = bit !== MASKS[mask](r, c);
      }
    }
    up = !up;
  }
  const f = formatBits(mask);
  const bit = (i) => ((f >> i) & 1) === 1;
  //первая копия у левого верхнего искателя, вторая разбита между двумя другими
  const a = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ];
  a.forEach(([r, c], i) => (m[r][c] = bit(14 - i)));
  for (let i = 0; i < 7; i++) m[size - 1 - i][8] = bit(14 - i);
  for (let i = 0; i < 8; i++) m[8][size - 8 + i] = bit(7 - i);
  return m;
}

//штраф маски по четырем правилам стандарта: ряды, квадраты 2 на 2, ложные искатели, баланс темного
function penalty(m) {
  const size = m.length;
  let p = 0;
  for (const get of [(i, j) => m[i][j], (i, j) => m[j][i]]) {
    for (let i = 0; i < size; i++) {
      let run = 1;
      for (let j = 1; j <= size; j++) {
        if (j < size && get(i, j) === get(i, j - 1)) run++;
        else {
          if (run >= 5) p += run - 2;
          run = 1;
        }
      }
      for (let j = 0; j + 10 < size; j++) {
        const s = Array.from({ length: 11 }, (_, k) => (get(i, j + k) ? 1 : 0)).join('');
        if (s === '10111010000' || s === '00001011101') p += 40;
      }
    }
  }
  for (let r = 0; r < size - 1; r++)
    for (let c = 0; c < size - 1; c++) {
      const v = m[r][c];
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) p += 3;
    }
  const dark = m.flat().filter(Boolean).length;
  p += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
  return p;
}

export function qrMatrix(text) {
  const bytes = [...Buffer.from(text, 'utf8')];
  const version = Number(Object.keys(VERSIONS).find((v) => VERSIONS[v].data - 2 >= bytes.length));
  if (!version) throw new Error('строка слишком длинная для QR версии 6');
  const codewords = interleave(encodeData(bytes, version), version);
  const base = baseMatrix(version);
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const m = place(base, codewords, mask);
    const score = penalty(m);
    if (!best || score < best.score) best = { m, score };
  }
  return best.m;
}

//SVG одним путем: модуль – квадрат 1 на 1, вокруг тихая зона 4 модуля, цвет берется у текста
export function qrSvg(text, label) {
  const m = qrMatrix(text);
  const n = m.length;
  let d = '';
  m.forEach((row, y) => row.forEach((v, x) => v && (d += `M${x} ${y}h1v1h-1z`)));
  return `<svg class="qr" viewBox="-4 -4 ${n + 8} ${n + 8}" role="img" aria-label="${label}" shape-rendering="crispEdges"><rect x="-4" y="-4" width="${n + 8}" height="${n + 8}" fill="#FFFFFF"/><path fill="#17161C" d="${d}"/></svg>`;
}
