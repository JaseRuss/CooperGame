import * as THREE from 'three';
import type { Bark } from './bark';
import { Grower, v3 } from './grow';
import type { Spray } from './leaves';

/** `near`: every leaf card. `mid`: the same shape with a quarter of them. `shade`: just the outline, for shadows a long way off. */
export type Detail = 'near' | 'mid' | 'shade';

/** A kind of plant: what it's made of, and how big it stands. Built in metres, then scaled to `height`. */
export interface Species {
  name: string;
  /** How tall the model is, in its own units: what the game's sizes and spacings are worked out from. */
  height: number;
  build(detail: Detail): THREE.BufferGeometry;
  /** Heights of itself away at which it goes to fewer cards, then to a picture, then isn't drawn. */
  reach: [number, number, number];
  /** Whether it's big enough for its shadow to matter. */
  shadow: boolean;
  /** Too low for its shadow to be missed further off, where shadows are only broad ones. */
  low?: boolean;
  /** How far it leans in the wind, as a share of its height. */
  sway: number;
  /** Has no picture of itself for the distance (a hedge: it'd turn to face you). Something solid of the same shape should stand in it. */
  solid?: boolean;
  /** Gets baubles at Christmas: with a star on top, all over, or in a bunch under the crown, like coconuts. */
  trim?: 'star' | 'baubles' | 'bunch';
  /** How much snow it holds in winter, up to 1 (0.9 if it isn't said). */
  snow?: number;
}

const TREE_REACH: [number, number, number] = [4.6, 11, 400];
const PLANT_REACH: [number, number, number] = [9, 24, 110];

interface Leafy {
  seed: number;
  /** Metres, only used to get the proportions and the size of the leaves right. */
  tall: number;
  crown: { width: number; depth: number };
  trunk: { radius: number; bark: Bark; lean?: number; flare?: number; /** How many fins of root hold it up. */ fins?: number };
  spray: Spray;
  /** Masses of leaves, and how big each is across. */
  clumps: number;
  clump: number;
  cards: number;
  card: number;
  tint?: number;
  /** How flat the bottom of the crown is, 0 to 1. */
  flat?: number;
  /** Limbs leave the trunk this far below what they carry. */
  rise?: number;
  /** Several trunks from the ground (a bush has only these). */
  bush?: boolean;
  /** Creepers hanging out of the crown, and how thickly others climb the trunk (in leaf cards). */
  vines?: number;
  ivy?: number;
}

/** A tree or bush whose leaves are in masses, each on a limb of its own: what gives a real crown its billows and gaps. */
function leafy(g: Grower, o: Leafy, detail: Detail): void {
  const { rng } = g;
  const top = o.tall;
  const middle = v3(0, top - o.crown.depth / 2, 0);
  const wide = o.crown.width / 2 - o.clump * 0.42;
  const deep = o.crown.depth / 2 - o.clump * 0.42;
  const lean = o.trunk.lean ?? 0.05;
  const bend = [g.r(-1, 1) * lean * top, g.r(-1, 1) * lean * top];
  const trunkTop = top - o.crown.depth * 0.42;
  const trunkAt = (t: number) => v3(bend[0] * t * t + Math.sin(t * 5 + o.seed) * 0.012 * top * t, t * trunkTop, bend[1] * t * t + Math.cos(t * 4.3 + o.seed) * 0.012 * top * t);
  const tint = new THREE.Color(o.tint ?? 0xffffff);

  if (detail === 'shade') {
    g.stem([v3(0, 0, 0), trunkAt(1)], () => o.trunk.radius, o.trunk.bark, { sides: 3 });
    ball(g, middle.clone().add(v3(bend[0], 0, bend[1])), o.crown.width * 0.4, o.crown.depth * 0.42);
    return;
  }

  // Where the masses of leaves are: spread evenly over an egg, pushed about.
  const spots: THREE.Vector3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < o.clumps; i++) {
    const y = 1 - ((i + 0.5) / o.clumps) * (2 - (o.flat ?? 0.4));
    const round = Math.sqrt(Math.max(0, 1 - y * y));
    const a = i * golden + o.seed + g.r(-0.3, 0.3);
    const out = g.r(0.74, 1.04);
    spots.push(v3(middle.x + bend[0] + Math.cos(a) * round * wide * out, middle.y + y * deep * g.r(0.86, 1.04), middle.z + bend[1] + Math.sin(a) * round * wide * out));
  }
  // A couple in the middle, so you can't see straight through.
  for (let i = 0; i < Math.max(1, Math.round(o.clumps * 0.14)); i++) spots.push(v3(bend[0] + g.r(-0.3, 0.3) * wide, middle.y + g.r(-0.1, 0.45) * deep, bend[1] + g.r(-0.3, 0.3) * wide));

  const near = detail === 'near';
  if (!o.bush) {
    g.stem([0, 0.18, 0.42, 0.7, 1].map(trunkAt), (t) => o.trunk.radius * (1 - t * 0.62), o.trunk.bark, { sides: near ? ((o.trunk.flare ?? 0) >= 1 ? 14 : 9) : 5, round: 2, repeat: 2.2, flare: (o.trunk.flare ?? 0.7) * (near && o.trunk.fins ? 0.4 : 1), shade: (t) => 1 - t * 0.45 });
    if (near) for (let i = 0; i < (o.trunk.fins ?? 0); i++) {
      const r = o.trunk.radius;
      g.buttress(trunkAt(0), o.seed + ((i + g.r(-0.22, 0.22)) / (o.trunk.fins ?? 1)) * Math.PI * 2, r, r * g.r(3.2, 5.6), r * g.r(2.1, 3.3), o.trunk.bark, 2.2);
    }
  }
  const crownCentre = middle.clone().add(v3(bend[0], -deep * 0.35, bend[1]));
  const creeper = new THREE.Color(0xd2e8a4);
  for (let i = 0; i < Math.round((o.ivy ?? 0) * (near ? 1 : 0.4)); i++) {
    const t = Math.pow(rng(), 1.3) * 0.86 + 0.02;
    const a = o.seed + g.r(-1.7, 1.7) + t * 3;
    const out = v3(Math.cos(a), 0, Math.sin(a));
    const from = trunkAt(t).addScaledVector(out, o.trunk.radius * (1 - t * 0.6) * 0.9);
    const long = o.card * g.r(0.36, 0.62) * (near ? 1 : 1.5);
    g.card(from, out.clone().multiplyScalar(g.r(0.3, 0.9)).add(v3(g.r(-0.5, 0.5), g.r(-0.3, 1), g.r(-0.5, 0.5))), out, long, long, o.spray, { segments: 1, shade: g.r(0.42, 0.72), tint: creeper, around: trunkAt(t), own: 0.4, flutter: 0.4 });
  }
  for (let i = 0; i < (o.vines ?? 0); i++) {
    const spot = spots[Math.floor(rng() * o.clumps)];
    const foot = Math.max(0.02, g.r(-0.12, 0.5)) * spot.y;
    const pull = v3(-spot.x, 0, -spot.z).multiplyScalar(g.r(-0.15, 0.4));
    const hang = (t: number) => spot.clone().addScaledVector(pull, Math.sin(t * Math.PI * 0.5)).setY(spot.y + (foot - spot.y) * t);
    g.stem([0, 0.35, 0.7, 1].map((t) => hang(t).add(v3(g.r(-0.12, 0.12), 0, g.r(-0.12, 0.12)))), (t) => (near ? 0.028 : 0.042) * (1 - 0.8 * Math.max(0, t - 0.55) / 0.45), 'jungle', { sides: near ? 5 : 3, repeat: 1.2, shade: () => 0.6 });
    for (let k = 0; k < (near ? 5 : 2); k++) {
      const long = o.card * g.r(0.22, 0.42) * (near ? 1 : 1.4);
      const a = g.r(0, 6.3);
      const from = hang(g.r(0.1, 0.95));
      const way = v3(Math.cos(a), g.r(-1.2, 0.2), Math.sin(a)).normalize();
      const face = v3(g.r(-1, 1), 0.4, g.r(-1, 1));
      const shade = g.r(0.5, 0.85);
      // (Two, crossed: with nothing behind it, a single one's a row of dashes from the side.)
      for (const facing of near ? [face, face.clone().cross(way)] : [face]) g.card(from, way, facing, long, long, o.spray, { shade, tint: creeper, around: crownCentre, own: 0.4, flutter: 1.4 });
    }
  }
  for (const [i, spot] of spots.entries()) {
    const size = o.clump * g.r(0.86, 1.16);
    const limbs = near || i % 2 === 0;
    if (limbs) {
      const height = o.bush ? 0 : Math.min(0.98, Math.max(0.22, (spot.y - (o.rise ?? 0.2) * top * g.r(0.7, 1.2)) / trunkTop));
      const from = o.bush ? v3(g.r(-0.12, 0.12) * wide, 0, g.r(-0.12, 0.12) * wide) : trunkAt(height);
      const half = from.clone().lerp(spot, 0.5);
      half.y -= from.distanceTo(spot) * 0.09;
      half.x += g.r(-0.05, 0.05) * top;
      half.z += g.r(-0.05, 0.05) * top;
      const thick = o.trunk.radius * (o.bush ? 0.5 : 0.42) * (1 - height * 0.35);
      g.stem([from, half, spot], (t) => thick * (1 - t * 0.8), o.trunk.bark, { sides: near ? 5 : 3, repeat: 1.6, shade: () => 0.62 });
    }
    const out = spot.clone().sub(crownCentre).normalize();
    // Less light gets to the inside and the underside of the crown.
    const depth = Math.min(1, spot.distanceTo(crownCentre) / Math.max(wide, deep));
    const centre = spot.clone().addScaledVector(out, -size * 0.32);
    const count = near ? o.cards : Math.max(3, Math.round(o.cards * 0.3));
    for (let k = 0; k < count; k++) {
      // Most cards reach outwards and up; they cross at every angle so that none is seen as a flat card.
      const a = (k / count) * Math.PI * 2 * 2.618 + rng();
      const lift = 1 - ((k + 0.5) / count) * 1.75;
      const round = Math.sqrt(Math.max(0, 1 - lift * lift));
      const way = v3(Math.cos(a) * round, lift, Math.sin(a) * round).addScaledVector(out, 0.62).add(v3(g.r(-0.25, 0.25), g.r(-0.1, 0.25), g.r(-0.25, 0.25))).normalize();
      const base = spot.clone().addScaledVector(way, size * g.r(-0.12, 0.14));
      const face = v3(g.r(-1, 1), g.r(-0.2, 1.3), g.r(-1, 1)).normalize();
      const long = o.card * g.r(0.82, 1.2) * (near ? 1 : 1.55);
      const up = 0.5 + 0.5 * way.y;
      const shade = (0.4 + 0.6 * depth) * (0.52 + 0.48 * up) * g.r(0.86, 1.1);
      g.card(base, way, face, long, long * g.r(0.9, 1.12), o.spray, { segments: near ? 2 : 1, droop: 0.12, shade, tint, around: centre.clone().lerp(crownCentre, 0.45), own: 0.24, flutter: 1 });
    }
  }
}

/** A rough ball, to throw a crown's shadow. */
function ball(g: Grower, at: THREE.Vector3, wide: number, deep: number): void {
  const n = 7;
  const points = [-1, -0.72, 0, 0.72, 1].map((y) => v3(at.x, at.y + y * deep, at.z));
  const radii = [0.02, 0.7, 1, 0.68, 0.02];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [radii[i - 1], radii[i]];
    g.stem([points[i - 1], points[i]], (t) => (a + (b - a) * t) * wide, 'oak', { sides: n });
  }
}

/** A spruce: whorls of drooping branches, each one flat spray, from the ground to a thin tip. */
function spruce(g: Grower, o: { seed: number; tall: number; wide: number; whorls: number; bare: number }, detail: Detail): void {
  const { tall } = o;
  const at = (t: number) => v3(Math.sin(t * 3 + o.seed) * 0.04, t * tall, Math.cos(t * 2.6 + o.seed) * 0.04);
  if (detail === 'shade') {
    g.stem([at(0), at(0.12)], () => 0.2, 'pine', { sides: 3 });
    g.stem([at(0.08), at(1)], (t) => o.wide * 0.4 * (1 - t) + 0.02, 'pine', { sides: 7 });
    return;
  }
  const near = detail === 'near';
  g.stem([0, 0.3, 0.65, 1].map(at), (t) => tall * 0.0165 * (1 - t * 0.93), 'pine', { sides: near ? 7 : 4, round: 2, flare: 0.5, shade: (t) => 0.75 - t * 0.2 });
  const whorls = near ? o.whorls : Math.round(o.whorls * 0.6);
  for (let i = 0; i < whorls; i++) {
    const t = o.bare + (1 - o.bare) * Math.pow(i / whorls, 0.92);
    const reach = (o.wide / 2) * Math.pow(1 - t, 0.82) * g.r(0.78, 1.16) + 0.16;
    const count = Math.max(3, Math.round((near ? 8 : 5) - t * 3.4));
    const spin = g.r(0, 6.3);
    for (let k = 0; k < count; k++) {
      const a = spin + ((k + g.r(-0.22, 0.22)) / count) * Math.PI * 2;
      const out = v3(Math.cos(a), 0, Math.sin(a));
      // Low branches sweep down and lift at their ends; the young ones at the top point up.
      const tilt = -0.3 + t * 0.95 + g.r(-0.12, 0.12);
      const long = reach * g.r(0.72, 1.18) * (near ? 1 : 1.12);
      const way = out.clone().multiplyScalar(Math.cos(tilt)).add(v3(0, Math.sin(tilt), 0));
      const from = at(t).addScaledVector(out, 0.02);
      const around = at(Math.max(0, t - 0.13));
      const roll = g.r(-0.35, 0.35);
      const face = v3(-Math.sin(a) * roll, 1, Math.cos(a) * roll);
      g.card(from, way, face, long, long * (0.66 + t * 0.4), 'spruce', { segments: near ? 3 : 1, droop: near ? 0.1 - t * 0.12 : 0, fold: near ? -0.16 : 0, shade: (0.86 + 0.36 * t) * g.r(0.84, 1.12), around, own: 0.34, flutter: 0.6 });
      // A second spray hanging under it, so that it has some depth from the side.
      if (near || k % 2 === 0) {
        const down = out.clone().multiplyScalar(0.92).add(v3(0, Math.sin(tilt) - 0.42, 0));
        g.card(from, down, v3(-Math.sin(a), 0.3, Math.cos(a)), long * 0.82, long * 0.7, 'spruce', { segments: 1, shade: (0.62 + 0.34 * t) * g.r(0.84, 1.12), around, own: 0.2, flutter: 0.6 });
      }
    }
  }
  // The leader at the very top.
  for (let k = 0; k < 3; k++) g.card(at(0.93), v3(0, 1, 0), v3(Math.cos(k * 1.05), 0, Math.sin(k * 1.05)), tall * 0.09, tall * 0.05, 'spruce', { around: at(0.9), own: 0.2 });
}

interface Palmy {
  seed: number;
  tall: number;
  radius: number;
  bend: number;
  fronds: number;
  frond: number;
  skirt: number;
  nuts?: number;
}

/** A palm: a ringed trunk with a lean to it, and long fronds that arch up, out and down, with old brown ones hanging under them. */
function palm(g: Grower, o: Palmy, detail: Detail): void {
  const a0 = o.seed * 2.4;
  const at = (t: number) => v3(Math.cos(a0) * o.bend * Math.pow(t, 1.7), t * o.tall, Math.sin(a0) * o.bend * Math.pow(t, 1.7));
  const head = at(1);
  if (detail === 'shade') {
    g.stem([at(0), at(0.5), at(1)], () => o.radius, 'palm', { sides: 3 });
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      g.card(head, v3(Math.cos(a), 0.5, Math.sin(a)), v3(0, 1, 0), o.frond * 0.9, o.frond * 0.3, 'palm', { segments: 2, droop: 0.6 });
    }
    return;
  }
  const near = detail === 'near';
  g.stem([0, 0.25, 0.5, 0.75, 1].map(at), (t) => o.radius * (1.12 - t * 0.38 + 0.25 * Math.pow(t, 14)), 'palm', { sides: near ? 14 : 6, round: 1, repeat: 2.6, flare: 0.62, lobes: near ? 0.12 : 0 });
  // The mat of thin roots it stands on.
  if (near) for (let k = 0; k < 30; k++) {
    const a = ((k + g.r(-0.4, 0.4)) / 30) * Math.PI * 2;
    const out = v3(Math.cos(a), 0, Math.sin(a));
    const high = g.r(0.05, 0.3);
    g.stem([out.clone().multiplyScalar(o.radius * 1.6).add(v3(0, high, 0)), out.clone().multiplyScalar(o.radius * g.r(1.95, 2.5)).add(v3(0, -0.08, 0))], (t) => 0.022 - t * 0.006, 'palm', { sides: 3, repeat: 1, shade: () => g.r(0.5, 0.8) });
  }
  const count = near ? o.fronds : Math.round(o.fronds * 0.62);
  for (let k = 0; k < count; k++) {
    // Youngest in the middle, standing up; each older one lower.
    const age = (k + 0.5) / count;
    const a = k * 2.39996 + o.seed;
    const lift = 1.36 - age * 1.7 + g.r(-0.12, 0.12);
    const out = v3(Math.cos(a), 0, Math.sin(a));
    const way = out.clone().multiplyScalar(Math.cos(lift)).add(v3(0, Math.sin(lift), 0));
    const long = o.frond * (0.72 + 0.36 * Math.sin(Math.PI * Math.min(1, age + 0.22))) * g.r(0.9, 1.08);
    const from = head.clone().addScaledVector(out, o.radius * 0.8).add(v3(0, (0.5 - age) * o.radius * 2, 0));
    const roll = g.r(-0.5, 0.5);
    const face = v3(-Math.sin(a) * roll, 1, Math.cos(a) * roll).addScaledVector(out, -Math.sin(lift));
    const old = age > 0.9 ? new THREE.Color(1.22, 0.98, 0.62) : undefined;
    // (The ribbons hang from the rib, either side of it, like a ridge tent.)
    g.card(from, way, face, long, long * (near ? 0.37 : 0.4), 'palm', { segments: near ? 8 : 3, droop: 0.52 + age * 0.16, fold: near ? -0.2 : 0, shade: (1 - age * 0.42) * g.r(0.8, 1.12), tint: old, around: head.clone().add(v3(0, -o.frond * 0.45, 0)), own: 0.55, flutter: 1.5 });
  }
  const dead = near ? o.skirt : Math.round(o.skirt / 2);
  for (let k = 0; k < dead; k++) {
    const a = k * 2.1 + o.seed;
    const out = v3(Math.cos(a), 0, Math.sin(a));
    const long = o.frond * g.r(0.45, 0.7);
    g.card(head.clone().addScaledVector(out, o.radius * 0.9).add(v3(0, -o.radius, 0)), out.clone().multiplyScalar(0.55).add(v3(0, -0.6, 0)), out, long, long * 0.36, 'palm', { segments: near ? 3 : 1, droop: 0.5, shade: 0.62, tint: new THREE.Color(1.5, 1.02, 0.72), around: head, own: 0.5, flutter: 0.8 });
  }
  // Coconuts, up under the leaves.
  if (o.nuts) for (let k = 0; k < (near ? o.nuts : 3); k++) {
    const a = k * 2.4 + 0.7;
    const r = 0.13 * g.r(0.8, 1.15);
    const hang = head.clone().add(v3(Math.cos(a) * (o.radius + r * 0.7), -o.radius * g.r(0.9, 2.2), Math.sin(a) * (o.radius + r * 0.7)));
    g.stem([hang.clone().add(v3(0, r * 1.15, 0)), hang.clone().add(v3(0, -r * 1.15, 0))].flatMap((p, i, both) => (i ? [p] : [p, both[0].clone().lerp(both[1], 0.5)])), (t) => r * Math.sqrt(Math.max(0.02, 1 - (t * 2 - 1) ** 2)), 'palm', { sides: near ? 7 : 4, repeat: 4, tint: new THREE.Color(k % 3 ? 0x7f9a3c : 0xa88444), shade: () => 0.8 });
  }
}

/** Leaves on their own stalks from one root: ferns, banana plants and the like. */
function rosette(g: Grower, o: { seed: number; leaves: number; long: number; wide: number; spray: Spray; lift: [number, number]; droop: number; stalk?: number; fold?: number; tint?: number }, detail: Detail): void {
  const near = detail === 'near';
  const count = near ? o.leaves : Math.max(4, Math.round(o.leaves * 0.6));
  const tint = new THREE.Color(o.tint ?? 0xffffff);
  for (let k = 0; k < count; k++) {
    const age = (k + 0.5) / count;
    const a = k * 2.39996 + o.seed;
    const lift = o.lift[1] + (o.lift[0] - o.lift[1]) * age + g.r(-0.12, 0.12);
    const out = v3(Math.cos(a), 0, Math.sin(a));
    const way = out.clone().multiplyScalar(Math.cos(lift)).add(v3(0, Math.sin(lift), 0)).normalize();
    const long = o.long * g.r(0.78, 1.15);
    let from = out.clone().multiplyScalar(0.03);
    if (o.stalk) {
      const end = way.clone().multiplyScalar(o.stalk * g.r(0.8, 1.2)).add(v3(0, o.stalk * 0.25, 0));
      if (near) g.stem([from, end], (t) => 0.035 * (1 - t * 0.4), 'bamboo', { sides: 4, shade: () => 0.7 });
      from = end;
    }
    const face = v3(0, 1, 0).addScaledVector(out, -Math.sin(lift)).add(v3(g.r(-0.25, 0.25), 0, g.r(-0.25, 0.25)));
    g.card(from, way, face, long, long * o.wide, o.spray, { segments: near ? 5 : 2, droop: o.droop * g.r(0.8, 1.2), fold: o.fold ?? 0, shade: g.r(0.8, 1.08) * (1 - age * 0.22), tint, around: v3(0, -o.long * 0.5, 0), own: 0.6, flutter: 1 });
  }
}

/** A stand of canes with leaves up them. */
function bamboo(g: Grower, o: { seed: number; tall: number; canes: number; spread: number }, detail: Detail): void {
  const near = detail === 'near';
  for (let k = 0; k < o.canes; k++) {
    const a = k * 2.39996 + o.seed;
    const r = o.spread * Math.sqrt((k + 0.5) / o.canes);
    const tall = o.tall * g.r(0.72, 1);
    const lean = g.r(0.05, 0.2) * tall;
    const from = v3(Math.cos(a) * r, 0, Math.sin(a) * r);
    const at = (t: number) => from.clone().add(v3(Math.cos(a) * lean * t * t, tall * t, Math.sin(a) * lean * t * t));
    if (near || k % 2 === 0) g.stem([at(0), at(0.5), at(1)], (t) => 0.05 * (1 - t * 0.7), 'bamboo', { sides: near ? 6 : 3, repeat: 1.3, shade: (t) => 0.7 + t * 0.3 });
    const cards = near ? 9 : 4;
    for (let c = 0; c < cards; c++) {
      const t = 0.36 + (0.66 * (c + rngOf(g))) / cards;
      const b = g.r(0, 6.3);
      const way = v3(Math.cos(b), g.r(0, 0.7), Math.sin(b));
      const long = o.tall * g.r(0.2, 0.32) * (near ? 1 : 1.5);
      g.card(at(Math.min(1, t)), way, v3(g.r(-0.5, 0.5), 1, g.r(-0.5, 0.5)), long, long * 0.95, 'bamboo', { segments: near ? 2 : 1, droop: 0.4, shade: g.r(0.7, 1.08), around: v3(0, tall * t - o.tall * 0.2, 0), own: 0.35, flutter: 1.6 });
    }
  }
}
const rngOf = (g: Grower): number => g.rng();

/** Two metres of clipped hedge, 1.5 m high and 0.9 thick: twigs of leaves all over the outside. (There's a plain box inside it.) */
function hedge(g: Grower, o: { seed: number; long: number; tall: number; thick: number; spray: Spray; tint: number }, detail: Detail): void {
  const near = detail === 'near';
  const tint = new THREE.Color(o.tint);
  const put = (at: THREE.Vector3, out: THREE.Vector3, count: number, w: number, h: number, u: THREE.Vector3, v: THREE.Vector3) => {
    for (let k = 0; k < count; k++) {
      const a = (k + 0.5) / count - 0.5;
      const b = ((k * 0.618) % 1) - 0.5;
      const from = at.clone().addScaledVector(u, a * w).addScaledVector(v, b * h).addScaledVector(out, g.r(-0.2, -0.04));
      const way = out.clone().multiplyScalar(g.r(0.4, 1)).add(v3(g.r(-0.7, 0.7), g.r(0, 1), g.r(-0.7, 0.7))).normalize();
      const face = out.clone().add(v3(g.r(-0.8, 0.8), g.r(-0.2, 0.9), g.r(-0.8, 0.8)));
      const long = g.r(0.24, 0.34) * (near ? 1 : 1.7);
      const low = Math.min(1, Math.max(0, from.y / o.tall));
      g.card(from, way, face, long, long * 1.05, o.spray, { shade: (0.7 + low * 0.35) * g.r(0.82, 1.12), tint, around: from.clone().addScaledVector(out, -0.8).add(v3(0, -0.35, 0)), own: 0.3, flutter: 0.5 });
    }
  };
  const [x, y, z] = [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)];
  const sides = near ? 92 : 24;
  for (const s of [-1, 1]) put(v3(0, o.tall * 0.47, (s * o.thick) / 2), v3(0, 0, s), sides, o.long * 1.02, o.tall * 0.95, x, y);
  put(v3(0, o.tall, 0), v3(0, 1, 0), near ? 60 : 16, o.long * 1.02, o.thick * 0.95, x, z);
  for (const s of [-1, 1]) put(v3((s * o.long) / 2, o.tall * 0.47, 0), v3(s, 0, 0), near ? 14 : 4, o.thick * 0.9, o.tall * 0.95, z, y);
}

/** A tuft: cards standing up, crossing. */
function tuft(g: Grower, o: { seed: number; tall: number; wide: number; cards: number; spray: Spray }, detail: Detail): void {
  const count = detail === 'near' ? o.cards : Math.max(2, Math.round(o.cards / 2));
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI + g.r(-0.2, 0.2);
    const out = v3(-Math.sin(a), 0, Math.cos(a));
    const from = out.clone().multiplyScalar(g.r(-0.22, 0.22) * o.wide);
    const tall = o.tall * g.r(0.8, 1.05);
    g.card(from, v3(out.x * g.r(-0.2, 0.2), 1, out.z * g.r(-0.2, 0.2)), out, tall, o.wide, o.spray, { segments: 2, droop: -0.02, shade: 1, around: v3(0, -o.tall * 1.2, 0), own: 0.25, flutter: 1.3 });
  }
}

/** `grow` in metres, whatever the size the game wants it. */
function species(name: string, height: number, seed: number, grow: (g: Grower, detail: Detail) => void, more: Partial<Species> = {}): Species {
  let natural = 0;
  return {
    name,
    height,
    reach: TREE_REACH,
    shadow: true,
    sway: 0.014,
    ...more,
    build(detail) {
      if (!natural) {
        const g = new Grower(seed);
        grow(g, 'near');
        natural = g.top();
      }
      const g = new Grower(seed);
      grow(g, detail);
      return g.finish(height, natural);
    },
  };
}

const broad = (name: string, height: number, o: Leafy, more?: Partial<Species>): Species => species(name, height, o.seed, (g, d) => leafy(g, o, d), more);

/** A Christmas tree's shape: how wide it is for its height. */
export const FIR_WIDE = 0.6;
let fir: THREE.BufferGeometry | null = null;
/** A bushy young fir a metre tall, to be decorated (see `festive.ts`). */
export function festiveFir(): THREE.BufferGeometry {
  if (!fir) {
    const g = new Grower(1225);
    spruce(g, { seed: 1225, tall: 9, wide: 9 * FIR_WIDE, whorls: 30, bare: 0.045 }, 'near');
    fir = g.finish(1, g.top());
  }
  return fir;
}

/** Woods in the open country of the tank levels, the prison's far shore and the town. */
export const WOODLAND: Species[] = [
  broad('oak', 0.8, { seed: 3, tall: 11, crown: { width: 10, depth: 9 }, trunk: { radius: 0.4, bark: 'oak', lean: 0.03 }, spray: 'oak', clumps: 24, clump: 3, cards: 16, card: 1.75, flat: 0.35, rise: 0.16 }),
  broad('oak-old', 0.76, { seed: 11, tall: 10.5, crown: { width: 11.6, depth: 8.2 }, trunk: { radius: 0.5, bark: 'oak', lean: 0.05 }, spray: 'oak', clumps: 25, clump: 3, cards: 16, card: 1.8, flat: 0.5, rise: 0.16, tint: 0xf2f0d8 }),
  broad('birch', 0.86, { seed: 7, tall: 12, crown: { width: 5.6, depth: 9.4 }, trunk: { radius: 0.2, bark: 'birch', lean: 0.05, flare: 0.4 }, spray: 'birch', clumps: 18, clump: 2.1, cards: 14, card: 1.35, flat: 0.2, rise: 0.12 }),
  species('spruce', 0.96, 5, (g, d) => spruce(g, { seed: 5, tall: 14, wide: 6.2, whorls: 21, bare: 0.07 }, d), { trim: 'star', sway: 0.009, snow: 0.62 }),
  broad('pine', 0.92, { seed: 9, tall: 13, crown: { width: 6.2, depth: 9 }, trunk: { radius: 0.28, bark: 'pine', lean: 0.04, flare: 0.35 }, spray: 'pine', clumps: 19, clump: 2.3, cards: 12, card: 1.45, flat: 0.35, rise: 0.1 }, { sway: 0.01 }),
];

/** The jungle's trees. */
export const JUNGLE_TREES: Species[] = [
  species('palm-tall', 1.4, 1, (g, d) => palm(g, { seed: 1, tall: 10, radius: 0.2, bend: 1.2, fronds: 25, frond: 5.1, skirt: 5, nuts: 9 }, d), { sway: 0.016 }),
  species('palm-bent', 1.35, 2, (g, d) => palm(g, { seed: 2, tall: 8.6, radius: 0.21, bend: 2.9, fronds: 23, frond: 4.9, skirt: 4, nuts: 7 }, d), { sway: 0.016 }),
  species('palm-stout', 1.2, 4, (g, d) => palm(g, { seed: 4, tall: 5.6, radius: 0.34, bend: 0.5, fronds: 30, frond: 4.4, skirt: 12 }, d), { trim: 'bunch' }),
  broad('kapok', 1.45, { seed: 21, tall: 13, crown: { width: 7.6, depth: 4.6 }, trunk: { radius: 0.34, bark: 'jungle', lean: 0.04, flare: 1.6, fins: 6 }, spray: 'jungle', clumps: 15, clump: 2.7, cards: 14, card: 1.65, flat: 1, rise: 0.12, vines: 6, ivy: 26 }),
  broad('mahogany', 1.4, { seed: 23, tall: 12, crown: { width: 6.6, depth: 7.4 }, trunk: { radius: 0.27, bark: 'jungle', lean: 0.07, flare: 1, fins: 4 }, spray: 'jungle', clumps: 17, clump: 2.5, cards: 14, card: 1.55, flat: 0.5, tint: 0xe6f0d0, vines: 4, ivy: 14 }, { trim: 'baubles' }),
  broad('fig', 1.2, { seed: 27, tall: 10, crown: { width: 8, depth: 5.8 }, trunk: { radius: 0.46, bark: 'jungle', lean: 0.06, flare: 1.8, fins: 7 }, spray: 'jungle', clumps: 17, clump: 2.8, cards: 15, card: 1.6, flat: 0.8, tint: 0xffffe0, vines: 8, ivy: 34 }),
  broad('thin', 1.5, { seed: 29, tall: 12.5, crown: { width: 4.4, depth: 6 }, trunk: { radius: 0.15, bark: 'jungle', lean: 0.1, flare: 0.6 }, spray: 'birch', clumps: 12, clump: 2, cards: 12, card: 1.35, flat: 0.4, tint: 0xc8e0a8, vines: 2, ivy: 8 }),
];

/** What grows under the jungle's trees. */
export const UNDERGROWTH: Species[] = [
  broad('bush', 0.27, { seed: 41, tall: 1.5, crown: { width: 2, depth: 1.45 }, trunk: { radius: 0.035, bark: 'jungle' }, spray: 'jungle', clumps: 9, clump: 0.8, cards: 8, card: 0.62, flat: 0.8, bush: true }, { reach: PLANT_REACH, shadow: true, low: true, sway: 0.02 }),
  species('fern', 0.17, 43, (g, d) => rosette(g, { seed: 1, leaves: 15, long: 1.15, wide: 0.42, spray: 'fern', lift: [0.25, 1.15], droop: 0.46, fold: -0.06 }, d), { reach: [16, 34, 260], shadow: true, low: true, sway: 0.03 }),
  species('banana', 0.42, 45, (g, d) => rosette(g, { seed: 2, leaves: 9, long: 1.7, wide: 0.36, spray: 'banana', lift: [0.55, 1.4], droop: 0.42, stalk: 0.7, fold: 0.1 }, d), { reach: PLANT_REACH, shadow: true, low: true, sway: 0.03 }),
  species('bamboo', 0.92, 47, (g, d) => bamboo(g, { seed: 3, tall: 4.6, canes: 9, spread: 0.55 }, d), { reach: [6, 16, 110], shadow: true, sway: 0.022 }),
  species('palmetto', 0.3, 49, (g, d) => rosette(g, { seed: 5, leaves: 12, long: 1.6, wide: 0.5, spray: 'palm', lift: [0.3, 1.25], droop: 0.42, fold: -0.08 }, d), { reach: PLANT_REACH, shadow: true, low: true, sway: 0.03 }),
  // A young tree, all stalk and big leaves, and the seedlings that come up through the dead leaves.
  broad('sapling', 0.72, { seed: 53, tall: 3.4, crown: { width: 1.5, depth: 2.7 }, trunk: { radius: 0.03, bark: 'jungle', lean: 0.09, flare: 0.2 }, spray: 'jungle', clumps: 8, clump: 0.7, cards: 4, card: 0.8, flat: 0, rise: 0.06, tint: 0xd8f0b0 }, { reach: [8, 22, 110], low: true, sway: 0.03 }),
  species('seedling', 0.13, 55, (g, d) => rosette(g, { seed: 7, leaves: 7, long: 0.62, wide: 0.95, spray: 'jungle', lift: [0.1, 1.2], droop: 0.35, tint: 0xd4eca8 }, d), { reach: [14, 44, 320], shadow: false, sway: 0.03 }),
];

/** Hedgerow and garden bushes, reeds and rough grass, for open country. */
export const HEDGEROW: Species[] = [
  broad('hawthorn', 1, { seed: 61, tall: 2.6, crown: { width: 2.9, depth: 2.5 }, trunk: { radius: 0.05, bark: 'oak' }, spray: 'birch', clumps: 12, clump: 1.1, cards: 10, card: 0.8, flat: 0.8, bush: true, tint: 0xb8d090 }, { reach: PLANT_REACH, sway: 0.012 }),
  // A stretch of field hedge, three metres of it along X: they stand in lines (see Fields.ts), and are seen from a long way off.
  species('hedgerow', 1, 67, (g, d) => {
    for (const [i, x] of [-1.05, 0, 1.05].entries()) g.at(x, 0, 0, () => leafy(g, { seed: 67 + i, tall: i === 1 ? 2 : 1.85, crown: { width: 2.2, depth: 2.3 }, trunk: { radius: 0.04, bark: 'oak' }, spray: 'birch', clumps: 9, clump: 1, cards: 8, card: 0.78, flat: 0.45, bush: true, tint: 0xa3bd7c }, d));
  }, { reach: [9, 22, 900], sway: 0.01 }),
  species('reeds', 1, 63, (g, d) => tuft(g, { seed: 1, tall: 1.8, wide: 1.1, cards: 6, spray: 'reed' }, d), { snow: 0.3, reach: PLANT_REACH, shadow: false, sway: 0.05 }),
  species('tussock', 1, 65, (g, d) => tuft(g, { seed: 2, tall: 0.6, wide: 0.8, cards: 5, spray: 'meadow' }, d), { snow: 0.4, reach: [16, 40, 120], shadow: false, sway: 0.06 }),
];

/** A length of garden or farm hedge, `HEDGE.long` metres of it (stretch it to fit). */
export const HEDGE = { long: 2.4, tall: 1.5, thick: 0.9 };
export const HEDGE_PIECE: Species = {
  name: 'hedge',
  height: HEDGE.tall,
  reach: [13, 42, 42],
  shadow: false,
  sway: 0.002,
  solid: true,
  build(detail) {
    const g = new Grower(71);
    hedge(g, { seed: 71, ...HEDGE, spray: 'birch', tint: 0xd6eca6 }, detail);
    return g.finish(1, 1); // (built to size)
  },
};
