import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { ball, helmetCover, pad, shape, sweep, v3, wear, type Ring, type V } from '../entities/armyMen';
import { greatHelm } from '../entities/knights';
import { cord, insideOut, sheet } from '../utils/shapes';
import { CHRISTMAS } from '../core/season';
import { ARMY_GREEN, plastic, shade } from '../utils/plastic';
import { shining } from './lights';
import { paintable, plainSkyInGlass } from './shader';

/**
 * The Toy Box: hats for the player's soldier, and other plastics to cast him in. How they're won is
 * in `src/core/medals.ts`, and how they're put on him in `outfit.ts`.
 *
 * You see your own man from behind and a little to the right, so that's the side each of these has
 * to be recognisable from. They're measured from the middle of the head, facing -Z, or for what goes
 * round his neck from the middle of his chest: put them on with `dressUp`. All but `overHelmet` ones go
 * on a bare head, as a real hat does, so the figure wants to be one with `hat: 'cap'`.
 */
export interface Toy {
  /** Worn on his head. */
  head: THREE.Group;
  /** Worn round his neck and down his back, measured from his chest. */
  chest?: THREE.Group;
  /** Whatever joins the two (a hose), made to fit how he's standing: given where his head and chest are. */
  link?: (head: THREE.Matrix4, chest: THREE.Matrix4) => THREE.Mesh;
  /** He keeps his helmet on under it. */
  overHelmet?: boolean;
  /** And at Christmas his Santa hat goes on over it. */
  underSanta?: boolean;
}

/** One of each hat, made when it's first wanted: everyone who wears it shares its shapes. */
const made = new Map<ToyName, Toy>();
function toy(name: ToyName): Toy {
  let t = made.get(name);
  if (!t) made.set(name, (t = TOYS[name]()));
  return t;
}
/** What everybody's got on. */
const wearing = new WeakMap<THREE.Object3D, { name: ToyName; head: THREE.Group; chest?: THREE.Group; link?: THREE.Mesh }>();
/** The pieces of whatever hat somebody's got on. */
export function hatOn(figure: THREE.Object3D): THREE.Object3D[] {
  const on = wearing.get(figure);
  return on ? [on.head, on.chest, on.link].filter((p) => p !== undefined) : [];
}
/** Whether he keeps his helmet on under a hat, and at Christmas his Santa hat on top. */
export const worn = (name: ToyName): Pick<Toy, 'overHelmet' | 'underSanta'> => toy(name);

/**
 * Puts a hat on somebody (or takes it off: null), given where his head and chest are. Do it again when
 * he changes pose: it only moves what's on him already.
 */
export function dressUp(figure: THREE.Object3D, name: ToyName | null, head: THREE.Matrix4 | undefined, chest: THREE.Matrix4 | undefined): void {
  let on = wearing.get(figure);
  if (on && on.name !== name) {
    for (const part of [on.head, on.chest, on.link]) part?.removeFromParent();
    wearing.delete(figure);
    on = undefined;
  }
  if (!name || !head || !chest) return;
  if (!on) {
    const t = toy(name);
    wearing.set(figure, (on = { name, head: t.head.clone(), chest: t.chest?.clone() }));
    figure.add(on.head);
    if (on.chest) figure.add(on.chest);
  }
  wear(on.head, head);
  if (on.chest) wear(on.chest, chest);
  const link = toy(name).link?.(head, chest);
  if (link && on.link?.geometry !== link.geometry) {
    on.link?.removeFromParent();
    figure.add((on.link = link.clone()));
  }
}

// ---------- making them ----------

type Skin = number | ((face: number, at: V) => number);

/** One colour to a triangle, so an edge between two colours is as sharp as it is on a painted toy. */
function dyed(geo: THREE.BufferGeometry, skin: Skin): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position;
  const color = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  const at = v3(0, 0, 0);
  for (let i = 0; i < p.count; i += 3) {
    if (typeof skin === 'number') c.set(skin);
    else {
      at.set((p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3);
      c.set(skin(i / 3, at));
    }
    for (let k = 0; k < 3; k++) c.toArray(color, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}

/** Glossy moulded plastic in as many colours as you like. */
const PAINTED = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3 });
/** The same for wool, felt and hair, with hardly any shine. */
const WOOLLY = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
const HAIR = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide });
const GLASS = new THREE.MeshPhysicalMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.28, roughness: 0.05, clearcoat: 1, depthWrite: false });

function mesh(parts: THREE.BufferGeometry[], mat: THREE.Material): THREE.Mesh {
  const geo = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p))) as THREE.BufferGeometry;
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = !mat.transparent;
  m.receiveShadow = true;
  return m;
}
const group = (...parts: THREE.Object3D[]): THREE.Group => new THREE.Group().add(...parts);

/**
 * A closed shape round the vertical, from rows of points: `at(a, i)` is the point at angle `a` (0 in
 * front, going round to his right) in row `i`. The last row can come to a point (`tip`).
 */
function wrap(segs: number, rows: number, at: (a: number, i: number) => V, tip?: V): THREE.BufferGeometry {
  const pos: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j < segs; j++) pos.push(...at((j / segs) * Math.PI * 2, i).toArray());
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < segs; j++) {
    const [a, b] = [i * segs + j, i * segs + ((j + 1) % segs)];
    index.push(a, b, a + segs, b, b + segs, a + segs);
  }
  if (tip) {
    pos.push(...tip.toArray());
    for (let j = 0; j < segs; j++) index.push((rows - 1) * segs + j, (rows - 1) * segs + ((j + 1) % segs), rows * segs);
  }
  const g = shape(pos, index);
  // Right way out: rows going up with the angle going round clockwise from above face inwards.
  const p = g.attributes.position;
  const n = g.attributes.normal;
  let out = 0;
  for (let i = 0; i < p.count; i++) out += p.getX(i) * n.getX(i) + p.getZ(i) * n.getZ(i);
  if (out < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
    g.setIndex(index);
    g.computeVertexNormals();
  }
  return g;
}

type Row = [y: number, w: number, d: number];
/** Where a row of a hat is, going round a head whose middle is a little back from the figure's. */
const round = (a: number, [y, w, d]: Row, z = 0.014): V => v3(Math.sin(a) * w, y, z - Math.cos(a) * d);

/** A crescent sticking out in front for a cap's peak: how far round it goes, how far out, and how much it dips. */
function peak(half: number, reach: number, dip: number, y: number, w: number, d: number, thick = 0.012): THREE.BufferGeometry {
  // Its section: out along the top, round the edge and back underneath.
  const section: [number, number][] = [[-0.15, 0.5], [0.5, 0.5], [0.94, 0.5], [1, 0], [0.94, -0.5], [0.5, -0.5], [-0.15, -0.5]];
  return sheet((u, v, out) => {
    const a = (u * 2 - 1) * half;
    const [s, t] = section[Math.round(v * 6)];
    const far = reach * Math.cos((a / half) * (Math.PI / 2)) ** 0.6;
    const drop = dip * s * s + 0.03 * Math.sin(a) ** 2;
    out.set(Math.sin(a) * (w + far * s * 0.55), y - drop + t * thick, 0.014 - Math.cos(a) * (d + far * s));
  }, 16, 6);
}

/** A pompom: a dense ball of clipped wool, which moulded in plastic comes out as soft lumps all over. */
function pompom(r: number, at: V, colors: number[], lumps = 64): THREE.BufferGeometry {
  const tufts = Array.from({ length: lumps }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / lumps;
    const a = i * 2.39996;
    const k = Math.sqrt(1 - y * y);
    return v3(Math.cos(a) * k, y, Math.sin(a) * k);
  });
  const reach = 2.1 / Math.sqrt(lumps);
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, 9).deleteAttribute('normal').deleteAttribute('uv'));
  const p = g.attributes.position;
  const dir = v3(0, 0, 0);
  const nearest = (d: V): [number, number] => {
    let [which, best] = [0, 9];
    tufts.forEach((t, i) => {
      const far = t.distanceTo(d);
      if (far < best) [which, best] = [i, far];
    });
    return [which, best];
  };
  for (let i = 0; i < p.count; i++) {
    dir.fromBufferAttribute(p, i).normalize();
    const [which, far] = nearest(dir);
    const lump = Math.sqrt(Math.max(0, 1 - (far / reach) ** 2));
    dir.multiplyScalar(r * (0.8 + 0.2 * lump + 0.05 * Math.sin(which * 5.1)));
    p.setXYZ(i, dir.x, dir.y, dir.z);
  }
  g.computeVertexNormals();
  return dyed(g, (_, c) => colors[nearest(c.clone().normalize())[0] % colors.length]).translate(at.x, at.y, at.z);
}

/** A ribbed rubber hose through some points. */
function corrugated(line: V[], r: number): THREE.BufferGeometry {
  const path = new THREE.CatmullRomCurve3(line);
  const n = Math.round(path.getLength() / 0.0085);
  return sweep(Array.from({ length: n + 1 }, (_, i) => [path.getPointAt(i / n), r * (i % 2 ? 1.08 : 0.86)] as Ring), 10, v3(1, 0, 0), [0.1, 0.1]);
}

/** Woven cloth, drawn once: `draw` gets a square canvas that repeats. */
function woven(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d') as CanvasRenderingContext2D, size);
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.85 });
}
/**
 * Lays a pattern on a hat from the crown down, `scale` repeats to the metre: flat across the top, and
 * carrying on down the sides by as far as they drop from `top`, as cloth does.
 */
function patterned(geo: THREE.BufferGeometry, scale: number, top: number, turn = 0): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position;
  const uv = new Float32Array(p.count * 2);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  for (let i = 0; i < p.count; i++) {
    const [px, py, pz] = [p.getX(i), p.getY(i), p.getZ(i) - 0.014];
    const r = Math.hypot(px, pz);
    const k = 1 + Math.max(0, top - py) / Math.max(r, 0.06);
    uv[i * 2] = (px * k * c - pz * k * s) * scale;
    uv[i * 2 + 1] = (px * k * s + pz * k * c) * scale;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// ---------- the family's ----------

/** Cooper's: a toy crown in gold plastic, with a beaded band and a jewel under every point. */
export function crown(): Toy {
  const points = 8;
  const per = 10;
  const segs = points * per;
  const rows = 6;
  const top = (a: number) => {
    const f = ((a / (Math.PI * 2)) * points) % 1;
    const near = 1 - Math.abs(f - 0.5) * 2; // 1 at a point, 0 halfway between two
    return 0.115 + 0.125 * near ** 1.9;
  };
  const skin = (a: number, i: number): V => {
    // Up the outside and back down the inside.
    const inside = i >= rows;
    const v = (inside ? rows * 2 - 1 - i : i) / (rows - 1);
    const y = 0.045 + (top(a) - 0.045) * v;
    const r = 0.137 + (y - 0.045) * 0.3 - (inside ? 0.01 : 0);
    return v3(Math.sin(a) * r, y, 0.014 - Math.cos(a) * r * 1.12);
  };
  const metal = [wrap(segs, rows * 2, skin)];
  const spot = (a: number, y: number, out = 0) => {
    const r = 0.137 + (y - 0.045) * 0.3 + out;
    return v3(Math.sin(a) * r, y, 0.014 - Math.cos(a) * r * 1.12);
  };
  for (let i = 0; i < 40; i++) for (const y of [0.05, 0.094]) metal.push(ball(0.0085, spot((i / 40) * Math.PI * 2, y, 0.003), 1, 1, 1, 5));
  const jewels: THREE.BufferGeometry[] = [];
  const colors = [0xd8203f, 0x2a6fe0, 0x1f9a4a, 0x8a35c8];
  for (let i = 0; i < points; i++) {
    const a = ((i + 0.5) / points) * Math.PI * 2;
    metal.push(ball(0.017, spot(a, 0.248), 1, 1, 1, 8));
    metal.push(new THREE.TorusGeometry(0.021, 0.005, 5, 12).rotateY(Math.PI - a).translate(...spot(a, 0.128, 0.002).toArray()));
    jewels.push(dyed(ball(0.02, v3(0, 0, 0), 1, 1.15, 0.6, 8).rotateY(Math.PI - a).translate(...spot(a, 0.128, 0.007).toArray()), colors[i % 4]));
  }
  const head = group(mesh(metal, goldPlastic(1)), mesh(jewels, PAINTED));
  head.rotation.set(0.05, 0, -0.07);
  return { head: group(head) };
}

/** Mum's: two hearts bobbing about on springs, on a band over his helmet. */
export function heartBoppers(): Toy {
  const heart = (size: number) => {
    const s = new THREE.Shape();
    s.moveTo(0, -size);
    s.bezierCurveTo(size * 1.3, -size * 0.1, size * 0.9, size * 0.95, 0, size * 0.45);
    s.bezierCurveTo(-size * 0.9, size * 0.95, -size * 1.3, -size * 0.1, 0, -size);
    return toCreasedNormals(new THREE.ExtrudeGeometry(s, { depth: size * 0.2, bevelEnabled: true, bevelSize: size * 0.2, bevelThickness: size * 0.3, bevelSegments: 5, curveSegments: 12 }).translate(0, 0, -size * 0.1), 0.9);
  };
  const parts: THREE.BufferGeometry[] = [];
  const band: Ring[] = [];
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * Math.PI;
    band.push([v3(-Math.cos(a) * 0.172, Math.sin(a) * 0.213 + 0.002, 0.008), 0.02, 0.007]);
  }
  parts.push(dyed(sweep(band, 7, v3(0, 0, 1), [0.5, 0.5], 3), 0xf58fb0));
  for (const s of [-1, 1]) {
    const foot = v3(s * 0.075, 0.19, 0.008);
    const lean = v3(s * 0.32, 1, 0.04).normalize();
    const side = v3(0, 0, 1).cross(lean).normalize();
    const coil: number[][] = [];
    for (let i = 0; i <= 54; i++) {
      const t = i / 54;
      const a = t * Math.PI * 2 * 5.5;
      const r = 0.014 * Math.min(1, t * 8, (1 - t) * 8);
      coil.push(foot.clone().addScaledVector(lean, t * 0.115).addScaledVector(side, Math.cos(a) * r).add(v3(0, 0, Math.sin(a) * r)).toArray());
    }
    parts.push(dyed(cord(coil, 0.0038, 90, 5), 0xd6dae0));
    const at = foot.clone().addScaledVector(lean, 0.19);
    parts.push(dyed(heart(0.07).rotateZ(-s * 0.32).translate(at.x, at.y, at.z), 0xe0203f));
  }
  return { head: group(mesh(parts, PAINTED)), overHelmet: true };
}

/** Dad's: a chef's tall hat, pleated above its band and a bit crumpled on top. */
export function chefsHat(): Toy {
  const pleats = 24;
  // Height, how wide it is, and how deep its pleats are.
  const rows: [number, number, number][] = [
    [0.05, 0.118, 0], [0.036, 0.124, 0], [0.04, 0.13, 0], [0.118, 0.132, 0], [0.123, 0.128, 0], [0.13, 0.128, 0.03], [0.2, 0.134, 0.06],
    [0.29, 0.146, 0.075], [0.352, 0.154, 0.08], [0.385, 0.15, 0.085], [0.404, 0.13, 0.08], [0.408, 0.092, 0.08], [0.4, 0.045, 0.06],
  ];
  const cloth = wrap(pleats * 4, rows.length, (a, i) => {
    const [y, r, deep] = rows[i];
    const fold = Math.abs(((a / (Math.PI * 2)) * pleats) % 1 - 0.5) * 2; // sharp in, sharp out: they're ironed
    const up = Math.max(0, (y - 0.13) / 0.28);
    const soft = 1 + up * 0.035 * Math.sin(a * 3 + 0.8) + up * 0.02 * Math.sin(a * 5 + 2);
    const w = r * soft * (1 - deep * (1 - fold));
    // It has a lean to it, and one side has sunk.
    return v3(Math.sin(a) * w + up * up * 0.022, y - up * up * 0.018 * (1 + Math.sin(a + 0.6)), 0.014 - Math.cos(a) * w * 1.1 + up * up * 0.02);
  }, v3(0.02, 0.382, 0.032));
  // (White on white hardly shows, so the insides of the pleats are a shade darker.)
  return { head: group(mesh([dyed(cloth, (face) => (Math.floor(face / (pleats * 8)) > 4 && [3, 0].includes(Math.floor((face % (pleats * 8)) / 2) % 4) ? 0xe3e6ea : 0xfaf9f4))], WOOLLY)) };
}

/** Innes': a tyrannosaurus's head for a hood, with his face where its mouth is and spikes down its back. */
export function dinosaurHood(): Toy {
  const skin = 0x4caf50;
  const dark = 0x2f8238;
  const parts: THREE.BufferGeometry[] = [];
  // Down over his head to his shoulders, open in front.
  const rows: [y: number, w: number, d: number, z: number][] = [
    [-0.225, 0.158, 0.15, 0.03], [-0.2, 0.146, 0.142, 0.03], [-0.16, 0.128, 0.134, 0.028], [-0.11, 0.128, 0.14, 0.026], [-0.05, 0.136, 0.152, 0.024],
    [0.01, 0.142, 0.16, 0.022], [0.07, 0.143, 0.162, 0.02], [0.12, 0.134, 0.152, 0.018], [0.165, 0.11, 0.126, 0.018], [0.195, 0.07, 0.08, 0.018],
  ];
  const hood = wrap(32, rows.length, (a, i) => {
    const [y, w, d, z] = rows[i];
    // The edges of the opening are drawn back, level with his ears.
    const front = Math.max(0, Math.cos(a));
    const back = i < 7 ? 0.72 * front ** 1.5 : 0;
    return v3(Math.sin(a) * w, y, z - Math.cos(a) * d * (1 - back));
  }, v3(0, 0.206, 0.018));
  parts.push(dyed(hood, skin));
  // Dark stripes tapering off round each side from his spine.
  for (const [y, w, d, z] of [[0.13, 0.13, 0.148, 0.018], [0.055, 0.144, 0.163, 0.02], [-0.025, 0.139, 0.157, 0.023], [-0.1, 0.129, 0.142, 0.026]]) {
    for (const s of [-1, 1]) {
      const rings: Ring[] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        const a = Math.PI - s * (0.12 + 1.15 * t);
        rings.push([v3(Math.sin(a) * w * 0.998, y - 0.03 * t * t, z - Math.cos(a) * d * 0.998), 0.003 + 0.021 * (1 - t) ** 0.8, 0.006]);
      }
      parts.push(dyed(sweep(rings, 6, v3(0, 1, 0), [0.3, 0.3]), dark));
    }
  }
  // The hem, in his pale belly colour. (Not in front, where it'd come through his chest as he leans.)
  parts.push(dyed(sweep(Array.from({ length: 21 }, (_, i) => {
    const a = Math.PI * (0.42 + (i / 20) * 1.16);
    return [v3(Math.sin(a) * 0.157, -0.222, 0.03 - Math.cos(a) * 0.149), 0.013, 0.012] as Ring;
  }), 7, v3(0, 1, 0)), 0xc5e17a));
  // The top jaw, over his eyes like the peak of a cap.
  const jaw: Ring[] = [[v3(0, 0.115, -0.02), 0.124, 0.076], [v3(0, 0.118, -0.12), 0.12, 0.074], [v3(0, 0.11, -0.2), 0.104, 0.058], [v3(0, 0.103, -0.265), 0.092, 0.05], [v3(0, 0.097, -0.305), 0.07, 0.038]];
  parts.push(dyed(sweep(jaw, 16, v3(1, 0, 0), [0.2, 0.5], 2.8), (_, at) => (at.y < 0.062 ? 0x8a2f3a : skin)));
  for (let i = 0; i < 13; i++) {
    const a = ((i - 6) / 6) * 1.35;
    const x = Math.sin(a) * 0.092;
    const z = i === 6 ? -0.315 : -0.11 - Math.cos(a) * 0.2;
    const big = 0.034 + 0.014 * Math.abs(Math.sin(i * 1.9));
    parts.push(dyed(new THREE.ConeGeometry(0.0125, big, 6).rotateX(Math.PI).translate(x, 0.056 - big / 2 + 0.008, z), 0xfbfaf0));
  }
  for (const s of [-1, 1]) {
    parts.push(dyed(ball(0.034, v3(s * 0.082, 0.182, -0.085), 1, 1, 1, 12), 0xfdfdf5), dyed(ball(0.018, v3(s * 0.096, 0.188, -0.108), 0.8, 1.2, 0.8, 8), 0x14161a));
    parts.push(dyed(sweep([[v3(s * 0.045, 0.2, -0.12), 0.012, 0.01], [v3(s * 0.085, 0.217, -0.09), 0.02, 0.014], [v3(s * 0.112, 0.196, -0.045), 0.012, 0.01]], 7, v3(0, 0, 1)), dark));
    parts.push(dyed(ball(0.011, v3(s * 0.034, 0.139, -0.3), 1, 0.7, 1, 6), 0x1c3a20));
  }
  // Spikes from its brow to his collar: fat ones, or from behind you'd only see them edge on.
  // Four-sided and curving back: a point to look at from the side and a broad face from behind.
  const spike = (size: number) => sweep([[v3(0, -0.012, 0), size * 0.36, size * 0.5], [v3(0, size * 0.3, size * 0.02), size * 0.26, size * 0.36], [v3(0, size * 0.62, size * 0.1), size * 0.15, size * 0.2], [v3(0, size * 0.92, size * 0.24), size * 0.02, size * 0.03]], 8, v3(1, 0, 0), [0, 0.6], 1.5);
  const spine: [y: number, z: number, lean: number, size: number][] = [
    [0.186, -0.055, -0.3, 0.06], [0.2, 0.02, 0.15, 0.09], [0.172, 0.1, 0.7, 0.11], [0.1, 0.158, 1.15, 0.112], [0.012, 0.176, 1.42, 0.102], [-0.075, 0.16, 1.6, 0.084], [-0.145, 0.156, 1.6, 0.064],
  ];
  for (const [y, z, lean, size] of spine) parts.push(dyed(spike(size).rotateX(lean).translate(0, y, z), 0xf2932c));

  // His tail, from under the pack. It's what you see of him from behind, where the hood's only a green lump.
  const line = new THREE.CatmullRomCurve3([v3(0, -0.28, 0.16), v3(0, -0.36, 0.34), v3(-0.02, -0.5, 0.5), v3(-0.09, -0.6, 0.66), v3(-0.2, -0.57, 0.79), v3(-0.29, -0.44, 0.85)]);
  const thick = (t: number) => 0.118 * (1 - t) ** 0.8 + 0.014;
  const steps = 22;
  const rings: Ring[] = Array.from({ length: steps + 1 }, (_, k) => [line.getPoint(k / steps), thick(k / steps), thick(k / steps)]);
  // Banded, as the hood is.
  const tail: THREE.BufferGeometry[] = [dyed(sweep(rings, 12, v3(1, 0, 0), [0.3, 0.6]), (face) => (Math.floor(face / 24) % 4 === 2 ? dark : skin))];
  for (const t of [0.24, 0.38, 0.52, 0.65, 0.77, 0.88]) {
    const along = line.getTangent(t);
    const side = v3(1, 0, 0).addScaledVector(along, -along.x).normalize();
    const out = along.clone().cross(side).normalize();
    if (out.y < 0) out.negate();
    const turned = new THREE.Matrix4().makeBasis(out.clone().cross(along).normalize(), out, along).setPosition(line.getPoint(t).addScaledVector(out, thick(t) * 0.86));
    tail.push(dyed(spike(0.13 - 0.075 * t).applyMatrix4(turned), 0xf2932c));
  }
  return { head: group(mesh(parts, PAINTED)), chest: group(mesh(tail, PAINTED)) };
}

/** Granny's: a hand-knitted bobble hat, ribbed all the way up to where it's gathered, with a turned-up cuff. */
export function bobbleHat(): Toy {
  const ribs = 22;
  const wool = 0xd9437f;
  const cream = 0xf6efdc;
  const cuff: Row[] = [[0.05, 0.116, 0.134], [0.024, 0.126, 0.146], [0.016, 0.142, 0.162], [0.03, 0.153, 0.173], [0.066, 0.155, 0.175], [0.094, 0.151, 0.17], [0.104, 0.14, 0.158], [0.098, 0.128, 0.146]];
  const crownRows: Row[] = [[0.09, 0.134, 0.152], [0.118, 0.14, 0.157], [0.142, 0.14, 0.156], [0.166, 0.134, 0.149], [0.19, 0.122, 0.135], [0.213, 0.103, 0.113], [0.234, 0.078, 0.085], [0.25, 0.05, 0.054], [0.258, 0.024, 0.026]];
  const knit = (rows: Row[], deep: number, tip?: V) => wrap(ribs * 4, rows.length, (a, i) => {
    const [y, w, d] = rows[i];
    const rib = 1 + deep * Math.cos(a * ribs);
    return round(a, [y, w * rib, d * rib]);
  }, tip);
  const parts = [
    dyed(knit(cuff, 0.04), cream),
    dyed(knit(crownRows, 0.045, v3(0, 0.258, 0.014)), (face) => (Math.floor(face / (ribs * 8)) % 4 === 2 ? cream : wool)),
    pompom(0.074, v3(0, 0.315, 0.014), [cream, cream, 0xf3b8cd]),
  ];
  return { head: group(mesh(parts, WOOLLY)) };
}

let tweed: THREE.Material | null = null;
/** Grandpa's: a tweed flat cap, high at the back and pulled down to its peak, with a golf tee tucked in the side. */
export function flatCap(): Toy {
  tweed ??= woven(128, (ctx, s) => {
    // A gun club check: brown and moss on oatmeal, with the weave showing.
    ctx.fillStyle = '#a8946a';
    ctx.fillRect(0, 0, s, s);
    const bar = (at: number, w: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(at * s, 0, w * s, s);
      ctx.fillRect(0, at * s, s, w * s);
    };
    ctx.globalAlpha = 0.62;
    bar(0.04, 0.24, '#4a3520');
    bar(0.54, 0.24, '#46502a');
    ctx.globalAlpha = 0.8;
    bar(0.4, 0.045, '#a8431f');
    bar(0.9, 0.045, '#a8431f');
  });
  const n = 12;
  // Highest well back, then one long slope down to the peak, which only just shows from under it.
  const cloth = wrap(44, n + 3, (a, i) => {
    const front = Math.max(0, Math.cos(a));
    const behind = Math.max(0, -Math.cos(a));
    const side = Math.abs(Math.sin(a));
    const w = 0.158;
    const d = 0.15 + 0.056 * front + 0.008 * behind;
    const rim = 0.052 + 0.006 * side - 0.02 * behind - 0.004 * front;
    if (i > n) {
      // Turned in underneath, to the band round his head.
      const k = (i - n) / 2;
      return v3(Math.sin(a) * (w + (0.12 - w) * k), rim - 0.013 * Math.sin((k * Math.PI) / 1.6), 0.014 - Math.cos(a) * (d + (0.136 - d) * k));
    }
    const t = ((i + 0.35) / (n + 0.35)) * (Math.PI / 2);
    const out = Math.sin(t) ** 0.9;
    const high = Math.cos(t) ** (0.74 + 0.62 * front ** 1.5);
    return v3(Math.sin(a) * w * out, rim + (0.178 - rim) * high, 0.014 - Math.cos(a) * d * out + 0.03 * Math.cos(t));
  }, v3(0, 0.179, 0.044));
  const brim = peak(1.02, 0.078, 0.02, 0.047, 0.118, 0.152, 0.013);
  const hard = [
    dyed(ball(0.013, v3(0, 0.18, 0.044), 1, 0.6, 1, 8), 0x4a3520),
    // A tee tucked in over his left ear, for the next hole.
    dyed(mergeGeometries([
      new THREE.CylinderGeometry(0.0055, 0.002, 0.075, 8).translate(0, 0, 0), new THREE.CylinderGeometry(0.016, 0.0055, 0.018, 12).translate(0, 0.046, 0), new THREE.CylinderGeometry(0.016, 0.016, 0.004, 12).translate(0, 0.057, 0),
    ]).rotateX(1.05).rotateY(-0.12).translate(-0.166, 0.075, 0.055), 0xfafaf2),
  ];
  return { head: group(mesh([patterned(cloth, 12.5, 0.178), patterned(brim, 12.5, 0.05)], tweed), mesh(hard, PAINTED)) };
}

/** Auntie Claire's: a cupcake in its paper case, iced in a swirl, with sprinkles and a cherry. */
export function cupcake(): Toy {
  const flutes = 22;
  const parts: THREE.BufferGeometry[] = [];
  const caseRows: [number, number][] = [[0.05, 0.12], [0.026, 0.128], [0.06, 0.138], [0.1, 0.149], [0.14, 0.16], [0.152, 0.163], [0.15, 0.152]];
  const paper = wrap(flutes * 2, caseRows.length, (a, i) => {
    const [y, r] = caseRows[i];
    const j = Math.round((a / (Math.PI * 2)) * flutes * 2);
    const w = r * (j % 2 ? 0.945 : 1.03);
    return v3(Math.sin(a) * w, y, 0.014 - Math.cos(a) * w * 1.06);
  }).toNonIndexed();
  paper.computeVertexNormals(); // folded, so every crease is sharp
  parts.push(dyed(paper, (face) => (face % (flutes * 4) % 4 < 2 ? 0xf27fa8 : 0xe2648f)));
  // The sponge, risen over the edge of its case.
  parts.push(dyed(new THREE.TorusGeometry(0.147, 0.026, 8, 32).rotateX(Math.PI / 2).scale(1, 0.95, 1.06).translate(0, 0.158, 0.014), 0xd79a50));
  // The icing: piped round and round, less each time, to a tip that's flopped over.
  const swirl: Ring[] = [];
  const turns = 3.4;
  const steps = 84;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * turns * Math.PI * 2 + 2.6;
    const r = 0.128 * (1 - t) ** 0.85;
    const thick = 0.05 * (1 - t) ** 0.55 + 0.007;
    swirl.push([v3(Math.sin(a) * r + 0.012 * t ** 6, 0.182 + 0.16 * t ** 1.15, 0.014 - Math.cos(a) * r * 1.04), thick, thick * 0.86]);
  }
  parts.push(dyed(sweep(swirl, 9, v3(0, 1, 0), [0.6, 1]), 0xfff1f6));
  parts.push(dyed(new THREE.ConeGeometry(0.13, 0.16, 16).translate(0, 0.24, 0.014), 0xf7dbe6));
  const colors = [0xf2b52a, 0x3aa7e0, 0x5cc44a, 0x9a5be0, 0xe8364e];
  for (let i = 0; i < 38; i++) {
    const t = 0.03 + 0.62 * (i / 38);
    const ring = swirl[Math.round(t * steps)];
    const out = v3(ring[0].x, 0, ring[0].z - 0.014).normalize().multiplyScalar(0.7).add(v3(0, 0.72, 0));
    const at = ring[0].clone().addScaledVector(out, ring[1] * 0.98);
    parts.push(dyed(new THREE.CapsuleGeometry(0.0052, 0.02, 2, 5).rotateZ(i * 1.3).rotateY(i * 2.1).translate(at.x, at.y, at.z), colors[i % 5]));
  }
  parts.push(dyed(ball(0.034, v3(0.008, 0.372, 0.014), 1, 0.95, 1, 14), 0xc8102e), dyed(cord([[0.008, 0.398, 0.014], [0.016, 0.43, 0.02], [0.036, 0.456, 0.03]], 0.004, 10, 5), 0x5a7a2a));
  return { head: group(mesh(parts, PAINTED)) };
}

/** Uncle Steven's: half a football for a hat, and a bar scarf thrown over his shoulder and down his pack, in Falkirk's navy, white and red. */
export function footballFan(): Toy {
  const [navy, white, red] = [0x16244f, 0xf6f6f2, 0xc8102e];
  // Each side of a twenty-sided ball in six: its panels' edges then fall along the triangles' own.
  const f = 6;
  const g = new THREE.IcosahedronGeometry(1, f - 1);
  const corners: V[] = [];
  const base = new THREE.IcosahedronGeometry(1, 0).attributes.position;
  for (let i = 0; i < base.count; i++) {
    const v = v3(base.getX(i), base.getY(i), base.getZ(i)).normalize();
    if (!corners.some((c) => c.distanceTo(v) < 0.01)) corners.push(v);
  }
  // Tip it so there's a black panel at the back as well as on top.
  const tip = new THREE.Quaternion().setFromUnitVectors(corners[0], v3(0, 1, 0.12).normalize());
  const p = g.attributes.position;
  /** How far a point's from the nearest seam, in the flat of the twenty-sided shape it lies on (whose edges are 1 long). */
  const panel = (v: V): { black: boolean; seam: number } => {
    const near = corners.map((c) => ({ c, d: c.dot(v) })).sort((a, b) => b.d - a.d).slice(0, 3).map((n) => n.c);
    const m = new THREE.Matrix3().set(near[0].x, near[1].x, near[2].x, near[0].y, near[1].y, near[2].y, near[0].z, near[1].z, near[2].z).invert();
    const b = v.clone().applyMatrix3(m);
    const sum = b.x + b.y + b.z;
    const [x, y, z] = [b.x / sum, b.y / sum, b.z / sum];
    const most = Math.max(x, y, z);
    // Black round each corner; between two white panels the seam runs along the edge.
    return { black: most > 2 / 3, seam: Math.min(Math.abs(most - 2 / 3), most > 2 / 3 ? 1 : Math.min(x, y, z)) };
  };
  const at = v3(0, 0, 0);
  const seams: number[] = [];
  for (let i = 0; i < p.count; i++) {
    at.fromBufferAttribute(p, i).normalize();
    seams.push(panel(at).seam);
  }
  const blacks: boolean[] = [];
  for (let i = 0; i < p.count; i += 3) {
    at.set(0, 0, 0);
    for (let k = 0; k < 3; k++) at.add(v3(p.getX(i + k), p.getY(i + k), p.getZ(i + k)));
    blacks.push(panel(at.normalize()).black);
  }
  const keep: number[] = [];
  const colors: boolean[] = [];
  const bottom = -0.3;
  for (let i = 0; i < p.count; i += 3) {
    const tri = [0, 1, 2].map((k) => v3(p.getX(i + k), p.getY(i + k), p.getZ(i + k)).normalize().applyQuaternion(tip));
    if (tri.every((v) => v.y < bottom)) continue;
    tri.forEach((v, k) => {
      const low = v.y < bottom;
      if (low) v.multiplyScalar(Math.sqrt((1 - bottom * bottom) / (1 - v.y * v.y))).setY(bottom);
      const r = seams[i + k] < 0.02 ? 0.955 : 1.012;
      keep.push(v.x * 0.176 * r, 0.075 + v.y * 0.168 * (low ? 1 : r), 0.012 + v.z * 0.192 * r);
    });
    colors.push(blacks[i / 3]);
  }
  const loose = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  const shell = mergeVertices(loose, 1e-4); // so that the light rolls into the seams
  shell.computeVertexNormals();
  const [rw, rd, ry] = [0.176 * Math.sqrt(1 - bottom * bottom), 0.192 * Math.sqrt(1 - bottom * bottom), 0.075 + bottom * 0.168];
  const lip = new THREE.TorusGeometry(1, 0.045, 6, 36).rotateX(Math.PI / 2).scale(rw, 0.2, rd).translate(0, ry, 0.012);
  const head = group(mesh([dyed(shell, (face) => (colors[face] ? navy : 0xf8f8f4)), dyed(lip, red)], PAINTED));

  // The scarf, in bars, twice round his neck: one end over his shoulder and down the back of his pack.
  const bars = (rings: Ring[], side: V, long: number): THREE.BufferGeometry => {
    const segs = 8;
    return dyed(sweep(rings, segs, side, [0, 0], 4), (face) => (Math.floor(Math.floor(face / (segs * 2)) / long) % 2 ? navy : white));
  };
  const neck: Ring[] = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    neck.push([v3(Math.sin(a) * 0.122, 0.225 + 0.012 * Math.cos(a), 0.006 - Math.cos(a) * 0.118), 0.044, 0.026]);
  }
  const fall = (line: V[], n: number): Ring[] => {
    const path = new THREE.CatmullRomCurve3(line);
    return Array.from({ length: n + 1 }, (_, i) => [path.getPointAt(i / n), 0.058, 0.011] as Ring);
  };
  const back = [v3(0.03, 0.225, 0.09), v3(0.05, 0.282, 0.155), v3(0.06, 0.288, 0.23), v3(0.068, 0.215, 0.318), v3(0.074, 0.11, 0.362), v3(0.078, 0.0, 0.364), v3(0.08, -0.1, 0.35)];
  const front = [v3(-0.05, 0.225, -0.1), v3(-0.075, 0.16, -0.165), v3(-0.08, 0.05, -0.196), v3(-0.08, -0.06, -0.19)];
  const parts = [bars(neck, v3(0, 1, 0), 4), bars(fall(back, 28), v3(1, 0, 0), 4), bars(fall(front, 16), v3(1, 0, 0), 4)];
  for (const end of [back[back.length - 1], front[front.length - 1]]) {
    for (let i = 0; i < 8; i++) parts.push(dyed(new THREE.CylinderGeometry(0.0062, 0.0045, 0.045, 5).translate(end.x - 0.05 + i * 0.0143, end.y - 0.022, end.z), red));
  }
  return { head, chest: group(mesh(parts, WOOLLY)) };
}

// ---------- for doing things ----------

/** A tin hat of the First World War: a shallow bowl with a wide, nearly flat brim, folded over at its edge. */
export function tinHat(): Toy {
  const steel = 0x5d6044;
  const rows: Row[] = [
    [0.052, 0.11, 0.128], [0.046, 0.15, 0.165], [0.038, 0.185, 0.199], [0.0375, 0.1915, 0.2055], [0.043, 0.193, 0.207], [0.048, 0.1905, 0.2045], [0.0475, 0.186, 0.2], [0.052, 0.166, 0.182],
    // A deep round bowl with steep sides, seven tenths as wide as the brim.
    [0.058, 0.15, 0.168], [0.068, 0.14, 0.158], [0.09, 0.136, 0.154], [0.116, 0.128, 0.146], [0.141, 0.113, 0.129], [0.162, 0.09, 0.103], [0.178, 0.06, 0.069], [0.187, 0.03, 0.034],
  ];
  const bowl = wrap(40, rows.length, (a, i) => {
    const [y, w, d] = rows[i];
    const wide = THREE.MathUtils.clamp((w - 0.145) / 0.045, 0, 1);
    return round(a, [y - 0.02 * wide * Math.sin(a) ** 2, w, d]); // the brim's bent down at the sides
  }, v3(0, 0.19, 0.014));
  const leather = 0x5a3a20;
  const parts = [dyed(bowl, steel), dyed(ball(0.009, v3(0, 0.19, 0.014), 1, 0.5, 1, 7), 0x8a7a4a)];
  // The strap, under his chin and up over the brim on each side.
  const strap: Ring[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * Math.PI;
    strap.push([v3(-Math.cos(a) * 0.116, 0.045 - Math.sin(a) ** 0.75 * 0.212, -0.02 - Math.sin(a) * 0.036), 0.013, 0.005]);
  }
  parts.push(dyed(sweep(strap, 5, v3(0, 0, 1)), leather), dyed(pad(0.012, 0.034, 0.03, 0.118, 0.0, -0.022), 0xb08a3c));
  const head = group(mesh(parts, PAINTED));
  head.rotation.x = -0.05;
  return { head: group(head) };
}

/** A rubber gas mask that goes right over his head: big round eyepieces, straps done up behind, and a hose to a canister on his pack. */
export function gasMask(): Toy {
  const rubber = 0x26292c;
  const seam = 0x3c4146;
  const canvas = 0xc0a468;
  const parts: THREE.BufferGeometry[] = [];
  const hood: Ring[] = [
    [v3(0, -0.205, 0.02), 0.094, 0.096], [v3(0, -0.175, 0.014), 0.088, 0.096], [v3(0, -0.12, 0.004), 0.1, 0.122], [v3(0, -0.05, 0.006), 0.116, 0.136], [v3(0, 0.02, 0.012), 0.121, 0.142],
    [v3(0, 0.085, 0.016), 0.115, 0.136], [v3(0, 0.13, 0.018), 0.094, 0.112], [v3(0, 0.158, 0.018), 0.058, 0.07],
  ];
  parts.push(dyed(sweep(hood, 20, v3(1, 0, 0), [0, 0.35], 2.15), rubber));
  // The moulded ridge from his nose, over the top and down to his neck.
  const over: Ring[] = [];
  for (let i = 0; i <= 20; i++) {
    const a = -0.35 + (i / 20) * Math.PI * 1.32;
    over.push([v3(0, 0.022 + Math.sin(a) * 0.152, 0.014 - Math.cos(a) * 0.143), 0.009, 0.007]);
  }
  parts.push(dyed(sweep(over, 6, v3(1, 0, 0)), seam));
  // Eyepieces in screwed-down rims.
  for (const s of [-1, 1]) {
    const face = new THREE.Matrix4().makeRotationY(-s * 0.42).setPosition(s * 0.056, 0.014, -0.122);
    parts.push(dyed(new THREE.CylinderGeometry(0.046, 0.05, 0.03, 20).rotateX(Math.PI / 2).applyMatrix4(face), seam));
    parts.push(dyed(new THREE.TorusGeometry(0.041, 0.008, 6, 20).translate(0, 0, -0.016).applyMatrix4(face), 0xb9903c));
    parts.push(dyed(ball(0.037, v3(0, 0, -0.012), 1, 1, 0.28, 14).applyMatrix4(face), 0x9fd0dc));
  }
  // The snout and its valve.
  parts.push(dyed(sweep([[v3(0, -0.075, -0.1), 0.062, 0.05], [v3(0, -0.092, -0.145), 0.048, 0.042], [v3(0, -0.1, -0.172), 0.04, 0.036]], 12, v3(1, 0, 0), [0, 0.3]), rubber));
  parts.push(dyed(new THREE.CylinderGeometry(0.03, 0.034, 0.022, 14).rotateX(Math.PI / 2).translate(0, -0.1, -0.186), 0x8a9096));
  // The harness: five straps to a pad on the back of his head.
  const knot = v3(0, 0.035, 0.163);
  const straps: V[][] = [
    [v3(0.118, 0.045, -0.035), v3(0.124, 0.05, 0.03), v3(0.098, 0.046, 0.108), knot], [v3(-0.118, 0.045, -0.035), v3(-0.124, 0.05, 0.03), v3(-0.098, 0.046, 0.108), knot],
    [v3(0.108, -0.085, -0.04), v3(0.119, -0.07, 0.03), v3(0.092, -0.03, 0.112), knot], [v3(-0.108, -0.085, -0.04), v3(-0.119, -0.07, 0.03), v3(-0.092, -0.03, 0.112), knot],
    [v3(0, 0.164, -0.06), v3(0, 0.188, 0.018), v3(0, 0.146, 0.112), v3(0, 0.09, 0.15), knot],
  ];
  straps.forEach((line, i) => {
    const path = new THREE.CatmullRomCurve3(line);
    const rings = Array.from({ length: 13 }, (_, k) => {
      const at = path.getPointAt(k / 12);
      // Keep them on the rubber, all the way round.
      if (i < 4) {
        const push = 0.004 + Math.max(0, 1 - Math.hypot(at.x / 0.126, (at.z - 0.012) / 0.148)) * 0.12;
        const dir = v3(at.x, 0, at.z - 0.012).normalize();
        at.addScaledVector(dir, push);
      }
      return [at, 0.0125, 0.005] as Ring;
    });
    parts.push(dyed(sweep(rings, 5, i < 4 ? v3(0, 1, 0) : v3(1, 0, 0), [0.3, 0.3]), canvas));
  });
  parts.push(dyed(new THREE.CylinderGeometry(0.032, 0.032, 0.012, 14).rotateX(Math.PI / 2).translate(knot.x, knot.y, knot.z + 0.004), 0x9a7f48));

  // The hose goes over his shoulder to a canister on his pack, as the tunnellers' breathing sets did.
  const [cx, cy, cz] = [0.055, 0.06, 0.4];
  const kit: THREE.BufferGeometry[] = [];
  const tin = (r: number, h: number, y: number, color: number) => kit.push(dyed(new THREE.CylinderGeometry(r, r, h, 22).translate(cx, cy + y, cz), color));
  tin(0.066, 0.2, 0, 0x7c7a4c);
  tin(0.0675, 0.045, 0.03, 0xd8301f);
  for (const y of [-0.098, 0.098]) tin(0.07, 0.011, y, 0x5c5a36);
  tin(0.032, 0.03, 0.115, seam);
  for (const y of [-0.05, 0.075]) kit.push(dyed(sweep(Array.from({ length: 15 }, (_, i) => {
    const a = (i / 14) * Math.PI * 1.1 - 0.05 * Math.PI;
    return [v3(cx + Math.cos(a) * 0.071, cy + y, cz + Math.sin(a) * 0.071), 0.012, 0.004] as Ring;
  }), 5, v3(0, 1, 0), [0.3, 0.3]), canvas));
  const hoses = new Map<string, THREE.Mesh>();
  const link = (head: THREE.Matrix4, chest: THREE.Matrix4) => {
    const key = [...head.elements, ...chest.elements].map((n) => n.toFixed(3)).join();
    let hose = hoses.get(key);
    if (!hose) {
      const line = [
        ...[v3(0, -0.112, -0.16), v3(0.004, -0.17, -0.182)].map((p) => p.applyMatrix4(head)),
        ...[v3(0.085, 0.09, -0.215), v3(0.135, 0.155, -0.14), v3(0.128, 0.252, 0.0), v3(0.1, 0.305, 0.16), v3(0.075, 0.31, 0.29), v3(cx, 0.262, 0.385), v3(cx, 0.17, cz)].map((p) => p.applyMatrix4(chest)),
      ];
      hoses.set(key, (hose = mesh([dyed(corrugated(line, 0.022), 0x33373b)], PAINTED)));
    }
    return hose;
  };
  return { head: group(mesh(parts, PAINTED)), chest: group(mesh(kit, PAINTED)), link };
}

let tartan: THREE.Material | null = null;
/** A tartan bunnet with a red toorie, and a ginger wig attached. */
export function tartanBunnet(): Toy {
  tartan ??= woven(128, (ctx, s) => {
    ctx.fillStyle = '#c4161c';
    ctx.fillRect(0, 0, s, s);
    const both = (at: number, w: number, color: string, alpha: number) => {
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha;
      ctx.fillRect(at * s, 0, w * s, s);
      ctx.fillRect(0, at * s, s, w * s);
    };
    both(0.06, 0.13, '#0d3b24', 0.68);
    both(0.27, 0.13, '#0d3b24', 0.68);
    both(0.215, 0.03, '#101c4a', 0.7);
    both(0.62, 0.05, '#101c4a', 0.75);
    both(0.72, 0.022, '#f4d13a', 0.95);
    both(0.56, 0.022, '#f6f2e6', 0.9);
  });
  const rows: Row[] = [
    [0.05, 0.116, 0.134], [0.034, 0.124, 0.142], [0.04, 0.13, 0.148], [0.078, 0.133, 0.151], [0.084, 0.15, 0.166], [0.088, 0.186, 0.196], [0.098, 0.21, 0.218], [0.113, 0.219, 0.227],
    [0.136, 0.214, 0.222], [0.158, 0.194, 0.202], [0.176, 0.162, 0.17], [0.185, 0.122, 0.128], [0.186, 0.08, 0.085], [0.18, 0.042, 0.045],
  ];
  const cloth = wrap(72, rows.length, (a, i) => {
    const [y, w, d] = rows[i];
    // Gathered into nine deep pleats that run in to the toorie, and it hangs over on his left.
    const crease = (1 - Math.abs(Math.sin(a * 4.5))) ** 2.2;
    const wide = THREE.MathUtils.clamp((w - 0.13) / 0.08, 0, 1);
    const pucker = 1 - 0.055 * wide * crease;
    const sag = 0.052 * wide * Math.max(0, -Math.sin(a)) ** 1.4 + 0.012 * wide * Math.max(0, -Math.cos(a));
    return round(a, [y - sag - (i > 7 ? 0.022 * crease * Math.min(1, w / 0.12) : 0), w * pucker, d * pucker]);
  }, v3(0, 0.176, 0.014));
  // The wig: a mop of curls, open round his face, over a darker lining so that you can't see through it.
  const ginger = [0xd8621a, 0xe67824, 0xc8550f, 0xdf6a1c];
  const open = 0.9;
  const hair = [dyed(sheet((u, v, to) => {
    const a = open + u * (Math.PI * 2 - open * 2);
    const r = 0.12 + 0.05 * Math.sin(v * 2.2);
    to.set(Math.sin(a) * r, 0.05 - v * 0.135, 0.014 - Math.cos(a) * r * 1.1);
  }, 24, 4), 0xa8430c)];
  const curls = 69;
  for (let i = 0; i < curls; i++) {
    // Three layers, the top ones shorter and standing out further.
    const layer = i % 3;
    const a = open + ((i + 0.5) / curls) * (Math.PI * 2 - open * 2);
    const long = [0.175, 0.14, 0.1][layer] * (1 + 0.2 * Math.sin(i * 2.9));
    const wind = i * 1.7;
    const rings: Ring[] = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const out = 0.115 + layer * 0.013 + (0.062 + layer * 0.014) * Math.sin(Math.min(1, t * 1.25) * 1.57) + 0.013 * t * Math.sin(wind + t * 9);
      const b = a + (0.1 * t * Math.cos(wind + t * 9)) + 0.09 * t * Math.sin(i * 5.3);
      rings.push([v3(Math.sin(b) * out, 0.05 - long * t ** 1.15, 0.014 - Math.cos(b) * out * 1.1), 0.0145 * (1 - t ** 2.5) + 0.002]);
    }
    hair.push(dyed(sweep(rings, 5, v3(Math.cos(a), 0, Math.sin(a)), [0.3, 0.6]), ginger[(i * 7) % 4]));
  }
  const toorie = pompom(0.046, v3(-0.006, 0.208, 0.014), [0xc8161c, 0xd8262a], 40);
  const head = group(mesh([patterned(cloth, 6.5, 0.16, 0.3)], tartan), mesh([toorie], WOOLLY), mesh(hair, HAIR));
  return { head };
}

/** A flying saucer that's landed on his head, with its pilot at the window. */
export function saucer(): Toy {
  const steel = 0xb4bcc8;
  const parts: THREE.BufferGeometry[] = [];
  const rows: [number, number][] = [[0.052, 0.09], [0.05, 0.12], [0.075, 0.15], [0.112, 0.235], [0.126, 0.252], [0.14, 0.236], [0.172, 0.17], [0.19, 0.118], [0.196, 0.1]];
  const segs = 40;
  parts.push(dyed(wrap(segs, rows.length, (a, i) => v3(Math.sin(a) * rows[i][1], rows[i][0], 0.014 - Math.cos(a) * rows[i][1]), v3(0, 0.196, 0.014)), (face) => {
    const row = Math.floor(face / (segs * 2));
    const col = Math.floor((face % (segs * 2)) / 2);
    return row < 2 ? 0x59616e : row === 3 || row === 4 ? 0x7a3cc8 : col % 5 === 0 && row > 4 ? 0x8f98a6 : steel;
  }));
  parts.push(dyed(new THREE.TorusGeometry(0.106, 0.012, 6, 28).rotateX(Math.PI / 2).translate(0, 0.197, 0.014), 0x7a3cc8));
  // The pilot: a green egg of a head with three eyes, as they have on the Moon, looking where he's going.
  const skin = 0x7ed04a;
  parts.push(dyed(ball(0.058, v3(0, 0.243, 0.014), 1, 0.92, 0.96, 16), skin));
  for (const [x, y, r] of [[-0.024, 0.244, 0.0145], [0.024, 0.244, 0.0145], [0, 0.268, 0.012]]) parts.push(dyed(ball(r, v3(x, y, -0.034), 1, 1.25, 0.7, 8), 0x14151a));
  const bulbs: [number, THREE.BufferGeometry[]][] = [[0xff4a6a, []], [0xffd24a, []], [0x5affb0, []], [0x5ab4ff, []]];
  for (const s of [-1, 1]) {
    parts.push(dyed(cord([[s * 0.022, 0.288, 0.014], [s * 0.04, 0.312, 0.016], [s * 0.05, 0.325, 0.016]], 0.0045, 6, 5), skin));
    parts.push(dyed(ball(0.012, v3(s * 0.05, 0.327, 0.016), 1, 1, 1, 8), 0xff5ac8));
  }
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    bulbs[i % 4][1].push(ball(0.0185, v3(Math.sin(a) * 0.251, 0.126, 0.014 - Math.cos(a) * 0.251), 1, 1, 1, 9));
  }
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.104, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.36, 1).translate(0, 0.197, 0.014), GLASS);
  const head = group(mesh(parts, PAINTED), ...bulbs.map(([color, geos]) => mesh(geos, shining(color, 1.15))), dome);
  head.rotation.set(0.1, 0, 0.09);
  return { head: group(head) };
}

/** For the end of term: a mortarboard with a gold tassel. */
export function mortarboard(): Toy {
  const cloth = 0x1c2a55;
  const gold = 0xf0b428;
  const rows: Row[] = [[0.05, 0.114, 0.132], [0.02, 0.12, 0.138], [0.022, 0.127, 0.146], [0.07, 0.128, 0.146], [0.12, 0.12, 0.137], [0.15, 0.1, 0.112]];
  const skull = wrap(28, rows.length, (a, i) => {
    const [y, w, d] = rows[i];
    return round(a, [y - (i < 4 ? 0.035 * Math.max(0, -Math.cos(a)) ** 2 : 0), w, d]); // lower behind
  }, v3(0, 0.155, 0.014));
  const parts = [dyed(skull, cloth)];
  // A corner to the front, as it's worn. It isn't quite flat: they never are.
  const half = 0.192;
  const turn = Math.PI / 4;
  const high = (x: number, z: number) => 0.17 - 0.1 * (x * x + z * z) - 0.012 * ((x * z) / (half * half)) ** 2;
  const board = sheet((u, v, out) => {
    const [x, z] = [(u * 2 - 1) * half, (v * 2 - 1) * half];
    out.set(x, high(x, z), z).applyAxisAngle(v3(0, 1, 0), turn);
  }, 8, 8);
  const [up, down] = board.attributes.normal.getY(40) > 0 ? [board, insideOut(board)] : [insideOut(board), board];
  parts.push(dyed(up, cloth), dyed(down.translate(0, -0.014, 0), cloth));
  // Its edge, all round.
  const edge: V[] = [];
  for (let k = 0; k < 4; k++) for (let i = 0; i < 8; i++) {
    const t = (i / 8) * 2 - 1;
    const [x, z] = [[t, -1], [1, t], [-t, 1], [-1, -t]][k].map((n) => n * half);
    edge.push(v3(x, high(x, z) - 0.007, z).applyAxisAngle(v3(0, 1, 0), turn));
  }
  edge.push(edge[0]);
  parts.push(dyed(sweep(edge.map((e) => [e, 0.0085, 0.0085] as Ring), 6, v3(0, 1, 0), [0, 0]), 0x2a3b70));
  // The button, and the tassel's cord across the board and over the edge behind his left ear.
  const over = v3(-0.137, 0.168, 0.137);
  parts.push(dyed(ball(0.016, v3(0, 0.174, 0), 1, 0.6, 1, 10), gold));
  parts.push(dyed(cord([[0, 0.18, 0], [-0.07, 0.176, 0.068], [over.x, over.y + 0.002, over.z], [over.x - 0.008, over.y - 0.04, over.z + 0.008], [over.x - 0.008, over.y - 0.09, over.z + 0.008]], 0.0062, 28, 6), gold));
  const [tx, ty, tz] = [over.x - 0.008, over.y - 0.09, over.z + 0.008];
  parts.push(dyed(ball(0.015, v3(tx, ty, tz), 1, 1, 1, 10), 0xd89a18));
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4;
    const r = 0.013 * Math.sqrt(i / 14);
    parts.push(dyed(new THREE.CylinderGeometry(0.0052, 0.0046, 0.085, 5).translate(0, -0.05, 0).rotateX(Math.cos(a) * r * 6).rotateZ(Math.sin(a) * r * 6).translate(tx + Math.sin(a) * r, ty, tz + Math.cos(a) * r), i % 3 ? gold : 0xd89a18));
  }
  const head = group(mesh(parts, WOOLLY));
  head.rotation.x = 0.1;
  return { head: group(head) };
}

/** A knight's great helm, all steel and brass, with a red plume down the back: nobody on the other side has one of those. */
export function knightsHelm(): Toy {
  const [steel, brass] = [0xa3adb6, 0xd9a02c];
  const parts = greatHelm().map((g, i) => dyed(g, i >= 1 && i <= 3 ? brass : steel));
  // The dark of the slits, between the two bars.
  parts.push(dyed(sweep(Array.from({ length: 13 }, (_, i) => {
    const a = -1.2 + (i / 12) * 2.4;
    return [v3(Math.sin(a) * 0.1295, 0.018, -Math.cos(a) * 0.1505), 0.011, 0.005] as Ring;
  }), 5, v3(0, 1, 0), [0.2, 0.2], 3), 0x0c0d10));
  const socket = v3(0, 0.15, 0.03);
  parts.push(dyed(new THREE.CylinderGeometry(0.016, 0.024, 0.05, 12).translate(socket.x, socket.y + 0.015, socket.z), brass));
  // Feathers: one long one down his back between two shorter, each a flat blade with a notched edge.
  const reds = [0xc8102e, 0xa50d25];
  [[0, 0, 1], [-0.55, 0.012, 0.82], [0.55, 0.012, 0.82], [-0.26, -0.008, 0.93], [0.26, -0.008, 0.93]].forEach(([lean, down, long], k) => {
    const line = [v3(0, 0.03, 0), v3(0, 0.15, 0.01), v3(0, 0.222, 0.075), v3(0, 0.205, 0.165), v3(0, 0.1, 0.235), v3(0, -0.03, 0.262)].map((p) => {
      p.multiplyScalar(long).applyAxisAngle(v3(0, 0, 1), lean * 0.42 * Math.min(1, p.length() * 5));
      return p.add(socket).setY(p.y - down);
    });
    const path = new THREE.CatmullRomCurve3(line);
    const n = 34;
    parts.push(dyed(sweep(Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const wide = 0.012 + 0.034 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.5) * (1 - Math.max(0, t - 0.8) * 3.6);
      return [path.getPointAt(t), wide * (i % 2 ? 1 : 0.84), 0.011] as Ring;
    }), 6, v3(1, 0, 0), [0.3, 0.6]), reds[k % 2]));
  });
  const head = group(mesh(parts, PAINTED));
  head.scale.set(1.03, 1.08, 1.03); // (room for his hair)
  return { head: group(head) };
}

/** A moonwalker's helmet with a gold visor, and the pack that keeps him breathing. */
export function spaceHelmet(): Toy {
  const [white, grey, orange] = [0xf2f2ee, 0x8d949c, 0xe8691c];
  const parts = [
    dyed(new THREE.SphereGeometry(0.212, 32, 22).scale(1, 0.98, 1.04).translate(0, 0.028, 0.014), white),
    // The visor, in a frame that stands proud of the shell.
    dyed(new THREE.SphereGeometry(0.186, 28, 18).scale(1, 0.74, 0.9).translate(0, 0.035, -0.078), 0xf0a818),
    dyed(new THREE.TorusGeometry(1, 0.075, 8, 40).scale(0.182, 0.14, 0.2).translate(0, 0.034, -0.108), grey),
    dyed(new THREE.TorusGeometry(0.142, 0.024, 8, 32).rotateX(Math.PI / 2).translate(0, -0.158, 0.014), grey),
    // Red stripes, as the commander of each landing had, so you could tell who was who.
    ...[-1, 1].map((s) => dyed(new THREE.TorusGeometry(0.2115, 0.0075, 5, 40, Math.PI).rotateY(Math.PI / 2).scale(1, 0.98, 1.04).translate(0, 0.03, 0.014).rotateZ(s * 0.13), 0xd2232a)),
    dyed(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16).rotateZ(Math.PI / 2).translate(0.208, 0.03, 0.02), grey),
    dyed(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16).rotateZ(Math.PI / 2).translate(-0.208, 0.03, 0.02), grey),
    dyed(new THREE.CylinderGeometry(0.006, 0.006, 0.17, 6).translate(0.205, 0.15, 0.05), grey),
    dyed(ball(0.017, v3(0.205, 0.24, 0.05), 1, 1, 1, 10), orange),
  ];
  // The pack goes over his own.
  const [z, y] = [0.31, 0.02];
  const pack = [
    dyed(pad(0.4, 0.5, 0.22, 0, y, z), white),
    dyed(pad(0.3, 0.09, 0.16, 0, y + 0.275, z), white),
    dyed(pad(0.41, 0.03, 0.2, 0, y + 0.12, z + 0.014), grey),
    dyed(pad(0.13, 0.085, 0.02, 0.09, y + 0.02, z + 0.112), 0x2c5fc0),
    ...[-0.115, -0.045].map((x, i) => dyed(new THREE.CylinderGeometry(0.021, 0.021, 0.025, 12).rotateX(Math.PI / 2).translate(x, y + 0.02, z + 0.112), i ? 0xd2232a : orange)),
    dyed(new THREE.CapsuleGeometry(0.056, 0.17, 5, 14).rotateZ(Math.PI / 2).translate(0, y - 0.15, z + 0.095), grey),
    ...[-1, 1].map((s) => dyed(cord([[s * 0.12, y + 0.29, z], [s * 0.17, y + 0.33, z - 0.13], [s * 0.15, 0.27, 0.06], [s * 0.13, 0.215, -0.02]], 0.017, 16, 8), grey)),
  ];
  return { head: group(mesh(parts, PAINTED)), chest: group(mesh(pack, PAINTED)) };
}

/** The prison jailers' tall hat, with a buckle on the band and the keys to every cell hung on the back. */
export function jailersHat(): Toy {
  const [felt, band, brass, iron] = [0x2b2622, 0x7a1f1f, 0xd9a02c, 0xc9ced4];
  const rows: Row[] = [
    [0.052, 0.116, 0.134], [0.05, 0.17, 0.186], [0.046, 0.222, 0.236], [0.05, 0.231, 0.245], [0.058, 0.231, 0.245], [0.063, 0.222, 0.236], [0.064, 0.17, 0.186],
    [0.072, 0.142, 0.158], [0.13, 0.133, 0.149], [0.22, 0.122, 0.137], [0.31, 0.113, 0.127], [0.356, 0.109, 0.123], [0.371, 0.1, 0.113], [0.374, 0.05, 0.057],
  ];
  const at = (a: number, i: number) => {
    const [y, w, d] = rows[i];
    const brim = THREE.MathUtils.clamp((w - 0.15) / 0.08, 0, 1);
    return round(a, [y + brim * (0.03 * Math.sin(a) ** 2 - 0.016 * Math.cos(a) ** 2), w, d]);
  };
  const parts = [dyed(wrap(40, rows.length, at, v3(0, 0.372, 0.014)), felt)];
  const belt: Row[] = [[0.078, 0.1425, 0.1585], [0.081, 0.146, 0.162], [0.122, 0.1405, 0.1565], [0.125, 0.136, 0.152]];
  parts.push(dyed(wrap(40, belt.length, (a, i) => round(a, belt[i])), band));
  const buckle = (z: number, turn: number) => {
    for (const [w, h, x, y] of [[0.07, 0.013, 0, 0.0265], [0.07, 0.013, 0, -0.0265], [0.013, 0.066, 0.0285, 0], [0.013, 0.066, -0.0285, 0]]) parts.push(dyed(pad(w, h, 0.013, x, y, 0).rotateX(turn).translate(0, 0.101, z), brass));
  };
  buckle(-0.149, -0.06);
  // The keys: a ring through a loop on the band, with three big ones fanned out on it, hanging over the brim.
  const ring = v3(0, 0.062, 0.196);
  parts.push(dyed(new THREE.TorusGeometry(0.046, 0.0075, 7, 26).rotateX(-0.42).translate(ring.x, ring.y, ring.z), iron));
  parts.push(dyed(pad(0.026, 0.05, 0.016, 0, 0.1, 0.177), brass));
  [-0.62, 0.02, 0.6].forEach((fan, i) => {
    const long = 0.16 + (i % 2) * 0.03;
    const key = [
      new THREE.TorusGeometry(0.027, 0.0085, 6, 18).scale(1, 0.85, 1).translate(0, -0.018, 0),
      new THREE.CylinderGeometry(0.0085, 0.0085, long, 8).translate(0, -0.038 - long / 2, 0),
      ball(0.0135, v3(0, -0.05, 0), 1, 0.7, 1, 8),
      pad(0.042, 0.016, 0.012, 0.022, -0.038 - long + 0.012, 0),
      pad(0.034, 0.016, 0.012, 0.018, -0.038 - long + 0.042, 0),
    ];
    for (const g of key) parts.push(dyed(g.rotateZ(fan).rotateX(-0.1).translate(ring.x + Math.sin(fan) * 0.03, ring.y - 0.034, ring.z + 0.034 + i * 0.009), i === 1 ? brass : iron));
  });
  const head = group(mesh(parts, PAINTED));
  head.rotation.x = -0.05;
  return { head: group(head) };
}

/** What player 2 starts in: a bright cover stretched over his helmet, so the two of you never look the same. */
export function orangeCover(): Toy {
  return { head: group(mesh([dyed(helmetCover(), 0xee6a12)], PAINTED)), overHelmet: true, underSanta: true };
}

/** Every hat, by the name it's saved under: never change or reuse one of those. */
export const TOYS = { orangeCover, knightsHelm, spaceHelmet, jailersHat, crown, heartBoppers, chefsHat, dinosaurHood, bobbleHat, flatCap, cupcake, footballFan, tinHat, gasMask, tartanBunnet, saucer, mortarboard } as const;
export type ToyName = keyof typeof TOYS;

// ---------- other plastics ----------

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
/**
 * A finish with a shader of its own. At Christmas his Santa hat is paint on the figure (see `paintable`),
 * so `change` has to leave whatever's painted alone: that's what `PAINTED_ON` tells it.
 */
function finished(name: string, mat: THREE.MeshPhysicalMaterial, change: (shader: Shader) => void): THREE.MeshPhysicalMaterial {
  if (CHRISTMAS) paintable(mat);
  const paint = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    paint.call(mat, shader, renderer);
    change(shader);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', `
      #ifdef TOY_PAINT
        #define PAINTED_ON (vPaint.a > -0.5)
      #else
        #define PAINTED_ON false
      #endif
      void main() {`);
  };
  // Three tells programs apart by the text of `onBeforeCompile`, which is the same for all of these.
  mat.customProgramCacheKey = () => `toy ${name}`;
  return mat;
}

/** One of each finish for every shade it's wanted in: `shade` is how much lighter or darker than the army's green the part it's for was. */
const finishes = new Map<string, THREE.MeshPhysicalMaterial>();
function shaded(name: string, shade: number, make: () => THREE.MeshPhysicalMaterial): THREE.MeshPhysicalMaterial {
  const key = `${name} ${shade.toFixed(2)}`;
  let mat = finishes.get(key);
  if (!mat) {
    finishes.set(key, (mat = make()));
    mat.color.multiplyScalar(shade);
  }
  return mat;
}

/**
 * Gold: not all metal, as that goes brown under a lamp at night, with nothing bright to
 * reflect; all yellow looks like the tan army.
 */
function goldPlastic(shade: number): THREE.MeshPhysicalMaterial {
  return shaded('gold', Math.min(1.1, shade ** 0.6), () => finished('gold', new THREE.MeshPhysicalMaterial({ color: 0xffb526, metalness: 0.7, roughness: 0.24, clearcoat: 0.6, clearcoatRoughness: 0.15 }), (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n if (PAINTED_ON) metalnessFactor = 0.0;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 before = totalEmissiveRadiance;
        ${plainSkyInGlass('1.0')}
        totalEmissiveRadiance = before + (PAINTED_ON ? vec3(0.0) : (totalEmissiveRadiance - before) * diffuseColor.rgb * 2.0);`);
  }));
}

/** Jungle camouflage: brush strokes of brown and black over green and a little sand, painted on the figure so that they go where he goes. A tank's are `broad`. */
function camouflagePlastic(shade: number, broad: boolean): THREE.MeshPhysicalMaterial {
  const name = broad ? 'broad camouflage' : 'camouflage';
  const across = broad ? '0.42' : '1.0';
  return shaded(name, shade, () => finished(name, new THREE.MeshPhysicalMaterial({ color: ARMY_GREEN, roughness: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.35 }), (shader) => {
    shader.vertexShader = `varying vec3 vCamo;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>\n vCamo = position * ${across};`);
    shader.fragmentShader = `varying vec3 vCamo;
      float camoHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float camoNoise(vec3 x) {
        vec3 i = floor(x), f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(camoHash(i), camoHash(i + vec3(1, 0, 0)), f.x), mix(camoHash(i + vec3(0, 1, 0)), camoHash(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(camoHash(i + vec3(0, 0, 1)), camoHash(i + vec3(1, 0, 1)), f.x), mix(camoHash(i + vec3(0, 1, 1)), camoHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      // A blotch of paint: wide and low, slanting, with a ragged end to it.
      float camoBlotch(vec3 p, float size, float least) {
        p.y += p.x * 0.35;
        vec3 q = p * vec3(4.2, 9.5, 4.2) / size;
        float n = camoNoise(q) * 0.72 + camoNoise(q * vec3(2.6, 2.3, 2.6) + 7.0) * 0.28;
        float w = fwidth(n) + 0.004;
        return smoothstep(least - w, least + w, n);
      }
      ${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
      if (!PAINTED_ON) {
      float camoShade = diffuse.g / ${new THREE.Color(ARMY_GREEN).g.toFixed(4)}; // (darker on the darker parts)
      diffuseColor.rgb = mix(diffuseColor.rgb, camoShade * vec3(0.38, 0.32, 0.14), camoBlotch(vCamo + 31.0, 0.8, 0.68));
      diffuseColor.rgb = mix(diffuseColor.rgb, camoShade * vec3(0.115, 0.06, 0.028), camoBlotch(vCamo + 11.0, 1.05, 0.56));
      diffuseColor.rgb = mix(diffuseColor.rgb, camoShade * vec3(0.012, 0.014, 0.01), camoBlotch(vCamo + 53.0, 0.8, 0.63));
      }`);
  }));
}

/** See-through green plastic, clear in the middle and thick at the edges: a deep green, or over pale ground he's the colour of a zombie. Only through `castIn`, or you see all his insides. */
function ghostPlastic(shade: number): THREE.MeshPhysicalMaterial {
  return shaded('ghost', shade, () => finished('ghost', new THREE.MeshPhysicalMaterial({ color: 0x1f9a2c, transparent: true, opacity: 0.9, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }), (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float edgeOn = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
      diffuseColor.a = PAINTED_ON ? 1.0 : diffuseColor.a * (0.38 + 0.62 * pow(edgeOn, 1.4));`);
  }));
}
const hollow = new THREE.MeshBasicMaterial({ colorWrite: false });
const HOLLOW = 'toy hollow';

/**
 * The plain colours. The game tells you who to shoot by colour, so there's nothing here like the tan
 * or blue army, the red one (who are friends) or the zombies' pale green, yellow and lilac. Black isn't so black
 * that he's a hole in the picture at night. Like the hats, these names are what's saved.
 */
const PLAIN = { green: ARMY_GREEN, black: 0x393a3d, pink: 0xf0489a, orange: 0xee6a12, white: 0xf4f4f0, purple: 0x5e2a9e, chocolate: 0x4f2b18 } as const;
export type Finish = keyof typeof PLAIN | 'camouflage' | 'gold' | 'ghost';
export const FINISHES = [...Object.keys(PLAIN), 'camouflage', 'gold', 'ghost'] as Finish[];

function finishPlastic(finish: Finish, tone: number, broad: boolean): THREE.MeshPhysicalMaterial {
  if (finish === 'gold') return goldPlastic(tone);
  if (finish === 'camouflage') return camouflagePlastic(tone, broad);
  if (finish === 'ghost') return ghostPlastic(tone);
  return plastic(tone === 1 ? PLAIN[finish] : shade(PLAIN[finish], tone));
}

/** Puts a mesh in one of the plastics. */
function recast(mesh: THREE.Mesh, material: THREE.Material, ghostly: boolean): void {
  mesh.children.find((c) => c.name === HOLLOW)?.removeFromParent();
  mesh.material = material;
  mesh.renderOrder = ghostly ? 2 : 0;
  if (!ghostly) return;
  // Only his nearest surface is drawn, not everything inside him, so his depth goes in first.
  const first = new THREE.Mesh(mesh.geometry, hollow);
  Object.defineProperty(first, 'geometry', { get: () => mesh.geometry }); // (he changes it as he moves)
  first.name = HOLLOW;
  first.renderOrder = 1;
  mesh.add(first);
}

/** Casts a figure in another plastic. */
export function castIn(figure: THREE.Mesh, finish: Finish): void {
  recast(figure, finishPlastic(finish, 1, false), finish === 'ghost');
}

/** How much lighter or darker a plastic is than the army's green, or 0 if it isn't green at all. */
function greenness(mat: THREE.Material | THREE.Material[]): number {
  const hex = Array.isArray(mat) ? undefined : (mat.userData.plastic as number | undefined);
  if (hex === undefined) return 0;
  const tone = new THREE.Color(hex).g / new THREE.Color(ARMY_GREEN).g;
  const again = shade(ARMY_GREEN, tone);
  return [16, 8, 0].every((bit) => Math.abs(((hex >> bit) & 255) - ((again >> bit) & 255)) <= 3) ? tone : 0;
}

/** Casts everything on a vehicle that's in the army's green, light or dark, in another plastic. It can be changed again later. */
export function repaint(root: THREE.Object3D, finish: Finish): void {
  const green: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.name === HOLLOW) return;
    if (!asMade.has(o)) asMade.set(o, { mat: o.material as THREE.Material, tone: greenness(o.material) });
    if (asMade.get(o)!.tone) green.push(o);
  });
  // (Not while it's looking through them, as see-through ones get another mesh each.)
  for (const mesh of green) {
    const { mat, tone } = asMade.get(mesh)!;
    // Big patches on a hull, and small ones on whoever's in it, or they'd be all one colour.
    mesh.geometry.computeBoundingSphere();
    recast(mesh, finish === 'green' ? mat : finishPlastic(finish, tone, mesh.geometry.boundingSphere!.radius > 1.5), finish === 'ghost');
  }
}
/** What each part of a vehicle was made of before it was repainted. */
const asMade = new WeakMap<THREE.Mesh, { mat: THREE.Material; tone: number }>();
