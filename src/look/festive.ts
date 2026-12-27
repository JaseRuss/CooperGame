import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PartBuilder } from '../utils/modelKit';
import { plastic } from '../utils/plastic';
import { mulberry32 } from '../utils/rng';
import { plantDepthMaterial, plantMaterial } from './flora/plantMaterial';
import { FIR_WIDE, festiveFir } from './flora/species';
import { paint, twinkle, type PaintColor } from './shader';

/**
 * Christmas decorations, as lists of painted parts (see `paint`): merge them into any model made
 * of `plastic` and they keep their own colours, in the same draw call. Each is made round its
 * own origin, to be moved into place with `put`. Nothing here is solid.
 */
export type Parts = THREE.BufferGeometry[];

const UP = new THREE.Vector3(0, 1, 0);
export const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Stands in a list of parts for a fir tree, until `festiveMesh` grows it: all it says is where, and how big. */
function firTree(h: number, turn: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(3 * size), size));
  g.userData.fir = new THREE.Matrix4().makeRotationY(turn).scale(v3(h, h, h));
  return g;
}

/** The firs themselves: every needle spray, in one draw call. */
function firs(places: THREE.Matrix4[]): THREE.InstancedMesh {
  const uniforms = { fade: { value: new THREE.Vector4(-2, -1, 1e6, 2e6) }, stand: { value: new THREE.Vector2(1, 0.004) } };
  const trees = new THREE.InstancedMesh(festiveFir(), plantMaterial(uniforms, 0.42), places.length);
  places.forEach((at, i) => trees.setMatrixAt(i, at));
  trees.customDepthMaterial = plantDepthMaterial(uniforms);
  trees.castShadow = trees.receiveShadow = true;
  return trees;
}

/** Moves parts into place (they're changed, not copied). */
export function put(parts: Parts, x: number, y: number, z: number, ry = 0, scale = 1, rx = 0, rz = 0): Parts {
  const m = new THREE.Matrix4().compose(v3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), v3(scale, scale, scale));
  for (const g of parts) {
    g.applyMatrix4(m);
    (g.userData.fir as THREE.Matrix4 | undefined)?.premultiply(m);
  }
  return parts;
}

/** Adds decorations to a model. `mat` is any plastic the model already uses (so they cost no extra draw call). */
export function hang(p: PartBuilder, mat: THREE.Material, parts: Parts): void {
  for (const g of parts) {
    p.add(g, mat);
    g.dispose();
  }
}

/** The plastic that decorations standing on their own are made of (all of it gets painted). */
export const festivePlastic = (): THREE.MeshPhysicalMaterial => plastic(0xf7f7f2);

/** Decorations as a mesh of their own. */
export function festiveMesh(parts: Parts, castShadow = true): THREE.Mesh {
  const growing = parts.flatMap((g) => (g.userData.fir ? [g.userData.fir as THREE.Matrix4] : []));
  // Not every shape has an index, so none of them keep one.
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of flat) n += g.attributes.position.count;
  const geo = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
    const out = new Float32Array(n * size);
    let at = 0;
    for (const g of flat) {
      out.set(g.attributes[name].array as Float32Array, at);
      at += g.attributes[name].count * size;
    }
    geo.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  geo.computeBoundingSphere();
  for (const g of flat) g.dispose();
  const mesh = new THREE.Mesh(geo, festivePlastic());
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  if (growing.length) mesh.add(firs(growing));
  return mesh;
}

const ball = (r: number, at: THREE.Vector3, color: PaintColor, glow = 0, w = 10, h = 7): THREE.BufferGeometry =>
  paint(new THREE.SphereGeometry(r, w, h), color, glow).translate(at.x, at.y, at.z);

/** A stick between two points. */
function stick(a: THREE.Vector3, b: THREE.Vector3, r: number, color: PaintColor, taper = 1, sides = 6): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r * taper, r, a.distanceTo(b), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize()));
  return paint(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color);
}

/** A tube through some points. */
function tube(points: THREE.Vector3[], r: number, color: PaintColor, steps = 12, sides = 6): THREE.BufferGeometry {
  return paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), steps, r, sides), color);
}

/**
 * A Santa hat for a head of radius `r`, its fur band round the origin: the red cone flops over
 * backwards (+Z) and a little to one side. `cap` and `trim` recolour it (a green elf's hat, say).
 */
export function santaHat(r: number, cap: PaintColor = 'red', trim: PaintColor = 'white'): Parts {
  const rings = 7;
  const spine: THREE.Vector3[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const over = Math.max(0, t - 0.35) / 0.65;
    spine.push(v3(r * 0.5 * over * over, r * (1.75 * t - 0.85 * over * over), r * (0.15 * t + 1.2 * over * over)));
  }
  // A cone whose rings follow the spine.
  const sides = 12;
  const cone = new THREE.CylinderGeometry(1, 1, 1, sides, rings, true);
  const pos = cone.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const ring = Math.round((pos.getY(i) + 0.5) * rings);
    const c = spine[ring];
    const dir = spine[Math.min(rings, ring + 1)].clone().sub(spine[Math.max(0, ring - 1)]).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir);
    const w = r * (1.02 - 0.86 * (ring / rings));
    const at = v3(pos.getX(i) * w, 0, pos.getZ(i) * w).applyQuaternion(q).add(c);
    pos.setXYZ(i, at.x, at.y, at.z);
  }
  cone.computeVertexNormals();
  const band = paint(new THREE.TorusGeometry(r * 1.03, r * 0.21, 7, 16).rotateX(Math.PI / 2), trim);
  const tip = spine[rings];
  return [paint(cone, cap), band, ball(r * 0.3, tip, trim, 0, 9, 6)];
}

/** A pair of antlers for a head of radius `r` centred on the origin, growing up and out from its top. */
export function antlers(r: number, color: PaintColor = 'brown'): Parts {
  const out: Parts = [];
  for (const s of [-1, 1]) {
    const root = v3(s * r * 0.35, r * 0.75, 0);
    const bend = v3(s * r * 1.05, r * 1.5, r * 0.12);
    const tip = v3(s * r * 1.35, r * 2.6, -r * 0.1);
    out.push(tube([root, bend, tip], r * 0.11, color, 7, 5));
    out.push(stick(bend, v3(s * r * 1.75, r * 1.9, -r * 0.2), r * 0.085, color, 0.6, 5));
    out.push(stick(v3(s * r * 1.22, r * 2.02, 0), v3(s * r * 0.75, r * 2.65, -r * 0.05), r * 0.08, color, 0.6, 5));
    out.push(ball(r * 0.11, tip, color, 0, 5, 4));
  }
  return out;
}

/** Rudolph's nose, glowing. */
export function redNose(r: number): Parts {
  return [ball(r, v3(0, 0, 0), 'red', 1.1, 12, 8)];
}

const LIGHTS: PaintColor[] = ['red', 'gold', 'green', 'blue', 'pink', 'orange'];

/** A bauble with hardly any triangles in it, for where there are hundreds: 20 of them, shaded as if it were round. */
export function bauble(r: number, at: THREE.Vector3, color: PaintColor, glow = 0.12): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 0);
  (g.attributes.normal as THREE.BufferAttribute).copy(g.attributes.position as THREE.BufferAttribute);
  g.normalizeNormals();
  return paint(g, color, glow).translate(at.x, at.y, at.z);
}

/** A round glass bauble with its cap on, hanging from `at`, for where you can get close to it. */
export function glassBall(r: number, at: THREE.Vector3, color: PaintColor): THREE.BufferGeometry {
  const globe = new THREE.IcosahedronGeometry(r, 2);
  (globe.attributes.normal as THREE.BufferAttribute).copy(globe.attributes.position as THREE.BufferAttribute);
  globe.normalizeNormals();
  const cap = new THREE.CylinderGeometry(r * 0.24, r * 0.28, r * 0.3, 7).toNonIndexed().translate(0, r * 1.06, 0);
  const out = mergeGeometries([paint(globe, color, 0.04), paint(cap, 'gold', 0.04)]) as THREE.BufferGeometry;
  return out.translate(at.x, at.y - r * 1.2, at.z);
}

/** A bulb on every point, in turn through the colours, twinkling. */
export function bulbs(points: THREE.Vector3[], r: number, colors: PaintColor[] = LIGHTS): Parts {
  return points.map((p, i) => {
    // Eight triangles each, shaded as if it were round, and a bit taller than it's wide.
    const g = new THREE.OctahedronGeometry(r, 0);
    (g.attributes.normal as THREE.BufferAttribute).copy(g.attributes.position as THREE.BufferAttribute);
    g.normalizeNormals();
    return paint(g.scale(0.82, 1.15, 0.82), colors[i % colors.length], twinkle(i * 0.38)).translate(p.x, p.y, p.z);
  });
}

/** One bulb as it is from right beside it: the glass, pointing down, and the socket it's screwed into. About 70 triangles. */
export function lampBulb(r: number, color: PaintColor, glow: number): THREE.BufferGeometry {
  const turned = (profile: number[][], sides: number) => new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x * r, y * r)), sides).toNonIndexed();
  return mergeGeometries([
    paint(turned([[0.001, -1.5], [0.5, -1.05], [0.78, -0.4], [0.7, 0.15], [0.42, 0.55]], 7), color, glow),
    paint(turned([[0.46, 0.45], [0.46, 1.05], [0.001, 1.1]], 6), 'black'),
  ]) as THREE.BufferGeometry;
}

/** Points along a string hung between two posts, sagging by `sag`, about `gap` apart. */
export function strung(a: THREE.Vector3, b: THREE.Vector3, gap: number, sag = 0): THREE.Vector3[] {
  const n = Math.max(1, Math.round(a.distanceTo(b) / gap));
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const p = a.clone().lerp(b, t);
    p.y -= sag * 4 * t * (1 - t);
    return p;
  });
}

/** A string of fairy lights from `a` to `b`, wire and all. */
export function lightString(a: THREE.Vector3, b: THREE.Vector3, gap: number, sag: number, r: number, colors: PaintColor[] = LIGHTS): Parts {
  const points = strung(a, b, gap, sag);
  const wire = paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.length > 1 ? points : [a, b]), Math.min(24, points.length * 2), r * 0.22, 3), 'black');
  return [wire, ...bulbs(points.map((p) => p.clone().setY(p.y - r * 0.8)), r, colors)];
}

/** A wreath of radius `r` facing -Z, with berries and a red bow at the bottom. `simple` is a plainer one for seeing far off, with a quarter of the triangles. */
export function wreath(r: number, simple = false): Parts {
  if (simple) {
    const plain: Parts = [paint(new THREE.TorusGeometry(r, r * 0.28, 5, 11), 'pine')];
    for (let i = 0; i < 3; i++) plain.push(bauble(r * 0.15, v3(Math.cos(i * 2.1 + 0.5) * r, Math.sin(i * 2.1 + 0.5) * r, -r * 0.27), 'gold'));
    plain.push(paint(new THREE.OctahedronGeometry(r * 0.5).scale(1.2, 0.6, 0.4), 'red').translate(0, -r * 1.02, -r * 0.3));
    return plain;
  }
  const out: Parts = [
    paint(new THREE.TorusGeometry(r, r * 0.26, 7, 18), 'pine'),
    paint(new THREE.TorusGeometry(r, r * 0.17, 5, 14).translate(0, 0, -r * 0.15), 'green'),
  ];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.35;
    out.push(ball(r * 0.1, v3(Math.cos(a) * r, Math.sin(a) * r, -r * 0.29), i % 3 === 0 ? 'gold' : 'red', 0.12, 6, 4));
  }
  for (const s of [-1, 1]) {
    out.push(paint(new THREE.SphereGeometry(r * 0.3, 7, 5).scale(1.1, 0.7, 0.45).rotateZ(s * 0.35), 'red').translate(s * r * 0.3, -r * 1.02, -r * 0.34));
    out.push(paint(new THREE.BoxGeometry(r * 0.16, r * 0.6, r * 0.06).rotateZ(s * 0.3), 'red').translate(s * r * 0.16, -r * 1.4, -r * 0.3));
  }
  out.push(ball(r * 0.13, v3(0, -r * 1.02, -r * 0.42), 'red', 0, 6, 5));
  return out;
}

/** The ribbon and bow round a box `w` × `h` × `d` standing on the origin. */
export function ribbon(w: number, h: number, d: number, color: PaintColor): Parts {
  const t = Math.min(w, d) * 0.16;
  const o = 0.012 + Math.min(w, d) * 0.02;
  const bow = Math.min(w, d) * 0.2;
  return [
    paint(new THREE.BoxGeometry(t, h + o, d + o * 2), color).translate(0, h / 2 + o / 2, 0),
    paint(new THREE.BoxGeometry(w + o * 2, h + o, t), color).translate(0, h / 2 + o / 2, 0),
    ...[-1, 1].flatMap((s) => [
      paint(new THREE.TorusGeometry(bow, bow * 0.3, 5, 10).scale(1, 0.62, 1).rotateY(0.5).rotateZ(s * 0.5), color).translate(s * bow * 0.95, h + bow * 0.65, 0),
    ]),
    ball(bow * 0.42, v3(0, h + bow * 0.4, 0), color, 0, 7, 5),
  ];
}

/** A wrapped present standing on the origin. */
export function present(w: number, h: number, d: number, paper: PaintColor, band: PaintColor): Parts {
  return [paint(new THREE.BoxGeometry(w, h, d), paper).translate(0, h / 2, 0), ...ribbon(w, h, d, band)];
}

const WRAPS: [PaintColor, PaintColor][] = [['red', 'gold'], ['green', 'red'], ['blue', 'white'], ['white', 'red'], ['pink', 'white'], ['gold', 'green'], ['silver', 'blue']];

/** A heap of presents scattered within `radius` of the origin. */
export function presents(count: number, radius: number, size: number, seed = 1): Parts {
  const rng = mulberry32(seed * 977 + 5);
  const out: Parts = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rng() * 0.7;
    const r = radius * (0.72 + rng() * 0.28);
    const [paper, band] = WRAPS[Math.floor(rng() * WRAPS.length)];
    out.push(...put(present(size * (0.7 + rng() * 0.6), size * (0.5 + rng() * 0.7), size * (0.7 + rng() * 0.6), paper, band), Math.cos(a) * r, 0, Math.sin(a) * r, rng() * 3));
  }
  return out;
}

/** A candy cane `h` tall standing on the origin, its crook toward +X. */
export function candyCane(h: number, thick = h * 0.05): Parts {
  const crook = h * 0.17;
  const straight = h - crook;
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 6; i++) points.push(v3(0, (straight * i) / 6, 0));
  for (let i = 1; i <= 7; i++) {
    const a = Math.PI - (i / 7) * Math.PI * 1.12;
    points.push(v3(crook + Math.cos(a) * crook, straight + Math.sin(a) * crook, 0));
  }
  const curve = new THREE.CatmullRomCurve3(points);
  const steps = 34;
  const sides = 8;
  const whole = new THREE.TubeGeometry(curve, steps, thick, sides);
  // The stripes wind round it: whole faces go red or white.
  const g = whole.toNonIndexed();
  whole.dispose();
  const uv = g.attributes.uv;
  const red: number[] = [];
  const white: number[] = [];
  for (let i = 0; i < uv.count; i += 6) {
    const along = Math.min(uv.getX(i), uv.getX(i + 1), uv.getX(i + 2)) * steps;
    const round = Math.min(uv.getY(i), uv.getY(i + 1), uv.getY(i + 2)) * sides;
    (((Math.round(along) + Math.round(round) * 0.5) % 4) < 2 ? red : white).push(i);
  }
  const pick = (faces: number[]): THREE.BufferGeometry => {
    const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal'] as const) {
      const from = g.attributes[name].array as Float32Array;
      const to = new Float32Array(faces.length * 18);
      faces.forEach((f, i) => to.set(from.subarray(f * 3, f * 3 + 18), i * 18));
      out.setAttribute(name, new THREE.BufferAttribute(to, 3));
    }
    return out;
  };
  const parts = [paint(pick(red), 'red'), paint(pick(white), 'white'), ball(thick, curve.getPoint(1), 'white', 0, 8, 6)];
  g.dispose();
  return parts;
}

/** A snowman about 2.1 m tall standing on the origin and facing -Z. `hat` is what's on his head. */
export function snowman(hat: 'top' | 'santa' = 'top'): Parts {
  const out: Parts = [
    ball(0.62, v3(0, 0.5, 0), 'white', 0, 18, 12),
    ball(0.45, v3(0, 1.22, 0), 'white', 0, 16, 11),
    ball(0.31, v3(0, 1.76, 0), 'white', 0, 16, 11),
    paint(new THREE.ConeGeometry(0.06, 0.36, 8).rotateX(-Math.PI / 2), 'orange').translate(0, 1.76, -0.45),
    paint(new THREE.TorusGeometry(0.3, 0.075, 7, 18).rotateX(Math.PI / 2), 'red').translate(0, 1.52, 0),
    paint(new THREE.BoxGeometry(0.15, 0.5, 0.05).rotateZ(0.15).rotateX(0.1), 'red').translate(0.16, 1.27, -0.45),
  ];
  for (const s of [-1, 1]) {
    out.push(ball(0.042, v3(s * 0.11, 1.85, -0.275), 'black', 0, 7, 5));
    const hand = v3(s * 0.98, 1.6, -0.1);
    out.push(stick(v3(s * 0.38, 1.28, 0), hand, 0.026, 'brown', 0.7, 5));
    out.push(stick(hand, v3(s * 1.1, 1.76, -0.16), 0.016, 'brown', 0.7, 4), stick(hand, v3(s * 1.16, 1.6, -0.02), 0.016, 'brown', 0.7, 4));
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 4 - 0.5) * 1.3;
    out.push(ball(0.022, v3(Math.sin(a) * 0.16, 1.665 + Math.abs(a) * 0.05, -0.285), 'black', 0, 5, 4));
  }
  for (const y of [1.08, 1.24, 1.4]) out.push(ball(0.042, v3(0, y, -0.44 + (y - 1.22) ** 2), 'black', 0, 6, 5));
  if (hat === 'top') {
    out.push(
      paint(new THREE.CylinderGeometry(0.36, 0.36, 0.045, 20), 'black').translate(0, 2.0, 0),
      paint(new THREE.CylinderGeometry(0.235, 0.225, 0.36, 18), 'black').translate(0, 2.2, 0),
      paint(new THREE.CylinderGeometry(0.236, 0.232, 0.08, 18), 'red').translate(0, 2.07, 0),
    );
  } else {
    out.push(...put(santaHat(0.27), 0, 1.96, 0.02, 0.4));
  }
  return out;
}

/** A gold star of radius `r` facing ±Z, its middle on the origin. */
export function star(r: number, glow = 0.9): Parts {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const d = i % 2 ? r * 0.45 : r;
    if (i) s.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    else s.moveTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: r * 0.16, bevelEnabled: true, bevelThickness: r * 0.1, bevelSize: r * 0.08, bevelSegments: 1 });
  return [paint(g.translate(0, 0, -r * 0.08), 'gold', glow)];
}

/**
 * A Christmas tree `h` tall standing on the origin: a real fir (see `festiveMesh`), with tinsel,
 * fairy lights, baubles, a star on top, and presents round the foot.
 */
export function christmasTree(h: number, seed = 1, withPresents = true): Parts {
  const rng = mulberry32(seed * 131 + 17);
  const out: Parts = [firTree(h, rng() * Math.PI * 2)];
  // Where the ends of the branches come to, `t` of the way up.
  const wide = (t: number) => h * (FIR_WIDE / 2) * (1 - t) ** 0.86;
  const tip = (t: number, a: number, r = 1) => v3(Math.cos(a) * wide(t) * r, h * t + wide(t) * (t * 0.95 - 0.3) * r, Math.sin(a) * wide(t) * r);
  // Baubles hang from them, bigger lower down.
  const many = Math.round(34 + h * 3);
  for (let i = 0; i < many; i++) {
    const t = 0.08 + 0.84 * (1 - Math.sqrt(1 - (i + 0.5) / many));
    const at = tip(t, i * 2.39996 + rng() * 0.3, 0.72 + rng() * 0.12);
    const r = h * (0.0105 + (1 - t) * 0.0075) * (0.8 + rng() * 0.4);
    out.push(ball(r, at.setY(at.y - r * 1.4), (['red', 'gold', 'blue', 'silver', 'red', 'pink'] as const)[Math.floor(rng() * 6)], 0.05, 12, 9));
  }
  // Strings of gold beads looped round it from branch to branch, and lights winding up between.
  const loops = 5;
  for (let i = 0, turned = 0, t = 0.12; t < 0.93; i++) {
    const at = tip(t, turned, 0.84);
    const swag = Math.abs(Math.sin(turned * 3.5));
    out.push(ball(h * 0.0052, at.setY(at.y - swag * h * 0.018), 'gold', 0.06, 6, 4));
    // (As far apart as they're wide, however far round it is up there.)
    const step = Math.min(0.5, (h * 0.0135) / Math.max(wide(t) * 0.84, 0.001));
    turned += step;
    t += (step / (Math.PI * 2 * loops)) * 0.81;
  }
  const lights: THREE.Vector3[] = [];
  const count = Math.round(80 + h * 6);
  for (let i = 0; i < count; i++) {
    const t = 0.06 + 0.88 * (1 - (1 - i / count) ** 0.62);
    lights.push(tip(t, i * 0.41 + 2, 0.76 + rng() * 0.12));
  }
  out.push(...bulbs(lights, Math.min(0.06, h * 0.0085)));
  out.push(...put(star(h * 0.055), 0, h * 1.045, 0));
  if (withPresents) out.push(...presents(Math.min(14, 6 + Math.round(h)), h * 0.3 + 0.35, Math.min(1.1, 0.3 + h * 0.06), seed));
  return out;
}

/** Icicles hanging in a row from `a` to `b`. */
export function icicles(a: THREE.Vector3, b: THREE.Vector3, gap: number, length: number, seed = 3): Parts {
  const rng = mulberry32(seed);
  return strung(a, b, gap).map((p) => {
    const l = length * (0.4 + rng() * 0.8);
    return paint(new THREE.ConeGeometry(length * 0.09, l, 5, 1, true).rotateX(Math.PI), 'silver', 0.08).translate(p.x, p.y - l / 2, p.z);
  });
}

/** A swag of tinsel or holly from `a` to `b` with baubles along it. */
export function garland(a: THREE.Vector3, b: THREE.Vector3, sag: number, thick: number, seed = 0): Parts {
  const points = strung(a, b, Math.max(thick * 3, a.distanceTo(b) / 8), sag);
  return [
    tube(points.length > 1 ? points : [a, b], thick, 'pine', Math.min(20, points.length * 2), 6),
    ...points.map((p, i) => ball(thick * 0.7, p.clone().setY(p.y - thick * 0.8), (['red', 'gold', 'silver'] as const)[(i + seed) % 3], 0.12, 7, 5)),
  ];
}

/** A reindeer about 1.9 m to the shoulder, standing on the origin and facing -Z; `gallop` stretches its legs out. */
export function reindeer(rudolph = false, gallop = false): Parts {
  const out: Parts = [
    paint(new THREE.SphereGeometry(0.42, 14, 10).scale(0.85, 0.95, 1.7), 'tan').translate(0, 1.45, 0),
    paint(new THREE.SphereGeometry(0.3, 10, 8).scale(1, 1.05, 0.9), 'white').translate(0, 1.42, -0.58),
    tube([v3(0, 1.6, -0.6), v3(0, 1.95, -0.85), v3(0, 2.25, -0.98)], 0.17, 'tan', 6, 8),
    paint(new THREE.SphereGeometry(0.2, 12, 9).scale(0.85, 0.9, 1.5).rotateX(-0.25), 'tan').translate(0, 2.32, -1.12),
    ball(0.12, v3(0, 0, 0), 'white', 0, 8, 6).scale(1, 0.8, 1).translate(0, 2.23, -1.36),
    ball(rudolph ? 0.1 : 0.055, v3(0, 2.27, -1.46), rudolph ? 'red' : 'black', rudolph ? 1.5 : 0),
    ball(0.12, v3(0, 1.62, 0.72), 'white', 0, 7, 5),
    paint(new THREE.TorusGeometry(0.21, 0.045, 6, 14).rotateX(1.0), 'red').translate(0, 1.92, -0.82),
    ball(0.07, v3(0, 1.74, -1.02), 'gold', 0.3, 7, 5),
    paint(new THREE.TorusGeometry(0.42, 0.035, 5, 16), 'red').translate(0, 1.46, -0.2),
    ...put(antlers(0.24), 0, 2.32, -1.0),
  ];
  for (const s of [-1, 1]) {
    out.push(ball(0.03, v3(s * 0.15, 2.4, -1.22), 'black', 0, 6, 4));
    out.push(paint(new THREE.ConeGeometry(0.06, 0.24, 6).rotateZ(-s * 1.2), 'tan').translate(s * 0.26, 2.42, -0.98));
    for (const f of [-1, 1]) {
      const hip = v3(s * 0.22, 1.25, f * 0.5);
      const knee = gallop ? v3(s * 0.22, 0.85, f * (0.95 + s * 0.08)) : v3(s * 0.22, 0.68, f * 0.52);
      const hoof = gallop ? v3(s * 0.22, 0.62, f * 1.45) : v3(s * 0.22, 0.08, f * 0.5);
      out.push(stick(hip, knee, 0.1, 'tan', 0.7, 7), stick(knee, hoof, 0.065, 'tan', 0.85, 6), ball(0.08, hoof, 'black', 0, 6, 5));
    }
  }
  return out;
}

/** Santa's sleigh on its runners, facing -Z, with Santa at the reins and a sack of presents behind him. About 4 m long. */
export function sleigh(): Parts {
  const side = new THREE.Shape();
  side.moveTo(-1.7, 0);
  side.bezierCurveTo(-1.9, 0.9, -1.7, 1.5, -2.1, 1.7);
  side.bezierCurveTo(-1.4, 1.75, -1.1, 0.95, -0.3, 0.9);
  side.bezierCurveTo(0.4, 0.85, 0.9, 1.0, 1.2, 1.75);
  side.bezierCurveTo(1.6, 1.8, 1.7, 1.2, 1.5, 0);
  side.closePath();
  const shell = new THREE.ExtrudeGeometry(side, { depth: 1.7, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2, curveSegments: 10 });
  const out: Parts = [
    // The shape runs along X; turned so its curled front looks along -Z.
    paint(shell.translate(0, 0, -0.85).rotateY(-Math.PI / 2), 'red').translate(0, 0.55, 0),
    paint(new THREE.BoxGeometry(1.4, 0.1, 1.3), 'gold').translate(0, 1.6, 0.2),
  ];
  for (const s of [-1, 1]) {
    out.push(tube([v3(s * 0.75, 1.0, -2.4), v3(s * 0.75, 0.35, -2.2), v3(s * 0.75, 0.1, -1.5), v3(s * 0.75, 0.08, 0.5), v3(s * 0.75, 0.12, 1.9)], 0.07, 'gold', 20, 7));
    for (const z of [-1.1, 0.1, 1.3]) out.push(stick(v3(s * 0.75, 0.1, z), v3(s * 0.7, 0.65, z), 0.05, 'gold'));
    out.push(...bulbs(strung(v3(s * 0.96, 1.42, -0.8), v3(s * 0.96, 1.42, 0.9), 0.3, 0.12), 0.07));
  }
  // Santa.
  out.push(
    paint(new THREE.SphereGeometry(0.5, 14, 11).scale(1, 1.12, 0.92), 'red').translate(0, 2.05, 0.1),
    paint(new THREE.TorusGeometry(0.47, 0.075, 6, 18).rotateX(Math.PI / 2), 'black').translate(0, 1.92, 0.1),
    paint(new THREE.BoxGeometry(0.2, 0.16, 0.05), 'gold').translate(0, 1.92, -0.42),
    ball(0.26, v3(0, 2.72, 0.02), 'pink', 0, 12, 9),
    paint(new THREE.SphereGeometry(0.28, 12, 9).scale(1, 1.05, 0.75), 'white').translate(0, 2.55, -0.14),
    ball(0.06, v3(0, 2.74, -0.27), 'red'),
    ...put(santaHat(0.27), 0, 2.86, 0.04),
  );
  for (const s of [-1, 1]) {
    out.push(stick(v3(s * 0.42, 2.3, 0), v3(s * 0.34, 2.05, -0.62), 0.13, 'red', 0.9, 8), ball(0.13, v3(s * 0.34, 2.05, -0.66), 'white'), ball(0.1, v3(s * 0.34, 2.06, -0.76), 'black'));
    out.push(ball(0.03, v3(s * 0.09, 2.8, -0.23), 'black', 0, 6, 4));
  }
  // The sack, with presents poking out of the top.
  out.push(
    paint(new THREE.SphereGeometry(0.72, 14, 11).scale(1, 1.05, 0.85), 'brown').translate(0, 1.95, 1.05),
    ...put(present(0.45, 0.45, 0.45, 'blue', 'gold'), -0.25, 2.5, 1.0, 0.5),
    ...put(present(0.4, 0.55, 0.4, 'green', 'red'), 0.28, 2.45, 1.05, -0.4),
    ...put(present(0.35, 0.35, 0.35, 'gold', 'red'), 0.02, 2.6, 1.3, 0.2),
  );
  return out;
}
