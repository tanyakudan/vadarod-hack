//генератор QR-кода для панели демо: байтовый режим, коррекция M, версии 1-6 (ISO/IEC 18004).
//Порт scripts/qr.mjs на TypeScript без внешних зависимостей: на выходе матрица модулей true/false
type VersionSpec = { data: number; ecc: number; blocks: [number, number][] };

const VERSIONS: Record<number, VersionSpec> = {
  1: { data: 16, ecc: 10, blocks: [[1, 16]] },
  2: { data: 28, ecc: 16, blocks: [[1, 28]] },
  3: { data: 44, ecc: 26, blocks: [[1, 44]] },
  4: { data: 64, ecc: 18, blocks: [[2, 32]] },
  5: { data: 86, ecc: 24, blocks: [[2, 43]] },
  6: { data: 108, ecc: 16, blocks: [[4, 27]] },
};

const ALIGN: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
};

//поле Галуа GF(256) с порождающим многочленом 0x11D
const EXP = new Array<number>(512).fill(0);
const LOG = new Array<number>(256).fill(0);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255] ?? 0;
})();

const mul = (a: number, b: number): number =>
  a && b ? (EXP[(LOG[a] ?? 0) + (LOG[b] ?? 0)] ?? 0) : 0;

function setCell<T>(m: T[][], r: number, c: number, val: T): void {
  const row = m[r];
  if (row) row[c] = val;
}

function getCell<T>(m: T[][], r: number, c: number): T | undefined {
  return m[r]?.[c];
}

function reedSolomon(data: number[], n: number): number[] {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array<number>(gen.length + 1).fill(0);
    gen.forEach((c, j) => {
      next[j] = (next[j] ?? 0) ^ c;
      next[j + 1] = (next[j + 1] ?? 0) ^ mul(c, EXP[i] ?? 0);
    });
    gen = next;
  }
  const rest = [...data, ...new Array<number>(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const k = rest[i] ?? 0;
    if (k) {
      gen.forEach((g, j) => {
        rest[i + j] = (rest[i + j] ?? 0) ^ mul(g, k);
      });
    }
  }
  return rest.slice(data.length);
}

function encodeData(bytes: Uint8Array, version: number): number[] {
  const spec = VERSIONS[version];
  if (!spec) throw new Error('неизвестная версия QR');
  const bits: number[] = [];
  const put = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(0b0100, 4);
  put(bytes.length, 8);
  bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, spec.data * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const words: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    words.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  }
  for (let pad = 0; words.length < spec.data; pad ^= 1) words.push(pad ? 0x11 : 0xec);
  return words;
}

function interleave(words: number[], version: number): number[] {
  const spec = VERSIONS[version];
  if (!spec) throw new Error('неизвестная версия QR');
  const parts: { d: number[]; e: number[] }[] = [];
  let at = 0;
  for (const [count, size] of spec.blocks) {
    for (let i = 0; i < count; i++) {
      const d = words.slice(at, at + size);
      at += size;
      parts.push({ d, e: reedSolomon(d, spec.ecc) });
    }
  }
  const out: number[] = [];
  const maxD = Math.max(...parts.map((p) => p.d.length));
  for (let i = 0; i < maxD; i++) {
    for (const p of parts) {
      if (i < p.d.length) out.push(p.d[i] ?? 0);
    }
  }
  for (let i = 0; i < spec.ecc; i++) {
    for (const p of parts) out.push(p.e[i] ?? 0);
  }
  return out;
}

function baseMatrix(version: number): (boolean | null)[][] {
  const size = version * 4 + 17;
  const m: (boolean | null)[][] = Array.from({ length: size }, () =>
    new Array<boolean | null>(size).fill(null),
  );
  const finder = (r: number, c: number) => {
    for (let y = -1; y <= 7; y++) {
      for (let x = -1; x <= 7; x++) {
        const yy = r + y;
        const xx = c + x;
        if (yy < 0 || xx < 0 || yy >= size || xx >= size) continue;
        const ring = Math.max(Math.abs(y - 3), Math.abs(x - 3));
        setCell(m, yy, xx, ring !== 2 && ring !== 4);
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);
  for (let i = 8; i < size - 8; i++) {
    setCell(m, 6, i, i % 2 === 0);
    setCell(m, i, 6, i % 2 === 0);
  }
  const centers = ALIGN[version] ?? [];
  for (const r of centers) {
    for (const c of centers) {
      if (getCell(m, r, c) !== null) continue;
      for (let y = -2; y <= 2; y++) {
        for (let x = -2; x <= 2; x++) {
          setCell(m, r + y, c + x, Math.max(Math.abs(y), Math.abs(x)) !== 1);
        }
      }
    }
  }
  setCell(m, size - 8, 8, true);
  for (let i = 0; i < 9; i++) {
    if (getCell(m, 8, i) === null) setCell(m, 8, i, false);
    if (getCell(m, i, 8) === null) setCell(m, i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    if (getCell(m, 8, size - 1 - i) === null) setCell(m, 8, size - 1 - i, false);
    if (getCell(m, size - 1 - i, 8) === null) setCell(m, size - 1 - i, 8, false);
  }
  return m;
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function formatBits(mask: number): number {
  const data = (0b00 << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) if (rem & (1 << i)) rem ^= 0x537 << (i - 10);
  return ((data << 10) | rem) ^ 0x5412;
}

function place(base: (boolean | null)[][], codewords: number[], mask: number): boolean[][] {
  const size = base.length;
  const m: boolean[][] = base.map((row) => row.map((v) => Boolean(v)));
  const free = base.map((row) => row.map((v) => v === null));
  const bits: number[] = [];
  for (const w of codewords) {
    for (let i = 7; i >= 0; i--) bits.push((w >> i) & 1);
  }
  const maskFn = MASKS[mask] ?? (() => false);
  let k = 0;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let n = 0; n < size; n++) {
      const r = up ? size - 1 - n : n;
      for (const c of [col, col - 1]) {
        if (!getCell(free, r, c)) continue;
        const bit = k < bits.length ? bits[k++] === 1 : false;
        setCell(m, r, c, bit !== maskFn(r, c));
      }
    }
    up = !up;
  }
  const f = formatBits(mask);
  const bit = (i: number) => ((f >> i) & 1) === 1;
  const a: [number, number][] = [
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
  a.forEach(([r, c], i) => {
    setCell(m, r, c, bit(14 - i));
  });
  for (let i = 0; i < 7; i++) setCell(m, size - 1 - i, 8, bit(14 - i));
  for (let i = 0; i < 8; i++) setCell(m, 8, size - 8 + i, bit(7 - i));
  return m;
}

function penalty(m: boolean[][]): number {
  const size = m.length;
  let p = 0;
  for (const get of [
    (i: number, j: number) => Boolean(getCell(m, i, j)),
    (i: number, j: number) => Boolean(getCell(m, j, i)),
  ]) {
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
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = Boolean(getCell(m, r, c));
      if (
        v === Boolean(getCell(m, r, c + 1)) &&
        v === Boolean(getCell(m, r + 1, c)) &&
        v === Boolean(getCell(m, r + 1, c + 1))
      ) {
        p += 3;
      }
    }
  }
  const dark = m.flat().filter(Boolean).length;
  p += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
  return p;
}

export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const verKey = Object.keys(VERSIONS).find(
    (v) => (VERSIONS[Number(v)]?.data ?? 0) - 2 >= bytes.length,
  );
  const version = verKey ? Number(verKey) : 0;
  if (!version) throw new Error('строка слишком длинная для QR версии 6');
  const codewords = interleave(encodeData(bytes, version), version);
  const base = baseMatrix(version);
  let best: { m: boolean[][]; score: number } | null = null;
  for (let mask = 0; mask < 8; mask++) {
    const m = place(base, codewords, mask);
    const score = penalty(m);
    if (!best || score < best.score) best = { m, score };
  }
  return best ? best.m : [];
}

export function qrPath(text: string): { size: number; d: string } {
  const m = qrMatrix(text);
  let d = '';
  m.forEach((row, y) => {
    row.forEach((v, x) => {
      if (v) d += `M${x} ${y}h1v1h-1z`;
    });
  });
  return { size: m.length, d };
}
