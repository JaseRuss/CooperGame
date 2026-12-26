import * as THREE from 'three';
import { CHRISTMAS } from '../core/season';
import { WORLD_HALF, WORLD_SEED } from '../core/config';
import { mulberry32 } from '../utils/rng';

/**
 * The farmland of the tank levels: a patchwork of fields, each with its own green, and hedges
 * between a good many of them. It's only for looks: what's planted along the hedges, and how clear
 * of roads and towns that keeps, is up to the WorldGenerator.
 */
const FIELD = 185;
/** How far a corner strays from where a ruler would have put it, in fields. */
const STRAY = 0.27;
const CELLS = Math.ceil((WORLD_HALF * 2) / FIELD) + 2;

/** What a field's grass is multiplied by, and how many of them are like that. */
const CROPS: { share: number; tint: [number, number, number] }[] = [
  { share: 0.36, tint: [1, 1, 1] },
  // A new ley, deep green; the same, but older.
  { share: 0.18, tint: [0.84, 0.92, 0.98] },
  { share: 0.14, tint: [0.92, 0.98, 1.0] },
  // Cut for hay and bleaching; rough grazing; a barley field coming ripe.
  { share: 0.14, tint: [1.24, 1.16, 1.2] },
  { share: 0.1, tint: [1.08, 1.0, 1.05] },
  { share: 0.08, tint: [1.32, 1.27, 1.22] },
];

const hash = (i: number, j: number, k: number): number => {
  const v = Math.sin((i + 71) * 127.1 + (j + 37) * 311.7 + k * 74.7 + WORLD_SEED * 0.013) * 43758.5453;
  return v - Math.floor(v);
};
const corner = (i: number, j: number): [number, number] => [-WORLD_HALF + (i - 0.5 + (hash(i, j, 1) - 0.5) * 2 * STRAY) * FIELD, -WORLD_HALF + (j - 0.5 + (hash(i, j, 2) - 0.5) * 2 * STRAY) * FIELD];

const corners: [number, number][][] = [];
for (let i = 0; i <= CELLS + 1; i++) corners.push(Array.from({ length: CELLS + 2 }, (_, j) => corner(i, j)));

/** Some neighbours are one field, really. */
const crop = (i: number, j: number): number => {
  if (hash(i, j, 5) < 0.2) i -= 1;
  let h = hash(i, j, 3);
  for (let k = 0; k < CROPS.length; k++) if ((h -= CROPS[k].share) < 0) return k;
  return 0;
};
const crops = Array.from({ length: CELLS + 1 }, (_, i) => Array.from({ length: CELLS + 1 }, (_, j) => crop(i, j)));

const right = (a: [number, number], b: [number, number], x: number, z: number): boolean => (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0;
/** Whether a spot's in the field whose first corner is (i, j). */
const inField = (i: number, j: number, x: number, z: number): boolean => {
  const [a, b, c, d] = [corners[i][j], corners[i + 1][j], corners[i + 1][j + 1], corners[i][j + 1]];
  return right(a, b, x, z) && right(b, c, x, z) && right(c, d, x, z) && right(d, a, x, z);
};

const WHITE: [number, number, number] = [1, 1, 1];
function tintOf(x: number, z: number): [number, number, number] {
  const ci = Math.floor((x + WORLD_HALF) / FIELD + 0.5);
  const cj = Math.floor((z + WORLD_HALF) / FIELD + 0.5);
  for (const [i, j] of [[ci, cj], [ci - 1, cj], [ci, cj - 1], [ci + 1, cj], [ci, cj + 1], [ci - 1, cj - 1], [ci + 1, cj + 1], [ci - 1, cj + 1], [ci + 1, cj - 1]]) {
    if (i >= 0 && j >= 0 && i < CELLS && j < CELLS && inField(i, j, x, z)) return CROPS[crops[i][j]].tint;
  }
  return WHITE;
}

/** Turns the colour of open ground into that of the field it's in. */
export function fieldTint(x: number, z: number, color: THREE.Color): void {
  if (CHRISTMAS) return;
  const t = tintOf(x, z);
  color.setRGB(color.r * t[0], color.g * t[1], color.b * t[2]);
}

/** The same for the whole of the ground at once: a picture to lay over it (at half strength, to have room for the light ones). */
export function fieldMap(): THREE.DataTexture {
  const n = 1024;
  const data = new Uint8Array(n * n * 4);
  for (let v = 0; v < n; v++) {
    for (let u = 0; u < n; u++) {
      const t = tintOf(((u + 0.5) / n - 0.5) * WORLD_HALF * 2, (0.5 - (v + 0.5) / n) * WORLD_HALF * 2);
      data.set([t[0] * 127, t[1] * 127, t[2] * 127, 255], (v * n + u) * 4);
    }
  }
  const map = new THREE.DataTexture(data, n, n);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

/** One plant of a hedge: where it stands, which way the hedge runs there, and how tall it is. */
export interface HedgeSpot {
  x: number;
  z: number;
  yaw: number;
  tall: number;
}

/** Where the hedges between the fields are, every `step` metres, gaps and gateways left out. */
export function fieldHedges(step: number): HedgeSpot[] {
  const rng = mulberry32(WORLD_SEED + 2203);
  const spots: HedgeSpot[] = [];
  const run = (a: [number, number], b: [number, number]) => {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const tall = 1.15 + rng() * 0.75;
    const gate = 0.2 + rng() * 0.6;
    const [ux, uz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    const bow = (rng() - 0.5) * 9;
    const [p1, p2] = [rng() * 6, rng() * 6];
    for (let d = 0; d < long; d += step) {
      const t = d / long;
      if (Math.abs(d - gate * long) < 4.5) continue;
      // Grown out and gone in places.
      if (Math.sin(d * 0.045 + p1) + Math.sin(d * 0.11 + p2) * 0.7 > 1.12) continue;
      const off = bow * Math.sin(Math.PI * t) + Math.sin(d * 0.06 + p2) * 0.8;
      spots.push({ x: a[0] + ux * d - uz * off, z: a[1] + uz * d + ux * off, yaw: Math.atan2(-uz, ux) + (rng() - 0.5) * 0.3, tall: tall * (0.8 + rng() * 0.4) * (1 + 0.16 * Math.sin(d * 0.21 + p1)) });
    }
  };
  for (let i = 0; i < CELLS; i++) {
    for (let j = 0; j < CELLS; j++) {
      const same = (k: number, l: number) => k >= 0 && l >= 0 && crops[k][l] === crops[i][j];
      if (rng() < (same(i, j - 1) ? 0.3 : 0.74)) run(corners[i][j], corners[i + 1][j]);
      if (rng() < (same(i - 1, j) ? 0.3 : 0.74)) run(corners[i][j], corners[i][j + 1]);
    }
  }
  return spots;
}
