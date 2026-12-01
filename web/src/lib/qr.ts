//генератор QR-кода (порт scripts/qr.mjs для браузера, ISO/IEC 18004, уровень M, версии 1-6)
type VersionSpec = {
  data: number;
  ecc: number;
  blocks: [number, number][];
};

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

const EXP = new Array<number>(512);
const LOG = new Array<number>(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255] ?? 0;
})();

function mul(a: number, b: number): number {
  return a && b ? (EXP[(LOG[a] ?? 0) + (LOG[b] ?? 0)] ?? 0) : 0;
}

function reedSolomon(data: number[], n: number): number[] {
  let gen = [1];
  for (let i = 0; i < n; i += 1) {
    const next = new Array<number>(gen.length + 1).fill(0);
    gen.forEach((c, j) => {
      next[j] = (next[j] ?? 0) ^ c;
      next[j + 1] = (next[j + 1] ?? 0) ^ mul(c, EXP[i] ?? 0);
    });
    gen = next;
  }
  const rest = [...data, ...new Array<number>(n).fill(0)];
  for (let i = 0; i < data.length; i += 1) {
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
  const spec = VERSIONS[version] ?? { data: 108, ecc: 16, blocks: [[4, 27]] };
  const bits: number[] = [];
  const put = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((value >> i) & 1);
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
  for (let pad = 0; words.length < spec.data; pad ^= 1) {
    words.push(pad ? 0x11 : 0xec);
  }
  return words;
}

function interleave(words: number[], version: number): number[] {
  const spec = VERSIONS[version] ?? { data: 108, ecc: 16, blocks: [[4, 27]] };
  const { ecc, blocks } = spec;
  const parts: { d: number[]; e: number[] }[] = [];
  let at = 0;
  blocks.forEach(([count, size]) => {
    for (let i = 0; i < count; i += 1) {
      const d = words.slice(at, at + size);
      at += size;
      parts.push({ d, e: reedSolomon(d, ecc) });
    }
  });
  const out: number[] = [];
  const maxD = Math.max(...parts.map((p) => p.d.length));
  for (let i = 0; i < maxD; i += 1) {
    parts.forEach((p) => {
      const val = p.d[i];
      if (val !== undefined) out.push(val);
    });
  }
  for (let i = 0; i < ecc; i += 1) {
    parts.forEach((p) => {
      const val = p.e[i];
      if (val !== undefined) out.push(val);
    });
  }
  return out;
}

function setCell(m: (boolean | null)[][], r: number, c: number, val: boolean): void {
  const row = m[r];
  if (row) row[c] = val;
}

function getCell(m: (boolean | null)[][], r: number, c: number): boolean | null {
  return m[r]?.[c] ?? null;
}

function baseMatrix(version: number): { m: (boolean | null)[][]; fixed: boolean[][] } {
  const size = version * 4 + 17;
  const m: (boolean | null)[][] = Array.from({ length: size }, () =>
    new Array<boolean | null>(size).fill(null),
  );
  const finder = (r: number, c: number) => {
    for (let y = -1; y <= 7; y += 1) {
      for (let x = -1; x <= 7; x += 1) {
        const yy = r + y;
        const xx = c + x;
        if (yy < 0 || xx < 0 || yy >= size || xx >= size) continue;
        const ring = Math.max(Math.abs(y - 3), Math.abs(x - 3));
        setCell(m, yy, xx, ring === 0 || ring === 1 || ring === 3);
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);

  const align = ALIGN[version] ?? [];
  for (const r of align) {
    for (const c of align) {
      if (getCell(m, r, c) !== null) continue;
      for (let y = -2; y <= 2; y += 1) {
        for (let x = -2; x <= 2; x += 1) {
          setCell(m, r + y, c + x, Math.max(Math.abs(y), Math.abs(x)) !== 1);
        }
      }
    }
  }

  for (let i = 8; i < size - 8; i += 1) {
    setCell(m, 6, i, i % 2 === 0);
    setCell(m, i, 6, i % 2 === 0);
  }
  setCell(m, size - 8, 8, true);

  for (let i = 0; i < 9; i += 1) {
    if (getCell(m, 8, i) === null) setCell(m, 8, i, false);
    if (getCell(m, i, 8) === null) setCell(m, i, 8, false);
  }
  for (let i = size - 8; i < size; i += 1) {
    if (getCell(m, 8, i) === null) setCell(m, 8, i, false);
    if (getCell(m, i, 8) === null) setCell(m, i, 8, false);
  }
  const fixed = m.map((row) => row.map((v) => v !== null));
  return { m, fixed };
}

function placeBits(m: (boolean | null)[][], fixed: boolean[][], bytes: number[]): void {
  const size = m.length;
  const bits: boolean[] = [];
  bytes.forEach((b) => {
    for (let i = 7; i >= 0; i -= 1) bits.push(Boolean((b >> i) & 1));
  });
  let at = 0;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const r = up ? size - 1 - step : step;
      for (let d = 0; d < 2; d += 1) {
        const c = col - d;
        if (!fixed[r]?.[c]) {
          setCell(m, r, c, bits[at] ?? false);
          at += 1;
        }
      }
    }
    up = !up;
  }
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function formatBits(maskId: number): number {
  const data = maskId;
  let d = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((d >> i) & 1) d ^= 0x537 << (i - 10);
  }
  return ((data << 10) | d) ^ 0x5412;
}

function setBool(m: boolean[][], r: number, c: number, val: boolean): void {
  const row = m[r];
  if (row) row[c] = val;
}

function applyMask(base: (boolean | null)[][], fixed: boolean[][], maskId: number): boolean[][] {
  const size = base.length;
  const fn = MASKS[maskId] ?? ((r: number, c: number) => (r + c) % 2 === 0);
  const m = base.map((row, r) =>
    row.map((v, c) => (fixed[r]?.[c] ? Boolean(v) : Boolean(v) !== fn(r, c))),
  );
  const fmt = formatBits(maskId);
  const bit = (i: number) => Boolean((fmt >> i) & 1);
  for (let i = 0; i < 6; i += 1) setBool(m, 8, i, bit(14 - i));
  setBool(m, 8, 7, bit(8));
  setBool(m, 8, 8, bit(7));
  setBool(m, 7, 8, bit(6));
  for (let i = 0; i < 6; i += 1) setBool(m, 5 - i, 8, bit(5 - i));
  for (let i = 0; i < 8; i += 1) setBool(m, 8, size - 1 - i, bit(i));
  for (let i = 0; i < 7; i += 1) setBool(m, size - 1 - i, 8, bit(14 - i));
  return m;
}

function penalty(m: boolean[][]): number {
  const n = m.length;
  let score = 0;
  for (let r = 0; r < n; r += 1) {
    for (let horiz = 0; horiz < 2; horiz += 1) {
      let run = 1;
      for (let i = 1; i < n; i += 1) {
        const cur = horiz ? m[r]?.[i] : m[i]?.[r];
        const prev = horiz ? m[r]?.[i - 1] : m[i - 1]?.[r];
        if (cur === prev) {
          run += 1;
        } else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
  }
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = m[r]?.[c];
      if (v === m[r]?.[c + 1] && v === m[r + 1]?.[c] && v === m[r + 1]?.[c + 1]) score += 3;
    }
  }
  let dark = 0;
  m.forEach((row) =>
    row.forEach((v) => {
      if (v) dark += 1;
    }),
  );
  score += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return score;
}

export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const found = Object.entries(VERSIONS).find(([, v]) => bytes.length + 2 <= v.data);
  const version = Number(found?.[0] ?? 6);
  const words = encodeData(bytes, version);
  const stream = interleave(words, version);
  const { m, fixed } = baseMatrix(version);
  placeBits(m, fixed, stream);
  let best: boolean[][] = [];
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    const cand = applyMask(m, fixed, mask);
    const s = penalty(cand);
    if (s < bestScore) {
      bestScore = s;
      best = cand;
    }
  }
  return best;
}
