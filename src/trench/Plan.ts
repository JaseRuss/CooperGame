import * as THREE from 'three';
import { mulberry32 } from '../utils/rng';

/**
 * The lie of the land on the trench level: where everything's been dug, how high the ground is,
 * and how to get about in it. Our line is on the south side (+Z) facing north across no man's
 * land at theirs (-Z). It's laid out the way they really were:
 *
 * - The front lines are fire trenches: short bays, each with a fire step along its front wall,
 *   and a solid block of earth (a traverse) between one bay and the next for the trench to bend
 *   round, so a shell or a raider in one bay can't reach the next.
 * - Behind ours is a support trench where the reserve waits, and behind theirs are two more
 *   lines. Zigzag communication trenches join them all up, and slope up to ground level at the back.
 * - Dugouts are cut into the back walls.
 *
 * Everything's below ground. The plan is a list of dug shapes. From those come a grid of how far
 * each spot is from the nearest trench wall (negative inside one), which gives the ground heights,
 * the walls (see Battlefield) and where a man can walk. So to move a trench, change the shapes:
 * everything else follows.
 */

export interface Spot {
  x: number;
  z: number;
}

/**
 * Parts of the battlefield, numbered on the way over: 0 behind our front line (above ground or
 * in the support trench), 1 our front line, 2 no man's land, then their trenches: 3 the front
 * line, 5 support, 7 reserve, with 4 and 6 the communication trenches between them; 8 behind it all.
 */
export type Zone = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** Half the width of the fighting, where the wire closes it off, how far it goes on beyond that as scenery, and half the length. */
export const X_HALF = 71;
export const SIDE_WALL = 74;
export const SCENERY_HALF = 200;
export const Z_HALF = 148;
/** Roughly how far each front line is from the middle. They wander a few metres either way. */
export const FRONT = 47;
/** How deep the trenches are, how far the sandbags stick up above ground, and how high the fire step is above the floor. */
export const DEPTH = 1.75;
export const BANK = 0.28;
export const STEP_H = 1.05;
const ROOM_DEPTH = 2.5;

const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;

// ---------- what's been dug ----------

/** A stretch of trench: a straight line from a to b, `half` wide either side; `deep` is its depth at each end, and `path` how far to one side of its middle the way through is (there's a fire step along the other). */
export interface Run {
  a: Spot;
  b: Spot;
  half: number;
  zone: Zone;
  deep: [number, number];
  path: Spot;
}
/** A room cut into the back of a trench. */
export interface Room extends Spot {
  hx: number;
  hz: number;
  zone: Zone;
}

/** A fire step: a bench along the front wall of a bay. `yaw` is the way the men on it face. */
export interface Step extends Spot {
  half: number;
  yaw: number;
  ours: boolean;
  /** 0 the front line, 1 support, 2 reserve. */
  line: number;
}
/** Somewhere to stand and shoot from, and where to get down to behind it. */
export interface Post extends Spot {
  duck: Spot;
  yaw: number;
  line: number;
}
export interface Ladder extends Spot {
  /** Where you come out at the top. */
  top: Spot;
}
/** A hole blown in the front of their trench: a slope of loose earth down into it. */
export interface Breach extends Spot {}
export interface Wire {
  a: Spot;
  b: Spot;
}
export interface Crater extends Spot {
  r: number;
  deep: number;
}

export const runs: Run[] = [];
export const rooms: Room[] = [];
export const steps: Step[] = [];
export const ladders: Ladder[] = [];
export const breaches: Breach[] = [];
export const wires: Wire[] = [];
export const craters: Crater[] = [];

const rng = mulberry32(191607);
const dig = (a: Spot, b: Spot, half: number, zone: Zone, deep: [number, number] = [DEPTH, DEPTH], path: Spot = { x: 0, z: 0 }): void => {
  runs.push({ a, b, half, zone, deep, path });
};

/** The front lines' bays: how far apart they are, how long each is, how far back the trench goes round a traverse, and half its width in a bay and out of it. */
const PITCH = 15.4;
const BAY = 10;
const ROUND = 4.9;
const BAY_HALF = 1.65;
const HALF = 1.4;
export const STEP_HALF = 0.46;
/** The way past a fire step is this far behind the middle of the trench. */
const PAST_STEP = 0.42;
const BAYS = 5;
/** The bays of theirs that our guns have breached. */
const BREACHED = [-3, -1, 1, 3];
/** The bays of ours with a ladder. */
const LADDERED = [-4, -2, -1, 0, 1, 2, 4];

/** The middles of the back of each traverse, which is where communication trenches join on. */
const ourBacks: Spot[] = [];
const theirBacks: Spot[] = [];

function fireTrench(s: 1 | -1, backs: Spot[]): void {
  const zone: Zone = s > 0 ? 1 : 3;
  const front = (i: number) => s * (FRONT + 2 * Math.sin(i * PITCH * 0.047 + (s > 0 ? 0.4 : 2)) + (rng() - 0.5) * 1.6);
  let z = front(-BAYS);
  const past = { x: 0, z: s * PAST_STEP };
  dig({ x: -SCENERY_HALF, z }, { x: -BAYS * PITCH, z }, BAY_HALF, zone, undefined, past);
  for (let i = -BAYS; i <= BAYS; i++) {
    const c = i * PITCH;
    const a = { x: c - BAY / 2, z };
    const b = { x: c + BAY / 2, z };
    dig(a, b, BAY_HALF, zone, undefined, past);
    // The step runs along the front wall, leaving room for a ladder, or stopping either side of a breach.
    const at = z - s * (BAY_HALF - STEP_HALF);
    const bench = (x0: number, x1: number) => steps.push({ x: (x0 + x1) / 2, z: at, half: (x1 - x0) / 2, yaw: s > 0 ? 0 : Math.PI, ours: s > 0, line: 0 });
    if (s < 0 && BREACHED.includes(i)) {
      breaches.push({ x: c + 0.6, z: z + BAY_HALF });
      bench(a.x - 1, c - 2.6);
      bench(c + 3.8, b.x + 1);
    } else if (s > 0 && LADDERED.includes(i)) {
      bench(a.x - 1, b.x - 1.5);
      ladders.push({ x: b.x - 0.4, z: z - BAY_HALF + 0.75, top: { x: b.x - 0.4, z: z - BAY_HALF - 1.7 } });
    } else bench(a.x - 1, b.x + 1);
    if (i === BAYS) break;
    // Back round the traverse to the next bay.
    const next = front(i + 1);
    const back = s * (Math.max(Math.abs(z), Math.abs(next)) + ROUND);
    const p = { x: b.x + 0.3, z: back };
    const q = { x: c + PITCH - BAY / 2 - 0.3, z: back + s * (rng() - 0.3) * 0.6 };
    dig(b, p, HALF, zone);
    dig(p, q, HALF, zone);
    dig(q, { x: c + PITCH - BAY / 2, z: next }, HALF, zone);
    backs.push({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 });
    z = next;
  }
  dig({ x: BAYS * PITCH, z }, { x: SCENERY_HALF, z }, BAY_HALF, zone, undefined, past);
}

/** A support line: long slanting legs, one way and then the other. Returns its corners. */
function zigzag(z0: number, xs: number[], zone: Zone, line: number, stepped: boolean): Spot[] {
  const corners = xs.map((x, i) => ({ x, z: z0 + (i % 2 ? 1.9 : -1.9) + (rng() - 0.5) * 0.8 }));
  for (let i = 0; i + 1 < corners.length; i++) {
    const a = corners[i];
    const b = corners[i + 1];
    if (!stepped) {
      dig(a, b, HALF + 0.1, zone);
      continue;
    }
    // A step along the side that faces us.
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = -(b.z - a.z) / len;
    const nz = (b.x - a.x) / len; // points to +Z
    dig(a, b, BAY_HALF, zone, undefined, { x: -nx * PAST_STEP, z: -nz * PAST_STEP });
    const off = BAY_HALF - STEP_HALF;
    steps.push({ x: (a.x + b.x) / 2 + nx * off, z: (a.z + b.z) / 2 + nz * off, half: len / 2 - 2, yaw: Math.PI + Math.atan2(nx, nz), ours: false, line });
  }
  return corners;
}

/** A communication trench: from a to b by way of `turns` bends, swinging `sway` metres either way. */
function link(a: Spot, b: Spot, turns: number, sway: number, zone: Zone): Spot[] {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const nx = -(b.z - a.z) / len;
  const nz = (b.x - a.x) / len;
  const pts = [a];
  for (let i = 1; i <= turns; i++) {
    const t = i / (turns + 1);
    const w = (i % 2 ? 1 : -1) * sway * (0.8 + rng() * 0.4);
    pts.push({ x: lerp(a.x, b.x, t) + nx * w, z: lerp(a.z, b.z, t) + nz * w });
  }
  pts.push(b);
  for (let i = 0; i + 1 < pts.length; i++) dig(pts[i], pts[i + 1], HALF - 0.05, zone);
  return pts;
}

/** A dugout behind a trench at `at`: a passage `half` wide going back from it, down into a room. */
function dugout(at: Spot, s: 1 | -1, half: number, hx: number, zone: Zone): THREE.Vector3 {
  const back = s * (HALF + 1.7);
  dig(at, { x: at.x, z: at.z + s * HALF }, half, zone);
  dig({ x: at.x, z: at.z + s * HALF }, { x: at.x, z: at.z + back + s * 1.2 }, half, zone, [DEPTH, ROOM_DEPTH]);
  const room = { x: at.x, z: at.z + back + s * 2.7, hx, hz: 2.6, zone };
  rooms.push(room);
  return new THREE.Vector3(room.x, 0, room.z);
}

fireTrench(1, ourBacks);
fireTrench(-1, theirBacks);
const between = (backs: Spot[], bay: number) => backs[bay + BAYS]; // the traverse between bay `bay` and the next one along

// Ours: the support trench, the ways up to the front line, and the ways in from the back.
const support = zigzag(68, [-52, -40, -28, -16, -4, 8, 20, 32, 44], 0, 1, false);
link(between(ourBacks, -3), support[1], 2, 1.5, 0);
link(between(ourBacks, 0), support[5], 2, 1.6, 0);
link(between(ourBacks, 2), support[7], 2, 1.5, 0);
/** Where the communication trenches come up at the back: the one from the big gun, and another off to the left. */
export const ENTRANCES: Spot[] = [{ x: -2, z: 103 }, { x: -37, z: 100 }];
for (const [i, corner] of [4, 1].entries()) {
  const e = ENTRANCES[i];
  const foot = { x: e.x - 1.5, z: e.z - 7 };
  dig(e, foot, HALF, 0, [0, DEPTH]);
  link(foot, support[corner], 3, 2.6, 0);
}
/** The ammo dump, dug in behind the support trench. */
export const AMMO_DUMP = dugout({ x: 26, z: (support[6].z + support[7].z) / 2 }, 1, 2, 3.6, 0);

// Theirs.
const xs = [-66, -55, -44, -33, -22, -11, 0, 11, 22, 33, 44, 55, 66];
const theirSupport = zigzag(-72.5, xs, 5, 1, true);
const theirReserve = zigzag(-97, xs, 7, 2, true);
link(between(theirBacks, -3), theirSupport[2], 2, 2.2, 4);
link(between(theirBacks, 0), theirSupport[7], 2, 2.2, 4);
link(between(theirBacks, 2), theirSupport[9], 2, 2.2, 4);
link(theirSupport[4], theirReserve[4], 3, 2.4, 6);
link(theirSupport[8], theirReserve[9], 3, 2.4, 6);
/** Their dugouts, one behind the support line and one behind the reserve line, and which line each is on. */
export const DUGOUTS = [
  { at: dugout({ x: 49.5, z: (theirSupport[10].z + theirSupport[11].z) / 2 }, -1, 1, 3.2, 5), line: 1 },
  { at: dugout({ x: -49.5, z: (theirReserve[1].z + theirReserve[2].z) / 2 }, -1, 1, 3.2, 7), line: 2 },
];

// ---------- no man's land ----------

/** Our gun and theirs, the aid post by ours, and where you start and come round. */
export const GUN = new THREE.Vector3(0, 0, 118);
export const ENEMY_GUN = new THREE.Vector3(0, 0, -122);
export const AID_POST = new THREE.Vector3(9, 0, 123);
export const RESPAWN = { x: -3, z: 126, yaw: 0 };

/**
 * Their men out in no man's land. The nests are machine guns dug into shell holes behind a wall
 * of sandbags; the pits have a pair of riflemen each; and the raiders lie up near their own wire
 * and charge out of the mist when we get close.
 */
export const NESTS: Spot[] = [{ x: -33, z: -13 }, { x: 3, z: -19 }, { x: 38, z: -11 }];
export const PITS: Spot[] = [{ x: -54, z: -4 }, { x: -15, z: -1 }, { x: 20, z: 1 }];
export const RAIDERS: Spot[] = [{ x: -19, z: -29 }, { x: 24, z: -28 }];
/** What's left of the trees out there: thick enough to stop a bullet. */
export const STUMPS: (Spot & { r: number; h: number })[] = [];
/** A knocked-out tank from the last push. */
export const WRECK = { x: -29, z: 17, yaw: 0.45 };

{
  // The wire: a belt in front of each line, with lanes cut in ours at the ladders and holes blown in theirs at the breaches.
  const belt = (z: number, gaps: number[], gap: number) => {
    let x = -SCENERY_HALF;
    for (const g of [...gaps].sort((p, q) => p - q)) {
      wires.push({ a: { x, z: z + (rng() - 0.5) }, b: { x: g - gap, z: z + (rng() - 0.5) } });
      x = g + gap;
    }
    wires.push({ a: { x, z }, b: { x: SCENERY_HALF, z } });
  };
  belt(FRONT - 9.5, ladders.map((l) => l.x), 2.6);
  belt(-(FRONT - 9), breaches.map((b) => b.x), 3.4);
  // And bits of an old belt, half cut to pieces, across the middle.
  for (const [x0, x1, z] of [[-70, -44, 9], [-14, 1, 11], [9, 29, 8.5], [50, 71, 10]]) wires.push({ a: { x: x0, z: z + rng() }, b: { x: x1, z: z - rng() * 2 } });

  const clearOf = (x: number, z: number, r: number, list: Spot[], gap: number) => list.every((c) => Math.hypot(c.x - x, c.z - z) > r + gap);
  for (const n of NESTS) craters.push({ ...n, r: 3.3, deep: 0.95 });
  for (const n of PITS) craters.push({ ...n, r: 3, deep: 1.15 });
  for (const n of RAIDERS) craters.push({ ...n, r: 5, deep: 1.7 });
  // Big shell holes, deep enough to get down in; then a mass of smaller ones, overlapping.
  for (let tries = 0, n = 0; tries < 900 && n < 34; tries++) {
    const r = 3.4 + rng() * 2.4;
    const x = (rng() * 2 - 1) * (X_HALF - 4);
    const z = (rng() * 2 - 1) * (FRONT - 9 - r);
    if (Math.abs(z) + r > FRONT - 7 || !clearOf(x, z, r, craters, 3.6) || Math.hypot(x - WRECK.x, z - WRECK.z) < r + 5.5) continue;
    craters.push({ x, z, r, deep: r * (0.32 + rng() * 0.07) });
    n++;
  }
  for (let i = 0; i < 330; i++) {
    const r = 0.9 + rng() * 1.7;
    const x = i < 190 ? (rng() * 2 - 1) * (X_HALF + 2) : Math.sign(rng() - 0.5) * (SIDE_WALL + rng() * (SCENERY_HALF - SIDE_WALL));
    const z = (rng() * 2 - 1) * (FRONT - 6 - r);
    if (clearOf(x, z, r, [...NESTS, ...PITS], 2.5)) craters.push({ x, z, r, deep: r * (0.22 + rng() * 0.12) });
  }
  for (let tries = 0; tries < 400 && STUMPS.length < 60; tries++) {
    const far = STUMPS.length >= 26; // the rest are out beyond the wire
    const x = far ? Math.sign(rng() - 0.5) * (SIDE_WALL + 4 + rng() * (SCENERY_HALF - SIDE_WALL - 8)) : (rng() * 2 - 1) * (X_HALF - 5);
    const z = (rng() * 2 - 1) * (FRONT - 14);
    if (craters.some((c) => c.r > 2.6 && Math.hypot(c.x - x, c.z - z) < c.r + 0.8) || Math.hypot(x - WRECK.x, z - WRECK.z) < 6.5) continue;
    if (wires.some((w) => Math.abs(z - (w.a.z + w.b.z) / 2) < 2.5) || ladders.some((l) => Math.abs(l.x - x) < 2.5 && z > 18) || breaches.some((b) => Math.abs(b.x - x) < 4 && z < -18)) continue;
    STUMPS.push({ x, z, r: 0.3 + rng() * 0.28, h: 1.1 + rng() * 2.9 });
  }
}
/** The shell holes that are good for cover. */
export const HOLES = craters.filter((c) => c.r > 3.35);

// ---------- the ground ----------

const hash = (x: number, z: number): number => {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
};
/** Smooth noise, -0.5 to 0.5. */
function noise(x: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const u = smooth(x - i, 0, 1);
  const v = smooth(z - j, 0, 1);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v) - 0.5;
}

/** Patches levelled off to build on. */
const PADS: (Spot & { r: number })[] = [{ ...GUN, r: 9 }, { ...ENEMY_GUN, r: 9 }, { x: AID_POST.x, z: AID_POST.z, r: 6 }];

/** The lie of the land without any holes in it: up a gentle rise to their line (they got to pick), with a dip in between. */
function lie(x: number, z: number): number {
  const over = clamp((FRONT - z) / (FRONT * 2), 0, 1);
  const open = 1 - smooth(Math.abs(z), FRONT - 12, FRONT - 3);
  return 1.5 * smooth(over, 0, 1) - 1.05 * Math.sin(over * Math.PI) + noise(x * 0.03 + 7, z * 0.03) * 0.5 + open * (noise(x * 0.055, z * 0.06 + 3) * 1.25 + noise(x * 0.16, z * 0.16) * 0.42);
}
function level(x: number, z: number): number {
  let y = lie(x, z);
  for (const p of PADS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r + 5) y = lerp(lie(p.x, p.z), y, smooth(d, p.r, p.r + 5));
  }
  return y;
}

const holeGrid = new Map<number, Crater[]>();
const HOLE_CELL = 8;
const holeKey = (i: number, j: number) => (i + 500) * 1000 + j + 500;
for (const c of craters) {
  const reach = c.r * 1.5;
  for (let i = Math.floor((c.x - reach) / HOLE_CELL); i <= Math.floor((c.x + reach) / HOLE_CELL); i++) {
    for (let j = Math.floor((c.z - reach) / HOLE_CELL); j <= Math.floor((c.z + reach) / HOLE_CELL); j++) {
      const k = holeKey(i, j);
      const list = holeGrid.get(k);
      if (list) list.push(c);
      else holeGrid.set(k, [c]);
    }
  }
}
/** What the shell holes do to the ground: a bowl, and the earth it threw up round the edge. */
function holed(x: number, z: number): number {
  let bowl = 0;
  let lip = 0;
  for (const c of holeGrid.get(holeKey(Math.floor(x / HOLE_CELL), Math.floor(z / HOLE_CELL))) ?? []) {
    const ragged = 1 + noise(x * 0.9 + c.x, z * 0.9) * 0.16;
    const q = (Math.hypot(x - c.x, z - c.z) / c.r) * ragged;
    if (q > 1.5) continue;
    bowl = Math.min(bowl, -c.deep * (1 - smooth(q, 0.12, 1.05)));
    lip = Math.max(lip, Math.min(0.34, c.deep * 0.24) * Math.exp(-(((q - 1.12) / 0.17) ** 2)));
  }
  return bowl + lip * (1 + bowl); // a hole through another's lip wins
}

/** The grid everything's worked out on. */
export const CELL = 0.5;
export const NX = Math.round((SCENERY_HALF * 2) / CELL) + 1;
export const NZ = Math.round((Z_HALF * 2 + 8) / CELL) + 1;
export const Z0 = -Z_HALF - 4;
const REACH = 4;
/** Distance to the nearest wall (negative in a trench, and never more than REACH), how deep it's dug there and whose part of the line it is. */
const walls = new Float32Array(NX * NZ).fill(REACH);
const depths = new Float32Array(NX * NZ).fill(DEPTH);
const zones = new Int8Array(NX * NZ).fill(-1);
export const heights = new Float32Array(NX * NZ);

{
  const mark = (x0: number, x1: number, z0: number, z1: number, zone: Zone, at: (x: number, z: number) => [number, number]) => {
    const i0 = Math.max(0, Math.floor((x0 - REACH + SCENERY_HALF) / CELL));
    const i1 = Math.min(NX - 1, Math.ceil((x1 + REACH + SCENERY_HALF) / CELL));
    const j0 = Math.max(0, Math.floor((z0 - REACH - Z0) / CELL));
    const j1 = Math.min(NZ - 1, Math.ceil((z1 + REACH - Z0) / CELL));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const [d, deep] = at(i * CELL - SCENERY_HALF, j * CELL + Z0);
        const k = j * NX + i;
        if (d >= walls[k]) continue;
        walls[k] = d;
        depths[k] = deep;
        zones[k] = zone;
      }
    }
  };
  for (const r of runs) {
    const dx = r.b.x - r.a.x;
    const dz = r.b.z - r.a.z;
    const l2 = dx * dx + dz * dz || 1;
    mark(Math.min(r.a.x, r.b.x) - r.half, Math.max(r.a.x, r.b.x) + r.half, Math.min(r.a.z, r.b.z) - r.half, Math.max(r.a.z, r.b.z) + r.half, r.zone, (x, z) => {
      const t = clamp(((x - r.a.x) * dx + (z - r.a.z) * dz) / l2, 0, 1);
      return [Math.hypot(x - r.a.x - dx * t, z - r.a.z - dz * t) - r.half, lerp(r.deep[0], r.deep[1], t)];
    });
  }
  for (const r of rooms) {
    mark(r.x - r.hx, r.x + r.hx, r.z - r.hz, r.z + r.hz, r.zone, (x, z) => {
      const ox = Math.abs(x - r.x) - r.hx;
      const oz = Math.abs(z - r.z) - r.hz;
      return [Math.min(Math.max(ox, oz), 0) + Math.hypot(Math.max(ox, 0), Math.max(oz, 0)), ROOM_DEPTH];
    });
  }
}

/** Half a breach's width at the bottom, and how far out its slope runs. */
const BREACH_HALF = 2.3;
const BREACH_RUN = 6;
/** How much of a hole there is in their parapet at (x, z): 1 in the middle of a breach. `out` is how far out from the trench wall it is. */
function breached(x: number, z: number): { much: number; out: number } {
  for (const b of breaches) {
    const out = z - b.z;
    if (Math.abs(x - b.x) < 4 && out > -1.2 && out < BREACH_RUN + 1) return { much: 1 - smooth(Math.abs(x - b.x) + noise(x, z * 1.3) * 0.5, BREACH_HALF - 0.2, BREACH_HALF + 0.9), out };
  }
  return { much: 0, out: 0 };
}

for (let j = 0; j < NZ; j++) {
  for (let i = 0; i < NX; i++) {
    const x = i * CELL - SCENERY_HALF;
    const z = j * CELL + Z0;
    const k = j * NX + i;
    const d = walls[k];
    const flat = level(x, z);
    let y = flat + (Math.abs(z) < FRONT ? holed(x, z) : 0);
    if (d < REACH) {
      // Dug down, with the spoil thrown up along both sides.
      const dug = depths[k] / DEPTH;
      const spoil = 0.2 * Math.min(1, dug) * (1 - smooth(d, 1.1, 3.4)) * (1 + noise(x * 0.7, z * 0.7) * 0.5);
      y = lerp(flat - depths[k], y + spoil, smooth(d, 0.05, 0.5));
      if (z < 0) {
        const { much, out } = breached(x, z);
        if (much > 0) y = lerp(y, Math.min(y, lerp(flat - DEPTH, flat, clamp(out / BREACH_RUN, 0, 1))), much);
      }
    } else if (z < 0) {
      const { much, out } = breached(x, z);
      if (much > 0) y = lerp(y, Math.min(y, lerp(flat - DEPTH, flat, clamp(out / BREACH_RUN, 0, 1))), much);
    }
    heights[k] = y;
  }
}

function sample(grid: Float32Array, x: number, z: number): number {
  const u = clamp((x + SCENERY_HALF) / CELL, 0, NX - 1.001);
  const v = clamp((z - Z0) / CELL, 0, NZ - 1.001);
  const i = Math.floor(u);
  const j = Math.floor(v);
  const k = j * NX + i;
  return lerp(lerp(grid[k], grid[k + 1], u - i), lerp(grid[k + NX], grid[k + NX + 1], u - i), v - j);
}
const cellAt = (x: number, z: number) =>
  clamp(Math.round((z - Z0) / CELL), 0, NZ - 1) * NX + clamp(Math.round((x + SCENERY_HALF) / CELL), 0, NX - 1);

/** How high the ground is at (x, z): the floor of a trench, if there is one. */
export const heightAt = (x: number, z: number): number => sample(heights, x, z);
/** How high the ground beside a trench is there, taking no notice of the trench. */
export const levelAt = level;
/** How far (x, z) is from the nearest trench wall: negative inside a trench, and up to 4 m away outside. */
export const wallAt = (x: number, z: number): number => sample(walls, x, z);
/** How deep the nearest trench is dug. */
export const depthAt = (x: number, z: number): number => depths[cellAt(x, z)];

/** Puts something on the ground. */
export const grounded = (p: Spot, up = 0): THREE.Vector3 => new THREE.Vector3(p.x, heightAt(p.x, p.z) + up, p.z);
for (const p of [GUN, ENEMY_GUN, AID_POST, AMMO_DUMP, ...DUGOUTS.map((d) => d.at)]) p.y = heightAt(p.x, p.z);

/** Which part of the battlefield (x, z) is in. */
export function zoneOf(x: number, z: number): Zone {
  const k = cellAt(x, z);
  if (walls[k] < 0.35) return zones[k] as Zone;
  if (Math.abs(z) < FRONT + 4) return 2;
  return z > 0 ? 0 : 8;
}

/** The outline of the trenches (inside the wire), as lines with the trench on their left: found by following the walls round the grid. */
export function outline(): Spot[][] {
  const iso = 0.03;
  const next = new Map<string, { from: Spot; to: Spot; key: string }>();
  const i0 = Math.floor((SCENERY_HALF - SIDE_WALL - 1) / CELL);
  const i1 = NX - 1 - i0;
  const name = (p: Spot) => `${p.x.toFixed(3)},${p.z.toFixed(3)}`;
  for (let j = 0; j < NZ - 1; j++) {
    for (let i = i0; i < i1; i++) {
      const k = j * NX + i;
      // The four corners, round the cell.
      const v = [walls[k], walls[k + 1], walls[k + NX + 1], walls[k + NX]].map((d) => d - iso);
      const inside = v.map((d) => d < 0);
      if (inside.every(Boolean) || !inside.some(Boolean)) continue;
      const corner = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => ({ x: (i + a) * CELL - SCENERY_HALF, z: (j + b) * CELL + Z0 }));
      const enter: Spot[] = [];
      const leave: Spot[] = [];
      for (let e = 0; e < 4; e++) {
        const f = (e + 1) % 4;
        if (inside[e] === inside[f]) continue;
        const t = v[e] / (v[e] - v[f]);
        const p = { x: lerp(corner[e].x, corner[f].x, t), z: lerp(corner[e].z, corner[f].z, t) };
        (inside[e] ? leave : enter).push(p);
      }
      for (let n = 0; n < enter.length; n++) next.set(name(leave[n]), { from: leave[n], to: enter[n], key: name(enter[n]) });
    }
  }
  const lines: Spot[][] = [];
  const starts = new Set([...next.values()].map((s) => s.key));
  // Lines that run off the edge first, then the loops.
  for (const first of [...[...next.keys()].filter((k) => !starts.has(k)), ...next.keys()]) {
    let seg = next.get(first);
    if (!seg) continue;
    next.delete(first);
    const line = [seg.from, seg.to];
    let key = seg.key;
    while ((seg = next.get(key))) {
      next.delete(key);
      line.push(seg.to);
      key = seg.key;
    }
    lines.push(line);
  }
  return lines;
}

/** Whether a stretch of trench wall has fallen in, or is the open end of a ramp. */
export const wallGone = (x: number, z: number): boolean => (z < 0 && breached(x, z).much > 0.35) || depthAt(x, z) < 0.45;

// ---------- standing and shooting ----------

/** The top of a step: how high your feet are when you're up on it. */
export const stepTop = (s: Step): number => {
  const floor = onto(s, 0, 1.2);
  return heightAt(floor.x, floor.z) + STEP_H;
};
/** Where (x, z) is along a step, and how far back from it. */
function along(s: Step, x: number, z: number): { t: number; back: number } {
  const c = Math.cos(s.yaw);
  const n = Math.sin(s.yaw);
  return { t: (x - s.x) * c - (z - s.z) * n, back: (x - s.x) * n + (z - s.z) * c };
}
/** The spot `t` along a step and `back` from the middle of it. */
export function onto(s: Step, t: number, back = 0): Spot {
  const c = Math.cos(s.yaw);
  const n = Math.sin(s.yaw);
  return { x: s.x + t * c + back * n, z: s.z - t * n + back * c };
}

/** Our fire step that (x, z) is on, or close enough to climb up onto, and how far along it. */
export function ourStepNear(x: number, z: number): { step: Step; t: number } | null {
  for (const step of steps) {
    if (!step.ours) continue;
    const { t, back } = along(step, x, z);
    if (Math.abs(t) < step.half + 0.3 && back > -1 && back < 1.9) return { step, t: clamp(t, -step.half + 0.35, step.half - 0.35) };
  }
  return null;
}
/** Standing up on one of our fire steps? */
export function onStep(x: number, z: number, y: number): boolean {
  const near = ourStepNear(x, z);
  return !!near && Math.abs(along(near.step, x, z).back) < STEP_HALF + 0.42 && y > stepTop(near.step) - 0.35;
}
export const ladderNear = (x: number, z: number, reach = 1.7): Ladder | undefined => ladders.find((l) => Math.hypot(l.x - x, l.z - z) < reach);

/** Places to stand along the steps of a line, evenly spread out. */
export function posts(ours: boolean, line: number, count: number): Post[] {
  const all: Post[] = [];
  for (const s of steps) {
    if (s.ours !== ours || s.line !== line || Math.abs(s.x) > X_HALF - 3) continue;
    const n = Math.max(1, Math.floor((s.half * 2) / 2.3));
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n - 0.5) * s.half * 2;
      all.push({ ...onto(s, t), duck: onto(s, t, 1.3), yaw: s.yaw, line });
    }
  }
  all.sort((a, b) => a.x - b.x);
  return Array.from({ length: Math.min(count, all.length) }, (_, i) => all[Math.floor(((i + 0.5) * all.length) / count)] ?? all[all.length - 1]);
}

/** The machine gun on our parapet, and the rack with the sniper's rifle: how far along the steps of the bays either side of the middle. */
const bayStep = (bay: number) => steps.filter((s) => s.ours).reduce((a, b) => (Math.abs(b.x - bay * PITCH) < Math.abs(a.x - bay * PITCH) ? b : a));
export const MG_STEP = { step: bayStep(1), t: 0.4 };
export const RACK_STEP = { step: bayStep(-1), t: -1.6 };
/** Where the trench medic, and the fallen man with the gas mask, are: the front line by the way up from the support trench. */
export const TRENCH_HEAD = between(ourBacks, 0);
/** Their officers' places in the front and support lines. */
export const OFFICER_POSTS = [{ x: -31, line: 0 }, { x: 33, line: 0 }, { x: 14, line: 1 }];

// ---------- finding the way ----------

/** Where a man can't walk: walls, steps, wire, sandbags. One cell in from everything, so he has room for his shoulders. */
const shut = new Uint8Array(NX * NZ);
/** How far round a nest or the wreck to keep, and off the wire. */
const NEST_R = 2.5;
const WRECK_R = 4.5;
const WIRE_R = 0.95;
{
  for (let j = 0; j < NZ; j++) {
    for (let i = 0; i < NX; i++) {
      const k = j * NX + i;
      const x = i * CELL - SCENERY_HALF;
      const z = j * CELL + Z0;
      const d = walls[k];
      let no = Math.abs(x) > SIDE_WALL - 0.9 || Math.abs(z) > Z_HALF - 1;
      if (!no && d > -0.42 && d < 1.15) no = !wallGone(x, z);
      shut[k] = no ? 1 : 0;
    }
  }
  const block = (x0: number, x1: number, z0: number, z1: number, hit: (x: number, z: number) => boolean) => {
    for (let j = Math.max(0, Math.floor((z0 - Z0) / CELL)); j <= Math.min(NZ - 1, Math.ceil((z1 - Z0) / CELL)); j++) {
      for (let i = Math.max(0, Math.floor((x0 + SCENERY_HALF) / CELL)); i <= Math.min(NX - 1, Math.ceil((x1 + SCENERY_HALF) / CELL)); i++) {
        if (hit(i * CELL - SCENERY_HALF, j * CELL + Z0)) shut[j * NX + i] = 1;
      }
    }
  };
  for (const s of steps) block(s.x - s.half - 1, s.x + s.half + 1, s.z - 3, s.z + 3, (x, z) => {
    const { t, back } = along(s, x, z);
    return Math.abs(t) < s.half + 0.15 && Math.abs(back) < STEP_HALF + 0.3;
  });
  for (const w of wires) block(Math.min(w.a.x, w.b.x) - 2, Math.max(w.a.x, w.b.x) + 2, Math.min(w.a.z, w.b.z) - 2, Math.max(w.a.z, w.b.z) + 2, (x, z) => {
    const dx = w.b.x - w.a.x;
    const dz = w.b.z - w.a.z;
    const t = clamp(((x - w.a.x) * dx + (z - w.a.z) * dz) / (dx * dx + dz * dz), 0, 1);
    return Math.hypot(x - w.a.x - dx * t, z - w.a.z - dz * t) < WIRE_R;
  });
  for (const [c, r] of [...NESTS.map((n): [Spot, number] => [n, NEST_R]), [WRECK, WRECK_R] as [Spot, number], ...STUMPS.map((n): [Spot, number] => [n, n.r + 0.5])]) block(c.x - r, c.x + r, c.z - r, c.z + r, (x, z) => Math.hypot(x - c.x, z - c.z) < r);
}

const isShut = (x: number, z: number) => shut[cellAt(x, z)] === 1;

/** Whether a man could walk straight from one spot to the other. (The first and last bit don't count: he might be up against a wall.) */
export function clearWalk(ax: number, az: number, bx: number, bz: number): boolean {
  const len = Math.hypot(bx - ax, bz - az);
  const slack = 0.8;
  for (let s = slack; s < len - slack; s += 0.3) if (isShut(ax + ((bx - ax) * s) / len, az + ((bz - az) * s) / len)) return false;
  // Two spots either side of a wall are close together, but nobody walks through it.
  return len > 2 * slack || Math.sign(wallAt(ax, az)) === Math.sign(wallAt(bx, bz)) || wallGone(ax, az) || wallGone(bx, bz);
}

/** Places to head for on the way: along every trench, through every breach and gap in the wire, and all over the open ground. */
const nodes: Spot[] = [];
{
  const add = (x: number, z: number) => {
    if (Math.abs(x) > SIDE_WALL - 1.5 || isShut(x, z) || nodes.some((n) => Math.hypot(n.x - x, n.z - z) < 1.1)) return;
    nodes.push({ x, z });
  };
  for (const r of runs) {
    const len = Math.hypot(r.b.x - r.a.x, r.b.z - r.a.z);
    const n = Math.max(1, Math.round(len / 5));
    for (let i = 0; i <= n; i++) add(lerp(r.a.x, r.b.x, i / n) + r.path.x, lerp(r.a.z, r.b.z, i / n) + r.path.z);
  }
  for (const r of rooms) add(r.x, r.z);
  for (const b of breaches) for (const out of [-1.8, 2.5, 7, 12.5]) add(b.x, b.z + out);
  for (const l of ladders) for (const z of [l.top.z, FRONT - 9.5, FRONT - 14]) add(l.x, z);
  for (const [c, r] of [...NESTS.map((n): [Spot, number] => [n, 4.6]), [WRECK, 6] as [Spot, number]]) for (let a = 0; a < 8; a++) add(c.x + Math.sin((a * Math.PI) / 4) * r, c.z + Math.cos((a * Math.PI) / 4) * r);
  for (const w of wires) for (const [e, s] of [[w.a, -1], [w.b, 1]] as const) for (const dz of [-2.4, 0, 2.4]) if (Math.abs(e.x) < X_HALF) add(e.x + s * 1.9, e.z + dz);
  for (let x = -66; x <= 66; x += 11) for (let z = -33; z <= 36; z += 9.5) add(x, z);
  for (const e of ENTRANCES) for (const dz of [2.5, 7]) add(e.x, e.z + dz);
  for (let x = -40; x <= 24; x += 10) for (const z of [109, 128]) add(x, z);
}
const N = nodes.length;
/** For each pair of nodes: how far it is from one to the other, and which to go to first. */
const far = new Float32Array(N * N).fill(Infinity);
const via = new Int16Array(N * N).fill(-1);
{
  const links: { to: number; d: number }[][] = nodes.map((a, i) => {
    const out: { to: number; d: number }[] = [];
    nodes.forEach((b, j) => {
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (i === j || d >= 16) return;
      // With a bit of room either side: a way that only just scrapes past something looks clear from
      // one end and shut from a step further on, and whoever's on it would dither there.
      const [sx, sz] = [(-(b.z - a.z) / d) * 0.16, ((b.x - a.x) / d) * 0.16];
      if ([0, -1, 1].every((s) => clearWalk(a.x + sx * s, a.z + sz * s, b.x + sx * s, b.z + sz * s))) out.push({ to: j, d });
    });
    return out;
  });
  // From every node outward, nearest first; `via` is worked out back toward it, since every way is two-way.
  const done = new Uint8Array(N);
  for (let s = 0; s < N; s++) {
    const row = s * N;
    done.fill(0);
    far[row + s] = 0;
    const open = [s];
    while (open.length) {
      let best = 0;
      for (let i = 1; i < open.length; i++) if (far[row + open[i]] < far[row + open[best]]) best = i;
      const at = open[best];
      open[best] = open[open.length - 1];
      open.pop();
      if (done[at]) continue;
      done[at] = 1;
      for (const l of links[at]) {
        const d = far[row + at] + l.d;
        if (d >= far[row + l.to]) continue;
        far[row + l.to] = d;
        via[l.to * N + s] = at; // from there, to get to s, come here first
        open.push(l.to);
      }
    }
  }
}

/** The nodes a man could walk straight to from (x, z), nearest first (a few of them). */
function reachable(x: number, z: number): { n: number; d: number }[] {
  const near: { n: number; d: number }[] = [];
  for (let i = 0; i < N; i++) {
    const d = Math.abs(nodes[i].x - x) + Math.abs(nodes[i].z - z);
    if (d < 20) near.push({ n: i, d: Math.hypot(nodes[i].x - x, nodes[i].z - z) });
  }
  near.sort((a, b) => a.d - b.d);
  const out: { n: number; d: number }[] = [];
  for (const c of near) {
    if (!clearWalk(x, z, nodes[c.n].x, nodes[c.n].z)) continue;
    out.push(c);
    if (out.length >= 4) break;
  }
  return out;
}

/** Where to head for from (fx, fz) to get to (tx, tz): there, if it's a straight walk, or else the next corner on the way. */
export function route(fx: number, fz: number, tx: number, tz: number): Spot {
  const there = { x: tx, z: tz };
  if (clearWalk(fx, fz, tx, tz)) return there;
  let best = Infinity;
  let a = -1;
  let b = -1;
  const ends = reachable(tx, tz);
  for (const s of reachable(fx, fz)) {
    for (const e of ends) {
      const d = s.d + far[s.n * N + e.n] + e.d;
      if (d < best) [best, a, b] = [d, s.n, e.n];
    }
  }
  if (a < 0) return there;
  // Cut the corner if he can already see further along.
  for (let hops = 0; hops < 3 && a !== b; hops++) {
    const n = via[a * N + b];
    if (n < 0 || !clearWalk(fx, fz, nodes[n].x, nodes[n].z)) break;
    a = n;
  }
  if (a === b && Math.hypot(nodes[a].x - fx, nodes[a].z - fz) < 0.5) return there;
  return nodes[a];
}

/** How far it is to walk from one spot to another, roughly (Infinity if there's no way through). */
export function walkLength(fx: number, fz: number, tx: number, tz: number): number {
  if (clearWalk(fx, fz, tx, tz)) return Math.hypot(tx - fx, tz - fz);
  let best = Infinity;
  const ends = reachable(tx, tz);
  for (const s of reachable(fx, fz)) for (const e of ends) best = Math.min(best, s.d + far[s.n * N + e.n] + e.d);
  return best;
}

/** Somewhere to stroll to in a part of the trenches, within `span` of (x, z). */
export function stroll(zone: Zone, x: number, z: number, span: number): Spot {
  const choice = nodes.filter((n) => zoneOf(n.x, n.z) === zone && Math.abs(n.x - x) < span && Math.abs(n.z - z) < 14);
  return choice[Math.floor(Math.random() * choice.length)] ?? { x, z };
}

/** Where the jungle mustn't grow. */
export const cleared = (x: number, z: number, margin: number): boolean =>
  Math.abs(z) < FRONT + 13 ||
  wallAt(x, z) < Math.min(REACH - 0.1, 2.2 + margin) ||
  (Math.abs(x + 4) < 17 + margin && z > 96 && z < 138) ||
  (Math.abs(x + 37) < 5 && z > 98 && z < 108) ||
  (z > 104 && z < 112 && x > -42 && x < 0) ||
  (Math.abs(x) < 7 + margin && Math.abs(z) < 122) || // each gun's lane to the front
  Math.hypot(x - ENEMY_GUN.x, z - ENEMY_GUN.z) < 14 + margin;

/** Dev only: for looking at the plan. */
export const planDebug = { nodes, isShut, count: N };
