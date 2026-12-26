import * as THREE from 'three';
import type { PartBuilder } from '../utils/modelKit';
import { ball, limb, shape, sweep, v3, type Ring, type V } from './armyMen';

/**
 * The knights mission's dragon, sculpted like the best of the plastic ones: an arched neck and a
 * deep chest covered in rows of overlapping scales, curved plates all down the belly, a sail of
 * spines along the back, muscled legs with hooked claws, bat wings billowing between their finger
 * bones, and a long-jawed head with ridged horns, slit eyes and far too many teeth.
 *
 * It's about as big as the gunship it stands in for (KnightModels.ts puts the pieces together).
 * Everything faces -Z.
 */

/** What each part of it is made of. */
export interface DragonSkin {
  scales: THREE.Material;
  /** The spines and brows, a darker shade. */
  dark: THREE.Material;
  belly: THREE.Material;
  claw: THREE.Material;
}

/** The line its body follows from the top of its neck to the root of its tail: middle, half-width, half-height. */
const SPINE: Ring[] = [
  [v3(0, 2.3, -5.75), 0.5, 0.52], [v3(0, 2.2, -5.2), 0.52, 0.56], [v3(0, 1.85, -4.5), 0.58, 0.66], [v3(0, 1.36, -3.8), 0.74, 0.86], [v3(0, 0.96, -3.05), 1.04, 1.14],
  [v3(0, 0.68, -2.2), 1.36, 1.38], [v3(0, 0.5, -1.2), 1.48, 1.46], [v3(0, 0.4, 0), 1.42, 1.34], [v3(0, 0.38, 1.1), 1.22, 1.12], [v3(0, 0.44, 2.1), 1.12, 1.0],
  [v3(0, 0.52, 3.0), 0.86, 0.8], [v3(0, 0.56, 3.8), 0.64, 0.6],
];
const TAIL: Ring[] = [
  [v3(0, 0, -0.35), 0.7, 0.66], [v3(0, 0, 0.4), 0.6, 0.56], [v3(0, 0.06, 1.5), 0.46, 0.43], [v3(0, 0.18, 2.7), 0.35, 0.33], [v3(0, 0.36, 3.9), 0.26, 0.25],
  [v3(0, 0.58, 5.1), 0.18, 0.175], [v3(0, 0.84, 6.2), 0.115, 0.115], [v3(0, 1.0, 6.9), 0.075, 0.075],
];

/** A line of rings read as a smooth tube: where its surface is `t` along it (0 to 1) and `a` round it (0 is the top, going to the right). */
function tube(rings: Ring[]): (t: number, a: number, out?: number) => { at: V; normal: V; along: V } {
  const path = new THREE.CatmullRomCurve3(rings.map(([p]) => p));
  const sizeAt = (t: number, k: 1 | 2) => {
    const f = THREE.MathUtils.clamp(t, 0, 1) * (rings.length - 1);
    const i = Math.min(rings.length - 2, Math.floor(f));
    return THREE.MathUtils.lerp(rings[i][k] ?? rings[i][1], rings[i + 1][k] ?? rings[i + 1][1], f - i);
  };
  return (t, a, out = 0) => {
    const at = path.getPoint(THREE.MathUtils.clamp(t, 0, 1));
    const along = path.getTangent(THREE.MathUtils.clamp(t, 0, 1));
    const up = v3(0, 1, 0).addScaledVector(along, -along.y).normalize();
    const [w, h] = [sizeAt(t, 1), sizeAt(t, 2)];
    const normal = up.clone().multiplyScalar(Math.cos(a) * w).add(v3(Math.sin(a) * h, 0, 0)).normalize();
    return { at: at.add(v3(Math.sin(a) * (w + out), 0, 0)).addScaledVector(up, Math.cos(a) * (h + out)), normal, along };
  };
}

/** Rows of scales over the top and sides of a tube: each a little keeled shield, tucked under the one in front and lifting at its tip. */
function scaly(rings: Ring[], from: number, to: number, size: number, reach = 1.95, shrink = 0): THREE.BufferGeometry {
  const on = tube(rings);
  const length = new THREE.CatmullRomCurve3(rings.map(([p]) => p)).getLength();
  const pos: number[] = [];
  const tri = (a: V, b: V, c: V) => [a, c, b].forEach((q) => pos.push(q.x, q.y, q.z));
  let t = from;
  for (let row = 0; t < to; row++) {
    const s = size * (1 - shrink * t);
    const round = tubeSize(rings, t);
    const step = (s * 0.92) / round;
    for (let k = -Math.floor(reach / step); k <= reach / step; k++) {
      const a = (k + (row % 2) * 0.5) * step;
      if (Math.abs(a) > reach) continue;
      const { at, normal, along } = on(t, a);
      const across = normal.clone().cross(along).normalize();
      const p = (x: number, z: number, y: number) => at.clone().addScaledVector(across, x * s).addScaledVector(along, z * s).addScaledVector(normal, y * s);
      const [f, fl, fr, l, r, tip, keel] = [p(0, -0.3, 0.05), p(-0.4, -0.25, -0.05), p(0.4, -0.25, -0.05), p(-0.46, 0.25, 0.02), p(0.46, 0.25, 0.02), p(0, 0.86, 0.13), p(0, 0.3, 0.17)];
      tri(fl, f, keel); tri(f, fr, keel);
      tri(l, fl, keel); tri(fr, r, keel);
      tri(tip, l, keel); tri(r, tip, keel);
    }
    t += (s * 0.72) / length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}
const tubeSize = (rings: Ring[], t: number) => {
  const f = THREE.MathUtils.clamp(t, 0, 1) * (rings.length - 1);
  const i = Math.min(rings.length - 2, Math.floor(f));
  return THREE.MathUtils.lerp(rings[i][1], rings[i + 1][1], f - i);
};

/** Broad plates across the underside of a tube, each lapping over the one behind. */
function plates(rings: Ring[], from: number, to: number, count: number, half = 0.85): THREE.BufferGeometry[] {
  const on = tube(rings);
  const length = new THREE.CatmullRomCurve3(rings.map(([p]) => p)).getLength();
  const wide = (((to - from) * length) / count) * 0.68;
  return Array.from({ length: count }, (_, i) => {
    const t = from + ((to - from) * (i + 0.5)) / count;
    const across: Ring[] = [-1, -0.7, -0.35, 0, 0.35, 0.7, 1].map((k) => [on(t + Math.abs(k) * 0.012, Math.PI + k * half, 0.02 - Math.abs(k) ** 3 * 0.05).at, wide * (1 - 0.35 * Math.abs(k) ** 3), 0.045 + wide * 0.12]);
    return sweep(across, 6, on(t, Math.PI).along, [0.4, 0.4], 2.4);
  });
}

/** A blade of the sail along its back, swept backwards. */
function spine(at: V, along: V, tall: number): THREE.BufferGeometry {
  const up = v3(0, 1, 0).addScaledVector(along, -along.y).normalize();
  const p = (z: number, y: number) => at.clone().addScaledVector(along, z * tall).addScaledVector(up, y * tall);
  return sweep([[p(0, -0.15), 0.085 * tall + 0.03, 0.42 * tall], [p(0.1, 0.25), 0.07 * tall + 0.02, 0.31 * tall], [p(0.32, 0.62), 0.045 * tall + 0.01, 0.17 * tall], [p(0.66, 0.96), 0.014, 0.035 * tall]], 7, v3(1, 0, 0), [0, 0.6]);
}

/** A hooked claw from `root`, pointing `way` and curling down. */
const talon = (root: V, way: V, long: number, thick: number): THREE.BufferGeometry =>
  sweep([[root, thick, thick], [root.clone().addScaledVector(way, long * 0.45).add(v3(0, long * 0.07, 0)), thick * 0.75], [root.clone().addScaledVector(way, long * 0.85).add(v3(0, -long * 0.1, 0)), thick * 0.4], [root.clone().addScaledVector(way, long).add(v3(0, -long * 0.32, 0)), thick * 0.08]], 6, v3(1, 0, 0), [0.4, 0.5]);

/** A leg tucked up in flight. `s` is which side it's on. */
function leg(p: PartBuilder, skin: DragonSkin, s: number, back: boolean): void {
  const X = (x: number, y: number, z: number) => v3(s * x, y, z);
  const [hip, thigh, knee, shin, heel, sole] = back
    ? [X(0.82, 0.2, 1.75), X(1.22, -0.22, 1.5), X(1.34, -0.82, 1.18), X(1.3, -1.06, 1.85), X(1.24, -1.22, 2.5), X(1.2, -1.5, 2.72)]
    : [X(1.0, 0.1, -1.95), X(1.3, -0.35, -1.7), X(1.36, -0.92, -1.42), X(1.3, -1.14, -1.95), X(1.22, -1.3, -2.45), X(1.18, -1.52, -2.62)];
  const k = back ? 1 : 0.74;
  p.add(sweep([[hip, 0.62 * k, 0.74 * k], [thigh, 0.52 * k, 0.66 * k], [knee.clone().lerp(thigh, 0.25), 0.34 * k, 0.4 * k], [knee, 0.27 * k, 0.29 * k]], 12, v3(1, 0, 0), [0.7, 0.8]), skin.scales);
  p.add(sweep([[knee, 0.25 * k, 0.28 * k], [shin.clone().lerp(knee, 0.45), 0.27 * k, 0.3 * k], [shin.clone().lerp(heel, 0.4), 0.18 * k, 0.2 * k], [heel, 0.17 * k, 0.18 * k], [sole, 0.23 * k, 0.17 * k]], 10, v3(1, 0, 0), [0.8, 0.6]), skin.scales);
  // Scales on the outside of the thigh, a spur, and three toes spread in front.
  for (let i = 0; i < 9; i++) {
    const [row, col] = [Math.floor(i / 3), i % 3];
    const at = hip.clone().lerp(knee, 0.18 + row * 0.24).add(v3(s * (0.6 - row * 0.11) * k, 0.06, (col - 1 + (row % 2) * 0.4) * 0.34 * k));
    p.add(new THREE.OctahedronGeometry(0.24 * k), skin.scales, at.x, at.y, at.z, 0.35, 0, 0, 0.28, 1.25, 0.8);
  }
  p.add(sweep([[heel.clone().add(v3(0, 0.05, 0.05)), 0.09 * k], [heel.clone().add(v3(0, 0.14, back ? 0.34 : 0.28)), 0.02]], 6), skin.dark);
  for (const spread of [-0.5, 0, 0.5]) {
    const way = v3(Math.sin(spread), -0.35, (back ? 1 : -1) * Math.cos(spread)).normalize();
    const joint = sole.clone().addScaledVector(way, 0.34 * k);
    const end = joint.clone().addScaledVector(way, 0.22 * k).add(v3(0, -0.06, 0));
    p.add(sweep([[sole, 0.13 * k], [joint, 0.105 * k, 0.12 * k], [end, 0.08 * k]], 7, v3(1, 0, 0), [0.6, 0.8]), skin.scales);
    p.add(talon(end, way.clone().add(v3(0, -0.1, 0)).normalize(), 0.42 * k, 0.07 * k), skin.claw);
  }
}

/** The body, neck and legs. */
export function dragonBody(p: PartBuilder, skin: DragonSkin): void {
  const on = tube(SPINE);
  const smooth = Array.from({ length: 23 }, (_, i) => {
    const t = i / 22;
    const f = t * (SPINE.length - 1);
    const k = Math.min(SPINE.length - 2, Math.floor(f));
    const at = new THREE.CatmullRomCurve3(SPINE.map(([q]) => q)).getPoint(t);
    const size = (n: 1 | 2) => THREE.MathUtils.lerp(SPINE[k][n]!, SPINE[k + 1][n]!, f - k);
    return [at, size(1), size(2)] as Ring;
  });
  p.add(sweep(smooth, 22, v3(1, 0, 0), [0.4, 0.3], 2.1), skin.scales);
  p.add(scaly(SPINE, 0.03, 0.99, 0.42), skin.scales);
  for (const g of plates(SPINE, 0.0, 0.98, 21, 0.92)) p.add(g, skin.belly);
  for (let i = 0; i < 15; i++) {
    const t = 0.05 + (i / 15) * 0.94;
    const { at, along } = on(t, 0);
    p.add(spine(at, along, 0.44 + 0.42 * Math.sin(Math.PI * Math.min(1, t * 1.35 + 0.02)) ** 1.5), skin.dark);
  }
  for (const s of [-1, 1]) {
    // Shoulder blades, which the wings go on.
    p.add(sweep([[v3(s * 0.75, 1.0, -2.6), 0.4, 0.34], [v3(s * 0.98, 1.16, -1.6), 0.56, 0.46], [v3(s * 0.98, 0.9, -0.4), 0.4, 0.38], [v3(s * 0.9, 0.7, 0.5), 0.16, 0.16]], 10, v3(1, 0, 0), [0.8, 0.8]), skin.scales);
    leg(p, skin, s, false);
    leg(p, skin, s, true);
  }
}

/** The tail, from its root at 0. */
export function dragonTail(p: PartBuilder, skin: DragonSkin): void {
  const on = tube(TAIL);
  p.add(sweep(TAIL, 14, v3(1, 0, 0), [0.4, 0.5]), skin.scales);
  p.add(scaly(TAIL, 0.02, 0.86, 0.34, 1.9, 0.5), skin.scales);
  for (const g of plates(TAIL, 0.0, 0.86, 27, 1.0)) p.add(g, skin.belly);
  for (let i = 0; i < 9; i++) {
    const { at, along } = on(0.05 + i * 0.1, 0);
    p.add(spine(at, along, 0.5 - i * 0.036), skin.dark);
  }
  // The spade on the end: two barbed vanes either side of a rib.
  const vane = (s: number) => {
    const edge: [number, number][] = [[0.04, 6.7], [0.34, 6.95], [0.78, 7.55], [0.5, 7.5], [0.4, 7.85], [0.0, 8.75]];
    const pos: number[] = [];
    const index: number[] = [];
    edge.forEach(([x, z]) => {
      const y = 1.0 + (z - 6.9) * 0.12;
      pos.push(0, y + 0.075, z, s * x, y - 0.02, z, 0, y - 0.075, z);
    });
    for (let i = 0; i < edge.length - 1; i++) {
      const a = i * 3;
      index.push(...(s > 0 ? [a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5] : [a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4]));
    }
    return shape(pos, index);
  };
  for (const s of [-1, 1]) p.add(vane(s), skin.dark);
}

/**
 * A wing spreading along +X from the shoulder (mirrored with `s` = -1): the arm, four fingers, and
 * skin stretched between them that fills with air and is scalloped along its trailing edge.
 */
export function dragonWing(p: PartBuilder, bone: THREE.Material, skin: THREE.Material, claw: THREE.Material, s: number): void {
  const X = (x: number, y: number, z: number) => v3(s * x, y, z);
  const root = X(0, 0, 0);
  const elbow = X(2.7, 0.62, 1.0);
  const wrist = X(5.3, 0.95, -0.7);
  p.add(sweep([[root, 0.42, 0.36], [root.clone().lerp(elbow, 0.35).add(v3(0, 0.06, 0)), 0.36, 0.31], [root.clone().lerp(elbow, 0.8), 0.22, 0.2], [elbow, 0.24, 0.22]], 10, v3(0, 0, 1), [0.6, 0.8]), bone);
  p.add(sweep([[elbow, 0.21, 0.2], [elbow.clone().lerp(wrist, 0.3), 0.23, 0.2], [elbow.clone().lerp(wrist, 0.8), 0.14, 0.13], [wrist, 0.18, 0.17]], 9, v3(0, 0, 1), [0.8, 0.8]), bone);
  for (const [from, k] of [[0.2, 1], [0.45, 0.85], [0.7, 0.7]] as const) {
    const at = root.clone().lerp(elbow, from);
    p.add(sweep([[at.clone().add(v3(0, 0.2, -0.2)), 0.1 * k], [at.clone().add(v3(0, 0.42 * k + 0.1, -0.05)), 0.015]], 5), bone); // knobs along the arm
  }
  p.add(talon(wrist.clone().add(X(0.02, 0.1, -0.12)), X(0.35, 0.75, -0.6).normalize(), 0.75, 0.1), claw);
  // Each finger's a curve from the wrist; the last edge of the skin runs along the flank.
  const arc = (a: V, b: V, bow: V) => new THREE.QuadraticBezierCurve3(a, a.clone().lerp(b, 0.5).add(bow), b);
  const fingers = [
    arc(wrist, X(10.1, -0.1, 0.9), X(0.6, 0.6, -0.9)),
    arc(wrist, X(9.3, -0.35, 3.3), X(0.9, 0.62, -0.3)),
    arc(wrist, X(7.2, -0.45, 5.0), X(0.8, 0.62, 0.2)),
    arc(wrist, X(4.5, -0.35, 5.3), X(0.4, 0.55, 0.3)),
  ];
  fingers.forEach((f, i) => {
    const rings: Ring[] = [];
    for (let k = 0; k <= 8; k++) rings.push([f.getPoint(k / 8), (0.125 - 0.095 * (k / 8)) * (k === 4 ? 1.35 : 1) * (1 - i * 0.05)]);
    p.add(sweep(rings, 6, v3(0, 1, 0), [0.8, 1]), bone);
  });
  // The last finger to the flank: from the elbow side, down to the hip.
  const flank = arc(elbow, X(0.35, -0.35, 4.6), X(-0.7, -0.3, -0.4));
  const inner = arc(elbow, X(4.5, -0.35, 5.3), X(0.5, 0.35, 0.1));
  const NU = 6;
  const NV = 9;
  const panel = (a: THREE.Curve<V>, b: THREE.Curve<V>, belly: number, scallop: number) => {
    const pos: number[] = [];
    const index: number[] = [];
    const heart = a.getPoint(0).lerp(b.getPoint(0), 0.5);
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const u = i / NU;
      const v = j / NV;
      const q = a.getPoint(v).lerp(b.getPoint(v), u);
      const mid = Math.sin(Math.PI * u);
      // Nicked in towards the wrist between the fingertips, and blown up in the middle, with a few creases from the bone.
      q.lerp(heart, mid ** 0.8 * scallop * v ** 3);
      q.y += belly * mid * Math.sin(Math.PI * Math.min(1, v * 0.85 + 0.1)) + 0.035 * Math.sin(u * Math.PI * 4) * v;
      pos.push(q.x, q.y, q.z);
    }
    const row = NU + 1;
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const k = j * row + i;
      if (s > 0) index.push(k, k + row, k + 1, k + 1, k + row, k + row + 1);
      else index.push(k, k + 1, k + row, k + 1, k + row + 1, k + row);
    }
    p.add(shape(pos, index), skin);
  };
  panel(fingers[1], fingers[0], 0.42, 0.2);
  panel(fingers[2], fingers[1], 0.5, 0.2);
  panel(fingers[3], fingers[2], 0.5, 0.18);
  // Between the forearm and the last finger, then from the arm to the flank.
  panel(inner, fingers[3], 0.35, 0);
  panel(flank, inner, 0.55, 0.2);
  // In front of the elbow, a narrow web from the shoulder to the wrist; and behind it, to the body.
  panel(arc(root, wrist, X(0, 0.05, -1.0)), new Along(root, elbow, new THREE.LineCurve3(elbow, wrist)), 0.05, 0);
  panel(new THREE.LineCurve3(root, X(0.35, -0.35, 4.6)), new Along(root, elbow, flank), 0.12, 0);
}

/** From `a` through `b` and on along `rest`, which starts there. */
class Along extends THREE.Curve<V> {
  constructor(private readonly a: V, private readonly b: V, private readonly rest: THREE.Curve<V>) {
    super();
  }

  override getPoint(t: number): V {
    return t < 0.5 ? this.a.clone().lerp(this.b, t * 2) : this.rest.getPoint(t * 2 - 1);
  }
}

/** The head on a stub of neck, about its hinge, with its mouth open at the front (-Z). */
export function dragonHead(p: PartBuilder, skin: DragonSkin, eye: THREE.Material, pupil: THREE.Material, mouth: THREE.Material, glow: THREE.Material): void {
  const X = v3(1, 0, 0);
  // Skull and upper jaw.
  p.add(sweep([
    [v3(0, 0.0, 0.85), 0.38, 0.4], [v3(0, 0.14, 0.4), 0.52, 0.48], [v3(0, 0.22, -0.05), 0.57, 0.46], [v3(0, 0.2, -0.45), 0.49, 0.38], [v3(0, 0.1, -0.85), 0.37, 0.27],
    [v3(0, 0.05, -1.25), 0.33, 0.215], [v3(0, 0.05, -1.65), 0.34, 0.215], [v3(0, 0.03, -1.95), 0.3, 0.19], [v3(0, 0.0, -2.1), 0.21, 0.13],
  ], 16, X, [0.3, 0.5], 2.5), skin.scales);
  // Lower jaw, dropped open, with the inside of the mouth, a tongue, and fire down its throat.
  const jaw = (z: number) => -0.24 + z * 0.235;
  p.add(sweep([[v3(0, -0.1, 0.35), 0.4, 0.24], [v3(0, -0.27, -0.1), 0.41, 0.17], [v3(0, jaw(-0.7) - 0.07, -0.7), 0.32, 0.115], [v3(0, jaw(-1.3) - 0.05, -1.3), 0.27, 0.1], [v3(0, jaw(-1.75) - 0.02, -1.75), 0.24, 0.1], [v3(0, jaw(-1.92), -1.92), 0.15, 0.07]], 14, X, [0.4, 0.5], 2.5), skin.scales);
  p.add(sweep([[v3(0, -0.12, -0.2), 0.32, 0.07], [v3(0, -0.13, -0.85), 0.27, 0.05], [v3(0, -0.12, -1.8), 0.23, 0.05]], 10, X, [0.2, 0.3]), mouth); // palate
  p.add(sweep([[v3(0, -0.24, -0.2), 0.3, 0.06], [v3(0, jaw(-0.8) + 0.04, -0.8), 0.24, 0.05], [v3(0, jaw(-1.65) + 0.06, -1.65), 0.17, 0.05]], 10, X, [0.2, 0.3]), mouth);
  p.add(ball(0.2, v3(0, -0.2, -0.28), 1.3, 0.75, 1, 9), glow);
  p.add(sweep([[v3(0, -0.26, -0.45), 0.13, 0.05], [v3(0, -0.36, -1.0), 0.12, 0.045], [v3(0, -0.4, -1.5), 0.09, 0.035], [v3(0.01, -0.34, -1.8), 0.05, 0.025]], 8, X, [0.2, 0.2]), mouth);
  for (const s of [-1, 1]) p.add(limb(v3(0.01, -0.34, -1.8), v3(s * 0.08, -0.28, -2.02), 0.026, 0.3), mouth);
  for (const s of [-1, 1]) {
    // Teeth: fangs at the front, then smaller ones along the lip, on both jaws.
    const lip = (z: number) => (z < -1.8 ? 0.2 : z < -1.2 ? 0.27 : 0.27 + (z + 1.2) * 0.07);
    [[-1.98, 0.13], [-1.84, 0.27], [-1.66, 0.15], [-1.5, 0.12], [-1.35, 0.17], [-1.2, 0.12], [-1.06, 0.12], [-0.93, 0.1], [-0.8, 0.09]].forEach(([z, long]) =>
      p.add(sweep([[v3(s * lip(z), -0.05, z), long * 0.27], [v3(s * (lip(z) + 0.02), -0.12 - long * 0.5, z - 0.005), long * 0.19], [v3(s * lip(z), -0.12 - long, z + 0.02), 0.006]], 5, X, [0, 0.5]), skin.claw));
    [[-1.78, 0.2], [-1.6, 0.11], [-1.44, 0.13], [-1.28, 0.1], [-1.13, 0.12], [-0.98, 0.09]].forEach(([z, long]) =>
      p.add(sweep([[v3(s * (lip(z) - 0.055), jaw(z) + 0.01, z), long * 0.28], [v3(s * (lip(z) - 0.05), jaw(z) + 0.05 + long, z - 0.01), 0.006]], 5, X, [0, 0.5]), skin.claw));
    // Lips, a flared nostril, and a hooked brow over a slit eye.
    p.add(sweep([[v3(s * 0.2, -0.055, -2.05), 0.035], [v3(s * 0.31, -0.075, -1.75), 0.045], [v3(s * 0.31, -0.08, -1.2), 0.042], [v3(s * 0.36, -0.06, -0.75), 0.045], [v3(s * 0.46, -0.05, -0.3), 0.05], [v3(s * 0.47, -0.16, 0.0), 0.03]], 6), skin.scales);
    p.add(sweep([[v3(s * 0.1, 0.2, -1.72), 0.06], [v3(s * 0.17, 0.235, -1.88), 0.075], [v3(s * 0.2, 0.17, -2.0), 0.05]], 7), skin.scales);
    p.add(ball(0.042, v3(s * 0.2, 0.2, -1.985), 1, 1, 0.8, 7), pupil);
    p.add(ball(0.16, v3(s * 0.4, 0.31, -0.55), 0.8, 0.85, 1, 12), eye);
    p.add(ball(0.09, v3(s * 0.485, 0.315, -0.615), 0.5, 1.15, 0.42, 8), pupil);
    p.add(sweep([[v3(s * 0.2, 0.33, -0.98), 0.05, 0.045], [v3(s * 0.38, 0.45, -0.74), 0.085, 0.07], [v3(s * 0.5, 0.52, -0.42), 0.1, 0.08], [v3(s * 0.56, 0.6, -0.08), 0.07, 0.06], [v3(s * 0.6, 0.72, 0.2), 0.015]], 7, X, [0.6, 0.6]), skin.dark);
    p.add(sweep([[v3(s * 0.34, 0.17, -0.85), 0.03], [v3(s * 0.46, 0.17, -0.55), 0.045], [v3(s * 0.52, 0.24, -0.28), 0.03]], 6), skin.scales); // lower lid
    // Horns: ringed at the root, sweeping back and turning up. A shorter pair below, and spikes down the cheek.
    const horn = new THREE.CatmullRomCurve3([v3(s * 0.33, 0.48, 0.18), v3(s * 0.46, 0.78, 0.62), v3(s * 0.62, 0.86, 1.2), v3(s * 0.74, 1.12, 1.72)]);
    p.add(sweep(Array.from({ length: 15 }, (_, i) => [horn.getPoint(i / 14), Math.max(0.012, 0.155 * (1 - (i / 14) ** 1.3)) * (i < 9 && i % 2 ? 1.1 : 1)] as Ring), 9, X, [0, 0.5]), skin.claw);
    p.add(sweep([[v3(s * 0.46, 0.22, 0.42), 0.1], [v3(s * 0.62, 0.28, 0.78), 0.075], [v3(s * 0.74, 0.4, 1.12), 0.012]], 7, X, [0, 0.5]), skin.claw);
    [[0.5, 0.02, 0.36, 0.34], [0.46, -0.17, 0.3, 0.28], [0.36, -0.31, 0.14, 0.22]].forEach(([x, y, z, long]) =>
      p.add(sweep([[v3(s * x, y, z), 0.075], [v3(s * (x + long * 0.6), y - 0.03, z + long * 0.9), 0.01]], 6, X, [0.3, 0.5]), skin.dark));
  }
  // Spines from between the horns down the neck, bumps along the snout, and a beard of them under the chin.
  for (let i = 0; i < 3; i++) p.add(spine(v3(0, 0.62 - i * 0.12, 0.08 + i * 0.34), v3(0, -0.3, 1).normalize(), 0.42), skin.dark);
  for (let i = 0; i < 5; i++) p.add(new THREE.OctahedronGeometry(0.075 + i * 0.012), skin.dark, 0, 0.27 + Math.max(0, i - 1) * 0.055, -1.55 + i * 0.24, 0, 0, 0, 0.9, 0.7, 1.5);
  for (let i = 0; i < 3; i++) p.add(sweep([[v3(0, jaw(-1.75 + i * 0.4) - 0.08, -1.75 + i * 0.4), 0.05], [v3(0, jaw(-1.75 + i * 0.4) - 0.3 + i * 0.05, -1.6 + i * 0.4), 0.008]], 5, X, [0.3, 0.5]), skin.dark);
}
