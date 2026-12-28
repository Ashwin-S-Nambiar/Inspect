export interface Ink {
  name: string;
  rgb: readonly [number, number, number];
  angle: number;
  slip: readonly [number, number];
}

export const INKS: readonly Ink[] = [
  { name: 'yellow', rgb: [0xff, 0xe8, 0x00], angle: 0, slip: [-0.7, 0.35] },
  { name: 'pink', rgb: [0xff, 0x48, 0xb0], angle: 75, slip: [1, 0.45] },
  { name: 'green', rgb: [0x00, 0xa9, 0x5c], angle: 45, slip: [-0.35, -1] },
  { name: 'blue', rgb: [0x00, 0x78, 0xbf], angle: 15, slip: [0.3, 0.85] },
];

const PAPER = [0xf2, 0xed, 0xe3] as const;

const DENSITY = 0.92;

const STEPS = 180;

export function hash(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rngFor(key: string): () => number {
  let a = hash(key);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function field(w: number, h: number, key: string, cell: number, octaves = 3): Float32Array {
  const out = new Float32Array(w * h);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const size = Math.max(2, cell / 2 ** o);
    const gw = Math.ceil(w / size) + 2;
    const gh = Math.ceil(h / size) + 2;
    const rng = rngFor(`${key}:${o}`);
    const grid = new Float32Array(gw * gh);
    for (let i = 0; i < grid.length; i++) grid[i] = rng();
    const ease = (v: number) => v * v * (3 - 2 * v);
    const cells = Uint16Array.from({ length: w }, (_, x) => Math.floor(x / size));
    const across = Float32Array.from({ length: w }, (_, x) =>
      ease(x / size - Math.floor(x / size)),
    );
    const line = new Float32Array(gw);
    for (let y = 0; y < h; y++) {
      const y0 = Math.floor(y / size);
      const fy = ease(y / size - y0);
      for (let i = 0; i < gw; i++) {
        const top = grid[y0 * gw + i]!;
        line[i] = (top + (grid[(y0 + 1) * gw + i]! - top) * fy) * amp;
      }
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const cell = cells[x]!;
        const left = line[cell]!;
        out[row + x]! += left + (line[cell + 1]! - left) * across[x]!;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

export function grain(w: number, h: number, key: string): Int8Array {
  const rng = rngFor(`screen:${key}`);
  const out = new Int8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = (rng() - 0.5) * 36;
  return out;
}

export function screen(
  w: number,
  h: number,
  pitch: number,
  angle: number,
  noise: Int8Array,
): Uint8Array {
  const out = new Uint8Array(w * h);
  const rad = (angle * Math.PI) / 180;
  const c = Math.cos(rad) / pitch;
  const s = Math.sin(rad) / pitch;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const u = x * c + y * s;
      const v = y * c - x * s;
      const fu = u - Math.floor(u) - 0.5;
      const fv = v - Math.floor(v) - 0.5;
      const d = fu * fu + fv * fv;
      const area = d <= 0.25 ? Math.PI * d : 0.57 + d * 0.86;
      const t = (area * 255 + noise[row + x]! + 0.5) | 0;
      out[row + x] = t < 1 ? 1 : t > 255 ? 255 : t;
    }
  }
  return out;
}

export function starvation(w: number, h: number, key: string, scale: number): Uint8Array {
  const blotch = field(w, h, `starve:${key}`, 90 * scale, 3);
  const rng = rngFor(`void:${key}`);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) {
    const v = 0.72 + blotch[i]! * 0.36 - (rng() < 0.012 ? 0.6 : 0);
    out[i] = Math.round(Math.max(0, Math.min(1, v)) * 255);
  }
  return out;
}

export function paper(w: number, h: number, scale: number): Uint8ClampedArray {
  const cloud = field(w, h, 'paper:cloud', 60 * scale, 4);
  const rng = rngFor('paper:fleck');
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const shade = (cloud[i]! - 0.5) * 16 + (rng() - 0.5) * 5 - (rng() < 0.003 ? 18 : 0);
    out[i * 4] = PAPER[0] + shade;
    out[i * 4 + 1] = PAPER[1] + shade;
    out[i * 4 + 2] = PAPER[2] + shade * 1.15;
    out[i * 4 + 3] = 255;
  }
  return out;
}

export interface PressOptions {
  plates: number;
  slip: number;
  screened: boolean;
}

export interface Press {
  width: number;
  height: number;
  print(
    coverage: readonly Uint8ClampedArray[],
    out: Uint8ClampedArray,
    options: PressOptions,
  ): void;
}

let sheet: {
  key: string;
  stock: Uint8ClampedArray;
  starve: Uint8Array[];
  noise: Int8Array[];
} | null = null;

export function createPress(width: number, height: number, pitch: number, scale: number): Press {
  const sheetKey = `${width}x${height}@${scale}`;
  if (sheet?.key !== sheetKey) {
    sheet = {
      key: sheetKey,
      stock: paper(width, height, scale),
      starve: INKS.map((ink) => starvation(width, height, ink.name, scale)),
      noise: INKS.map((ink) => grain(width, height, ink.name)),
    };
  }
  const { stock, starve, noise } = sheet;
  const screens = INKS.map((ink, k) => screen(width, height, pitch, ink.angle, noise[k]!));
  const blank = new Uint32Array(stock.buffer);
  const load = new Uint32Array(width);
  const density = INKS.map((ink) =>
    Uint32Array.from({ length: 256 }, (_, a) =>
      ink.rgb.reduce((packed, c, i) => {
        const through = 1 - (a / 255) * (1 - c / 255) * DENSITY;
        return packed | (Math.round(-Math.log(through) * STEPS) << (i * 10));
      }, 0),
    ),
  );
  const through = Uint32Array.from({ length: 1024 }, (_, d) =>
    Math.round(Math.exp(-d / STEPS) * 65536),
  );
  const soft = pitch / 2.5;
  const rim = Uint8Array.from({ length: 511 }, (_, i) =>
    Math.round(Math.min(1, Math.max(0, ((i - 255) / 255) * soft + 0.5)) * 255),
  );

  const pull = (
    k: number,
    cov: Uint32Array,
    y: number,
    dx: number,
    dy: number,
    screened: boolean,
  ) => {
    const from = y - dy;
    if (from < 0 || from >= height) return;
    const th = screens[k]!;
    const st = starve[k]!;
    const ink = density[k]!;
    const x1 = Math.min(width, width + dx);
    const start = y * width;
    const source = from * width - dx;
    for (let x = Math.max(0, dx); x < x1; x++) {
      const c = cov[source + x]! >>> 24;
      if (c === 0) continue;
      const at = start + x;
      const a = c === 255 || !screened ? c : rim[c - th[at]! + 255]!;
      if (a === 0) continue;
      load[x] = load[x]! + ink[(a * st[at]! * 257 + 32768) >>> 16]!;
    }
  };

  return {
    width,
    height,
    print(coverage, out, { plates, slip, screened }) {
      const sheetOut = new Uint32Array(out.buffer);
      const n = Math.min(plates, INKS.length, coverage.length);
      const drawn = coverage.map((c) => new Uint32Array(c.buffer));
      for (let y = 0; y < height; y++) {
        load.fill(0);
        for (let k = 0; k < n; k++) {
          const [sx, sy] = INKS[k]!.slip;
          pull(k, drawn[k]!, y, Math.round(sx * slip), Math.round(sy * slip), screened);
        }
        const start = y * width;
        for (let x = 0; x < width; x++) {
          const d = load[x]!;
          const p = blank[start + x]!;
          sheetOut[start + x] =
            d === 0
              ? p
              : 0xff000000 |
                ((((p >>> 16) & 255) * through[d >>> 20]! + 32768) & 0xff0000) |
                (((((p >>> 8) & 255) * through[(d >>> 10) & 1023]! + 32768) >>> 16) << 8) |
                (((p & 255) * through[d & 1023]! + 32768) >>> 16);
        }
      }
    },
  };
}
