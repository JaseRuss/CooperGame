import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { loftGeometry } from '../utils/modelKit';

/**
 * The army men, sculpted after the real thing: the 54 mm polythene GIs that came by the bagful.
 * What makes those read as toy soldiers, and so what matters here:
 *
 * - the poses: side-on to fire with the elbow stuck out and the cheek down on the stock, charging
 *   with the bayonet fixed, winding up to throw a grenade, the officer with his pistol;
 * - both hands properly on the rifle (the bad ones held theirs like a tray);
 * - everything soft-edged and in one colour, as if it had been poured: an M1 helmet that dips over
 *   the ears, a jacket bloused over a belt full of pouches, trousers tucked into canvas gaiters, a
 *   haversack with a blanket roll strapped round it;
 * - an oblong stand big enough for both boots, and a mould line over the helmet.
 *
 * Every figure faces -Z, stands on y 0 and is one geometry. Each is shared by every soldier in
 * that pose, so they're worth some detail, but there can be a hundred men on screen, so each also
 * comes in a plain version (`plainly`) with a third of the triangles, for the ones further off.
 */

/** Off while a plain figure is being made: no stitching, buckles or fingers. */
let fine = true;

/** Makes a figure without the fiddly bits, to be seen from a distance. */
export function plainly<T>(make: () => T): T {
  fine = false;
  try {
    return make();
  } finally {
    fine = true;
  }
}
/** Parts that only a figure seen close to has. */
export const detail = (make: () => THREE.BufferGeometry[]): THREE.BufferGeometry[] => (fine ? make() : []);

export type V = THREE.Vector3;
export const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ---------- clay ----------

/** One ring of a swept shape: its middle, and its half-width and half-depth. */
export type Ring = [at: V, w: number, d?: number];

/**
 * A soft shape swept through a line of rings, with rounded ends (or flat: `ends` is how far each
 * end bulges, as a share of its radius). `side` is roughly which way the rings' width runs.
 */
export function sweep(rings: Ring[], segs = 8, side = v3(1, 0, 0), ends: [number, number] = [1, 1], square = 2): THREE.BufferGeometry {
  if (!fine) segs = Math.max(4, Math.round(segs * 0.7));
  const n = rings.length;
  const pos: number[] = [];
  const index: number[] = [];
  const power = 2 / square;
  const s = side.clone();
  const lay = (at: V, w: number, d: number, across: V, up: V) => {
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const c = Math.cos(a);
      const k = Math.sin(a);
      const x = Math.sign(c) * Math.abs(c) ** power * w;
      const y = Math.sign(k) * Math.abs(k) ** power * d;
      pos.push(at.x + across.x * x + up.x * y, at.y + across.y * x + up.y * y, at.z + across.z * x + up.z * y);
    }
  };
  let count = 0;
  const poles: V[] = [];
  for (let i = 0; i < n; i++) {
    const [at, w, d = w] = rings[i];
    const t = rings[Math.min(n - 1, i + 1)][0].clone().sub(rings[Math.max(0, i - 1)][0]).normalize();
    s.addScaledVector(t, -s.dot(t)).normalize();
    const up = t.clone().cross(s);
    const r = Math.min(w, d);
    if (i === 0) {
      poles.push(at.clone().addScaledVector(t, -r * ends[0]));
      if (ends[0]) lay(at.clone().addScaledVector(t, -r * ends[0] * 0.72), w * 0.7, d * 0.7, s, up), count++;
    }
    lay(at, w, d, s, up);
    count++;
    if (i === n - 1) {
      if (ends[1]) lay(at.clone().addScaledVector(t, r * ends[1] * 0.72), w * 0.7, d * 0.7, s, up), count++;
      poles.push(at.clone().addScaledVector(t, r * ends[1]));
    }
  }
  for (let i = 0; i < count - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const j1 = (j + 1) % segs;
      const a = i * segs + j;
      const b = i * segs + j1;
      index.push(a, b, a + segs, b, b + segs, a + segs);
    }
  }
  const first = pos.length / 3;
  pos.push(...poles[0].toArray(), ...poles[1].toArray());
  const last = (count - 1) * segs;
  for (let j = 0; j < segs; j++) {
    const j1 = (j + 1) % segs;
    index.push(first, j1, j, first + 1, last + j, last + j1);
  }
  return shape(pos, index);
}

export function shape(pos: number[], index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * A block with its edges rounded off, as moulded plastic always is. Only a bevel, but every corner
 * keeps the normal of the face it's on, so the light rolls round the edge.
 */
function block(w: number, h: number, d: number, round = 0.35): THREE.BufferGeometry {
  const r = Math.min(w, h, d) * round * 0.8;
  const half = [w / 2, h / 2, d / 2];
  const pos: number[] = [];
  const nor: number[] = [];
  const index: number[] = [];
  const id = new Map<string, number>();
  // One vertex for each corner of each face, drawn in from the edges.
  for (let axis = 0; axis < 3; axis++) {
    for (const s of [-1, 1]) {
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const corner = [0, 0, 0];
        corner[axis] = s;
        corner[(axis + 1) % 3] = a;
        corner[(axis + 2) % 3] = b;
        id.set(`${axis}:${corner}`, pos.length / 3);
        for (let k = 0; k < 3; k++) {
          pos.push(corner[k] * (half[k] - (k === axis ? 0 : r)));
          nor.push(k === axis ? s : 0);
        }
      }
      const f = pos.length / 3 - 4;
      if (s > 0) index.push(f, f + 1, f + 2, f, f + 2, f + 3);
      else index.push(f, f + 2, f + 1, f, f + 3, f + 2);
    }
  }
  const p = (i: number) => v3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  const tri = (a: number, b: number, c: number) => {
    const out = p(b).sub(p(a)).cross(p(c).sub(p(a))).dot(p(a).add(p(b)).add(p(c)));
    index.push(...(out > 0 ? [a, b, c] : [a, c, b]));
  };
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    for (const z of [-1, 1]) tri(id.get(`0:${[x, y, z]}`)!, id.get(`1:${[x, y, z]}`)!, id.get(`2:${[x, y, z]}`)!);
    for (let k = 0; k < 3; k++) {
      // The edge along axis k, between the faces of the other two.
      const at = (e: number) => {
        const c = [0, 0, 0];
        c[k] = e;
        c[(k + 1) % 3] = x;
        c[(k + 2) % 3] = y;
        return c;
      };
      const [m, n] = [(k + 1) % 3, (k + 2) % 3];
      const [q0, q1, q2, q3] = [id.get(`${m}:${at(-1)}`)!, id.get(`${m}:${at(1)}`)!, id.get(`${n}:${at(1)}`)!, id.get(`${n}:${at(-1)}`)!];
      tri(q0, q1, q2);
      tri(q0, q2, q3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(index);
  return g;
}

/** A rounded block, turned and put in its place. */
export function pad(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, round = 0.35): THREE.BufferGeometry {
  return block(w, h, d, round).rotateZ(rz).rotateX(rx).rotateY(ry).translate(x, y, z);
}

export function box(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).rotateX(rx).rotateY(ry).translate(x, y, z);
}

export function ball(r: number, at: V, sx = 1, sy = 1, sz = 1, segs = 8): THREE.BufferGeometry {
  if (!fine) segs = Math.max(4, segs - 2);
  return new THREE.SphereGeometry(r, segs, Math.max(3, segs - 2)).scale(sx, sy, sz).translate(at.x, at.y, at.z);
}

export function limb(a: V, b: V, r: number, taper = 0.9): THREE.BufferGeometry {
  return sweep([[a, r], [b, r * taper]], 8, Math.abs(b.x - a.x) > Math.abs(b.z - a.z) * 2 ? v3(0, 0, 1) : v3(1, 0, 0), [0.4, 0.4]);
}

/** A flat outline (in the ZY plane: `[z, y]`) given a thickness along X, with its edges softened. */
export function cutout(points: [number, number][], width: number, bevel = 0.008): THREE.BufferGeometry {
  const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, steps: 1, curveSegments: 4 });
  g.translate(0, 0, -width / 2 + bevel).rotateY(-Math.PI / 2);
  return mergeVertices(g);
}

/** A sleeve or a trouser leg round a bend: thickness at the top, the joint and the end, with the cloth rucked up at the joint. */
export function cloth(a: V, joint: V, b: V, top: number, mid: number, end: number, folds = 0.07, steps = 11): THREE.BufferGeometry {
  // Rounds the bend without letting it cut the corner.
  const near = (p: V, q: V, k: number) => p.clone().lerp(q, k);
  const path = new THREE.CatmullRomCurve3([a, near(joint, a, 0.35), near(joint, near(a, b, 0.5), 0.05), near(joint, b, 0.35), b], false, 'catmullrom', 0.35);
  const bend = a.distanceTo(joint) / (a.distanceTo(joint) + joint.distanceTo(b));
  if (!fine) steps = 5;
  const rings: Ring[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = t < bend ? THREE.MathUtils.lerp(top, mid, t / bend) : THREE.MathUtils.lerp(mid, end, (t - bend) / (1 - bend));
    // Creased where it bends, and hanging smoother between.
    const ruck = folds * (i % 2 ? 1 : -1) * (0.3 + 1.1 * Math.max(0, 1 - Math.abs(t - bend) * 3.4));
    rings.push([path.getPoint(t), r * (1 + ruck), r * (1 - ruck * 0.4)]);
  }
  const along = b.clone().sub(a).normalize();
  return sweep(rings, 10, Math.abs(along.x) > 0.75 ? v3(0, 0, 1) : v3(1, 0, 0), [0.6, 0.35]);
}

/**
 * Something hanging in folds: rings going down it (height, half-width, half-depth, how far back its
 * middle is, and how deep the folds are there), open underneath. `ragged` tears its hem, that much
 * of its length at the most.
 */
export function drape(rings: [y: number, w: number, d: number, z: number, fold: number][], folds = 9, ragged = 0, square = 2.3): THREE.BufferGeometry {
  const segs = fine ? folds * 4 : 12;
  const pos: number[] = [];
  const index: number[] = [];
  const power = 2 / square;
  const [top, hem] = [rings[0][0], rings[rings.length - 1][0]];
  const lay = (y: number, w: number, d: number, z: number, fold: number) => {
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const c = Math.cos(a);
      const k = Math.sin(a);
      // No two folds quite the same, and they wander on the way down.
      const crease = fine ? 1 + fold * (Math.sin(a * folds + Math.sin(a * 2 + 1) * 1.1 + y * 2.2) * 0.75 + Math.sin(a * (folds - 4) + 2) * 0.4) : 1;
      const tear = ragged * (0.5 + 0.5 * Math.sin(j * 2.4 + Math.sin(j * 0.9) * 2)) * (y === hem ? 1 : 0) * (top - hem);
      pos.push(Math.sign(c) * Math.abs(c) ** power * w * crease, y + tear, z + Math.sign(k) * Math.abs(k) ** power * d * crease);
    }
  };
  for (const [y, w, d, z, fold] of rings) lay(y, w, d, z, fold);
  // The hem has a thickness, and there's a dark inside.
  const [y, w, d, z, fold] = rings[rings.length - 1];
  lay(y, w * 0.93, d * 0.93, z, fold);
  const count = rings.length + 1;
  for (let i = 0; i < count - 1; i++) for (let j = 0; j < segs; j++) {
    const j1 = (j + 1) % segs;
    const a = i * segs + j;
    const b = i * segs + j1;
    index.push(a, b, a + segs, b, b + segs, a + segs);
  }
  const middle = pos.length / 3;
  pos.push(0, hem + (top - hem) * 0.7, z);
  for (let j = 0; j < segs; j++) index.push(middle, (count - 1) * segs + j, (count - 1) * segs + ((j + 1) % segs));
  return shape(pos, index);
}

// ---------- boots and trousers ----------

/** A boot planted at `ankle`, toe pointing -Z (turned by `yaw`, tipped up on its toe by `pitch`). */
export function boot(ankle: V, yaw = 0, pitch = 0): THREE.BufferGeometry[] {
  const at = (g: THREE.BufferGeometry) => mergeVertices(g).rotateX(-pitch).rotateY(yaw).translate(ankle.x, ankle.y, ankle.z);
  return [
    at(loftGeometry([
      { z: -0.225, w: 0.06, h: 0.03, y: -0.045 },
      { z: -0.205, w: 0.1, h: 0.058, y: -0.036 },
      { z: -0.14, w: 0.122, h: 0.078, y: -0.028 },
      { z: -0.06, w: 0.106, h: 0.112, y: -0.012 },
      { z: 0.0, w: 0.112, h: 0.15, y: 0.006 },
      { z: 0.07, w: 0.106, h: 0.12, y: -0.008 },
      { z: 0.1, w: 0.075, h: 0.075, y: -0.02 },
    ], fine ? 10 : 6, 2.5)),
    ...detail(() => [at(loftGeometry([
      { z: -0.235, w: 0.075, h: 0.024, y: -0.06 },
      { z: -0.2, w: 0.122, h: 0.024, y: -0.06 },
      { z: -0.13, w: 0.138, h: 0.024, y: -0.06 },
      { z: -0.03, w: 0.11, h: 0.024, y: -0.06 },
      { z: 0.07, w: 0.12, h: 0.03, y: -0.06 },
      { z: 0.112, w: 0.085, h: 0.03, y: -0.06 },
    ], 10, 3)),
    ]),
  ];
}

/** A whole leg: trousers rucked at the knee, bloused over a laced canvas gaiter, and the boot. */
export function leg(hip: V, knee: V, ankle: V, yaw = 0, pitch = 0, fat = 1): THREE.BufferGeometry[] {
  const shin = (k: number) => ankle.clone().lerp(knee, k);
  const side = v3(1, 0, 0);
  const laces = v3(Math.sign(ankle.x || 1), 0, 0);
  const parts = [
    cloth(hip, knee, shin(0.46), 0.118 * fat, 0.083 * fat, 0.082 * fat, 0.085, 10),
    ...detail(() => [ball(0.066 * fat, knee.clone().add(v3(0, 0.005, -0.03)), 1, 1.15, 0.85)]), // the kneecap pushing at the cloth
    // The gaiter: a strap at the top, and one under the boot.
    sweep([[shin(0.52), 0.07 * fat], [shin(0.3), 0.064 * fat], [shin(0.08), 0.06 * fat, 0.068 * fat], [shin(-0.03), 0.066 * fat, 0.078 * fat]], 8, side, [0.2, 0]),
    sweep([[shin(0.47), 0.076 * fat], [shin(0.42), 0.076 * fat]], 8, side, [0.1, 0.1]),
    ...boot(ankle, yaw, pitch),
  ];
  if (fine) for (const k of [0.36, 0.24, 0.12]) parts.push(ball(0.013, shin(k).addScaledVector(laces, 0.064 * fat), 1, 1, 1.4, 5)); // laced up the outside
  return parts;
}

// ---------- body ----------

/** The jacket's cross-sections going up from the hips: height, half-width, half-depth, and how far back its middle is. */
const JACKET: [number, number, number, number][] = [
  [-0.2, 0.192, 0.14, 0],
  [-0.17, 0.206, 0.154, 0],
  [-0.08, 0.194, 0.142, 0],
  [0.01, 0.174, 0.124, 0],
  [0.06, 0.17, 0.12, 0],
  [0.11, 0.192, 0.136, 0], // bloused over the belt
  [0.2, 0.196, 0.136, 0],
  [0.31, 0.212, 0.146, -0.006],
  [0.42, 0.22, 0.143, -0.004],
  [0.5, 0.196, 0.122, 0.004],
  [0.55, 0.136, 0.098, 0.01],
  [0.585, 0.08, 0.08, 0.008],
];
const JACKET_SQUARE = 2.5;

/** Where the jacket's surface is at height y, `x` across: on the front, or on the back. */
function surface(x: number, y: number, back = false, out = 0): V {
  let i = 0;
  while (i < JACKET.length - 2 && y > JACKET[i + 1][0]) i++;
  const [y0, w0, d0, z0] = JACKET[i];
  const [y1, w1, d1, z1] = JACKET[i + 1];
  const t = THREE.MathUtils.clamp((y - y0) / (y1 - y0), 0, 1);
  const w = w0 + (w1 - w0) * t;
  const d = d0 + (d1 - d0) * t;
  const k = Math.max(0, 1 - Math.min(1, Math.abs(x) / w) ** JACKET_SQUARE) ** (1 / JACKET_SQUARE);
  return v3(x, y, z0 + (z1 - z0) * t + (back ? 1 : -1) * (d * k + out));
}

/** A strap laid over a line of points. */
const strap = (points: V[], w = 0.019, d = 0.007): THREE.BufferGeometry => sweep(points.map((p) => [p, w, d] as Ring), 6, v3(1, 0, 0), [0.3, 0.3], 3);

/** Somewhere round the belt: `turn` 0 at the buckle, going round to his right. */
function onBelt(turn: number, y = 0.045, out = 0.02): { at: V; yaw: number } {
  const x = Math.sin(turn);
  const z = -Math.cos(turn);
  return { at: v3(x * (0.178 + out), y, z * (0.128 + out)), yaw: -turn };
}

/** Jacket, belt, webbing and pack, in their own space: the hips at 0, square on to -Z. */
function trunk(suit: boolean): THREE.BufferGeometry[] {
  const fat = suit ? 1.14 : 1;
  const parts: THREE.BufferGeometry[] = [
    sweep(JACKET.map(([y, w, d, z]) => [v3(0, y, z), w * fat, d * fat] as Ring), 14, v3(1, 0, 0), [0, 0.3], JACKET_SQUARE),
  ];
  if (suit) return [...parts, ...spaceKit()];

  // The jacket: collar, a buttoned front and breast pockets.
  parts.push(
    sweep([[v3(0, 0.555, 0.012), 0.098, 0.094], [v3(0, 0.6, 0.008), 0.086, 0.088]], 10, v3(1, 0, 0), [0, 0.15]),
    ...detail(() => [
      pad(0.07, 0.026, 0.05, 0.045, 0.565, -0.085, 0.5, 0.5),
      pad(0.07, 0.026, 0.05, -0.045, 0.565, -0.085, 0.5, -0.5),
      strap([surface(0, 0.1), surface(0, 0.25), surface(0, 0.4), surface(0, 0.53)], 0.021, 0.006),
    ]),
  );
  for (const x of [-0.1, 0.1]) {
    const at = surface(x, 0.36);
    if (fine) parts.push(pad(0.1, 0.105, 0.026, at.x, at.y, at.z, -0.02, -x * 2.4), pad(0.106, 0.034, 0.034, at.x, at.y + 0.045, at.z, -0.02, -x * 2.4));
  }
  // The belt, with a full set of ammunition pouches, a canteen, a first-aid pouch and a bayonet in its scabbard.
  parts.push(sweep([[v3(0, 0.018, 0), 0.184, 0.133], [v3(0, 0.072, 0), 0.183, 0.133]], 14, v3(1, 0, 0), [0, 0], JACKET_SQUARE));
  parts.push(...detail(() => [pad(0.05, 0.045, 0.02, 0, 0.045, -0.14)]));
  for (const turn of [-1.75, -1.32, -0.9, -0.48, 0.48, 0.9, 1.32, 1.75]) {
    const { at, yaw } = onBelt(turn);
    parts.push(pad(0.066, 0.1, 0.042, at.x, at.y - 0.004, at.z, 0, yaw), ...detail(() => [pad(0.07, 0.034, 0.05, at.x, at.y + 0.036, at.z, 0, yaw)]));
  }
  const canteen = onBelt(2.45, -0.035, 0.034);
  parts.push(
    ball(0.075, v3(0, 0, 0), 1, 1.25, 0.6, 8).rotateY(canteen.yaw).translate(canteen.at.x, canteen.at.y, canteen.at.z),
    ...detail(() => [
      new THREE.CylinderGeometry(0.02, 0.022, 0.035, 6).translate(canteen.at.x, canteen.at.y + 0.1, canteen.at.z),
      pad(0.07, 0.03, 0.09, canteen.at.x, canteen.at.y + 0.035, canteen.at.z, 0, canteen.yaw),
    ]),
  );
  const aid = onBelt(-2.6, 0.0, 0.03);
  parts.push(pad(0.1, 0.075, 0.05, aid.at.x, aid.at.y, aid.at.z, 0, aid.yaw));
  const blade = onBelt(-2.0, -0.09, 0.026);
  parts.push(
    pad(0.034, 0.25, 0.022, blade.at.x, blade.at.y - 0.03, blade.at.z, 0, blade.yaw),
    ...detail(() => [
      pad(0.024, 0.085, 0.024, blade.at.x, blade.at.y + 0.125, blade.at.z, 0, blade.yaw),
      pad(0.06, 0.016, 0.026, blade.at.x, blade.at.y + 0.085, blade.at.z, 0, blade.yaw),
    ]),
  );
  // Webbing braces up the front and over the shoulders, with a grenade hung on each.
  if (fine) for (const s of [-1, 1]) {
    parts.push(strap([
      surface(s * 0.09, 0.08, false, 0.004), surface(s * 0.105, 0.22, false, 0.004), surface(s * 0.12, 0.38, false, 0.004),
      surface(s * 0.125, 0.49, false, 0.004), v3(s * 0.125, 0.556, 0.0), surface(s * 0.12, 0.5, true, 0.01),
    ]));
    const g = surface(s * 0.115, 0.235, false, 0.03);
    parts.push(ball(0.036, g, 1, 1.25, 1, 6), pad(0.018, 0.034, 0.018, g.x, g.y + 0.05, g.z), pad(0.01, 0.05, 0.02, g.x + 0.024, g.y + 0.03, g.z));
  }
  return [...parts, ...haversack()];
}

/** The haversack: a buckled-down flap, a blanket rolled up and strapped round it like a horseshoe, and a shovel. */
function haversack(): THREE.BufferGeometry[] {
  const z = 0.21;
  const roll = [v3(-0.178, 0.1, z), v3(-0.182, 0.25, z), v3(-0.176, 0.4, z + 0.002), v3(-0.13, 0.515, z), v3(0, 0.556, z - 0.004), v3(0.13, 0.515, z), v3(0.176, 0.4, z + 0.002), v3(0.182, 0.25, z), v3(0.178, 0.1, z)];
  const parts = [
    pad(0.27, 0.4, 0.13, 0, 0.29, z + 0.005, 0, 0, 0, 0.3),
    pad(0.285, 0.2, 0.06, 0, 0.395, z + 0.058, 0.04, 0, 0, 0.35), // the flap
    sweep((fine ? roll : roll.filter((_, i) => i % 2 === 0)).map((p, i) => [p, 0.054 * (i % 2 ? 1.03 : 0.98)] as Ring), 8, v3(0, 0, 1), [0.25, 0.25]),
  ];
  if (!fine) return parts;
  parts.push(
    pad(0.15, 0.1, 0.05, 0, 0.43, z + 0.095, 0.04), // mess tin pouch
    // The shovel: its blade in a canvas cover, and the T of its handle hanging below.
    cutout([[-0.0, 0.0], [0.055, 0.0], [0.07, -0.03], [0.066, -0.12], [0.03, -0.17], [-0.03, -0.17], [-0.066, -0.12], [-0.07, -0.03], [-0.055, 0.0]], 0.026).rotateY(Math.PI / 2).translate(0, 0.37, z + 0.108),
    new THREE.CylinderGeometry(0.014, 0.014, 0.24, 6).translate(0, 0.12, z + 0.085),
    new THREE.CylinderGeometry(0.015, 0.015, 0.1, 6).rotateZ(Math.PI / 2).translate(0, 0.0, z + 0.085),
  );
  for (const x of [-0.09, 0.09]) {
    parts.push(strap([v3(x, 0.5, z + 0.05), v3(x, 0.44, z + 0.096), v3(x, 0.3, z + 0.094), v3(x, 0.24, z + 0.078), v3(x, 0.12, z + 0.074)], 0.014, 0.006));
    parts.push(pad(0.036, 0.026, 0.014, x, 0.27, z + 0.09));
  }
  // Lashings round the blanket.
  const lash = (at: V, flat: boolean) => {
    const g = new THREE.TorusGeometry(0.056, 0.0075, 3, 9);
    if (flat) g.rotateX(Math.PI / 2);
    else g.rotateY(Math.PI / 2);
    return g.translate(at.x, at.y, at.z);
  };
  parts.push(lash(v3(-0.181, 0.2, z), true), lash(v3(0.181, 0.2, z), true), lash(v3(-0.05, 0.552, z - 0.003), false), lash(v3(0.05, 0.552, z - 0.003), false));
  return parts;
}

/** A space suit's life-support pack with twin tanks, chest controls, hoses and ring joints (in place of the army kit). */
function spaceKit(): THREE.BufferGeometry[] {
  return [
    new THREE.TorusGeometry(0.13, 0.035, 6, 16).rotateX(Math.PI / 2).translate(0, 0.58, 0), // neck ring
    new THREE.SphereGeometry(0.255, 16, 12).translate(0, 0.75, 0), // bubble helmet
    new THREE.CylinderGeometry(0.01, 0.01, 0.3, 4).translate(0.17, 1.0, 0.04), // helmet aerial
    ball(0.025, v3(0.17, 1.16, 0.04)),
    pad(0.1, 0.05, 0.05, -0.18, 0.9, -0.12), // helmet lamp
    pad(0.46, 0.52, 0.22, 0, 0.36, 0.24), // life-support pack
    ...[-0.12, 0.12].map((x) => new THREE.CylinderGeometry(0.075, 0.075, 0.56, 10).translate(x, 0.36, 0.4)), // twin tanks
    ...[-0.12, 0.12].map((x) => ball(0.075, v3(x, 0.64, 0.4))),
    ...[0.2, -0.2].map((x) => new THREE.TorusGeometry(0.12, 0.02, 5, 12, Math.PI).rotateY(Math.PI / 2).translate(x, 0.55, -0.02)), // hoses to the chest
    pad(0.26, 0.16, 0.07, 0, 0.4, -0.18, -0.04), // chest control box
    ...[-0.07, 0, 0.07].map((x) => ball(0.022, v3(x, 0.42, -0.22), 1, 1, 1, 6)),
    pad(0.16, 0.05, 0.05, 0, 0.32, -0.18), // display strip
    new THREE.TorusGeometry(0.21, 0.025, 5, 18).scale(1, 0.76, 1).rotateX(Math.PI / 2).translate(0, 0.05, 0), // waist ring
    ball(0.1, v3(0.235, 0.5, 0.01)), // big shoulder joints
    ball(0.1, v3(-0.235, 0.5, 0.01)),
  ];
}

// ---------- head ----------

/** The M1 "steel pot", in the head's own space: the rim kicks out over the eyes and dips to cover the ears and neck. */
function helmet(): THREE.BufferGeometry[] {
  const segs = fine ? 18 : 10;
  // Height, half-width, half-length, and how much the rim's shape shows at this ring.
  const all: [number, number, number, number][] = [
    [0.2, 0.055, 0.064, 0], [0.18, 0.099, 0.114, 0], [0.14, 0.133, 0.154, 0], [0.09, 0.152, 0.177, 0.05], [0.04, 0.161, 0.188, 0.3],
    [0.0, 0.166, 0.194, 0.8], [-0.02, 0.178, 0.21, 1], [-0.03, 0.177, 0.209, 1], [-0.022, 0.158, 0.188, 0.9],
  ];
  const rings = fine ? all : [all[1], all[3], all[5], all[6]];
  const pos: number[] = [];
  const index: number[] = [];
  for (const [h, w, d, rim] of rings) {
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const front = Math.max(0, Math.cos(a)); // 1 at the peak
      const ear = Math.abs(Math.sin(a)) ** 2;
      const dip = rim * (0.022 * front ** 3 - 0.02 * ear - 0.012 * (front ? 0 : 1 - ear));
      const kick = 1 + rim * 0.05 * front ** 4;
      pos.push(Math.sin(a) * w, h + dip, -Math.cos(a) * d * kick + 0.012);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const j1 = (j + 1) % segs;
      const a = i * segs + j;
      const b = i * segs + j1;
      index.push(a, a + segs, b, b, a + segs, b + segs);
    }
  }
  const top = pos.length / 3;
  pos.push(0, 0.207, 0.012);
  for (let j = 0; j < segs; j++) index.push(top, j, (j + 1) % segs);
  const g = shape(pos, index);
  // Wind it the right way round if need be (the test is which way the crown faces).
  if (g.attributes.normal.getY(top) < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
    g.setIndex(index);
    g.computeVertexNormals();
  }
  return [
    g,
    ...detail(() => [
    // The elastic band round it, and the line the two halves of the mould leave from ear to ear.
    new THREE.TorusGeometry(1, 0.045, 3, 18).rotateX(Math.PI / 2).scale(0.161, 0.2, 0.189).translate(0, 0.038, 0.012),
    new THREE.TorusGeometry(1, 0.02, 3, 16, Math.PI).scale(0.159, 0.206, 0.16).translate(0, 0.002, 0.012),
    ]),
  ];
}

type Hat = 'helmet' | 'cap' | 'none';

/** Head and neck, in their own space (0 is the middle of the head). `cap`: bare-headed, with hair, to go under an officer's cap. */
function head(hat: Hat): THREE.BufferGeometry[] {
  const face: Ring[] = [
    [v3(0, -0.152, -0.05), 0.03, 0.026], [v3(0, -0.135, -0.042), 0.054, 0.05], [v3(0, -0.095, -0.024), 0.077, 0.084], [v3(0, -0.045, -0.008), 0.092, 0.106],
    [v3(0, 0.01, 0), 0.1, 0.116], [v3(0, 0.07, 0.004), 0.1, 0.118], [v3(0, 0.12, 0.01), 0.082, 0.1],
  ];
  const parts = [
    sweep(face, 12, v3(1, 0, 0), [0.4, 0.5], 2.2),
    sweep([[v3(0, -0.21, 0.022), 0.066, 0.068], [v3(0, -0.08, 0.02), 0.06, 0.066]], 8, v3(1, 0, 0), [0, 0]), // neck
    sweep([[v3(0, 0.0, -0.112), 0.011, 0.012], [v3(0, -0.035, -0.128), 0.015, 0.018], [v3(0, -0.05, -0.124), 0.02, 0.018]], 6), // nose
    ...detail(() => [
      pad(0.13, 0.022, 0.03, 0, 0.012, -0.102), // brow
      pad(0.056, 0.014, 0.016, 0, -0.085, -0.107), // mouth
      ball(0.028, v3(0.1, -0.02, 0.01), 0.5, 1.2, 0.9, 6),
      ball(0.028, v3(-0.1, -0.02, 0.01), 0.5, 1.2, 0.9, 6),
    ]),
  ];
  if (hat === 'helmet') {
    parts.push(...helmet());
    // Chin strap.
    if (fine) parts.push(sweep([
      [v3(0.112, 0.0, -0.02), 0.012, 0.005], [v3(0.094, -0.07, -0.036), 0.012, 0.005], [v3(0.055, -0.14, -0.05), 0.012, 0.005], [v3(0, -0.166, -0.056), 0.012, 0.005],
      [v3(-0.055, -0.14, -0.05), 0.012, 0.005], [v3(-0.094, -0.07, -0.036), 0.012, 0.005], [v3(-0.112, 0.0, -0.02), 0.012, 0.005],
    ], 5, v3(0, 0, 1)));
  } else parts.push(ball(0.112, v3(0, 0.045, 0.018), 0.96, 0.95, 1.12, 10));
  return parts;
}

// ---------- hands and weapons ----------

/** A fist closed on something at `at`, on the end of an arm coming from `elbow`: palm, knuckles and a thumb. `along` is the way the thing it's holding runs. */
export function fist(at: V, elbow: V, along = v3(0, 0, -1)): THREE.BufferGeometry[] {
  const arm = at.clone().sub(elbow).normalize();
  const grip = along.clone().normalize();
  const out = arm.clone().cross(grip);
  if (out.lengthSq() < 0.05) out.set(1, 0, 0);
  out.normalize();
  const wrist = at.clone().addScaledVector(arm, -0.06);
  const parts = [
    sweep([[wrist, 0.034, 0.032], [at.clone().addScaledVector(arm, -0.01), 0.05, 0.038], [at.clone().addScaledVector(arm, 0.03), 0.046, 0.036]], 7, grip, [0.3, 0.7]),
    ...detail(() => [sweep([[at.clone().addScaledVector(grip, 0.028).addScaledVector(out, 0.028), 0.015], [at.clone().addScaledVector(grip, 0.055).addScaledVector(out, 0.03).addScaledVector(arm, 0.032), 0.013]], 5, out)]),
  ];
  if (fine) for (let i = 0; i < 4; i++) parts.push(ball(0.0155, at.clone().addScaledVector(grip, 0.03 - i * 0.021).addScaledVector(arm, 0.046).addScaledVector(out, -0.012), 1, 1, 1, 5));
  return parts;
}

/** An arm from shoulder to fist. */
function arm(shoulder: V, elbow: V, hand: V, along?: V, fat = 1): THREE.BufferGeometry[] {
  const cuff = hand.clone().lerp(elbow, 0.26);
  return [
    ball(0.082 * fat, shoulder, 1, 1.02, 1), // the round of the shoulder
    cloth(shoulder, elbow, cuff, 0.074 * fat, 0.06 * fat, 0.049 * fat, 0.09, 9),
    ...detail(() => [sweep([[cuff, 0.053 * fat], [cuff.clone().lerp(hand, 0.18), 0.052 * fat]], 8, Math.abs(hand.x - elbow.x) > 0.2 ? v3(0, 0, 1) : v3(1, 0, 0), [0.1, 0.1])]), // cuff
    ...fist(hand, elbow, along),
  ];
}

/** How the rifle's parts are laid out along its length, from its trigger (0): the butt behind (+Z), the muzzle in front. */
const RIFLE_MUZZLE = -0.78;

/** An M1 rifle, its trigger at the origin and its barrel along -Z: a proper stock with a comb and a pistol grip, handguard, gas tube, sights and sling. */
function garand(bayonet = false): THREE.BufferGeometry[] {
  const parts = [
    cutout([
      [0.33, 0.004], [0.325, -0.118], [0.3, -0.122], [0.13, -0.056], [0.06, -0.05], [0.02, -0.036], [-0.12, -0.034], [-0.52, -0.012], [-0.52, 0.02],
      [-0.1, 0.022], [0.02, 0.018], [0.07, -0.006], [0.14, 0.012],
    ], 0.05, 0.011),
    sweep([[v3(0, 0.024, -0.14), 0.02, 0.018], [v3(0, 0.026, -0.36), 0.019, 0.017], [v3(0, 0.026, -0.52), 0.017, 0.015]], 7, v3(1, 0, 0), [0.2, 0.2]), // handguard
    sweep([[v3(0, 0.026, 0.03), 0.021, 0.018], [v3(0, 0.028, -0.13), 0.022, 0.02]], 7, v3(1, 0, 0), [0.3, 0]), // receiver
    new THREE.CylinderGeometry(0.0125, 0.0125, 0.3, 7).rotateX(Math.PI / 2).translate(0, 0.024, RIFLE_MUZZLE + 0.15), // barrel
    ...detail(() => [
      new THREE.CylinderGeometry(0.014, 0.014, 0.2, 7).rotateX(Math.PI / 2).translate(0, 0.0, RIFLE_MUZZLE + 0.17), // gas tube
      pad(0.034, 0.05, 0.03, 0, 0.012, -0.5), // front band
      pad(0.012, 0.036, 0.024, 0, 0.052, RIFLE_MUZZLE + 0.04), // front sight
      pad(0.03, 0.03, 0.03, 0, 0.054, 0.02), // rear sight
      pad(0.03, 0.018, 0.024, 0.03, 0.028, -0.07), // bolt handle
      new THREE.TorusGeometry(0.03, 0.006, 4, 8, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2).translate(0, -0.036, -0.02), // trigger guard
      // The sling, slack underneath.
      sweep([[v3(0, -0.03, -0.46), 0.013, 0.004], [v3(0, -0.075, -0.3), 0.013, 0.004], [v3(0, -0.1, -0.08), 0.013, 0.004], [v3(0, -0.115, 0.12), 0.013, 0.004], [v3(0, -0.1, 0.25), 0.013, 0.004]], 5, v3(1, 0, 0)),
    ]),
  ];
  if (bayonet) {
    parts.push(
      pad(0.02, 0.03, 0.09, 0, -0.004, RIFLE_MUZZLE + 0.01),
      cutout([[RIFLE_MUZZLE - 0.02, 0.012], [RIFLE_MUZZLE - 0.02, -0.02], [RIFLE_MUZZLE - 0.22, -0.018], [RIFLE_MUZZLE - 0.27, 0.006], [RIFLE_MUZZLE - 0.24, 0.012]], 0.014, 0.003),
    );
  }
  return parts;
}

/** Lays a rifle along `dir` with its trigger at `at`; `roll` tips it over. */
export function laid(parts: THREE.BufferGeometry[], at: V, dir: V, roll = 0): THREE.BufferGeometry[] {
  const m = new THREE.Matrix4().lookAt(v3(0, 0, 0), dir, v3(0, 1, 0)).multiply(new THREE.Matrix4().makeRotationZ(roll)).setPosition(at);
  return parts.map((g) => g.applyMatrix4(m));
}

// ---------- putting a man together ----------

/** What a figure's arms are doing. */
export type Arms = 'rifle' | 'cheer' | 'launcher' | 'wave' | 'salute' | 'carry' | 'point' | 'flag' | 'charge' | 'throw' | 'pistol';

/** How he holds himself: his shoulders turned from his hips (positive: left shoulder forward), and bent forward at the waist. */
export interface Stance {
  hips: V;
  twist?: number;
  lean?: number;
  suit?: boolean;
  hat?: Hat;
  /** Which way he looks, and how far he tips his head toward his right shoulder. */
  look?: number;
  tilt?: number;
}

export const SHOULDER = v3(0.205, 0.488, 0.004);

/** Turns and bends whatever's in the trunk's own space with the body: the higher up, the more. */
export function posture(s: Stance): (p: V) => V {
  const twist = s.twist ?? 0;
  const lean = s.lean ?? 0;
  return (p) => {
    const k = THREE.MathUtils.smoothstep(p.y, -0.05, 0.42);
    const a = -twist * k;
    const x = p.x * Math.cos(a) + p.z * Math.sin(a);
    const z = -p.x * Math.sin(a) + p.z * Math.cos(a);
    const b = lean * THREE.MathUtils.clamp(0.35 + p.y * 1.4, 0, 1);
    return v3(x, p.y * Math.cos(b) + z * Math.sin(b), z * Math.cos(b) - p.y * Math.sin(b)).add(s.hips);
  };
}

export function bent(geos: THREE.BufferGeometry[], pose: (p: V) => V): THREE.BufferGeometry[] {
  const p = v3(0, 0, 0);
  const q = v3(0, 0, 0);
  const o = v3(0, 0, 0);
  for (const g of geos) {
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      q.fromBufferAttribute(nor, i).multiplyScalar(0.001).add(p);
      o.copy(pose(p));
      const n = pose(q).sub(o).normalize();
      pos.setXYZ(i, o.x, o.y, o.z);
      nor.setXYZ(i, n.x, n.y, n.z);
    }
  }
  return geos;
}

/** How far up the anti-aircraft troopers' launchers point. */
export const AA_AIM_PITCH = 0.5;
/** Where a carried crate's middle sits relative to the figure's stand (it's added as a separate mesh by whoever uses the 'carry' pose). */
export const CARRY_CRATE_AT = v3(0, 1.38, -0.5);
/** The flag pole in the 'flag' pose, relative to the stand: its foot and its top. */
export const FLAG_POLE_AT = v3(0, 0, -0.42);
/** The barrel's height above the hips, and how far to the right it is, when he's firing. */
const AIM_X = 0.118;
const AIM_Y = 0.568;

/** His arms, and whatever's in his hands. `R` and `L` are his shoulders where the stance has put them. */
function arms(kind: Arms, hips: V, R: V, L: V, suit: boolean): THREE.BufferGeometry[] {
  const v = (x: number, y: number, z: number) => v3(x, hips.y + y, hips.z + z);
  const fat = suit ? 1.18 : 1;
  const right = (elbow: V, hand: V, along?: V) => arm(R, elbow, hand, along, fat);
  const left = (elbow: V, hand: V, along?: V) => arm(L, elbow, hand, along, fat);
  const hanging = (s: 1 | -1) => (s > 0 ? right : left)(v(s * 0.29, 0.26, 0.02), v(s * 0.27, 0.04, -0.05), v3(0, 0, -1));
  const slung = () => laid(garand(), v(0.02, 0.2, 0.33), v3(-0.38, 1, 0.02), 0);
  switch (kind) {
    case 'rifle': {
      // The elbow well out, the butt in the shoulder, and the left hand well forward under the stock.
      const at = v(AIM_X, AIM_Y - 0.024, -0.17);
      return [
        ...laid(garand(), at, v3(0, 0, -1)),
        ...right(v(0.355, 0.315, -0.13), v(AIM_X + 0.012, AIM_Y - 0.062, -0.12), v3(0, 0.5, -1)),
        ...left(v(-0.09, 0.27, -0.36), v(AIM_X - 0.012, AIM_Y - 0.068, -0.5), v3(0.2, 0, -1)),
      ];
    }
    case 'charge': {
      // Bayonet fixed, rifle low across him, coming straight at you.
      const dir = v3(-0.2, 0.16, -1).normalize();
      const at = v(0.215, 0.155, -0.12);
      const on = (t: number, drop: number) => at.clone().addScaledVector(dir, t).add(v3(0, drop, 0));
      return [
        ...laid(garand(true), at, dir, 0.25),
        ...right(v(0.36, 0.26, 0.17), on(-0.07, -0.03), dir),
        ...left(v(-0.27, 0.22, -0.16), on(0.37, -0.035), dir),
      ];
    }
    case 'throw': {
      // Wound right back with a grenade, sighting along his other arm.
      const hand = v(0.4, 0.86, 0.3);
      return [
        ...right(v(0.44, 0.6, 0.24), hand, v3(1, 0, 0)),
        ball(0.055, hand.clone().add(v3(0, 0.055, 0.02)), 1, 1.25, 1, 8),
        pad(0.026, 0.05, 0.026, hand.x, hand.y + 0.135, hand.z + 0.02),
        ...left(v(-0.24, 0.53, -0.36), v(-0.15, 0.62, -0.66), v3(1, 0.2, 0)),
        ...slung(),
      ];
    }
    case 'pistol': {
      // An officer: pistol out in front, field glasses in the other hand.
      const hand = v(0.19, 0.52, -0.56);
      const glasses = v(-0.13, 0.33, -0.27);
      return [
        ...right(v(0.31, 0.38, -0.24), hand, v3(0, 1, -0.2)),
        cutout([[0.05, 0.045], [0.052, 0.012], [0.028, 0.008], [0.036, -0.075], [-0.008, -0.08], [-0.016, 0.0], [-0.15, 0.012], [-0.152, 0.046]], 0.03, 0.006).translate(hand.x, hand.y + 0.03, hand.z - 0.02),
        ...left(v(-0.3, 0.24, -0.12), glasses.clone().add(v3(-0.03, 0, 0.02)), v3(1, 0, 0)),
        ...[-0.036, 0.036].flatMap((x) => [
          new THREE.CylinderGeometry(0.034, 0.026, 0.1, 8).rotateX(-Math.PI / 2).translate(glasses.x + x, glasses.y + 0.045, glasses.z - 0.05),
        ]),
        pad(0.05, 0.03, 0.05, glasses.x, glasses.y + 0.045, glasses.z - 0.03),
      ];
    }
    case 'cheer': {
      const gun = mergeGeometries(garand()).rotateY(Math.PI / 2).translate(0.05, hips.y + 1.12, hips.z - 0.06);
      return [
        gun,
        ...right(v(0.4, 0.78, -0.02), v(0.32, 1.09, -0.06), v3(1, 0, 0)),
        ...left(v(-0.4, 0.78, -0.02), v(-0.32, 1.09, -0.06), v3(1, 0, 0)),
      ];
    }
    case 'launcher': {
      // A bazooka on his shoulder, tipped up at the sky.
      const d = v3(0, Math.sin(AA_AIM_PITCH), -Math.cos(AA_AIM_PITCH)); // along the tube
      const down = v3(0, -Math.cos(AA_AIM_PITCH), -Math.sin(AA_AIM_PITCH)); // under it
      const shoulder = v(0.2, 0.62, 0.02);
      const along = (t: number, below = 0) => shoulder.clone().addScaledVector(d, t).addScaledVector(down, below);
      const tilt = (g: THREE.BufferGeometry, at: V) => g.rotateX(AA_AIM_PITCH - Math.PI / 2).translate(at.x, at.y, at.z);
      return [
        tilt(new THREE.CylinderGeometry(0.068, 0.068, 1.35, 12), along(0.2)), // tube
        ...[-0.4, 0.05, 0.62].map((t) => tilt(new THREE.CylinderGeometry(0.076, 0.076, 0.035, 12), along(t))), // bands
        tilt(new THREE.CylinderGeometry(0.075, 0.105, 0.14, 12), along(-0.52)), // flared back end
        tilt(new THREE.ConeGeometry(0.1, 0.3, 12), along(1.05)), // warhead
        ball(0.1, along(0.9), 1, 1.2, 1),
        tilt(block(0.05, 0.05, 0.16), along(0.3, 0.1)), // trigger housing
        pad(0.04, 0.09, 0.1, 0.11, along(0.4).y, along(0.4).z), // sight
        ...right(v(0.36, 0.38, -0.02), along(0.1, 0.12), v3(0, 0.4, -1)),
        ...left(v(-0.1, 0.46, -0.32), along(0.5, 0.1), v3(0.4, 0.4, -1)),
      ];
    }
    case 'wave':
      return [
        ...right(v(0.42, 0.7, -0.02), v(0.48, 0.98, -0.04), v3(1, 0, 0)),
        ...[-0.03, -0.01, 0.01, 0.03].map((x) => limb(v(0.48 + x, 1.02, -0.04), v(0.49 + x * 1.8, 1.12, -0.04), 0.014)), // an open hand
        ...hanging(-1),
        ...slung(),
      ];
    case 'salute':
      return [
        ...right(v(0.42, 0.62, -0.02), v(0.17, 0.75, -0.15), v3(0, 0.3, -1)),
        pad(0.13, 0.022, 0.06, 0.12, hips.y + 0.765, hips.z - 0.175, 0.2, 0.3), // flat hand at the brim
        ...hanging(-1),
        ...slung(),
      ];
    case 'carry':
      return [
        ...right(v(0.33, 0.28, -0.2), v(0.3, 0.44, -0.52), v3(0, 0, -1)),
        ...left(v(-0.33, 0.28, -0.2), v(-0.3, 0.44, -0.52), v3(0, 0, -1)),
      ];
    case 'point':
      return [
        ...right(v(0.32, 0.54, -0.24), v(0.33, 0.63, -0.52), v3(-1, 0, 0)),
        limb(v(0.33, 0.64, -0.55), v(0.335, 0.655, -0.69), 0.017), // pointing finger
        ...left(v(-0.38, 0.3, 0.03), v(-0.21, 0.11, -0.06), v3(0, 0, -1)), // other hand on the hip
        ...slung(),
      ];
    case 'flag': {
      const pole = FLAG_POLE_AT;
      return [
        ...right(v(0.3, 0.38, -0.2), v3(pole.x + 0.02, hips.y + 0.55, pole.z), v3(0, 1, 0)),
        ...left(v(-0.3, 0.24, -0.2), v3(pole.x - 0.02, hips.y + 0.3, pole.z), v3(0, 1, 0)),
        new THREE.CylinderGeometry(0.022, 0.026, 2.3, 7).translate(pole.x, 1.15, pole.z), // the pole, planted in the ground
        ball(0.04, v3(pole.x, 2.32, pole.z)),
        pad(0.55, 0.36, 0.024, pole.x + 0.3, 2.1, pole.z), // the flag
      ];
    }
  }
}

/** Everything from the hips up. */
function upper(kind: Arms, s: Stance): THREE.BufferGeometry[] {
  const pose = posture(s);
  const R = pose(SHOULDER);
  const L = pose(v3(-SHOULDER.x, SHOULDER.y, SHOULDER.z));
  const parts = [...bent(trunk(!!s.suit), pose), ...arms(kind, s.hips, R, L, !!s.suit)];
  if (!s.suit) {
    const at = headAt(s);
    parts.push(...head(s.hat ?? 'helmet').map((g) => g.applyMatrix4(at)));
  }
  return parts;
}

/** Where the middle of his head is, and which way it's facing. */
export function headAt(s: Stance): THREE.Matrix4 {
  const neck = posture(s)(v3(0, 0.6, 0.005));
  return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, s.look ?? 0, -(s.tilt ?? 0), 'YXZ')).setPosition(neck.x, neck.y + 0.085, neck.z);
}

/** Where the middle of his chest is, and which way it's turned. */
function chestAt(s: Stance): THREE.Matrix4 {
  const pose = posture(s);
  const at = pose(v3(0, 0.35, 0));
  const x = pose(v3(0.1, 0.35, 0)).sub(at).normalize();
  const z = pose(v3(0, 0.35, 0.1)).sub(at).normalize();
  return new THREE.Matrix4().makeBasis(x, z.clone().cross(x).normalize(), z).setPosition(at);
}

/** Casts him in one piece, with a note of where his head and chest are, for whatever gets put on him. */
export function cast(parts: THREE.BufferGeometry[], s: Stance): THREE.BufferGeometry {
  const g = mergeGeometries(parts) as THREE.BufferGeometry;
  for (const p of parts) p.dispose();
  g.userData.head = headAt(s);
  g.userData.chest = chestAt(s);
  return g;
}

/** Where a figure's head is (the middle of it, and the way it faces), for putting something on it. */
export const headOf = (figure: THREE.BufferGeometry): THREE.Matrix4 | undefined => figure.userData.head as THREE.Matrix4 | undefined;
/** Where a figure's chest is, the same way (his pack's about 0.33 m behind it). */
export const chestOf = (figure: THREE.BufferGeometry): THREE.Matrix4 | undefined => figure.userData.chest as THREE.Matrix4 | undefined;

/** Puts something made to be worn (measured from the middle of the head, or of the chest) on a figure in whatever pose it's in. */
export function wear(item: THREE.Object3D, at: THREE.Matrix4 | undefined): void {
  if (!at) return;
  at.decompose(item.position, item.quaternion, item.scale);
}

let hairy: THREE.BufferGeometry | null = null;
/** Only a bare head, measured from the middle of it, to go under a hat on somebody who isn't one of these figures. */
export const bareHead = (): THREE.BufferGeometry => (hairy ??= cast(head('cap'), { hips: v3(0, 0, 0) }));

/** Just the helmet, a touch bigger, to go over his own as a cover in another colour. */
export const helmetCover = (): THREE.BufferGeometry => helmet()[0].scale(1.06, 1.05, 1.06);

/** The stand: an oblong with softened corners, not quite regular, with the nib where he was snapped off the frame. */
export function stand(halfWidth = 0.31, halfLength = 0.47, z = 0): THREE.BufferGeometry {
  const outline = new THREE.Shape();
  const n = 28;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a);
    const k = Math.sin(a);
    const wobble = 1 + 0.018 * Math.sin(a * 3 + 1) + 0.012 * Math.sin(a * 5);
    const x = Math.sign(c) * Math.abs(c) ** 0.72 * (halfWidth - 0.014) * wobble;
    const y = Math.sign(k) * Math.abs(k) ** 0.72 * (halfLength - 0.014) * wobble;
    if (i) outline.lineTo(x, y);
    else outline.moveTo(x, y);
  }
  const g = new THREE.ExtrudeGeometry(outline, { depth: 0.066, bevelEnabled: true, bevelSize: 0.014, bevelThickness: 0.012, bevelSegments: 1, steps: 1 });
  g.rotateX(-Math.PI / 2).translate(0, -0.018, z); // (its foot is a little under the ground, or you would see the shadow in beneath it)
  return mergeGeometries([mergeVertices(g), pad(0.05, 0.03, 0.04, halfWidth + 0.004, 0.03, z + 0.1)]);
}

const HIP = 0.095;
/** How high his hips are, standing and kneeling (the hats and caps are placed from here). */
export const HIPS: [number, number] = [0.95, 0.6];
/** How high the muzzle is, standing and kneeling. */
export const MUZZLE_HEIGHT: [number, number] = [HIPS[0] + AIM_Y, HIPS[1] + AIM_Y];
/** Where the muzzle is on the standing figure. */
export const MUZZLE_AT = v3(AIM_X, MUZZLE_HEIGHT[0], RIFLE_MUZZLE - 0.17);

const suitRings = (at: V[]) => at.map((a) => new THREE.TorusGeometry(0.11, 0.025, 5, 12).rotateX(Math.PI / 2).translate(a.x, a.y + 0.08, a.z));

/** On his feet: left foot forward, right foot back and turned out. */
export function standingFigure(kind: Arms = 'rifle', suit = false, hat: Hat = 'helmet'): THREE.BufferGeometry {
  const hips = v3(0, HIPS[0], 0);
  const y = hips.y - 0.05;
  const front = v3(-0.13, 0.13, -0.25);
  const back = v3(0.15, 0.13, 0.23);
  const fat = suit ? 1.14 : 1;
  const stance: Stance = { hips, suit, hat };
  // (In a space suit he stands square: the pack and the bubble helmet don't bend.)
  if (suit) stance.twist = 0;
  else if (kind === 'rifle') Object.assign(stance, { twist: 0.5, lean: 0.07, tilt: 0.13, look: -0.04 });
  else if (kind === 'throw') Object.assign(stance, { twist: 0.75, lean: -0.1, tilt: -0.05 });
  else if (kind === 'pistol') Object.assign(stance, { twist: -0.25, lean: 0.04 });
  else if (kind === 'launcher') Object.assign(stance, { twist: 0.2 });
  return cast([
    stand(),
    ...leg(v3(-HIP, y, -0.01), v3(-0.13, 0.54, -0.2), front, 0.08, 0, fat),
    ...leg(v3(HIP, y, 0.01), v3(0.14, 0.53, 0.09), back, -0.62, 0, fat),
    ...(suit ? suitRings([front, back]) : []),
    ...upper(kind, stance),
  ], stance);
}

/** Standing with his feet together, arms up, rifle held high over his head. */
export function cheeringFigure(suit = false): THREE.BufferGeometry {
  const hips = v3(0, HIPS[0], 0);
  const y = hips.y - 0.05;
  const a = v3(-0.15, 0.13, -0.09);
  const b = v3(0.15, 0.13, 0.06);
  const fat = suit ? 1.14 : 1;
  const stance: Stance = { hips, suit, lean: suit ? 0 : -0.05 };
  return cast([
    stand(0.33, 0.36),
    ...leg(v3(-HIP, y, 0), v3(-0.13, 0.53, -0.07), a, 0.25, 0, fat),
    ...leg(v3(HIP, y, 0), v3(0.13, 0.53, 0.02), b, -0.35, 0, fat),
    ...(suit ? suitRings([a, b]) : []),
    ...upper('cheer', stance),
  ], stance);
}

/** Down on his right knee, his left elbow over the other one. */
export function kneelingFigure(suit = false, hat: Hat = 'helmet', kind: Arms = 'rifle'): THREE.BufferGeometry {
  const hips = v3(0, HIPS[1], 0);
  const front = v3(-0.13, 0.13, -0.31);
  const fat = suit ? 1.14 : 1;
  const knee = v3(0.15, 0.13, 0.03);
  const toe = v3(0.16, 0.19, 0.47);
  const firing = kind === 'rifle';
  const stance: Stance = suit ? { hips, suit } : { hips, hat, twist: firing ? 0.5 : -0.2, lean: 0.07, tilt: firing ? 0.13 : 0, look: -0.04 };
  return cast([
    stand(0.32, 0.55, 0.06),
    ...leg(v3(-HIP, hips.y - 0.05, 0), v3(-0.14, 0.55, -0.34), front, 0.08, 0, fat),
    ...leg(v3(HIP, hips.y - 0.05, 0.04), knee, toe, 0, 1.15, fat),
    ...upper(kind, stance),
  ], stance);
}

/** Charging: leaning into it, up on the toe of his back foot, bayonet fixed. */
export function chargingFigure(hat: Hat = 'helmet'): THREE.BufferGeometry {
  const hips = v3(0, HIPS[0] - 0.03, 0);
  const y = hips.y - 0.05;
  const stance: Stance = { hips, hat, twist: 0.12, lean: 0.24 };
  return cast([
    stand(0.3, 0.56, 0.04),
    ...leg(v3(-HIP, y, -0.02), v3(-0.13, 0.57, -0.33), v3(-0.13, 0.13, -0.29), 0.05),
    ...leg(v3(HIP, y, 0.02), v3(0.12, 0.49, 0.14), v3(0.13, 0.255, 0.5), -0.05, 0.85),
    ...upper('charge', stance),
  ], stance);
}
