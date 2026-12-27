import * as THREE from 'three';
import { PartBuilder } from '../utils/modelKit';
import { plastic, shade } from '../utils/plastic';
import { mulberry32 } from '../utils/rng';
import { VALLEY, valleyQ } from './Layout';
import type { FlatZone, MoonTerrain } from './MoonTerrain';

/** The maze's squares are this far across, so its lanes are wide enough to tear down in a buggy. */
const CELL = 48;
const COLS = 18;
const ROWS = 11;
/** Walls are laid in pieces this long, each standing on the ground under it. */
const PIECE = 8;
/** Too high to jump: the buggy's best hop is about eight and a half metres. */
export const WALL_HEIGHT = 14;
const WALL_THICK = 2.4;
/** Of the walls a proper maze would have, this many are knocked through so it's never a slog. */
const KNOCKED_THROUGH = 0.14;
const ROAD_CLEAR = 11;
const PASTELS = [0xf4a6c0, 0xa8d8f0, 0xb8e6b0, 0xf6dd9a, 0xcdb4f0, 0xf7c0a0];

/** A straight stretch of wall, for the map. */
export interface WallRun {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  color: number;
}

/** A lane that has to stay open however the maze falls: a run-up, a flight path, a landing. */
interface Strip {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  half: number;
}

/** The big jump's run-up and landing, and the cannon's flight to its bullseye. */
const STRIPS: Strip[] = [
  { x1: 310, z1: -1135, x2: 95, z2: -1135, half: 15 },
  { x1: -378, z1: -1150, x2: -105, z2: -1150, half: 13 },
];

function stripDist(s: Strip, x: number, z: number): number {
  const dx = s.x2 - s.x1;
  const dz = s.z2 - s.z1;
  const t = THREE.MathUtils.clamp(((x - s.x1) * dx + (z - s.z1) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(x - (s.x1 + dx * t), z - (s.z1 + dz * t));
}

/** A course of a wall through `nodes`, `thick` through, from `from` to `to` metres above the ground at each of them. */
function coping(nodes: [number, number][], ground: number[], thick: number, from: number, to: number): THREE.BufferGeometry {
  const [dx, dz] = [nodes[nodes.length - 1][0] - nodes[0][0], nodes[nodes.length - 1][1] - nodes[0][1]];
  const len = Math.hypot(dx, dz);
  const corner = (i: number, side: number, y: number) => [nodes[i][0] - (dz / len) * side * (thick / 2), ground[i] + y, nodes[i][1] + (dx / len) * side * (thick / 2)];
  const pos: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  const last = nodes.length - 1;
  for (let i = 0; i < last; i++) {
    const j = i + 1;
    quad(corner(i, 1, from), corner(j, 1, from), corner(j, 1, to), corner(i, 1, to));
    quad(corner(j, -1, from), corner(i, -1, from), corner(i, -1, to), corner(j, -1, to));
    quad(corner(i, 1, to), corner(j, 1, to), corner(j, -1, to), corner(i, -1, to));
    quad(corner(i, -1, from), corner(j, -1, from), corner(j, 1, from), corner(i, 1, from));
  }
  quad(corner(0, -1, from), corner(0, 1, from), corner(0, 1, to), corner(0, -1, to));
  quad(corner(last, 1, from), corner(last, -1, from), corner(last, -1, to), corner(last, 1, to));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * The Weird Side's maze: high candy-coloured castle walls that cut the valley floor into winding
 * lanes. It's a real maze (every square can be reached from every other) with a good few walls
 * knocked through, and the walls stop short of the roads and of every odd thing to find, so
 * nothing is ever shut in.
 */
export class Maze {
  readonly group = new THREE.Group();
  readonly runs: WallRun[] = [];

  constructor(terrain: MoonTerrain, keepClear: FlatZone[]) {
    const rng = mulberry32(6464);
    const x0 = VALLEY.x - (COLS * CELL) / 2;
    const z0 = VALLEY.z - (ROWS * CELL) / 2;
    const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < COLS && j < ROWS && valleyQ(x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL) < 0.88;
    const id = (i: number, j: number) => j * COLS + i;
    // Passages: a wandering path that visits every square once, so the whole maze joins up.
    const open = new Set<string>();
    const pass = (a: number, b: number) => `${Math.min(a, b)}-${Math.max(a, b)}`;
    const seen = new Set<number>();
    const start: [number, number] = [COLS / 2, ROWS - 2];
    const stack: [number, number][] = [start];
    seen.add(id(...start));
    while (stack.length) {
      const [i, j] = stack[stack.length - 1];
      const next = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([di, dj]): [number, number] => [i + di, j + dj]).filter(([a, b]) => inside(a, b) && !seen.has(id(a, b)));
      if (next.length === 0) {
        stack.pop();
        continue;
      }
      const to = next[Math.floor(rng() * next.length)];
      seen.add(id(...to));
      open.add(pass(id(i, j), id(...to)));
      stack.push(to);
    }

    const clear = (x: number, z: number) => {
      if (valleyQ(x, z) > 0.93) return false;
      if (terrain.roadDistAt(x, z) < ROAD_CLEAR) return false;
      if (keepClear.some((k) => Math.hypot(x - k.x, z - k.z) < k.r + 6)) return false;
      return !STRIPS.some((s) => stripDist(s, x, z) < s.half);
    };

    const p = new PartBuilder();
    const cap = plastic(0xfff6e6);
    const slit = plastic(0x3a3644);
    const posts = new Map<string, { x: number; z: number; color: number }>();
    let walls = 0;
    const wall = (ax: number, az: number, bx: number, bz: number) => {
      const color = PASTELS[walls++ % PASTELS.length];
      const body = plastic(color);
      const trim = plastic(shade(color, 0.8));
      const n = Math.round(Math.hypot(bx - ax, bz - az) / PIECE);
      const at = (k: number): [number, number] => [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n];
      const kept: boolean[] = [];
      for (let k = 0; k < n; k++) kept.push(clear(...at(k)) && clear(...at(k + 0.5)) && clear(...at(k + 1)));
      const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
      for (let k = 0; k < n; k++) {
        if (!kept[k]) continue;
        let end = k;
        while (end + 1 < n && kept[end + 1]) end++;
        // A lone piece would just be a pillar in the way.
        if (end > k) {
          const [sx, sz] = at(k);
          const [ex, ez] = at(end + 1);
          this.runs.push({ x1: sx, z1: sz, x2: ex, z2: ez, color });
          for (const [px, pz] of [[sx, sz], [ex, ez]]) posts.set(`${Math.round(px)},${Math.round(pz)}`, { x: px, z: pz, color });
          // The wall follows the ground under it. It's built in one length, as pieces laid end to end let light through the joints.
          const nodes = Array.from({ length: end + 2 - k }, (_, m) => at(k + m));
          const ground = nodes.map(([x, z]) => terrain.heightAt(x, z));
          const course = (thick: number, from: number, to: number, mat: THREE.Material) => p.add(coping(nodes, ground, thick, from, to), mat);
          course(WALL_THICK, -2, WALL_HEIGHT, body);
          // (The plinth is only a band of colour: a ledge or a slope there would catch slivers of sun at the edge of the wall's own shadow.)
          course(WALL_THICK + 0.08, -2, 1.6, trim);
          course(WALL_THICK + 0.4, WALL_HEIGHT - 2.2, WALL_HEIGHT - 1.8, trim);
          course(WALL_THICK + 0.9, WALL_HEIGHT, WALL_HEIGHT + 0.6, cap);
          const slab = (along: number, high: number, thick: number) => new THREE.BoxGeometry(alongX ? along : thick, high, alongX ? thick : along);
          for (let m = k; m <= end; m++) {
            const [g0, g1] = [ground[m - k], ground[m - k + 1]];
            // Battlements along the top, each with a capstone, and a slit to look out of.
            for (const f of [0.25, 0.75]) {
              const [x, z] = at(m + f);
              const top = g0 + (g1 - g0) * f + WALL_HEIGHT + 0.5;
              p.add(slab(2.1, 1.7, WALL_THICK), body, x, top + 0.75, z);
              p.add(slab(2.4, 0.28, WALL_THICK + 0.3), cap, x, top + 1.7, z);
            }
            const [mx, mz] = at(m + 0.5);
            const mid = (g0 + g1) / 2;
            p.add(slab(0.34, 2.4, WALL_THICK + 0.06), slit, mx, mid + 8, mz);
            p.add(slab(1.1, 0.34, WALL_THICK + 0.06), slit, mx, mid + 8.2, mz);
          }
          const len = Math.hypot(ex - sx, ez - sz);
          for (let u = 0; u <= len; u += 1.6) {
            const x = sx + ((ex - sx) * u) / len;
            const z = sz + ((ez - sz) * u) / len;
            terrain.solids.add({ x, z, r: 1.2, h: WALL_HEIGHT });
          }
        }
        k = end;
      }
    };

    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        if (!inside(i, j)) continue;
        for (const [di, dj] of [[1, 0], [0, 1]] as const) {
          if (!inside(i + di, j + dj) || open.has(pass(id(i, j), id(i + di, j + dj)))) continue;
          if (rng() < KNOCKED_THROUGH) continue;
          const ax = x0 + (i + 1) * CELL - (dj ? CELL : 0);
          const az = z0 + (j + 1) * CELL - (di ? CELL : 0);
          wall(ax, az, x0 + (i + 1) * CELL, z0 + (j + 1) * CELL);
        }
      }
    }

    // A round tower with a pointed hat wherever a wall ends.
    for (const post of posts.values()) {
      const ground = terrain.heightAt(post.x, post.z);
      const h = WALL_HEIGHT + 2.5;
      const profile = (pts: number[][]) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 28);
      p.add(profile([[2.7, -2.5], [2.7, 1.3], [2.35, 1.7], [2.15, h - 1.6], [2.2, h - 1.2], [2.65, h - 0.5], [2.65, h]]), plastic(shade(post.color, 0.86)), post.x, ground, post.z);
      p.add(new THREE.CylinderGeometry(2.85, 2.85, 0.5, 28), cap, post.x, ground + h + 0.2, post.z);
      // A hat like a witch's: it flares at the brim, and has a knob on top.
      p.add(profile([[2.95, 0.45], [2.9, 0.6], [2.2, 1.2], [1.5, 2.3], [0.8, 3.9], [0.16, 5.6], [0, 5.65]]), plastic(0xe0503f), post.x, ground + h, post.z);
      p.add(new THREE.SphereGeometry(0.34, 14, 10), cap, post.x, ground + h + 5.75, post.z);
      for (let k = 0; k < 4; k++) p.add(new THREE.BoxGeometry(0.4, 1.5, 0.3), slit, post.x + Math.sin((k * Math.PI) / 2) * 2.06, ground + h - 3.2, post.z + Math.cos((k * Math.PI) / 2) * 2.06, 0, (k * Math.PI) / 2, 0);
      terrain.solids.add({ x: post.x, z: post.z, r: 2, h });
    }
    p.buildInto(this.group);
  }
}
