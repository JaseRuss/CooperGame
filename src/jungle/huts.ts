import * as THREE from 'three';
import { canvasCloth, matting, straw, thatch, timber } from '../look/aged';
import { PartBuilder } from '../utils/modelKit';
import { plastic, shade } from '../utils/plastic';
import { mulberry32 } from '../utils/rng';
import { bagWall, crate, drum, lantern, shell } from '../world/stores';

/**
 * The jungle's huts, built the way they are in the villages of South-East Asia: a floor on stilts,
 * bamboo posts, walls of woven matting, and a steep roof thatched with palm leaf that comes well
 * down over the walls. And the ammunition dump, which is that roof over a floor stacked with
 * shells. Each stands on y 0 with its middle at the origin and its front to +Z.
 */

const BAMBOO = 0xa88e52;
const PALM = 0x8a7650;
const FLOOR = 0x8a6b45;

const poles = new Map<string, THREE.BufferGeometry>();
/** A length of bamboo standing up along Y, its middle at the origin, with a ring at every joint. */
function pole(long: number, r: number): THREE.BufferGeometry {
  const key = `${long.toFixed(1)}|${r.toFixed(3)}`;
  let g = poles.get(key);
  if (g) return g;
  const profile: THREE.Vector2[] = [new THREE.Vector2(0, -long / 2), new THREE.Vector2(r, -long / 2)];
  for (let y = -long / 2 + 0.22; y < long / 2 - 0.1; y += 0.38) {
    profile.push(new THREE.Vector2(r * 0.97, y - 0.025), new THREE.Vector2(r * 1.13, y - 0.006), new THREE.Vector2(r * 1.1, y + 0.008), new THREE.Vector2(r, y + 0.03));
  }
  profile.push(new THREE.Vector2(r, long / 2), new THREE.Vector2(0, long / 2));
  g = new THREE.LatheGeometry(profile, 8);
  poles.set(key, g);
  return g;
}

const Y = new THREE.Vector3(0, 1, 0);
function bamboo(p: PartBuilder, a: THREE.Vector3, b: THREE.Vector3, r: number, color = BAMBOO): void {
  const long = a.distanceTo(b);
  const q = new THREE.Quaternion().setFromUnitVectors(Y, b.clone().sub(a).normalize());
  p.addMatrix(pole(Math.ceil(long * 5) / 5, r), timber(color), new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, long / (Math.ceil(long * 5) / 5), 1)));
}

/** The lanterns are out (it's daytime): old glass with a bit of soot in it. */
const GLASS = new THREE.MeshPhysicalMaterial({ color: 0xc9b98a, roughness: 0.15, clearcoat: 1 });

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

interface RoofLook {
  /** From end to end of the ridge, and out from under it to each eave. */
  long: number;
  out: number;
  eave: number;
  ridge: number;
}

/**
 * A roof of palm leaf: courses lapping down each slope, every one with a ragged edge, a shaggy
 * fringe along the eaves, and a roll of thatch along the ridge pinned down with crossed sticks.
 */
function palmRoof(p: PartBuilder, look: RoofLook, rng: () => number): void {
  const { long, out, eave, ridge } = look;
  const palm = thatch(PALM);
  const fringe = straw(shade(PALM, 0.85));
  const slope = Math.hypot(out, ridge - eave);
  const nx = (ridge - eave) / slope; // how far out and up its face points
  const ny = out / slope;
  const COURSES = Math.max(5, Math.round(slope / 0.5));
  const columns = Math.round(long / 0.13);
  for (const s of [-1, 1]) {
    // A point on the slope: `x` along it, `d` metres down from the ridge, `lift` off its face. It sags between the rafters, and curls down at the eave.
    const spot = (x: number, d: number, lift: number) => {
      const t = d / slope;
      const sag = 0.09 * Math.sin(Math.PI * Math.min(1, t)) * (0.6 + 0.4 * Math.cos((x / long) * Math.PI * 2)) + 0.1 * Math.max(0, t - 0.86);
      return v(x, ridge - (ridge - eave) * t + ny * lift - sag, s * (out * t + nx * lift));
    };
    const position: number[] = [];
    const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
      for (const q of s > 0 ? [a, b, c] : [a, c, b]) position.push(q.x, q.y, q.z);
    };
    for (let k = 0; k < COURSES; k++) {
      const from = (k / COURSES) * slope;
      const to = ((k + 1) / COURSES) * slope;
      let top: THREE.Vector3 | null = null;
      let low: THREE.Vector3 | null = null;
      for (let i = 0; i <= columns; i++) {
        const x = (i / columns - 0.5) * long * (1 + 0.02 * (k / COURSES)) + (i > 0 && i < columns ? (rng() - 0.5) * 0.05 : 0);
        const a = spot(x, Math.max(0, from - 0.12), 0.015);
        const b = spot(x, to + 0.05 + rng() * 0.15 + (i % 2) * 0.07, 0.075 + rng() * 0.045);
        if (top && low) {
          tri(top, low, b);
          tri(top, b, a);
        }
        [top, low] = [a, b];
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.computeVertexNormals();
    // (Its own faces' normals make it glitter: mostly the slope's.)
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) {
      const q = v(n.getX(i), n.getY(i), n.getZ(i)).multiplyScalar(0.45).add(v(0, ny, s * nx)).normalize();
      n.setXYZ(i, q.x, q.y, q.z);
    }
    p.add(g, palm);
    // What you see from underneath, and rafters and battens to hold it up.
    const under = new THREE.PlaneGeometry(long * 0.985, slope * 0.99, 1, 1).rotateX(Math.PI / 2);
    p.add(under, fringe, 0, (ridge + eave) / 2 - 0.12, (s * out) / 2, s * Math.atan2(ridge - eave, out));
    const rafters = Math.max(3, Math.round(long / 1.3));
    for (let i = 0; i < rafters; i++) {
      const x = ((i + 0.5) / rafters - 0.5) * long * 0.97;
      bamboo(p, v(x, ridge - 0.12, 0), v(x, eave - 0.14, s * out * 0.985), 0.035, 0x927a48);
    }
    for (const t of [0.35, 0.7, 0.97]) bamboo(p, v(-long / 2, ridge - (ridge - eave) * t - 0.1, s * out * t), v(long / 2, ridge - (ridge - eave) * t - 0.1, s * out * t), 0.03, 0x927a48);
    // The fringe: leaves hanging down past the eave, and out over the ends.
    const hair: number[] = [];
    const strand = (at: THREE.Vector3, along: THREE.Vector3, down: THREE.Vector3) => {
      const [a, b, c] = [at.clone().sub(along), at.clone().add(along), at.clone().add(down)];
      for (const q of [a, b, c, a, c, b]) hair.push(q.x, q.y, q.z);
    };
    for (let x = -long / 2; x < long / 2; x += 0.045) {
      strand(spot(x, slope * (0.97 + rng() * 0.05), 0.02 + rng() * 0.07), v(0.022 + rng() * 0.02, 0, 0), v((rng() - 0.5) * 0.14, -0.2 - rng() * 0.26, s * (0.05 + rng() * 0.13)));
    }
    for (const e of [-1, 1]) for (let d = 0.1; d < slope; d += 0.05) {
      strand(spot((e * long) / 2, d, 0.02 + rng() * 0.06), v(0, (-(ridge - eave) / slope) * 0.03, (s * out * 0.03) / slope), v(e * (0.05 + rng() * 0.14), -0.1 - rng() * 0.16, s * rng() * 0.08));
    }
    const h = new THREE.BufferGeometry();
    h.setAttribute('position', new THREE.Float32BufferAttribute(hair, 3));
    h.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(hair.length).map((_, i) => (i % 3 === 1 ? ny : i % 3 === 2 ? s * nx : 0)), 3));
    p.add(h, fringe);
  }
  // The ridge.
  const cap = new THREE.CylinderGeometry(0.2, 0.2, long + 0.12, 10, Math.round(long / 0.4), true).rotateZ(Math.PI / 2);
  const at = cap.attributes.position;
  for (let i = 0; i < at.count; i++) at.setXYZ(i, at.getX(i), at.getY(i) * (0.9 + rng() * 0.2), at.getZ(i) * (1.25 + rng() * 0.25));
  p.add(cap, palm, 0, ridge + 0.02, 0);
  for (let x = -long / 2 + 0.35; x < long / 2; x += 1.05) {
    for (const s of [-1, 1]) bamboo(p, v(x + s * 0.03, ridge + 0.5, -s * 0.2), v(x + s * 0.03, ridge - 0.28, s * 0.46), 0.022, 0x7a6438);
  }
}

export interface HutLook {
  /** Its floor, across the front and front to back. */
  wide: number;
  deep: number;
  floor: number;
  /** Up from the floor to the eaves, and to the ridge. */
  wall: number;
  ridge: number;
  /** Walls all round, up to the waist, or none. */
  walls: 'full' | 'low' | 'none';
  /** How far the floor and the roof stand out in front of the front wall. */
  porch?: number;
  seed: number;
}

/** A hut on stilts, its ridge along X. */
export function hut(look: HutLook): THREE.Group {
  const { wide, deep, floor, wall, ridge, walls, porch = 0, seed } = look;
  const rng = mulberry32(seed);
  const p = new PartBuilder();
  const board = timber(FLOOR);
  const mat = matting(0xa58d58);
  const dark = timber(shade(FLOOR, 0.6));
  const [hx, hz] = [wide / 2, deep / 2];
  const front = hz - porch;
  const eave = floor + wall;

  // Posts: every corner, one midway, and a row along the porch, each on a flat stone.
  const rows = porch ? [-hz + 0.12, front, hz - 0.12] : [-hz + 0.12, hz - 0.12];
  for (const z of rows) for (const x of [-hx + 0.12, 0, hx - 0.12]) {
    if (x === 0 && z === hz - 0.12) continue; // (where the ladder is)
    bamboo(p, v(x, -0.1, z), v(x, eave + (1 - Math.abs(z) / hz) * (ridge - wall) * 0.3, z), 0.075);
    p.add(new THREE.CylinderGeometry(0.2, 0.26, 0.12, 9), plastic(0x6e6c64), x, 0.03, z);
  }
  // The floor: beams, and boards laid across them.
  for (const z of [-hz + 0.2, 0, hz - 0.2]) bamboo(p, v(-hx - 0.15, floor - 0.14, z), v(hx + 0.15, floor - 0.14, z), 0.07);
  const boards = Math.round(wide / 0.19);
  for (let i = 0; i < boards; i++) {
    const over = (rng() - 0.5) * 0.12;
    p.add(new THREE.BoxGeometry(wide / boards - 0.014, 0.05, deep + 0.1), i % 3 ? board : dark, ((i + 0.5) / boards - 0.5) * wide, floor - 0.035 - (i % 3 === 0 ? 0.004 : 0), over);
  }
  // Plates along the tops of the posts.
  for (const z of rows) bamboo(p, v(-hx - 0.25, eave, z), v(hx + 0.25, eave, z), 0.06);
  for (const x of [-hx + 0.12, hx - 0.12]) bamboo(p, v(x, eave + 0.05, -hz - 0.2), v(x, eave + 0.05, hz + 0.2), 0.055);

  // Walls: panels of matting, each edged with split bamboo.
  const panel = (a: THREE.Vector3, b: THREE.Vector3, low: number, high: number) => {
    const long = a.distanceTo(b);
    const yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    p.add(new THREE.BoxGeometry(long, high - low, 0.035), mat, mid.x, (low + high) / 2, mid.z, 0, yaw);
    for (const y of [low + 0.03, high - 0.03, ...(high - low > 1.2 ? [(low + high) / 2] : [])]) {
      bamboo(p, v(a.x, y, a.z).add(v(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(0.03)), v(b.x, y, b.z).add(v(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(0.03)), 0.022);
    }
    for (const q of [a, b]) bamboo(p, v(q.x, low, q.z), v(q.x, high, q.z), 0.028);
  };
  const [L, R, B, F] = [-hx + 0.12, hx - 0.12, -hz + 0.12, front - (porch ? 0 : 0.12)];
  if (walls === 'low') {
    const rail = floor + 0.92;
    panel(v(R, 0, B), v(L, 0, B), floor, rail);
    panel(v(L, 0, B), v(L, 0, F), floor, rail);
    panel(v(R, 0, F), v(R, 0, B), floor, rail);
    for (const s of [-1, 1]) panel(v(s < 0 ? L : 0.75, 0, F), v(s < 0 ? -0.75 : R, 0, F), floor, rail);
  } else if (walls === 'full') {
    // A window in each side and the back, with its shutter propped open.
    const pierced = (a: THREE.Vector3, b: THREE.Vector3) => {
      const long = a.distanceTo(b);
      const way = b.clone().sub(a).normalize();
      const face = v(-way.z, 0, way.x).multiplyScalar(-1);
      const w = 0.55;
      const [m0, m1] = [a.clone().addScaledVector(way, long / 2 - w), a.clone().addScaledVector(way, long / 2 + w)];
      const [sill, lintel] = [floor + 0.85, floor + 1.7];
      panel(a, m0, floor, eave);
      panel(m1, b, floor, eave);
      panel(m0, m1, floor, sill);
      panel(m0, m1, lintel, eave);
      const yaw = Math.atan2(-way.z, way.x);
      const hinge = m0.clone().add(m1).multiplyScalar(0.5).setY(lintel);
      const shut = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.95, yaw, 0, 'YXZ')).setPosition(hinge);
      p.addMatrix(new THREE.BoxGeometry(w * 2 + 0.1, 0.92, 0.03).translate(0, -0.46, 0.03), mat, shut);
      for (const [x, y] of [[0, -0.03], [0, -0.88]]) p.addMatrix(new THREE.CylinderGeometry(0.022, 0.022, w * 2 + 0.12, 6).rotateZ(Math.PI / 2).translate(x, y, 0.05), timber(BAMBOO), shut);
      const tip = v(0.3, -0.86, 0.03).applyMatrix4(shut);
      bamboo(p, hinge.clone().addScaledVector(way, 0.3).setY(sill).addScaledVector(face, 0.03), tip, 0.016);
    };
    pierced(v(R, 0, B), v(L, 0, B));
    pierced(v(L, 0, B), v(L, 0, F));
    pierced(v(R, 0, F), v(R, 0, B));
    // The door in the front, with a blanket hung across half of it.
    const door = 0.5;
    panel(v(L, 0, F), v(-door, 0, F), floor, eave);
    panel(v(door, 0, F), v(R, 0, F), floor, eave);
    panel(v(-door, 0, F), v(door, 0, F), floor + 1.95, eave);
    const cloth = new THREE.PlaneGeometry(0.72, 1.8, 18, 8);
    const at = cloth.attributes.position;
    for (let i = 0; i < at.count; i++) {
      const down = 0.5 - at.getY(i) / 1.8;
      at.setXYZ(i, at.getX(i) * (1 - 0.32 * down) - 0.1 * down, at.getY(i), Math.sin(at.getX(i) * 32) * (0.022 + 0.03 * down));
    }
    cloth.computeVertexNormals();
    p.add(cloth, canvasCloth(0x7c6f54), -0.14, floor + 1.04, F + 0.01);
    bamboo(p, v(-door - 0.1, floor + 1.95, F + 0.04), v(door + 0.1, floor + 1.95, F + 0.04), 0.022);
  }
  // The gables: matting up under the roof, set back from the thatch.
  const roofLong = wide + 1.1;
  const out = hz + 0.55;
  const top = floor + ridge;
  const low = eave - ((top - eave) * 0.55) / hz;
  if (walls !== 'none') {
    for (const s of [-1, 1]) {
      const tri = new THREE.BufferGeometry();
      const pts = [v(0, eave, hz - 0.1), v(0, eave, -hz + 0.1), v(0, top - 0.2, 0)];
      const both = [pts[0], pts[1], pts[2], pts[0], pts[2], pts[1]];
      tri.setAttribute('position', new THREE.Float32BufferAttribute(both.flatMap((q) => [q.x, q.y, q.z]), 3));
      tri.computeVertexNormals();
      p.add(tri, mat, s * (hx - 0.1), 0, 0);
      bamboo(p, v(s * (hx - 0.07), eave, 0), v(s * (hx - 0.07), top - 0.15, 0), 0.03);
    }
  }
  palmRoof(p, { long: roofLong, out, eave: low, ridge: top }, rng);

  // A ladder up to the floor, and what's been left about.
  const step = hz + 0.05;
  for (const s of [-1, 1]) bamboo(p, v(s * 0.38, -0.05, step + 0.42), v(s * 0.38, floor + 0.12, step), 0.045);
  const rungs = Math.max(2, Math.round(floor / 0.26));
  for (let i = 1; i <= rungs; i++) {
    const t = i / (rungs + 0.4);
    bamboo(p, v(-0.46, floor * t, step + 0.42 * (1 - t)), v(0.46, floor * t, step + 0.42 * (1 - t)), 0.032);
  }
  jar(p, hx - 0.5, floor, porch ? hz - 0.45 : 0.4, 0.62);
  jar(p, -hx - 0.55, 0, hz - 0.8, 0.75);
  if (walls === 'none' || walls === 'low') {
    // A table and benches for whoever's off watch.
    p.add(new THREE.BoxGeometry(1.9, 0.05, 0.85), board, 0.2, floor + 0.74, -0.5);
    for (const [x, z] of [[-0.6, -0.8], [1, -0.8], [-0.6, -0.2], [1, -0.2]]) bamboo(p, v(x, floor, z), v(x, floor + 0.72, z), 0.035);
    for (const z of [-1.25, 0.25]) p.add(new THREE.BoxGeometry(1.8, 0.05, 0.28), board, 0.2, floor + 0.42, z).add(new THREE.BoxGeometry(1.5, 0.38, 0.05), dark, 0.2, floor + 0.21, z);
    crate(p, -hx + 0.75, floor, -hz + 0.7, 0.9, 0.5, 0.6, 0.1, seed);
  } else crate(p, -hx + 0.65, porch ? floor : 0, porch ? hz - 0.5 : hz + 0.6, 0.85, 0.5, 0.55, 0.25, seed);
  lantern(p, porch || walls !== 'full' ? 0.85 : 0.8, eave - 0.08, hz - 0.1, GLASS);

  const g = new THREE.Group();
  p.buildInto(g);
  return g;
}

/** A big clay water jar. */
function jar(p: PartBuilder, x: number, y: number, z: number, tall: number): void {
  const profile = ([[0, 0], [0.22, 0], [0.34, 0.2], [0.4, 0.45], [0.36, 0.7], [0.24, 0.88], [0.25, 0.97], [0.28, 1], [0.2, 0.99], [0.18, 0.9], [0, 0.86]] as [number, number][]).map(([r, h]) => new THREE.Vector2(r * tall, h * tall));
  p.add(new THREE.LatheGeometry(profile, 16), plastic(0x6b3d26), x, y, z);
}

/**
 * The ammunition dump: a thatched roof on posts over duckboards, with boxes of shells stacked up
 * under it, more of them standing in rows along the front, fuel at the back, and sandbags round
 * three sides.
 */
export function ammoDump(color: number): THREE.Group {
  const rng = mulberry32(4711);
  const p = new PartBuilder();
  const [hx, hz] = [3.3, 2.9];
  const eave = 2.6;
  for (const z of [-hz, 0, hz]) for (const x of [-hx, hx]) bamboo(p, v(x, -0.1, z), v(x, eave + (z ? 0.1 : 1.5), z), 0.085);
  for (const z of [-hz, hz]) bamboo(p, v(-hx - 0.4, eave + 0.05, z), v(hx + 0.4, eave + 0.05, z), 0.065);
  for (const x of [-hx, hx]) bamboo(p, v(x, eave + 0.1, -hz - 0.3), v(x, eave + 0.1, hz + 0.3), 0.06);
  palmRoof(p, { long: hx * 2 + 1.3, out: hz + 0.8, eave: eave - 0.32, ridge: 4.5 }, rng);
  // Duckboards to keep the wet out.
  for (let i = 0; i < 26; i++) p.add(new THREE.BoxGeometry(0.21, 0.04, hz * 2 - 0.3), timber(i % 4 ? 0x7d6342 : 0x6a5236), -hx + 0.3 + i * 0.24, 0.13, 0);
  for (const z of [-2, 0, 2]) p.add(new THREE.BoxGeometry(hx * 2 - 0.2, 0.1, 0.14), timber(0x5a4630), 0, 0.06, z);
  // Boxes, in stacks of different heights with an aisle up the middle.
  let n = 0;
  for (const [x, z, high] of [[-2.35, -1.9, 4], [-1.15, -1.9, 3], [1.35, -1.9, 4], [2.5, -1.9, 3], [-2.4, -0.75, 3], [-1.2, -0.7, 2], [1.4, -0.75, 3], [2.55, -0.75, 4], [-2.35, 0.4, 2], [2.5, 0.4, 2]]) {
    for (let k = 0; k < high; k++) crate(p, x + (rng() - 0.5) * 0.06, 0.15 + k * 0.56, z + (rng() - 0.5) * 0.06, 1.08, 0.5, 0.98, (rng() - 0.5) * 0.08, ++n % 4, k % 2 ? 0x9c7b4e : 0x8f7146);
  }
  crate(p, -1.1, 0.15, 0.5, 1.08, 0.5, 0.8, 0.3, 0);
  // Shells standing in rows along the front, and three on the box.
  for (let i = 0; i < 14; i++) for (const row of [0, 1]) if (Math.abs(i - 6.5) > 1.5) shell(p, -2.65 + i * 0.41, 0.15, 1.45 + row * 0.42, 1.05);
  for (let i = 0; i < 3; i++) shell(p, -1.4 + i * 0.3, 0.7, 0.45 + (i % 2) * 0.12, 0.8);
  for (const [x, z] of [[-0.35, -2.1], [0.35, -2.2], [0, -1.45]]) drum(p, x, 0.15, z, 1.02, 0x9c2f24, x * 3);
  // Sandbags round the back and sides, and a bit of the front.
  const [bx, bz] = [hx + 0.55, hz + 0.45];
  const run = (a: THREE.Vector3, b: THREE.Vector3, rows: number, seed: number) => bagWall(p, (t) => a.clone().lerp(b, t), a.distanceTo(b), rows, seed);
  run(v(bx, 0, -bz), v(-bx, 0, -bz), 4, 1);
  for (const s of [-1, 1]) {
    run(v(s * bx, 0, s < 0 ? -bz : bz), v(s * bx, 0, s < 0 ? bz : -bz), 4, 2 + s);
    run(v(s < 0 ? -bx : 1.7, 0, bz), v(s < 0 ? -1.7 : bx, 0, bz), 3, 6 + s);
  }
  // The army's colour on a board over the way in.
  p.add(new THREE.BoxGeometry(1.7, 0.42, 0.05), plastic(color), 0, eave - 0.42, hz + 0.16);
  for (const s of [-1, 1]) p.beam(v(s * 0.7, eave + 0.05, hz + 0.08), v(s * 0.7, eave - 0.22, hz + 0.16), 0.02, timber(BAMBOO));
  lantern(p, 0, eave + 0.35, 0.9, GLASS);
  const g = new THREE.Group();
  p.buildInto(g);
  return g;
}
