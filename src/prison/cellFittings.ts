import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ironwork } from '../look/aged';
import { shining } from '../look/lights';
import { PartBuilder, tubeX, tubeZ } from '../utils/modelKit';
import { matt, plastic } from '../utils/plastic';
import { cord, lathe } from '../utils/shapes';

const STEEL = 0x5b6468;
const CHINA = 0xe6e4da;
const BLANKET = 0x59636f;
const TICKING = 0xcfc8b6;

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const soft = (w: number, h: number, d: number, r = 0.04) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) * 0.45));

/** What's in a cell. x0 and x1 are the faces of its side walls, and `back` that of the back one (its bars are towards -Z; or +Z if `flip`). */
export interface Fittings {
  /** Where the cell starts, counting half the wall: the bunk's 0.5 to 2.6 m from there. */
  x: number;
  x0: number;
  x1: number;
  back: number;
  flip?: boolean;
  /** Somebody lives here: bedding, and a few things of their own. */
  lived: boolean;
  /** There's a dummy asleep in the bed. */
  dummy?: boolean;
  /** Keep the bottom of the right-hand half of the back wall clear, for the vent. */
  vent?: boolean;
  lit?: boolean;
  /** Where the bulb hangs, and the ceiling's height. */
  bulb: { z: number; y: number };
  seed: number;
}

/**
 * A cell's fittings, like the ones on Alcatraz: a steel bunk along the back wall, a table and a
 * seat that fold down from one side, a washbasin on the other, a lavatory in the corner, a shelf
 * over the bed, and a bulb in a cage. (The bunk stands inside the solid box that Facility gives it.
 * The rest is only drawn, and kept close to the walls.)
 */
export function fitCell(p: PartBuilder, c: Fittings): void {
  const s = c.flip ? -1 : 1;
  /** z that far out from the back wall. */
  const out = (d: number) => c.back - s * d;
  const steel = ironwork(STEEL, 0.35);
  const china = plastic(CHINA);
  const r = (n: number) => { const a = Math.sin((c.seed + 1) * 127.1 + n * 311.7) * 43758.5453; return a - Math.floor(a); };

  // The bunk: a frame of angle iron on four legs, held up at the back by the wall, with springs across it.
  const [bx0, bx1] = [c.x + 0.5, c.x + 2.6];
  const mid = (bx0 + bx1) / 2;
  const top = 0.4;
  for (const d of [0.12, 0.89]) p.add(soft(bx1 - bx0, 0.07, 0.05, 0.015), steel, mid, top, out(d));
  for (const x of [bx0 + 0.02, bx1 - 0.02]) {
    p.add(soft(0.05, 0.07, 0.8, 0.015), steel, x, top, out(0.51));
    p.add(new THREE.CylinderGeometry(0.028, 0.028, top, 10), steel, x, top / 2, out(0.87));
    p.beam(v(x, top, out(0.86)), v(x, 1.25, out(0.03)), 0.022, steel, true);
    p.add(soft(0.1, 0.1, 0.03, 0.01), steel, x, 1.25, out(0.02));
  }
  for (let i = 1; i < 12; i++) p.add(new THREE.BoxGeometry(0.02, 0.02, 0.8), steel, bx0 + (i / 12) * (bx1 - bx0), top + 0.01, out(0.54));
  if (c.lived) {
    p.add(soft(2.02, 0.13, 0.78, 0.055), matt(TICKING), mid, top + 0.1, out(0.54));
    // The pillow's dented in the middle, and the blanket hangs over the side with its top turned back.
    p.add(pillowGeometry(0.42, 0.62), matt(0xe4e0d2), bx1 - 0.28, top + 0.22, out(0.54), 0, 0.06, 0);
    const [w, d] = [1.5, 1.2];
    const cloth = new THREE.PlaneGeometry(w, d, 44, 40).rotateX(-Math.PI / 2);
    const q = cloth.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const x = q.getX(i);
      // (z in the cloth's own terms: 0 along the middle of the bed, and out over its front edge from 0.39.)
      const z = q.getZ(i) + 0.11;
      const over = Math.max(0, z - 0.39);
      const lump = c.dummy ? 0.17 * Math.exp(-(((z + 0.04) / 0.2) ** 2)) * (0.72 + 0.28 * Math.sin(x * 4.2 + 0.6)) * THREE.MathUtils.smoothstep(x + w / 2, 0.02, 0.4) : 0;
      const folds = 0.008 * Math.sin(x * 23 + z * 9) + 0.007 * Math.sin(z * 31 - x * 13) + 0.006 * Math.sin((x + z) * 41);
      const hem = Math.sin(x * 15 + c.seed) * 0.014 + Math.sin(x * 37) * 0.006;
      q.setXYZ(i, x, 0.022 + lump + folds - Math.max(0, over - 0.03) * (1 + hem * 2), -s * (Math.min(z, 0.39) + Math.min(over, 0.045) + (over > 0.05 ? hem * 0.8 + 0.01 : 0)));
    }
    if (s > 0) flipFaces(cloth);
    cloth.computeVertexNormals();
    p.add(cloth, blanket(), bx0 + 0.02 + w / 2, top + 0.155, out(0.54));
    p.add(soft(0.2, 0.035, 0.8, 0.015), matt(0xd9d4c4), bx0 + w + 0.03, top + 0.19 + (c.dummy ? 0.03 : 0), out(0.54), 0, 0, -0.06);
    if (c.dummy) {
      // The head that fooled the guards: plaster and soap, painted, with real hair from the barber's floor.
      const [hx, hy, hz] = [bx1 - 0.3, top + 0.34, out(0.52)];
      const skin = matt(0xc99b76);
      const hair = matt(0x32241a);
      const face = new THREE.SphereGeometry(0.135, 26, 18);
      p.add(face, skin, hx, hy, hz, 0, 0, 0, 1.12, 0.92, 0.9);
      p.add(new THREE.SphereGeometry(0.142, 26, 14, 0, Math.PI * 2, 0, 1.45), hair, hx, hy, hz, 0, 0, -1.25, 0.96, 1.16, 0.95);
      p.add(new THREE.ConeGeometry(0.026, 0.075, 10), skin, hx - 0.03, hy + 0.135, hz, 0, 0, 0.35);
      for (const k of [-1, 1]) {
        p.add(new THREE.SphereGeometry(0.03, 10, 8), skin, hx + 0.02, hy, hz + k * 0.122, 0, 0, 0, 1, 1.3, 0.5);
        p.add(soft(0.014, 0.012, 0.05, 0.005), hair, hx + 0.035, hy + 0.113, hz + k * 0.05);
      }
      p.add(soft(0.012, 0.014, 0.062, 0.005), matt(0x8c4a3c), hx - 0.082, hy + 0.092, hz);
    }
  } else {
    // Nobody's: the mattress is rolled up at one end, tied with string.
    const roll: number[][] = [];
    for (let i = 0; i <= 60; i++) { const a = (i / 60) * Math.PI * 5; const rr = 0.05 + (i / 60) * 0.17; roll.push([Math.cos(a) * rr, Math.sin(a) * rr, 0]); }
    p.add(new THREE.CylinderGeometry(0.235, 0.235, 0.76, 30).rotateX(Math.PI / 2), matt(0xb9b19d), bx1 - 0.3, top + 0.26, out(0.54));
    for (const k of [-1, 1]) p.add(cord(roll, 0.012, 80, 5), matt(0x8d8572), bx1 - 0.3, top + 0.26, out(0.54) + k * 0.382);
    for (const k of [-0.2, 0.2]) p.add(new THREE.TorusGeometry(0.238, 0.008, 6, 30), matt(0x6e6048), bx1 - 0.3, top + 0.26, out(0.54) + k);
  }

  // The table and the seat, on brackets that fold flat against the wall.
  const side = c.x0;
  const tz = out(3.5);
  const sz = out(4.35);
  for (const [z, y, w, d] of [[tz, 1.0, 0.62, 0.56], [sz, 0.62, 0.36, 0.38]]) {
    p.add(soft(d, 0.035, w, 0.015), steel, side + d / 2, y, z);
    for (const k of [-1, 1]) p.beam(v(side + 0.02, y - d * 0.75, z + k * w * 0.36), v(side + d * 0.85, y - 0.02, z + k * w * 0.36), 0.025, steel, true);
    p.add(soft(0.03, 0.1, w, 0.01), steel, side + 0.015, y - 0.05, z);
  }
  // The washbasin, with one cold tap, a pipe into the wall, a scrap of mirror and a towel.
  const wall = c.x1;
  const wz = out(2.3);
  p.add(lathe([[0.02, -0.15], [0.1, -0.15], [0.2, -0.07], [0.255, 0.03], [0.265, 0.05], [0.245, 0.055], [0.215, 0.02], [0.15, -0.07], [0.02, -0.1]], 34), china, wall - 0.26, 0.98, wz);
  p.add(soft(0.1, 0.14, 0.5, 0.03), china, wall - 0.05, 0.98, wz);
  p.add(cord([[wall - 0.04, 1.12, wz], [wall - 0.1, 1.17, wz], [wall - 0.18, 1.16, wz], [wall - 0.2, 1.09, wz]], 0.016, 16, 8), plastic(0xb9bfc4));
  p.add(new THREE.SphereGeometry(0.026, 12, 8), plastic(0xb9bfc4), wall - 0.06, 1.2, wz);
  p.add(cord([[wall - 0.26, 0.84, wz], [wall - 0.26, 0.66, wz], [wall - 0.2, 0.6, wz], [wall, 0.6, wz]], 0.024, 18, 10), steel);
  p.beam(v(wall - 0.07, 1.22, wz - s * -0.62), v(wall - 0.07, 1.22, wz + s * 1.06), 0.018, steel, true);
  if (c.lived) {
    const towel = matt([0xd8cfb8, 0xa9b7bd, 0xc6b0a0][Math.floor(r(1) * 3)]);
    p.add(soft(0.03, 0.5, 0.34, 0.012), towel, wall - 0.085, 0.98, wz + s * 0.84);
    p.add(soft(0.03, 0.34, 0.34, 0.012), towel, wall - 0.045, 1.06, wz + s * 0.84);
    p.add(soft(0.02, 0.32, 0.24, 0.008), steel, wall - 0.01, 1.62, wz);
    p.add(new THREE.PlaneGeometry(0.2, 0.28).rotateY(-Math.PI / 2), plastic(0x9fb0b8), wall - 0.0215, 1.62, wz);
  }
  // The lavatory, in the corner: no seat, and nothing you could take off it.
  const lx = c.vent ? wall - 0.32 : c.x + 3.9;
  const lz = c.vent ? out(1.02) : out(0.6);
  p.add(lathe([[0.13, 0], [0.135, 0.03], [0.1, 0.08], [0.1, 0.2], [0.17, 0.32], [0.215, 0.4], [0.22, 0.43], [0.2, 0.44], [0.165, 0.42], [0.11, 0.3], [0, 0.26]], 32), china, lx, 0, lz, 0, 0, 0, c.vent ? 1.12 : 1, 1, c.vent ? 1 : 1.12);
  if (c.vent) p.add(soft(0.2, 0.34, 0.26, 0.05), china, wall - 0.08, 0.26, lz);
  else p.add(soft(0.26, 0.34, 0.34, 0.05), china, lx, 0.26, out(0.2));
  p.add(cord(c.vent ? [[wall, 1.0, lz], [wall - 0.06, 0.95, lz], [wall - 0.06, 0.4, lz]] : [[lx, 1.0, out(0)], [lx, 0.95, out(0.07)], [lx, 0.4, out(0.07)]], 0.026, 20, 10), plastic(0xb9bfc4));

  // The shelf over the bed.
  const sy = 1.72;
  p.add(soft(1.7, 0.035, 0.26, 0.012), steel, mid, sy, out(0.13));
  for (const x of [mid - 0.75, mid + 0.75]) p.beam(v(x, sy - 0.2, out(0.01)), v(x, sy - 0.02, out(0.22)), 0.022, steel, true);
  if (c.lived) {
    let x = mid - 0.78;
    const bindings = [0x7a2f2a, 0x2f4a3a, 0x33456a, 0xb08a3c, 0x59402c, 0x8a8a7e];
    for (let i = 0; i < 6 + Math.floor(r(2) * 4); i++) {
      const [t, h] = [0.035 + r(10 + i) * 0.035, 0.2 + r(30 + i) * 0.08];
      const lean = i === 5 ? 0.16 : 0;
      p.add(soft(t, h, 0.17, 0.008), matt(bindings[Math.floor(r(50 + i) * 6)]), x + t / 2 + lean * 0.12, sy + 0.02 + h / 2, out(0.13), 0, 0, -lean);
      p.add(new THREE.BoxGeometry(t * 0.76, h * 0.94, 0.166), matt(0xe2dac4), x + t / 2 + lean * 0.12, sy + 0.022 + h / 2, out(0.122), 0, 0, -lean);
      x += t + 0.004 + (i === 5 ? 0.05 : 0);
    }
    p.add(lathe([[0, 0], [0.045, 0], [0.047, 0.01], [0.047, 0.1], [0.05, 0.105], [0.043, 0.105], [0.042, 0.015], [0, 0.012]], 22), plastic(0xc7ccd0), mid + 0.32, sy + 0.018, out(0.13));
    p.add(tubeZ(0.008, 0.008, 0.16, 6), plastic(0xd2563c), mid + 0.33, sy + 0.12, out(0.13), 0.9, 0, 0.3);
    p.add(soft(0.13, 0.05, 0.09, 0.015), matt(0xe8d9a8), mid + 0.55, sy + 0.043, out(0.12));
    // A photograph of somebody, a sheet off a calendar, and the days scratched into the paint.
    const paper = (z: number, y: number, w: number, h: number, color: number, tilt: number) => p.add(new THREE.BoxGeometry(0.004, h, w), matt(color), side + 0.003, y, z, tilt, 0, 0);
    paper(out(1.7), 1.85, 0.34, 0.46, 0xddd6c2, 0.03);
    paper(out(1.7), 1.93, 0.28, 0.24, [0x6f8fa8, 0xa8876a, 0x7f9a6e][Math.floor(r(4) * 3)], 0.03);
    paper(out(2.2), 1.75, 0.18, 0.24, 0x8d8a80, -0.05);
    const scratch = matt(0xe9e4d4);
    for (let i = 0; i < 9; i++) {
      const [zz, yy] = [out(2.75 + (i % 3) * 0.3), 1.96 - Math.floor(i / 3) * 0.2];
      for (let k = 0; k < 4; k++) p.add(new THREE.BoxGeometry(0.004, 0.13 + r(i * 5 + k) * 0.03, 0.009), scratch, side + 0.002, yy, zz + s * -k * 0.045, (r(i * 7 + k) - 0.5) * 0.2, 0, 0);
      if (i < 8) p.add(new THREE.BoxGeometry(0.004, 0.23, 0.009), scratch, side + 0.003, yy, zz - s * 0.067, s * 1.05, 0, 0);
    }
    // On the table: a mug, a pack of cards laid out for patience, a stub of candle.
    p.add(lathe([[0, 0], [0.042, 0], [0.045, 0.09], [0.048, 0.094], [0.041, 0.092], [0.038, 0.01], [0, 0.008]], 22), china, side + 0.14, 1.018, tz + 0.2);
    p.add(new THREE.TorusGeometry(0.027, 0.007, 6, 16), china, side + 0.2, 1.065, tz + 0.2);
    for (let i = 0; i < 9; i++) p.add(new THREE.BoxGeometry(0.075, 0.002, 0.052), matt(i % 4 === 3 ? 0xb84a40 : 0xf0ece0), side + 0.16 + (i % 3) * 0.1, 1.0185 + i * 0.0004, tz + 0.05 - Math.floor(i / 3) * 0.075, 0, (r(70 + i) - 0.5) * 0.15, 0);
  }
  // The bulb in its cage on the ceiling.
  const [cx, cy, cz] = [(c.x0 + c.x1) / 2, c.bulb.y, c.bulb.z];
  p.add(lathe([[0.1, -0.05], [0.12, 0], [0, 0]], 22), steel, cx, cy, cz);
  p.add(new THREE.SphereGeometry(0.055, 16, 12), c.lit ? shining(0xffd592) : plastic(0xb8b8ac), cx, cy - 0.12, cz, 0, 0, 0, 1, 1.2, 1);
  for (let i = 0; i < 3; i++) p.add(new THREE.TorusGeometry(0.095, 0.006, 5, 22, Math.PI).rotateZ(Math.PI), steel, cx, cy - 0.09, cz, 0, (i / 3) * Math.PI, 0, 1, 1.25, 1);
  p.add(tubeX(0.012, c.x1 - cx, 6), steel, (cx + c.x1) / 2, cy - 0.015, cz);
}

/** A pillow `w` by `d` with a dent in it. */
function pillowGeometry(w: number, d: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 22, 14);
  const at = g.attributes.position;
  const square = (a: number) => Math.sign(a) * Math.abs(a) ** 0.55;
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    at.setXYZ(i, square(x) * w * 0.5, square(y) * 0.07 * (1 - 0.35 * Math.exp(-(x * x + z * z) * 2.5)), square(z) * d * 0.5);
  }
  g.computeVertexNormals();
  return g;
}

/** A two-tier bunk from the guards' barracks, 2.1 m along x from `x`, made up the army way; `head` is which end (-1 or 1) the pillows are at. */
export function bunkBed(p: PartBuilder, x: number, z0: number, z1: number, head: number, seed: number): void {
  const steel = ironwork(STEEL, 0.25);
  const [cx, cz, w, d] = [x + 1.05, (z0 + z1) / 2, 2.1, z1 - z0];
  const pillow = pillowGeometry(0.36, 0.6);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const [px, pz] = [cx + sx * (w / 2 - 0.04), cz + sz * (d / 2 - 0.06)];
      p.add(new THREE.CylinderGeometry(0.03, 0.03, 1.85, 12), steel, px, 0.925, pz);
      p.add(new THREE.SphereGeometry(0.036, 12, 8), steel, px, 1.86, pz);
    }
    for (const y of [0.62, 1.52, 1.72]) p.beam(v(cx + sx * (w / 2 - 0.04), y, cz - d / 2 + 0.06), v(cx + sx * (w / 2 - 0.04), y, cz + d / 2 - 0.06), 0.036, steel, true);
  }
  for (const y of [0.34, 1.24]) {
    for (const sz of [-1, 1]) p.add(soft(w - 0.1, 0.06, 0.035, 0.012), steel, cx, y, cz + sz * (d / 2 - 0.06));
    p.add(new THREE.BoxGeometry(w - 0.12, 0.015, d - 0.14), steel, cx, y, cz);
    p.add(soft(w - 0.12, 0.13, d - 0.14, 0.05), matt(TICKING), cx, y + 0.085, cz);
    // Blankets tucked in tight enough to bounce a coin off, with the sheet turned down.
    p.add(soft(1.36, 0.15, d - 0.115, 0.05), matt([0x6a5b3a, 0x5d6246, 0x6b5f4c][(seed + (y > 1 ? 1 : 0)) % 3]), cx - head * 0.31, y + 0.087, cz);
    p.add(soft(0.16, 0.154, d - 0.11, 0.05), matt(0xe0dbcc), cx + head * 0.43, y + 0.088, cz);
    p.add(pillow, matt(0xe6e2d5), cx + head * 0.76, y + 0.205, cz);
  }
  // A pair of boots under it, by the gangway.
  const front = z0 < z1 - 0.5 && seed % 2 ? cz + d * 0.3 : cz - d * 0.3;
  for (const k of [-1, 1]) {
    const at = cx - head * 0.7 + k * 0.075;
    p.add(soft(0.1, 0.07, 0.27, 0.03), matt(0x2b2119), at, 0.055, front);
    p.add(new THREE.CylinderGeometry(0.05, 0.055, 0.17, 12), matt(0x2b2119), at, 0.16, front + (front > cz ? -0.07 : 0.07));
  }
}

/** A steel locker with its door towards +X: 0.6 deep, 0.9 wide and 2 m high from (x, z). */
export function locker(p: PartBuilder, x: number, z: number, color: number, seed: number): void {
  const paint = ironwork(color, 0.2);
  const dark = plastic(0x23282a);
  p.add(soft(0.6, 1.94, 0.88, 0.02), paint, x + 0.3, 1.03, z + 0.45);
  p.add(new THREE.BoxGeometry(0.5, 0.06, 0.8), dark, x + 0.3, 0.03, z + 0.45);
  for (const k of [0, 1]) {
    const cz = z + 0.235 + k * 0.43;
    p.add(soft(0.025, 1.84, 0.405, 0.01), paint, x + 0.61, 1.03, cz);
    for (const y of [1.62, 1.67, 1.72, 1.77]) p.add(new THREE.BoxGeometry(0.008, 0.014, 0.22), dark, x + 0.624, y, cz);
    p.add(soft(0.03, 0.13, 0.03, 0.008), plastic(0xb9bfc4), x + 0.635, 1.05, cz + (k ? -0.15 : 0.15));
    p.add(new THREE.BoxGeometry(0.004, 0.06, 0.12), matt(0xe9e4d2), x + 0.625, 1.5, cz);
  }
  if (seed % 3 === 0) p.add(soft(0.42, 0.24, 0.6, 0.05), matt(0x5f5a3e), x + 0.3, 2.12, z + 0.45);
}

/** The lamps down the corridors: an enamelled shade with two tubes in it, on rods. */
export function corridorLamp(p: PartBuilder, x: number, y: number, z: number, drop: number, glow: THREE.Material): void {
  const shadeMat = plastic(0xdfe3de);
  p.add(soft(1.42, 0.07, 0.34, 0.03), shadeMat, x, y + 0.07, z);
  for (const k of [-1, 1]) {
    p.add(soft(1.42, 0.03, 0.14, 0.01), shadeMat, x, y + 0.045, z + k * 0.2, k * 0.55);
    p.add(tubeX(0.03, 1.26, 10), glow, x, y + 0.005, z + k * 0.075);
    if (drop > 0.05) p.add(new THREE.CylinderGeometry(0.012, 0.012, drop, 6), ironwork(STEEL, 0.2), x + k * 0.5, y + 0.1 + drop / 2, z);
  }
}

let wool: THREE.MeshStandardMaterial | null = null;
const blanket = () => (wool ??= new THREE.MeshStandardMaterial({ color: BLANKET, roughness: 1, side: THREE.DoubleSide }));

function flipFaces(g: THREE.BufferGeometry): void {
  const i = g.index!;
  for (let k = 0; k < i.count; k += 3) { const a = i.getX(k); i.setX(k, i.getX(k + 1)); i.setX(k + 1, a); }
}
