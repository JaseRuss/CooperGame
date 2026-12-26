import * as THREE from 'three';
import { mulberry32 } from '../../utils/rng';
import { loftGeometry, type PartBuilder } from '../../utils/modelKit';
import { GLASS, GOLD, P, ball, box, cyl, felt, glow, v3 } from './kit';
import { cord, flowing, holedSlab, lathe, sheet, sideways, star, upright, type Hole } from '../../utils/shapes';

/** The bigger models in the tableaux: each adds itself to a PartBuilder. */

// ---------- food ----------

/** A wedge of Swiss cheese: back at z -4.5, its point at z 9, its top at y 6. */
export function cheeseWedge(p: PartBuilder): void {
  const roll = 0.32;
  const plan: [number, number][] = [[-5.75, -4.25], [5.75, -4.25], [0.25, 8.2], [-0.25, 8.2]];
  // (Anticlockwise from above is the other way round in x and z.)
  const round = [...plan].reverse();
  const side: Hole[] = [
    { u: 1.9, v: 3.7, r: 0.55 }, { u: 3.7, v: 1.5, r: 0.85 }, { u: 5.6, v: 3.9, r: 0.95 }, { u: 7.4, v: 1.7, r: 0.6 },
    { u: 8.6, v: 3.6, r: 0.5 }, { u: 9.9, v: 1.7, r: 1.05 }, { u: 11.4, v: 4.1, r: 0.8 }, { u: 12.6, v: 1.5, r: 0.5 }, { u: 5.6, v: 0.8, r: 0.4 }, { u: 10.2, v: 4.6, r: 0.36 },
  ];
  const other = side.map((h) => ({ u: 13.6 - h.u, v: 5.35 - h.v, r: h.r }));
  const back: Hole[] = [{ u: 1.5, v: 1.6, r: 0.8 }, { u: 3.6, v: 3.8, r: 1.0 }, { u: 5.6, v: 1.5, r: 0.65 }, { u: 7.7, v: 3.5, r: 0.9 }, { u: 9.9, v: 1.7, r: 0.95 }, { u: 5.9, v: 4.4, r: 0.4 }];
  const top: Hole[] = [{ u: -2.9, v: -2.7, r: 0.95 }, { u: 0.6, v: -3.0, r: 0.6 }, { u: 3.6, v: -2.8, r: 0.8 }, { u: -1.5, v: -0.4, r: 0.6 }, { u: 1.6, v: -0.2, r: 1.0 }, { u: -0.5, v: 1.9, r: 0.8 }, { u: 0.9, v: 3.6, r: 0.55 }, { u: -0.2, v: 5.4, r: 0.45 }];
  // Which side is which: round[0] → [1] is the blunt tip.
  const { skin, bowls } = holedSlab(round, 5.9, roll, [[], side, back, other, top]);
  for (const g of skin) p.add(g, P(0xf6c93c), 0, 0.1, 0);
  for (const g of bowls) p.add(g, P(0xe2a826), 0, 0.1, 0);
}

/** A cream cracker 3 m square, lying in the XZ plane with its middle at the origin. */
export function cracker(p: PartBuilder, x: number, y: number, z: number, rx: number, ry: number, rz: number): void {
  const at = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  const edge = new THREE.Shape(Array.from({ length: 80 }, (_, i) => {
    const k = Math.floor(i / 20);
    const u = ((i % 20) / 20) * 3 - 1.5;
    const w = 1.5 + 0.05 * Math.sin(((i % 20) / 20) * Math.PI * 14);
    return [new THREE.Vector2(u, -w), new THREE.Vector2(w, u), new THREE.Vector2(-u, w), new THREE.Vector2(-w, -u)][k];
  }));
  p.addMatrix(upright(edge, 0.26, 0.05), P(0xe0ae66), at);
  for (let i = 0; i < 16; i++) p.addMatrix(new THREE.CircleGeometry(0.085, 14).rotateX(-Math.PI / 2).translate(((i % 4) - 1.5) * 0.72, 0.263, (Math.floor(i / 4) - 1.5) * 0.72), P(0x8a5a22), at);
}

/** An old-fashioned toaster 10 m long: an enamelled body with chrome trim, and its elements glowing. Its slots are at x ±2.1, y 5.65. */
export function toasterBody(p: PartBuilder): void {
  const enamel = P(0x9fdccb);
  const chrome = P(0xe3e7ec);
  const dark = P(0x26282d);
  const profile = (w: number, top: number, low: number) => {
    const s = new THREE.Shape();
    s.moveTo(-w, low);
    s.lineTo(-w, top - 1.7);
    s.quadraticCurveTo(-w, top, -w + 1.55, top);
    s.lineTo(w - 1.55, top);
    s.quadraticCurveTo(w, top, w, top - 1.7);
    s.lineTo(w, low);
    s.closePath();
    return s;
  };
  p.add(sideways(profile(2.3, 5.6, 0.75), 9.2, 0.35), enamel);
  for (const s of [-1, 1]) p.add(sideways(profile(2.36, 5.68, 0.7), 0.62, 0.2), chrome, s * 4.55, 0, 0);
  p.add(sideways(profile(2.4, 2.4, 0.42), 9.9, 0.16).scale(1, 0.34, 1).translate(0, 0.28, 0), chrome);
  for (const x of [-4, 4]) for (const z of [-1.6, 1.6]) p.add(cyl(0.34, 0.28, 0.5, 20), dark, x, 0.25, z);
  // Fluting along the sides.
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) p.add(box(7.4, 0.1, 0.1), chrome, 0, 1.75 + i * 0.34, s * 2.31);
  for (const s of [-1, 1]) p.add(star(0.62, 0.1), chrome, 0, 4.25, s * 2.31, 0, s < 0 ? Math.PI : 0, 0);
  // The slots: a chrome rim, the dark inside, and red-hot wires down in it.
  for (const x of [-2.1, 2.1]) {
    p.add(box(4.0, 0.16, 1.36), chrome, x, 5.6, 0);
    p.add(box(3.66, 0.1, 1.0), dark, x, 5.65, 0);
    for (const z of [-0.4, 0.4]) for (let i = 0; i < 3; i++) p.add(box(3.5, 0.03, 0.06), glow(0xff5a1a, 1.6), x, 5.7, z * (1 - i * 0.12));
  }
  // The lever in its slot, the browning dial with its marks, and a button.
  p.add(box(0.12, 3.1, 0.42), dark, 4.86, 3.3, 1.1);
  p.add(box(0.7, 0.42, 1.25), P(0xe0503f), 5.2, 4.1, 1.1);
  p.add(cyl(0.68, 0.74, 0.3, 32).rotateZ(-Math.PI / 2), chrome, 4.98, 2.2, -1.0);
  p.add(cyl(0.5, 0.56, 0.34, 32).rotateZ(-Math.PI / 2), dark, 5.12, 2.2, -1.0);
  p.add(box(0.08, 0.42, 0.1), P(0xffffff), 5.3, 2.42, -0.92, 0.5);
  for (let i = 0; i < 7; i++) {
    const a = -1.9 + i * 0.63;
    p.add(ball(0.055, 10, 8), P(0xffffff), 4.9, 2.2 + Math.cos(a) * 0.95, -1.0 + Math.sin(a) * 0.95);
  }
  p.add(cyl(0.24, 0.24, 0.22, 20).rotateZ(Math.PI / 2), P(0xe0503f), 4.95, 3.9, -1.0);
  // The flex, and its plug, which isn't plugged in to anything.
  p.add(cord([[-4.8, 1.1, 0], [-5.9, 0.7, 0.2], [-7, 0.16, 1.2], [-8.6, 0.16, 1.4], [-9.1, 0.16, 3.0], [-10.4, 0.16, 3.9], [-10.8, 0.35, 5.0]], 0.15, 60, 10), dark);
  p.add(box(0.95, 0.62, 1.2), P(0xf2eee2), -10.85, 0.38, 5.6, 0, 0.1, 0);
  for (const [dx, dz] of [[-0.24, 0], [0.24, 0], [0, 0]]) p.add(box(0.14, 0.09, 0.5), P(0xd8b45a), -10.85 + dx, 0.38 + (dx ? -0.08 : 0.16), 6.35 + dz, 0, 0.1, 0);
}

/** Round a slice of bread, from its middle to its crust at angle `a` (0 is +x, going round toward -z). */
function loafEdge(a: number): number {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  // Square at the bottom of the loaf (+z), and two soft shoulders at the top (-z).
  const n = s > 0 ? 5 : 7;
  const r = 5 / (Math.abs(c) ** n + Math.abs(s) ** n) ** (1 / n);
  return s > 0 ? r * (1 + 0.13 * s ** 2 + 0.05 * Math.cos(a * 4) * s) : r;
}

/** How far out a slice goes with a bite taken out of its +x side, and whether that's where the bite is. */
function bitten(a: number): [number, boolean] {
  const edge = loafEdge(a);
  let least = edge;
  for (const [x, z, r] of [[5.7, 0.2, 1.75], [5.3, 1.8, 1.3], [5.5, -1.5, 1.35]]) {
    // Where a line out from the middle first meets this toothmark.
    const along = Math.cos(a) * x - Math.sin(a) * -z;
    const off = Math.cos(a) * -z - Math.sin(a) * x;
    if (along > 0 && Math.abs(off) < r) least = Math.min(least, along - Math.sqrt(r * r - off * off));
  }
  return [least, least < edge - 0.02];
}

const ROUND = 288;
/** A layer of the sandwich: its outline drawn in by `inset` where there's crust, and by nothing where it's bitten. */
function layer(tall: number, roll: number, out: (a: number, bite: boolean) => number): THREE.BufferGeometry {
  const pts = Array.from({ length: ROUND }, (_, i) => {
    const a = (i / ROUND) * Math.PI * 2;
    const [r, bite] = bitten(a);
    const d = r + out(a, bite);
    return new THREE.Vector2(Math.cos(a) * d, Math.sin(a) * d);
  });
  return upright(new THREE.Shape(pts), tall, roll);
}

/** The crust round a slice `tall` high, left out where it's been bitten. */
function crust(tall: number): THREE.BufferGeometry[] {
  const rings: THREE.BufferGeometry[] = [];
  let from = -1;
  const start = Array.from({ length: ROUND }, (_, i) => i).find((i) => bitten((i / ROUND) * Math.PI * 2)[1]) ?? 0;
  for (let k = 0; k <= ROUND; k++) {
    const bite = bitten((((start + k) % ROUND) / ROUND) * Math.PI * 2)[1];
    if (!bite && from < 0) from = k;
    if ((bite || k === ROUND) && from >= 0) {
      const [a0, a1] = [((start + from) / ROUND) * Math.PI * 2, ((start + k - 1) / ROUND) * Math.PI * 2];
      rings.push(sheet((u, v, o) => {
        const a = a0 + (a1 - a0) * u;
        const t = v * Math.PI * 2;
        const thick = 0.34 * Math.min(1, Math.min(u, 1 - u) * 60 + 0.5);
        const r = loafEdge(a) - 0.2 + Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.6 * thick;
        o.set(Math.cos(a) * r, tall / 2 + Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** 0.45 * (tall / 2 + 0.05), -Math.sin(a) * r);
      }, k - from, 18));
      from = -1;
    }
  }
  return rings;
}

/** The great jam sandwich, 4.1 m thick, with a bite out of its +x side. */
export function sandwich(p: PartBuilder): void {
  const rng = mulberry32(5150);
  const crumb = felt(0xf6e6c2);
  const brown = P(0xb06f30);
  const jam = P(0xc8142e);
  const hole = felt(0xdcc08c);
  for (const y of [0.05, 2.45]) {
    p.add(layer(1.5, 0.1, (_a, bite) => (bite ? 0 : -0.3)), crumb, 0, y, 0);
    for (const g of crust(1.5)) p.add(g, brown, 0, y, 0);
    // The holes in the bread, on top and where it's bitten.
    for (let i = 0; i < 150; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * (bitten(a)[0] - 0.75);
      const r = 0.05 + rng() * rng() * 0.17;
      p.add(new THREE.CircleGeometry(r, 9).rotateX(-Math.PI / 2), hole, Math.cos(a) * d, y + 1.506, -Math.sin(a) * d, 0, rng() * 3, 0, 1, 1, 0.55 + rng() * 0.45);
    }
  }
  // Jam squeezed out between them, running down in dribbles.
  p.add(layer(1.05, 0.42, (a, bite) => (bite ? 0.12 : 0.16) + 0.1 * Math.sin(a * 9) + 0.07 * Math.sin(a * 23 + 1)), jam, 0, 1.45, 0);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rng() * 0.18;
    const [r] = bitten(a);
    const len = 0.5 + rng() * rng() * 1.5;
    const w = 0.15 + rng() * 0.14;
    p.add(lathe([[0, -len - w * 1.5], [w * 0.9, -len - w * 1.2], [w * 1.25, -len - w * 0.4], [w * 0.95, -len + w * 0.9], [w * 0.8, -len * 0.4], [w * 1.5, 0], [w * 1.2, 0.35], [0, 0.45]], 16), jam, Math.cos(a) * (r + 0.16), 1.85, -Math.sin(a) * (r + 0.16));
  }
  // A puddle, spreading.
  p.add(lathe([[2.9, 0], [2.85, 0.08], [2.6, 0.14], [1.4, 0.17], [0, 0.17]], 48), jam, 6.5, 0, 4, 0, 0, 0, 1, 1, 0.82);
  p.add(lathe([[0.8, 0], [0.76, 0.07], [0.5, 0.1], [0, 0.1]], 28), jam, 8.9, 0, 2.6);
}

/** A jam jar with a screw lid beside it, nearly empty. It stands at the origin. */
export function jamJar(p: PartBuilder, x: number, y: number, z: number): void {
  p.add(lathe([[1.7, 0], [1.85, 0.15], [1.85, 3.5], [1.6, 4.0], [1.5, 4.15], [1.5, 4.6]], 44), GLASS, x, y, z);
  p.add(lathe([[0, 0.12], [1.66, 0.12], [1.72, 0.3], [1.72, 1.0], [1.5, 0.92], [0, 0.85]], 44), P(0xc8142e), x, y, z);
  p.add(lathe([[1.66, 4.46], [1.76, 4.5], [1.76, 5.12], [1.66, 5.22], [0, 5.22]], 44), P(0xe0503f), x, y, z);
  for (let i = 0; i < 36; i++) p.add(box(0.06, 0.5, 0.1), P(0xc23c2e), x + Math.cos((i / 36) * Math.PI * 2) * 1.77, y + 4.8, z + Math.sin((i / 36) * Math.PI * 2) * 1.77, 0, -(i / 36) * Math.PI * 2, 0);
}

// ---------- the pirate ship ----------

const STERN = 10;
const BOW = -12;
/** Half the ship's width at the rail, how high the rail is, and how low the keel is, at `t` from stern (0) to bow (1). */
const beamAt = (t: number) => 3.6 * Math.min(1, 0.8 + t * 0.7) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.5) / 0.5) ** 2.6));
const railAt = (t: number) => 5.1 + 2.6 * Math.max(0, 0.34 - t) ** 0.5 * (t < 0.34 ? 1 : 0) * 1.2 + 2.1 * Math.max(0, t - 0.55) ** 1.7;
const keelAt = (t: number) => 0.15 + 3.6 * Math.max(0, t - 0.72) ** 1.5 * 6 * 0.35 + 1.3 * Math.max(0, 0.12 - t) * 5;

/** The ship: a clinker-built hull (its planks overlap, like tiles) with everything that goes on it. Bow toward -Z; its deck is at y 4.4. */
export function pirateShip(p: PartBuilder): void {
  const wood = P(0x96592a);
  const darker = P(0x7c4720);
  const dark = P(0x4a2a14);
  const deck = P(0xc79a5e);
  const gold = GOLD;
  const PLANKS = 11;
  const zAt = (t: number, v: number) => STERN + (BOW - STERN) * t - 1.4 * v * Math.max(0, t - 0.8) * 5;
  const hull = (t: number, v: number, out: THREE.Vector3, proud = 0) => {
    const belly = Math.sin(Math.min(1, v * 1.12) * Math.PI * 0.5) ** 0.62 * (1 - 0.1 * v * v);
    const b = beamAt(t) * belly;
    return out.set(b + proud, keelAt(t) + (railAt(t) - keelAt(t)) * v, zAt(t, v));
  };
  for (const s of [-1, 1]) {
    for (let k = 0; k < PLANKS; k++) {
      // Each plank stands proud at its lower edge, where it laps over the one below.
      const strip = sheet((u, v, o) => {
        const lip = v === 0 ? -0.02 : 0.13 * (1 - Math.max(0, v - 0.12) / 0.88);
        const vv = (k + Math.max(0, (v - 0.12) / 0.88)) / PLANKS;
        hull(u * 0.995, vv, o, lip);
        o.x *= s;
      }, 40, 4);
      p.add(s > 0 ? strip : flip(strip), k % 2 ? wood : darker);
    }
    // The inside of the bulwark, the rail along the top, and a gilded stripe.
    const inner = sheet((u, v, o) => { hull(u * 0.985, 0.78 + v * 0.22, o, -0.16); o.x = Math.max(0.02, o.x) * s; }, 40, 2);
    p.add(s > 0 ? flip(inner) : inner, wood);
    p.add(along((t, o) => { hull(t, 1, o, 0); o.x *= s; o.y += 0.06; }, 0.17), dark);
    p.add(along((t, o) => { hull(t, 0.8, o, 0.1); o.x *= s; }, 0.1), gold);
    p.add(along((t, o) => { hull(t, 0.52, o, 0.12); o.x *= s; }, 0.13), dark);
    // Gun ports: a frame, the dark inside, the lid propped up and the gun run out.
    for (let i = 0; i < 4; i++) {
      const t = (STERN - (-5 + i * 3)) / (STERN - BOW);
      const at = hull(t, 0.655, new THREE.Vector3(), 0.1);
      p.add(box(0.2, 1.05, 1.05), dark, s * (at.x - 0.02), at.y, at.z);
      p.add(box(0.2, 0.8, 0.8), P(0x0c0b0a), s * (at.x + 0.02), at.y, at.z);
      p.add(box(0.1, 0.95, 0.95), P(0xb83028), s * (at.x + 0.42), at.y + 0.68, at.z, 0, 0, s * 1.15);
      p.add(lathe([[0, -0.6], [0.24, -0.6], [0.2, 0.5], [0.2, 0.62], [0.27, 0.68], [0.27, 0.85], [0.13, 0.85], [0.13, 0.4], [0, 0.4]], 22).rotateZ(-Math.PI / 2), P(0x2b2d31), s * (at.x + 0.35), at.y - 0.05, at.z, 0, s < 0 ? Math.PI : 0, 0);
    }
  }
  // The keel and stem, and a figurehead.
  p.add(along((t, o) => o.set(0, keelAt(t) - 0.05, zAt(t, 0)), 0.3), dark);
  p.add(along((v, o) => hull(1, v, o).setX(0), 0.32), dark);
  p.add(star(0.62, 0.3), gold, 0, 7.0, zAt(1, 1) - 0.35, -0.3, 0, 0);
  // The stern: planked, with a row of lit windows and a gilded frame, and a lantern over it.
  p.add(sheet((u, v, o) => { hull(0, v, o); o.x *= u * 2 - 1; }, 12, 12), wood);
  for (let i = 0; i < 6; i++) p.add(box(5.6, 0.07, 0.08), dark, 0, 2.4 + i * 0.7, STERN + 0.02);
  p.add(box(4.7, 1.25, 0.16), gold, 0, 5.2, STERN + 0.05);
  for (let i = 0; i < 4; i++) {
    p.add(box(0.92, 0.98, 0.14), glow(0xffc870, 0.9), -1.68 + i * 1.12, 5.2, STERN + 0.1);
    p.add(box(0.06, 1.0, 0.18), gold, -1.68 + i * 1.12, 5.2, STERN + 0.1);
    p.add(box(0.94, 0.06, 0.18), gold, -1.68 + i * 1.12, 5.2, STERN + 0.1);
  }
  p.add(box(0.16, 3.4, 1.3), dark, 0, 1.6, STERN + 0.5);
  p.add(cyl(0.07, 0.07, 1.3, 10), gold, 0, 8.3, STERN + 0.1);
  p.add(cyl(0.3, 0.22, 0.62, 8), glow(0xffd890, 1.3), 0, 9.1, STERN + 0.1);
  p.add(new THREE.ConeGeometry(0.42, 0.4, 8), gold, 0, 9.6, STERN + 0.1);
  // The deck, in boards, with a hatch, and the raised deck at the back with its steps and a wheel.
  p.add(sheet((u, v, o) => {
    const t = 0.02 + u * 0.97;
    o.set((v * 2 - 1) * beamAt(t) * 0.97, 4.3, zAt(t, (4.3 - keelAt(t)) / (railAt(t) - keelAt(t))));
  }, 40, 2), dark);
  for (let i = -5; i <= 5; i++) {
    const x = i * 0.6;
    const ends = [0.02, 0.98].map((e) => {
      let t = e;
      while (t > 0 && t < 1 && beamAt(t) < Math.abs(x) + 0.35) t += e < 0.5 ? 0.01 : -0.01;
      return zAt(t, 0);
    });
    p.add(box(0.57, 0.14, ends[0] - ends[1]), deck, x, 4.34, (ends[0] + ends[1]) / 2);
    if (Math.abs(i) < 5) p.add(box(0.57, 0.14, 4.1), deck, x, 6.64, 7.9);
  }
  p.add(box(5.9, 2.2, 0.16), wood, 0, 5.5, 5.95);
  p.add(box(1.0, 1.7, 0.1), dark, -1.5, 5.2, 5.85);
  p.add(ball(0.07, 10, 8), gold, -1.15, 5.2, 5.78);
  for (let i = 0; i < 6; i++) p.add(box(1.3, 0.12, 0.42), deck, 1.6, 4.6 + i * 0.37, 4.05 + i * 0.36);
  for (let i = 0; i < 8; i++) if (Math.abs(-2.6 + i * 0.75 - 1.6) > 0.7) p.add(lathe([[0.1, 0], [0.05, 0.12], [0.1, 0.42], [0.05, 0.72], [0.08, 0.8]], 10), dark, -2.6 + i * 0.75, 6.7, 6.0);
  p.add(box(3.3, 0.12, 0.2), dark, -1.35, 7.54, 6.0);
  p.add(box(2.2, 0.24, 2.4), dark, 0, 4.5, 0.6);
  for (let i = 0; i < 4; i++) { p.add(box(2.0, 0.08, 0.2), deck, 0, 4.66, -0.2 + i * 0.52); p.add(box(0.2, 0.08, 2.0), deck, -0.78 + i * 0.52, 4.66, 0.58); }
  p.add(new THREE.TorusGeometry(0.62, 0.07, 10, 30), dark, 0, 7.75, 6.7);
  for (let i = 0; i < 8; i++) p.add(cyl(0.035, 0.045, 1.75, 8), dark, 0, 7.75, 6.7, 0, 0, (i / 8) * Math.PI);
  p.add(box(0.3, 1.2, 0.3), dark, 0, 7.2, 6.95);
  for (const [x, z] of [[-2.1, -3.8], [-2.3, -2.9], [2.2, -5.4]]) {
    p.add(lathe([[0.32, 0], [0.42, 0.35], [0.44, 0.55], [0.42, 0.75], [0.32, 1.1], [0, 1.08]], 22), wood, x, 4.42, z);
    for (const y of [0.18, 0.9]) p.add(new THREE.TorusGeometry(0.375, 0.03, 6, 26).rotateX(Math.PI / 2), P(0x2b2d31), x, 4.42 + y, z);
  }
  // Two masts, each with two yards and the sails set on them; ropes from the mast to the sides.
  const cloth = felt(0xf4ecd6);
  const stripe = felt(0xc8463c);
  for (const [z, tall, wide] of [[-3, 16, 7.6], [4, 13, 6.6]]) {
    p.add(cyl(0.2, 0.36, tall, 18), dark, 0, 4.4 + tall / 2, z);
    p.add(ball(0.26, 14, 10), gold, 0, 4.5 + tall, z);
    const yards = [4.4 + tall * 0.3, 4.4 + tall * 0.64, 4.4 + tall * 0.92];
    yards.forEach((y, i) => p.add(lathe([[0.07, -0.5], [0.15, 0], [0.07, 0.5]], 14).scale(1, wide * (1.06 - i * 0.12), 1).rotateZ(Math.PI / 2), dark, 0, y, z - 0.3));
    for (let i = 0; i < 2; i++) {
      const [lo, hi, w0, w1] = [yards[i] + 0.16, yards[i + 1] - 0.14, wide * (1 - i * 0.12), wide * (0.88 - i * 0.12)];
      const sail = (u: number, v: number, o: THREE.Vector3) => {
        const x = (u - 0.5) * THREE.MathUtils.lerp(w0, w1, v) * (1 - 0.07 * Math.sin(v * Math.PI));
        const full = Math.sin(v * Math.PI) ** 0.8 * Math.cos((u - 0.5) * 2.6);
        // Its foot is cut in a curve, and it's drawn up tight along the yard.
        o.set(x, THREE.MathUtils.lerp(lo, hi, v) + (1 - v) * 0.55 * Math.cos((u - 0.5) * Math.PI) + 0.05 * Math.sin(u * 44) * v ** 6, z - 0.36 - 1.35 * full - 0.05 * Math.sin(u * 44) * v ** 3);
      };
      const N = 8;
      for (let k = 0; k < N; k++) {
        const strip = sheet((u, v, o) => sail((k + u) / N, v, o), 5, 18);
        const c = k % 2 ? cloth : i ? cloth : stripe;
        p.add(strip, c);
        p.add(flip(strip), c);
      }
      // The skull and crossed bones? No: a sun, as he's on his holidays.
    }
    for (const s of [-1, 1]) {
      const head = v3(s * 0.2, 4.4 + tall * 0.66, z + 0.2);
      const t = (STERN - z) / (STERN - BOW);
      const feet = [0, 1, 2, 3].map((k) => v3(s * (beamAt(t) + 0.1), railAt(t) + 0.1, z + 0.4 + k * 0.62));
      for (const f of feet) p.beam(f, head, 0.06, dark, true);
      for (let r = 1; r < 13; r++) p.beam(feet[0].clone().lerp(head, r / 14.5), feet[3].clone().lerp(head, r / 14.5), 0.045, dark, true);
    }
  }
  // The crow's nest, the bowsprit with a sail under it, and the stays.
  p.add(lathe([[0.3, -0.5], [1.05, -0.35], [1.15, 0.6], [1.22, 0.62], [1.22, 0.72], [1.06, 0.72], [0.98, -0.2], [0, -0.2]], 28), wood, 0, 19.5, -3);
  p.add(new THREE.TorusGeometry(1.14, 0.045, 6, 34).rotateX(Math.PI / 2), P(0x2b2d31), 0, 19.6, -3);
  const spritEnd = v3(0, 9.3, -18.2);
  p.add(cyl(0.11, 0.24, v3(0, 6.3, -11.5).distanceTo(spritEnd), 14), dark, 0, 7.8, -14.85, -Math.atan2(6.7, 3.0), 0, 0);
  p.beam(v3(0, 17.6, -3), spritEnd, 0.06, dark, true);
  p.beam(v3(0, 15.4, 4), v3(0, 15, -3), 0.05, dark, true);
  p.beam(v3(0, 16.6, 4), v3(0, 8, 9.9), 0.06, dark, true);
  const jib = sheet((u, v, o) => {
    const [a, b, c] = [v3(0, 16.2, -4.4), v3(0, 9.4, -16.9), v3(0, 7.6, -7.6)];
    o.copy(a).lerp(b, u).lerp(c.lerp(a, 1 - u), v * 0.985);
    o.x += Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.9;
  }, 14, 12);
  p.add(jib, cloth);
  p.add(flip(jib), cloth);
  // The anchor, let go; and the plank.
  p.add(cord([[3.0, 5.4, -7.8], [3.7, 5.0, -7.9], [4.3, 2.6, -8.1], [4.7, 0.5, -8.4]], 0.07, 30, 6), P(0x2b2d31));
  p.add(cyl(0.09, 0.09, 1.7, 10), P(0x3a3d43), 5.1, 0.35, -8.6, 0, 0.4, 1.35);
  p.add(new THREE.TorusGeometry(0.68, 0.1, 10, 22, Math.PI), P(0x3a3d43), 5.75, 0.4, -8.85, 1.3, 0.4, 1.4);
  p.add(box(3.6, 0.14, 0.8), deck, 5.0, 5.32, 3);
}

/** A round bar following a line, `at(t)` for t from 0 to 1. */
function along(at: (t: number, out: THREE.Vector3) => void, r: number): THREE.BufferGeometry {
  const pts = Array.from({ length: 33 }, (_, i) => {
    const o = new THREE.Vector3();
    at(i / 32, o);
    return o;
  });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, r, 8);
}

/** A sheet facing the other way. */
function flip(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.clone();
  const i = out.index as THREE.BufferAttribute;
  for (let k = 0; k < i.count; k += 3) {
    const a = i.getX(k + 1);
    i.setX(k + 1, i.getX(k + 2));
    i.setX(k + 2, a);
  }
  const n = out.attributes.normal as THREE.BufferAttribute;
  for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
  return out;
}

// ---------- the buggy cannon ----------

/** A circus cannon's barrel along +Z, 10.4 m from its middle (the origin) to its mouth: red, with gold hoops and stars. */
export function cannonBarrel(p: PartBuilder): void {
  const z = (g: THREE.BufferGeometry) => g.rotateX(Math.PI / 2);
  p.add(z(lathe([[0, -3.2], [0.5, -3.15], [0.62, -2.9], [0.45, -2.6], [1.1, -2.45], [1.9, -2.1], [2.25, -1.6], [2.3, -0.8], [2.2, 3], [1.95, 7.6], [1.95, 8.6], [2.2, 9.6], [2.42, 10.1], [2.42, 10.35], [2.3, 10.45], [1.7, 10.45], [1.6, 10.2], [1.6, 7.6], [0, 7.6]], 60)), P(0xd8303a));
  for (const [at, r] of [[-1.5, 2.27], [0.9, 2.28], [3.4, 2.18], [7.4, 1.97]]) p.add(z(lathe([[r - 0.05, -0.34], [r + 0.1, -0.3], [r + 0.16, -0.12], [r + 0.16, 0.12], [r + 0.1, 0.3], [r - 0.05, 0.34]], 60)).translate(0, 0, at), GOLD);
  p.add(z(lathe([[2.2, 9.68], [2.5, 9.9], [2.55, 10.2], [2.46, 10.5], [1.72, 10.5]], 60)), GOLD);
  p.add(z(lathe([[1.61, 10.4], [1.61, 7.7], [0, 7.65]], 48)), P(0x17181b));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    for (const [at, r, size] of [[5.4, 2.08, 0.62], [2.15, 2.23, 0.42]]) {
      const turn = a + (at > 3 ? 0 : Math.PI / 9);
      const m = new THREE.Matrix4().makeRotationZ(turn).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, r - 0.06, at));
      p.addMatrix(star(size, 0.14), GOLD, m);
    }
  }
}

/** The cannon's carriage: two cheeks, spoked wheels 4 m across, and the funnel you drive into at the back (toward -Z). */
export function cannonCarriage(p: PartBuilder): void {
  const blue = P(0x2f5fc8);
  const white = P(0xf6f2e6);
  const cheek = new THREE.Shape();
  cheek.moveTo(-3.6, 0.25);
  cheek.lineTo(-3.6, 1.0);
  cheek.quadraticCurveTo(-1.6, 1.2, -1.2, 2.6);
  cheek.quadraticCurveTo(-0.9, 3.5, 0, 3.5);
  cheek.quadraticCurveTo(0.9, 3.5, 1.2, 2.6);
  cheek.quadraticCurveTo(1.6, 1.2, 2.9, 0.9);
  cheek.lineTo(2.9, 0.25);
  cheek.closePath();
  for (const s of [-1, 1]) {
    p.add(sideways(cheek, 0.5, 0.1), blue, s * 2.62, 0, 0);
    p.add(cyl(0.5, 0.5, 0.8, 28).rotateZ(Math.PI / 2), GOLD, s * 2.75, 3, 0);
    p.add(star(0.42, 0.08), GOLD, s * 2.92, 1.35, -1.9, 0, s * Math.PI / 2, 0);
    // A circus wheel: spokes painted in turn, a gold rim and a big hub.
    const x = s * 3.35;
    p.add(lathe([[1.72, -0.22], [2.0, -0.22], [2.04, -0.14], [2.04, 0.14], [2.0, 0.22], [1.72, 0.22], [1.72, -0.22]], 60).rotateZ(Math.PI / 2), P(0xd8303a), x, 2.02, 0);
    p.add(new THREE.TorusGeometry(1.72, 0.09, 8, 60).rotateY(Math.PI / 2), GOLD, x + s * 0.2, 2.02, 0);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      p.add(cyl(0.1, 0.17, 1.4, 14).translate(0, 1.02, 0).rotateX(a), i % 2 ? white : GOLD, x, 2.02, 0);
    }
    p.add(lathe([[0, -0.36], [0.4, -0.36], [0.5, -0.2], [0.5, 0.2], [0.4, 0.36], [0, 0.5]], 30).rotateZ(-s * Math.PI / 2), GOLD, x, 2.02, 0);
  }
  p.add(cyl(0.24, 0.24, 6.9, 20).rotateZ(Math.PI / 2), P(0x3a3d43), 0, 2.02, 0);
  p.add(box(4.8, 0.7, 5.6), blue, 0, 0.75, -0.5);
  // The funnel, in stripes, rolled over at its lip.
  const wedge = Math.PI / 8;
  for (let i = 0; i < 16; i++) {
    const skin = new THREE.LatheGeometry([[1.6, 0], [1.9, 0.6], [3.2, 2.3], [3.75, 2.9], [3.9, 3.0], [3.86, 3.12], [3.66, 3.06], [3.1, 2.4], [1.8, 0.7], [1.5, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 4, i * wedge, wedge);
    p.add(skin.rotateX(-Math.PI / 2), i % 2 ? P(0xffd23a) : P(0xd8303a), 0, 2.5, -3.9);
  }
  for (let i = 0; i < 16; i++) p.add(ball(0.15, 14, 10), glow(0xfff0b0, 1.3), Math.cos(i * wedge) * 3.88, 2.5 + Math.sin(i * wedge) * 3.88, -7.0);
  p.add(box(4.5, 0.18, 3), P(0x8b5e38), 0, 0.3, -7.9, 0.15);
}

// ---------- creatures ----------

/** The dinosaur's body, standing about 7 m at the shoulder, nose toward -Z. Its neck ends at (0, 7.1, -2.2). */
export function dinoBody(p: PartBuilder, flag: number): void {
  const skin = P(0x5cb85e);
  const belly = P(0xd3ec9a);
  const dark = P(0x2f7d44);
  const claw = P(0xf4efe0);
  p.add(loftGeometry(flowing([
    { z: -3.0, w: 1.5, h: 1.7, y: 7.0 }, { z: -2.4, w: 1.9, h: 2.4, y: 6.5 }, { z: -1.2, w: 2.9, h: 3.5, y: 5.3 }, { z: 0.6, w: 3.4, h: 3.7, y: 4.4 }, { z: 2.3, w: 2.7, h: 2.8, y: 4.0 },
    { z: 4.2, w: 1.6, h: 1.65, y: 3.6 }, { z: 6.2, w: 0.85, h: 0.9, y: 3.1 }, { z: 8.2, w: 0.36, h: 0.38, y: 3.0 }, { z: 9.4, w: 0.06, h: 0.06, y: 3.3 },
  ], 6), 40, 2.15), skin);
  p.add(loftGeometry(flowing([{ z: -2.75, w: 1.0, h: 1.2, y: 6.45 }, { z: -2.1, w: 1.5, h: 2.1, y: 5.75 }, { z: -0.9, w: 2.1, h: 2.9, y: 4.65 }, { z: 0.7, w: 2.3, h: 2.9, y: 3.85 }, { z: 2.2, w: 1.7, h: 2.1, y: 3.55 }, { z: 3.6, w: 0.8, h: 1.1, y: 3.3 }], 6), 32, 2.1), belly);
  for (const s of [-1, 1]) {
    // A haunch, a shin that leans back, and a foot on its toes.
    p.add(ball(1.18, 26, 18), skin, s * 1.25, 3.4, 0.8, 0.35, 0, 0, 0.72, 1.42, 1.05);
    p.beam(v3(s * 1.45, 2.4, 0.1), v3(s * 1.45, 1.1, 0.95), 0.86, skin, true);
    p.add(ball(0.5, 20, 14), skin, s * 1.45, 2.3, 0.15);
    p.add(ball(0.43, 20, 14), skin, s * 1.45, 1.1, 0.95);
    p.beam(v3(s * 1.45, 1.1, 0.95), v3(s * 1.45, 0.35, 0.2), 0.68, skin, true);
    for (const k of [-1, 0, 1]) {
      p.add(new THREE.CapsuleGeometry(0.23, 0.95, 6, 14).rotateX(Math.PI / 2), skin, s * 1.45 + k * 0.34, 0.24, -0.42 + Math.abs(k) * 0.14, 0, -k * 0.24, 0);
      p.add(new THREE.ConeGeometry(0.15, 0.46, 12).rotateX(-Math.PI / 2 - 0.25), claw, s * 1.45 + k * 0.5, 0.17, -1.22 + Math.abs(k) * 0.18, 0, -k * 0.24, 0);
    }
    // Tiny arms.
    p.beam(v3(s * 0.95, 5.5, -2.0), v3(s * 1.05, 4.95, -2.55), 0.36, skin, true);
    p.beam(v3(s * 1.05, 4.95, -2.55), v3(s * 0.52, 5.05, -3.05), 0.28, skin, true);
    p.add(ball(0.19, 14, 10), skin, s * 1.05, 4.95, -2.55);
    for (const k of [-1, 1]) p.add(new THREE.ConeGeometry(0.06, 0.24, 8).rotateX(-Math.PI / 2), claw, s * 0.5 + k * 0.07, 5.05, -3.18);
    // Darker blotches along its back.
    for (let i = 0; i < 6; i++) p.add(ball(0.34 - i * 0.03, 14, 8), dark, s * (1.28 - i * 0.2) * (i < 3 ? 1 : 0.8), 5.95 - i * 0.42 + (i % 2) * 0.12, -0.9 + i * 1.02, 0.3, 0, -s * 0.85, 1, 0.12, 1.25);
  }
  // Plates down its spine, biggest in the middle.
  const top = (z: number) => THREE.MathUtils.lerp(7.75, 4.4, THREE.MathUtils.smoothstep(z, -2.8, 4.2)) - Math.max(0, z - 4.2) * 0.3 + (z > -2 && z < 3 ? 0.1 : 0);
  for (let i = 0; i < 12; i++) {
    const z = -2.4 + i * 0.86;
    const size = 0.42 + 0.5 * Math.sin(((i + 1) / 13) * Math.PI);
    const plate = new THREE.Shape();
    plate.moveTo(-0.62, -0.3);
    plate.quadraticCurveTo(-0.6, 0.55, 0.12, 1.05);
    plate.quadraticCurveTo(0.62, 0.5, 0.6, -0.3);
    plate.closePath();
    p.add(sideways(plate, 0.24, 0.09), dark, 0, top(z), z, 0.38, 0, 0, 1, size, size);
  }
  // The tiny flag, held up.
  p.add(cyl(0.045, 0.045, 1.9, 10), claw, 0, 5.55, -3.15);
  p.add(sheet((u, v, o) => o.set(u * 0.95, v * 0.6, Math.sin(u * 5) * 0.06), 10, 3), P(flag), 0.04, 5.85, -3.15);
  p.add(flip(sheet((u, v, o) => o.set(u * 0.95, v * 0.6, Math.sin(u * 5) * 0.06), 10, 3)), P(flag), 0.04, 5.85, -3.15);
}

/** Its head, on its own so it can look about: the back of the skull's at the origin, nose toward -Z. */
export function dinoHead(p: PartBuilder): void {
  const skin = P(0x5cb85e);
  const belly = P(0xd3ec9a);
  const white = P(0xffffff);
  const black = P(0x101010);
  p.add(loftGeometry(flowing([{ z: -2.5, w: 0.75, h: 0.6, y: 0.0 }, { z: -2.25, w: 1.25, h: 0.95, y: 0.02 }, { z: -1.3, w: 1.5, h: 1.15, y: 0.08 }, { z: -0.5, w: 1.75, h: 1.6, y: 0.22 }, { z: 0.35, w: 1.55, h: 1.6, y: 0.12 }, { z: 0.8, w: 1.0, h: 1.1, y: 0 }], 6), 36, 2.6), skin);
  // The lower jaw, open a little, and a tongue.
  p.add(loftGeometry(flowing([{ z: -2.2, w: 0.7, h: 0.22, y: -0.98 }, { z: -1.9, w: 1.1, h: 0.36, y: -0.94 }, { z: -0.8, w: 1.4, h: 0.5, y: -0.72 }, { z: 0.2, w: 1.3, h: 0.7, y: -0.42 }], 6), 32, 2.6), belly);
  p.add(loftGeometry(flowing([{ z: -1.85, w: 0.5, h: 0.12, y: -0.72 }, { z: -1.2, w: 0.75, h: 0.16, y: -0.62 }, { z: -0.3, w: 0.7, h: 0.2, y: -0.42 }], 4), 20, 2.2), P(0xe8708a));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) p.add(new THREE.ConeGeometry(0.075, 0.24, 10).rotateX(Math.PI), white, s * (0.36 + Math.min(1, i / 2.5) * 0.24), -0.42, -2.28 + i * 0.27);
    for (let i = 0; i < 5; i++) p.add(new THREE.ConeGeometry(0.06, 0.18, 10), white, s * (0.36 + Math.min(1, i / 2) * 0.16), -0.72, -1.95 + i * 0.28);
    // Eyes that stick out a bit, under a heavy brow.
    p.add(ball(0.32, 22, 16), white, s * 0.66, 0.66, -0.7);
    p.add(ball(0.17, 18, 12), black, s * 0.8, 0.7, -0.92);
    p.add(ball(0.055, 10, 8), white, s * 0.86, 0.79, -1.03);
    p.add(new THREE.CapsuleGeometry(0.1, 0.5, 6, 12).rotateX(Math.PI / 2), P(0x2f7d44), s * 0.68, 0.98, -0.72, 0.28, s * 0.25, 0);
    p.add(ball(0.09, 12, 8), black, s * 0.27, 0.24, -2.42, 0, 0, 0, 1, 0.7, 0.6);
  }
}

/** The prints it left behind: three toes and a heel, pressed into the dust. Lies in the XZ plane, toes toward -Z. */
export function dinoPrint(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const toe = (a: number, long: number) => {
    const dir = new THREE.Vector2(Math.sin(a), Math.cos(a));
    const across = new THREE.Vector2(dir.y, -dir.x);
    const at = (l: number, w: number) => dir.clone().multiplyScalar(l).addScaledVector(across, w);
    const [b0, m0, tip, m1, b1] = [at(0.35, -0.26), at(long * 0.65, -0.24), at(long, 0), at(long * 0.65, 0.24), at(0.35, 0.26)];
    s.lineTo(b0.x, b0.y);
    s.quadraticCurveTo(m0.x, m0.y, tip.x, tip.y);
    s.quadraticCurveTo(m1.x, m1.y, b1.x, b1.y);
  };
  s.moveTo(-0.36, -0.42);
  toe(-0.62, 1.25);
  toe(0, 1.55);
  toe(0.62, 1.25);
  s.lineTo(0.36, -0.42);
  s.quadraticCurveTo(0, -0.85, -0.36, -0.42);
  return new THREE.ShapeGeometry(s, 10).rotateX(-Math.PI / 2);
}

/** A yeti about 4.6 m tall, shaggy from head to foot, peeping round something with its hands over its mouth. Faces -Z. */
export function yetiInto(p: PartBuilder): void {
  const rng = mulberry32(1951);
  const fur = felt(0xf3f6fa);
  const under = felt(0xd6dfe9);
  const skin = P(0x7ea6c4);
  // [middle, size], from the feet up: tufts grow all over each, hanging down.
  const lumps: [THREE.Vector3, THREE.Vector3, number][] = [
    [v3(0, 1.75, 0.5), v3(1.15, 1.35, 0.95), 250], [v3(0, 2.9, 0.45), v3(1.0, 0.9, 0.82), 150], [v3(0, 3.85, 0.4), v3(0.86, 0.82, 0.78), 170],
    [v3(-0.55, 0.62, 0.45), v3(0.52, 0.65, 0.55), 60], [v3(0.55, 0.62, 0.45), v3(0.52, 0.65, 0.55), 60],
    [v3(-1.0, 2.6, 0.05), v3(0.36, 0.72, 0.4), 60], [v3(1.0, 2.6, 0.05), v3(0.36, 0.72, 0.4), 60],
  ];
  const tuft = new THREE.ConeGeometry(0.12, 0.62, 5, 1, true).translate(0, 0.2, 0);
  const up = new THREE.Vector3(0, 1, 0);
  for (const [at, size, n] of lumps) {
    p.add(ball(1, 26, 18), under, at.x, at.y, at.z, 0, 0, 0, size.x * 0.94, size.y * 0.94, size.z * 0.94);
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n;
      const a = i * 2.39996 + rng() * 0.4;
      const r = Math.sqrt(1 - y * y);
      const out = v3(Math.cos(a) * r, y, Math.sin(a) * r);
      const pos = v3(at.x + out.x * size.x * 0.93, at.y + out.y * size.y * 0.93, at.z + out.z * size.z * 0.93);
      // Leave its face clear.
      if (at.y > 3.5 && out.z < -0.45 && Math.abs(out.y) < 0.62) continue;
      const hang = v3(out.x / size.x, out.y / size.y, out.z / size.z).normalize().add(v3((rng() - 0.5) * 0.4, -1.15, (rng() - 0.5) * 0.4)).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(up, hang);
      const s = 0.8 + rng() * 0.7;
      p.addMatrix(tuft, fur, new THREE.Matrix4().compose(pos, q, new THREE.Vector3(s, s, s)));
    }
  }
  // Its face, big worried eyes, and both hands up to its mouth.
  p.add(ball(0.62, 24, 16), skin, 0, 3.86, -0.14, 0, 0, 0, 1, 0.86, 0.5);
  for (const s of [-1, 1]) {
    p.add(ball(0.2, 20, 14), P(0xffffff), s * 0.24, 4.0, -0.4);
    p.add(ball(0.1, 16, 10), P(0x101010), s * 0.21, 4.0, -0.55);
    p.add(ball(0.032, 8, 6), P(0xffffff), s * 0.21 + 0.04, 4.05, -0.64);
    p.add(new THREE.CapsuleGeometry(0.05, 0.24, 4, 10).rotateZ(Math.PI / 2 + s * 0.45), felt(0xb9c6d4), s * 0.25, 4.3, -0.42);
    p.beam(v3(s * 1.0, 2.5, -0.1), v3(s * 0.34, 3.32, -0.62), 0.5, under, true);
    for (let k = 0; k < 4; k++) p.add(new THREE.CapsuleGeometry(0.075, 0.24, 4, 10), skin, s * (0.12 + k * 0.13), 3.52 - k * 0.02, -0.72, -0.25, 0, -s * 0.1 * k);
    p.add(ball(0.24, 18, 12), skin, s * 0.32, 3.36, -0.62, 0, 0, 0, 1, 0.9, 0.6);
    p.add(ball(0.46, 22, 14), skin, s * 0.55, 0.2, 0.2, 0, 0, 0, 0.95, 0.5, 1.5);
    for (let k = 0; k < 4; k++) p.add(ball(0.13, 14, 10), skin, s * 0.55 + (k - 1.5) * 0.22, 0.16, -0.45);
  }
  p.add(ball(0.11, 14, 10), P(0x5a7f9e), 0, 3.82, -0.5);
}

// ---------- the upside-down house ----------

/** A cottage the right way up, 6 m wide and 7 m to the ridge, with its front door at +Z. */
export function cottage(p: PartBuilder): void {
  const wall = P(0xf4e4c2);
  const white = P(0xfffdf6);
  const roof = P(0xcf4b38);
  const roof2 = P(0xb83e2e);
  const brick = P(0xa85a42);
  const stone = P(0xb8b2a8);
  p.add(box(6, 4, 5), wall, 0, 2, 0);
  p.add(box(6.24, 0.5, 5.24), stone, 0, 0.25, 0);
  // Weatherboards all round, and stones up the corners.
  for (let i = 0; i < 9; i++) {
    const y = 0.72 + i * 0.36;
    for (const s of [-1, 1]) {
      p.add(new THREE.BoxGeometry(5.7, 0.31, 0.1), wall, 0, y, s * 2.52, -s * 0.1, 0, 0);
      p.add(new THREE.BoxGeometry(0.1, 0.31, 4.7), wall, s * 3.02, y, 0, 0, 0, s * 0.1);
    }
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) p.add(box(0.26, 3.5, 0.26), white, x * 3.0, 2.25, z * 2.5);
  // The gables, and a roof of overlapping tiles.
  const gable = new THREE.Shape([new THREE.Vector2(-2.5, 0), new THREE.Vector2(2.5, 0), new THREE.Vector2(0, 2.75)]);
  p.add(sideways(gable, 6, 0.02), wall, 0, 3.98, 0);
  for (const s of [-1, 1]) p.add(cyl(0.42, 0.42, 0.12, 28).rotateZ(Math.PI / 2), white, s * 3.02, 5.0, 0);
  for (const s of [-1, 1]) p.add(cyl(0.32, 0.32, 0.16, 28).rotateZ(Math.PI / 2), P(0x1b2831), s * 3.02, 5.0, 0);
  const pitch = Math.atan2(2.75, 2.5);
  const slope = 4.15;
  for (const s of [-1, 1]) {
    for (let r = 0; r < 9; r++) {
      const d = 0.24 + (r * slope) / 9;
      for (let k = 0; k < 13; k++) {
        const x = -3.36 + k * 0.56 + (r % 2 ? 0.14 : -0.14);
        p.add(new THREE.BoxGeometry(0.53, 0.09, 0.6), (k * 7 + r * 5) % 4 ? roof : roof2, x, 6.98 - Math.sin(pitch) * d, s * Math.cos(pitch) * d, s * (pitch - 0.12), 0, 0);
      }
    }
    p.add(box(7.4, 0.16, 0.16), white, 0, 6.88 - Math.sin(pitch) * slope, s * Math.cos(pitch) * (slope + 0.08));
  }
  p.add(cyl(0.17, 0.17, 7.5, 16).rotateZ(Math.PI / 2), roof2, 0, 7.02, 0);
  // The chimney and its pots.
  for (let i = 0; i < 6; i++) p.add(box(0.86, 0.3, 0.86), i % 2 ? brick : P(0x96503a), 1.5, 5.5 + i * 0.31, 1);
  p.add(box(1.05, 0.16, 1.05), stone, 1.5, 7.34, 1);
  for (const s of [-1, 1]) p.add(lathe([[0.16, 0], [0.13, 0.34], [0.18, 0.42], [0.12, 0.42], [0.1, 0.1]], 20), brick, 1.5 + s * 0.25, 7.4, 1);
  // The front door, panelled, with a fanlight, knocker and letterbox, and a hood over it.
  const door = P(0x2f66cf);
  p.add(box(1.56, 2.72, 0.16), white, 0, 1.4, 2.56);
  p.add(box(1.26, 2.1, 0.2), door, 0, 1.12, 2.58);
  for (const s of [-1, 1]) for (const [y, h] of [[0.62, 0.62], [1.62, 0.8]]) p.add(box(0.42, h, 0.08), P(0x3f7ae6), s * 0.29, y, 2.67);
  p.add(box(1.2, 0.36, 0.18), glow(0xffd890, 0.35), 0, 2.45, 2.58);
  p.add(ball(0.075, 14, 10), GOLD, 0.5, 1.12, 2.74);
  p.add(box(0.34, 0.09, 0.05), GOLD, 0, 1.12, 2.7);
  p.add(new THREE.TorusGeometry(0.09, 0.025, 8, 18), GOLD, 0, 1.75, 2.74);
  p.add(box(2.0, 0.14, 0.75), roof, 0, 2.95, 2.8, 0.22);
  // Windows, back and front: sills, shutters, curtains and boxes of flowers.
  for (const face of [1, -1]) {
    for (const s of [-1, 1]) {
      const [x, z] = [s * 1.95, face * 2.56];
      p.add(box(1.42, 1.42, 0.14), white, x, 2.45, z);
      p.add(box(1.16, 1.16, 0.18), P(0x24343f), x, 2.45, z);
      for (const k of [-1, 1]) p.add(box(0.3, 1.1, 0.19), P(0xf0a8b8), x + k * 0.42, 2.45, z);
      p.add(box(0.07, 1.2, 0.22), white, x, 2.45, z);
      p.add(box(1.2, 0.07, 0.22), white, x, 2.45, z);
      for (const k of [-1, 1]) p.add(box(0.36, 1.4, 0.1), door, x + k * 0.93, 2.45, z + face * 0.04);
      p.add(box(1.5, 0.34, 0.4), P(0x8b5e38), x, 1.52, z + face * 0.22);
      for (let i = 0; i < 9; i++) {
        p.add(ball(0.13, 10, 8), P(0x4c9a3c), x - 0.62 + i * 0.155, 1.72, z + face * (0.2 + (i % 3) * 0.05));
        p.add(ball(0.09, 10, 8), P([0xe8403a, 0xffd23a, 0xf7a8c8, 0xffffff][i % 4]), x - 0.62 + i * 0.155, 1.84 + (i % 2) * 0.08, z + face * (0.22 + (i % 3) * 0.06));
      }
    }
  }
}
