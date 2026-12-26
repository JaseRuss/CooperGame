import * as THREE from 'three';
import { ironwork, masonry } from '../look/aged';
import type { PartBuilder } from '../utils/modelKit';
import { plastic } from '../utils/plastic';

/** Radio masts and what goes with them, in metres, for `PartBuilder`. */

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

/**
 * A steel lattice mast standing on four concrete feet, `foot` and `head` metres from the middle to a side
 * at the bottom and the top. Crossed braces get closer together as it narrows, and up the inside of one
 * side (+Z) go a ladder and a tray of cables. Returns how far out its sides are at a height.
 */
export function latticeMast(p: PartBuilder, steel: THREE.Material, foot: number, head: number, tall: number): (y: number) => number {
  const wide = (y: number) => foot + ((head - foot) * y) / tall;
  const pad = masonry(0x9a978d);
  const iron = ironwork(0x565b5c, 0.5);
  const leg = foot * 0.11;
  // Where the levels are: each bay about as tall as it's wide.
  const levels = [0];
  while (levels[levels.length - 1] < tall - 0.01) levels.push(levels[levels.length - 1] + Math.max(1.1, wide(levels[levels.length - 1]) * 1.35));
  const stretch = tall / levels[levels.length - 1];
  for (let i = 0; i < levels.length; i++) levels[i] *= stretch;
  for (let i = 0; i < 4; i++) {
    const [ax, az] = CORNERS[i];
    const [bx, bz] = CORNERS[(i + 1) % 4];
    const at = (y: number, x: number, z: number) => v(x * wide(y), y, z * wide(y));
    p.add(new THREE.BoxGeometry(leg * 3.4, 0.28, leg * 3.4), pad, ax * (foot - leg), 0.14, az * (foot - leg));
    p.add(new THREE.BoxGeometry(leg * 2, 0.05, leg * 2), iron, ax * (foot - leg * 0.3), 0.3, az * (foot - leg * 0.3));
    p.beam(at(0.25, ax, az), at(tall, ax, az), leg, steel);
    for (let k = 0; k + 1 < levels.length; k++) {
      const y0 = Math.max(levels[k], 0.35);
      const y1 = levels[k + 1];
      const thin = Math.max(0.05, leg * 0.42 * (1 - (0.35 * y0) / tall));
      p.beam(at(y0, ax, az), at(y1, bx, bz), thin, steel);
      p.beam(at(y0, bx, bz), at(y1, ax, az), thin, steel);
      p.beam(at(y1, ax, az), at(y1, bx, bz), thin * 1.15, steel);
      // Plates where they're bolted together.
      const mid = at(y1, ax, az);
      p.add(new THREE.BoxGeometry(leg * 1.7, leg * 2, leg * 1.7), steel, mid.x, mid.y, mid.z);
    }
  }
  // The ladder and the cables, up the inside.
  const side = (y: number) => wide(y) - 0.22;
  const rung = new THREE.CylinderGeometry(0.02, 0.02, 0.44, 6).rotateZ(Math.PI / 2);
  const rail = Math.min(0.25, head * 0.2);
  for (const s of [-1, 1]) p.beam(v(s * 0.22 - rail, 0.05, side(0)), v(s * 0.22 - rail, tall, side(tall)), 0.045, iron);
  for (let y = 0.4; y < tall; y += 0.32) p.add(rung, iron, -rail, y, side(y));
  const black = plastic(0x1c1e20);
  for (let i = 0; i < 4; i++) {
    const up = tall * (0.98 - i * 0.12);
    p.beam(v(rail * 1.5 + i * 0.07, 0.1, side(0)), v(rail * 1.5 + i * 0.07, up, side(up)), 0.05, black, true);
  }
  for (let y = 1.2; y < tall; y += 2.2) p.add(new THREE.BoxGeometry(0.36, 0.05, 0.1), iron, rail * 1.5 + 0.105, y, side(y) + 0.04);
  return wide;
}

/** A microwave dish in its drum, `r` across, on a bracket, `turn` round from facing +Z: put it that much out from the mast. */
export function drumDish(p: PartBuilder, color: number, r: number, x: number, y: number, z: number, turn: number): void {
  const skin = plastic(color);
  const iron = ironwork(0x565b5c, 0.4);
  const spin = new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z);
  const put = (g: THREE.BufferGeometry, mat: THREE.Material, dx = 0, dy = 0, dz = 0) => p.addMatrix(g, mat, new THREE.Matrix4().makeTranslation(dx, dy, dz).premultiply(spin));
  const drum = new THREE.LatheGeometry([[0, 0], [r * 0.35, 0.02], [r * 0.8, r * 0.3], [r * 0.98, r * 0.42], [r, r * 0.45], [r, r * 0.9], [r * 1.03, r * 0.9], [r * 1.03, r * 0.98], [r * 0.95, r * 1.0], [r * 0.6, r * 1.07], [0, r * 1.1]].map(([a, b]) => new THREE.Vector2(a, b)), 28).rotateX(Math.PI / 2);
  put(drum, skin);
  put(new THREE.CylinderGeometry(0.09, 0.09, 1.7 * r, 10), iron, 0, 0, -0.14);
  put(new THREE.BoxGeometry(0.3, 0.42, 0.3), iron, 0, 0, -0.06);
  for (const s of [-1, 1]) put(new THREE.BoxGeometry(0.06, 0.06, 0.5), iron, 0, s * r * 0.62, -0.34);
}

/** Where to put a `dish`: the back of its bowl at (x, y, z), facing `turn` round from +Z and `up` from level, in radians. */
export const facing = (x: number, y: number, z: number, turn: number, up: number): THREE.Matrix4 =>
  new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.PI / 2 - up, turn, 0, 'YXZ')).setPosition(x, y, z);

/**
 * A dish aerial, `r` from its middle to its rim: a thin bowl you can see both sides of, hoops and `ribs`
 * behind it, and a feed horn where it brings the waves together. `place` stands it up (see `facing`).
 */
export function dish(p: PartBuilder, r: number, skin: THREE.Material, steel: THREE.Material, place: THREE.Matrix4, ribs = 12): void {
  const focus = r * 0.62;
  const hollow = (d: number) => (d * d) / (4 * focus);
  const thick = r * 0.027;
  const at = (d: number, a: number, up: number) => v(Math.cos(a) * d, up, Math.sin(a) * d).applyMatrix4(place);
  const line: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) line.push(new THREE.Vector2(Math.max(0.001, (i / 12) * r), hollow((i / 12) * r)));
  p.addMatrix(new THREE.LatheGeometry([...line].reverse(), 40), skin, place);
  p.addMatrix(new THREE.LatheGeometry(line.map((q) => new THREE.Vector2(q.x, q.y - thick)), 40), skin, place);
  p.addMatrix(new THREE.TorusGeometry(r, r * 0.02, 8, 48).rotateX(Math.PI / 2).translate(0, hollow(r) - thick / 2, 0), steel, place);
  for (const part of [0.38, 0.7]) p.addMatrix(new THREE.TorusGeometry(r * part, r * 0.013, 6, 36).rotateX(Math.PI / 2).translate(0, hollow(r * part) - r * 0.06, 0), steel, place);
  for (let i = 0; i < ribs; i++) {
    const a = (i / ribs) * Math.PI * 2;
    const path = [0.1, 0.38, 0.7, 1].map((k) => at(r * k, a, hollow(r * k) - (k < 1 ? r * 0.06 : thick)));
    for (let k = 0; k < 3; k++) p.beam(path[k], path[k + 1], r * 0.027, steel);
  }
  p.addMatrix(new THREE.CylinderGeometry(r * 0.04, r * 0.08, r * 0.13, 14).translate(0, focus, 0), steel, place);
  p.addMatrix(new THREE.CylinderGeometry(r * 0.05, r * 0.05, r * 0.12, 14).translate(0, focus + r * 0.11, 0), steel, place);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    p.beam(at(r * 0.86, a, hollow(r * 0.86)), at(r * 0.04, a, focus + r * 0.08), r * 0.018, steel, true);
  }
}

/**
 * A dish on its turntable, standing on (x, y, z) and facing `turn` round from +Z and `up` from level: held by
 * a yoke either side of its hub, with a weight behind to balance it.
 */
export function turningDish(p: PartBuilder, r: number, skin: THREE.Material, steel: THREE.Material, x = 0, y = 0, z = 0, turn = 0, up = 0.24): void {
  const u = r / 2.6;
  const spin = new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z);
  const place = spin.clone().multiply(facing(0, r * 0.62, -r * 0.42, 0, up));
  dish(p, r, skin, steel, place);
  const put = (g: THREE.BufferGeometry, mat: THREE.Material, dx: number, dy: number, dz: number) => p.addMatrix(g, mat, new THREE.Matrix4().makeTranslation(dx * u, dy * u, dz * u).premultiply(spin));
  const beam = (a: THREE.Vector3, b: THREE.Vector3, thick: number) => p.beam(a.multiplyScalar(u).applyMatrix4(spin), b.multiplyScalar(u).applyMatrix4(spin), thick * u, steel);
  put(new THREE.CylinderGeometry(0.42 * u, 0.5 * u, 0.3 * u, 20), steel, 0, 0.12, 0);
  put(new THREE.CylinderGeometry(0.28 * u, 0.34 * u, 0.3 * u, 16), steel, 0, 0.4, 0);
  put(new THREE.BoxGeometry(1.24 * u, 0.22 * u, 0.6 * u), steel, 0, 0.62, -0.2);
  put(new THREE.BoxGeometry(0.5 * u, 0.5 * u, 0.42 * u), skin, 0, 0.98, -0.34); // the motor
  p.addMatrix(new THREE.CylinderGeometry(0.34 * u, 0.26 * u, 0.5 * u, 18).translate(0, -0.3 * u, 0), steel, place);
  const hy = 1.61 - Math.sin(up) * 0.34;
  const hz = -1.09 - Math.cos(up) * 0.34;
  put(new THREE.CylinderGeometry(0.12 * u, 0.12 * u, 1.3 * u, 12).rotateZ(Math.PI / 2), steel, 0, hy, hz);
  for (const s of [-1, 1]) {
    beam(v(s * 0.54, 0.6, -0.1), v(s * 0.54, hy, hz), 0.2);
    beam(v(s * 0.54, 0.6, -0.42), v(s * 0.54, hy - 0.1, hz - 0.05), 0.12);
    beam(v(s * 0.5, hy, hz), v(s * 0.36, hy - 0.4, hz - 0.4), 0.1);
  }
  put(new THREE.BoxGeometry(0.9 * u, 0.46 * u, 0.34 * u), skin, 0, hy - 0.42, hz - 0.42);
}

/** A solar panel on a post at (x, y, z), 6 by 4 metres and tipped toward -Z by `tilt`: dark cells between silver lines, in a frame. */
export function solarPanel(p: PartBuilder, x: number, y: number, z: number, tilt = 0.5): void {
  const cells = plastic(0x14264f);
  const silver = plastic(0xb9c0c6);
  const steel = plastic(0x7d848b);
  const place = new THREE.Matrix4().makeRotationX(-tilt).setPosition(x, y + 2.5, z);
  const put = (w: number, h: number, d: number, mat: THREE.Material, dx: number, dy: number, dz: number) => p.addMatrix(new THREE.BoxGeometry(w, h, d), mat, new THREE.Matrix4().makeTranslation(dx, dy, dz).premultiply(place));
  put(5.9, 0.08, 3.9, cells, 0, 0.05, 0);
  for (let i = 1; i < 10; i++) put(i === 5 ? 0.09 : 0.03, 0.01, 3.9, silver, -3 + i * 0.6, 0.093, 0);
  for (let i = 1; i < 6; i++) put(5.9, 0.01, i === 3 ? 0.09 : 0.03, silver, 0, 0.0935, -2 + (i * 4) / 6);
  for (const s of [-1, 1]) {
    put(6.1, 0.16, 0.08, steel, 0, 0.03, s * 1.98);
    put(0.08, 0.16, 4.04, steel, s * 3.01, 0.03, 0);
    put(0.1, 0.14, 3.6, steel, s * 1.5, -0.06, 0);
  }
  put(4, 0.16, 0.16, steel, 0, -0.18, 0);
  p.add(new THREE.CylinderGeometry(0.11, 0.13, 2.4, 14), steel, x, y + 1.2, z);
  p.add(new THREE.CylinderGeometry(0.4, 0.45, 0.14, 18), steel, x, y + 0.07, z);
  for (const s of [-1, 1]) p.beam(v(x, y + 1.5, z), v(x + s * 1.4, y + 2.3, z), 0.07, steel);
}

/**
 * A hut for a mast's works, its door on +Z: a slab to stand on, blockwork walls, a roof that oversails
 * them, a steel door under a lamp, louvres and a cooling unit at the end, and a duct for the cables.
 */
export function equipmentHut(p: PartBuilder, x: number, z: number, turn: number, w: number, h: number, d: number, walls: THREE.Material, trim: THREE.Material): void {
  const spin = new THREE.Matrix4().makeRotationY(turn).setPosition(x, 0, z);
  const put = (g: THREE.BufferGeometry, mat: THREE.Material, dx: number, dy: number, dz: number) => p.addMatrix(g, mat, new THREE.Matrix4().makeTranslation(dx, dy, dz).premultiply(spin));
  const slab = masonry(0x9a978d);
  const door = ironwork(0x56645a, 0.45);
  const iron = ironwork(0x565b5c, 0.5);
  const dark = plastic(0x15181a);
  put(new THREE.BoxGeometry(w + 0.6, 0.15, d + 0.6), slab, 0, 0.075, 0);
  put(new THREE.BoxGeometry(w, h, d), walls, 0, h / 2 + 0.1, 0);
  put(new THREE.BoxGeometry(w + 0.5, 0.16, d + 0.5), slab, 0, h + 0.18, 0);
  put(new THREE.BoxGeometry(w + 0.36, 0.05, d + 0.36), dark, 0, h + 0.28, 0);
  // The door in its frame, a step up to it, a handle, hinges and a notice.
  const dx = -w * 0.22;
  const front = d / 2;
  const tall = Math.min(2.05, h - 0.25);
  put(new THREE.BoxGeometry(1.16, tall + 0.12, 0.08), trim, dx, tall / 2 + 0.2, front + 0.02);
  put(new THREE.BoxGeometry(0.98, tall, 0.08), door, dx, tall / 2 + 0.16, front + 0.05);
  put(new THREE.BoxGeometry(0.7, 0.36, 0.03), dark, dx, 0.55, front + 0.09);
  for (let i = 0; i < 4; i++) put(new THREE.BoxGeometry(0.7, 0.03, 0.05), door, dx, 0.42 + i * 0.09, front + 0.1);
  put(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 6), iron, dx + 0.38, 1.15, front + 0.13);
  for (const y of [0.45, tall - 0.2]) put(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 6), iron, dx - 0.5, y, front + 0.09);
  put(new THREE.PlaneGeometry(0.3, 0.3), plastic(0xf0c02c), dx, tall * 0.8, front + 0.095);
  put(new THREE.BoxGeometry(1.3, 0.09, 0.4), slab, dx, 0.045, front + 0.45);
  put(new THREE.BoxGeometry(0.3, 0.1, 0.16), iron, dx, tall + 0.42, front + 0.06);
  // Louvres beside it.
  const lx = w * 0.27;
  put(new THREE.BoxGeometry(1, 0.7, 0.05), dark, lx, h * 0.68, front + 0.005);
  for (let i = 0; i < 6; i++) p.addMatrix(new THREE.BoxGeometry(1.02, 0.09, 0.02), trim, new THREE.Matrix4().makeRotationX(-0.7).setPosition(lx, h * 0.68 - 0.29 + i * 0.116, front + 0.05).premultiply(spin));
  for (const s of [-1, 1]) put(new THREE.BoxGeometry(0.06, 0.78, 0.08), trim, lx + s * 0.52, h * 0.68, front + 0.03);
  // The cooling unit on the end wall, with its fan.
  const end = w / 2 + 0.24;
  put(new THREE.BoxGeometry(0.4, 0.8, 1.1), plastic(0xd5d6d0), end, h * 0.62, 0);
  put(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 20).rotateZ(Math.PI / 2), dark, end + 0.205, h * 0.62, 0.12);
  for (let i = 0; i < 4; i++) put(new THREE.TorusGeometry(0.07 + i * 0.075, 0.008, 4, 20).rotateY(Math.PI / 2), iron, end + 0.225, h * 0.62, 0.12);
  for (const s of [-1, 1]) put(new THREE.BoxGeometry(0.42, 0.05, 0.05), iron, end, h * 0.62 - 0.43, s * 0.4);
  // A duct up the back corner, over the roof.
  put(new THREE.BoxGeometry(0.22, h, 0.1), iron, -w / 2 + 0.3, h / 2 + 0.1, -d / 2 - 0.05);
}
