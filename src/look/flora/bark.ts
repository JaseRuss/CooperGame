import * as THREE from 'three';

/** Kinds of stem, in the order they're stacked in the texture. */
export const BARKS = ['oak', 'birch', 'pine', 'palm', 'bamboo', 'jungle'] as const;
export type Bark = (typeof BARKS)[number];

const W = 256;
const H = 512;

const hash = (x: number, y: number, s: number): number => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth noise that joins up with itself after `px` by `py` cells. */
function noise(u: number, v: number, px: number, py: number, s: number): number {
  const x = u * px;
  const y = v * py;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const at = (i: number, j: number) => hash(((i % px) + px) % px, ((j % py) + py) % py, s);
  const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
  const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
  return a + (b - a) * sy;
}
/**
 * Plates, like a crocodile's back, that join up with themselves after `px` by `py` of them: how far
 * in from the nearest edge a place is (0 at the edge), how upright that edge is (0 to 1), and a
 * number from 0 to 1 for the plate it's in.
 */
function plate(u: number, v: number, px: number, py: number, s: number): { in: number; up: number; id: number } {
  const x = u * px;
  const y = v * py;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  let [near, next, id] = [9, 9, 0];
  let [nx, ny, mx, my] = [0, 0, 0, 0];
  for (let j = y0 - 1; j <= y0 + 1; j++) {
    for (let i = x0 - 1; i <= x0 + 1; i++) {
      const [wi, wj] = [((i % px) + px) % px, ((j % py) + py) % py];
      const cx = i + 0.05 + 0.9 * hash(wi, wj, s);
      const cy = j + 0.05 + 0.9 * hash(wi, wj, s + 50);
      const d = Math.hypot(cx - x, cy - y);
      if (d < near) {
        [next, mx, my] = [near, nx, ny];
        [near, nx, ny] = [d, cx, cy];
        id = hash(wi, wj, s + 90);
      } else if (d < next) [next, mx, my] = [d, cx, cy];
    }
  }
  const [dx, dy] = [Math.abs(mx - nx), Math.abs(my - ny)];
  return { in: next - near, up: dx / (dx + dy + 0.001), id };
}
const step = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
type Rgb = [number, number, number];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Each bark's height (0 to 1) and colour (sRGB, 0 to 255) at a place on the stem: u goes round it, v up it. */
const KINDS: Record<Bark, (u: number, v: number) => { h: number; c: Rgb }> = {
  oak: (u, v) => {
    // Long ridges that split and join, cracked across, with furrows between them.
    const wu = (noise(u, v, 5, 5, 3) - 0.5) * 0.12 + (noise(u, v, 13, 14, 5) - 0.5) * 0.05 + (noise(u, v, 34, 40, 15) - 0.5) * 0.024;
    const wv = (noise(u, v, 9, 9, 6) - 0.5) * 0.08;
    const ridge = plate(u + wu, v + wv, 15, 5, 1);
    const chip = plate(u + wu * 0.7, v, 24, 30, 2);
    const fine = noise(u, v, 60, 40, 4) * 0.5 + noise(u, v, 128, 100, 7) * 0.5;
    const open = (0.08 + 0.75 * noise(u, v, 8, 9, 8) ** 1.6) * (0.2 + 0.8 * ridge.up);
    const deep = step(-0.05, open, ridge.in);
    const h = Math.min(1, deep * 0.62 + 0.2 * step(-0.1, 0.3, chip.in) * chip.id + fine * 0.3);
    const moss = step(0.55, 0.8, noise(u, v, 3, 4, 9)) * 0.35;
    return { h, c: mix(mix([62, 54, 46], [136, 124, 108], h * (0.7 + fine * 0.44)), [92, 104, 60], moss * (0.4 + 0.6 * deep)) };
  },
  birch: (u, v) => {
    const line = noise(u, v, 5, 70, 1);
    const mark = step(0.72, 0.84, line) * step(0.35, 0.6, noise(u, v, 7, 22, 2));
    const scar = step(0.74, 0.84, noise(u, v, 4, 8, 3)) * step(0.3, 0.5, noise(u, v, 16, 28, 4));
    const dark = Math.max(mark, scar);
    const grey = noise(u, v, 9, 14, 5);
    return { h: 0.7 - dark * 0.45 + noise(u, v, 40, 90, 6) * 0.1, c: mix(mix([206, 202, 192], [232, 228, 218], grey), [52, 46, 42], dark * 0.92) };
  },
  pine: (u, v) => {
    // Scaly plates longer than they're wide, each built up of flakes, and greyer than the reddish cracks between them.
    const wu = (noise(u, v, 6, 6, 3) - 0.5) * 0.11 + (noise(u, v, 21, 24, 5) - 0.5) * 0.05 + (noise(u, v, 48, 60, 13) - 0.5) * 0.02;
    const wv = (noise(u, v, 8, 9, 6) - 0.5) * 0.07 + (noise(u, v, 26, 30, 7) - 0.5) * 0.025;
    const big = plate(u + wu, v + wv, 13, 6, 1);
    const flake = plate(u + wu * 1.4, v + wv * 1.4, 23, 22, 2);
    const fine = noise(u, v, 60, 70, 4) * 0.5 + noise(u, v, 128, 128, 11) * 0.5;
    const open = (0.05 + 0.62 * noise(u, v, 9, 12, 9) ** 1.5) * (0.3 + 0.7 * big.up);
    const deep = step(-0.04, open, big.in);
    const h = Math.min(1, deep * (0.5 + 0.14 * big.id) + 0.24 * step(-0.05, 0.22, flake.in) * flake.id + fine * 0.22);
    const plateColor = mix([128, 102, 84], [154, 138, 122], big.id * 0.4 + flake.id * 0.6);
    return { h, c: mix([88, 63, 50], plateColor, Math.min(1, h * (0.8 + fine * 0.4))) };
  },
  palm: (u, v) => {
    const rings = 15;
    const y = v * rings + Math.sin(u * Math.PI * 2) * 0.22 + (noise(u, v, 8, 15, 1) - 0.5) * 0.3;
    const f = y - Math.floor(y);
    const lip = step(0, 0.14, f) * (1 - step(0.82, 1, f) * 0.6);
    const fibre = noise(u, v, 70, 26, 2);
    const h = lip * 0.7 + fibre * 0.3;
    return { h, c: mix([70, 58, 46], [158, 142, 120], h * (0.75 + noise(u, v, 6, 9, 5) * 0.4)) };
  },
  bamboo: (u, v) => {
    const f = v * 3 - Math.floor(v * 3);
    const node = 1 - step(0, 0.022, Math.min(f, 1 - f));
    const streak = noise(u, v, 44, 5, 1);
    return { h: 0.5 + node * 0.5, c: mix(mix([96, 128, 48], [142, 158, 76], streak * 0.6 + noise(u, v, 5, 7, 3) * 0.4), [188, 182, 132], node * 0.8) };
  },
  jungle: (u, v) => {
    // Smooth and pale, as rainforest trees are: long shallow furrows, rows of pores, and blotches of lichen and moss.
    const wu = (noise(u, v, 5, 6, 3) - 0.5) * 0.09 + (noise(u, v, 16, 20, 5) - 0.5) * 0.03;
    const broad = noise(u, v, 5, 8, 1);
    const fine = noise(u, v, 36, 60, 2) * 0.5 + noise(u, v, 110, 120, 10) * 0.5;
    const fibre = noise(u + wu, v, 64, 10, 11);
    const furrow = step(0.3, 0.44, noise(u + wu, v, 20, 4, 4) * 0.8 + noise(u + wu, v, 52, 12, 12) * 0.2);
    const pore = step(0.74, 0.86, noise(u, v, 30, 110, 8)) * step(0.45, 0.6, noise(u, v, 6, 26, 13));
    const h = broad * 0.2 + fine * 0.22 + fibre * 0.16 + furrow * 0.36 + pore * 0.12;
    const lichen = step(0.56, 0.74, noise(u, v, 9, 14, 7) * 0.6 + noise(u, v, 34, 40, 14) * 0.25 + fine * 0.15);
    const moss = step(0.42, 0.72, noise(u, v, 4, 6, 6));
    return { h, c: mix(mix(mix(mix([60, 50, 40], [126, 113, 95], h), [150, 138, 118], pore * 0.5), [70, 88, 42], moss * 0.55), [156, 160, 140], lichen * 0.5) };
  },
};

export interface BarkTextures {
  /** Colour; one layer per kind, in the order of BARKS. */
  map: THREE.DataArrayTexture;
  /** Which way the surface leans. */
  normal: THREE.DataArrayTexture;
}

let made: BarkTextures | null = null;

/** Every kind of bark, worked out the first time it's wanted. All of them join up with themselves. */
export function barkTextures(): BarkTextures {
  if (made) return made;
  const map = new Uint8Array(W * H * 4 * BARKS.length);
  const normal = new Uint8Array(W * H * 4 * BARKS.length);
  const heights = new Float32Array(W * H);
  BARKS.forEach((bark, layer) => {
    const start = layer * W * H * 4;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const { h, c } = KINDS[bark]((x + 0.5) / W, (y + 0.5) / H);
      heights[i] = h;
      map.set(c, start + i * 4);
      map[start + i * 4 + 3] = 255;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = heights[y * W + ((x + 1) % W)] - heights[y * W + ((x + W - 1) % W)];
      const dy = heights[((y + 1) % H) * W + x] - heights[((y + H - 1) % H) * W + x];
      const n = [-dx * 2.4, -dy * 2.4, 1];
      const l = Math.hypot(n[0], n[1], n[2]);
      const at = start + (y * W + x) * 4;
      for (let k = 0; k < 3; k++) normal[at + k] = Math.round(128 + (n[k] / l) * 127);
      normal[at + 3] = 255;
    }
  });
  const texture = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataArrayTexture(data, W, H, BARKS.length);
    t.format = THREE.RGBAFormat;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  made = { map: texture(map, true), normal: texture(normal, false) };
  return made;
}
