import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ironwork, masonry, timber } from '../look/aged';
import { shining } from '../look/lights';
import type { Glazing } from '../look/windows';
import { PartBuilder, tubeX } from '../utils/modelKit';
import { plastic, shade } from '../utils/plastic';
import { mulberry32 } from '../utils/rng';
import { cord, lathe } from '../utils/shapes';
import { framed } from '../world/checkpoint';
import { signLetters } from '../world/letters';
import { bagWall, drum } from '../world/stores';
import { strawBale } from '../world/straw';
import { corrugatedSheet } from '../world/yard';

/**
 * What stands about on the far shore: the farm, the tan army's roadblock, the signpost and the
 * driftwood. These are only how they look: `Outside` says where they are and what's solid.
 */

type Put = ReturnType<typeof framed>;

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (top: number, foot: number, tall: number, sides = 12) => new THREE.CylinderGeometry(top, foot, tall, sides);

const WHITE = 0xe6dfcf;
const REDS = [0x8e3526, 0x7f2e21, 0x99412f];
const GREYS = [0x8a7f6d, 0x7a705f, 0x978b77];

/** One of a few shades of the same boards. */
const boards = (colors: number[], n: number): THREE.Material => timber(colors[Math.floor(((Math.sin(n * 91.7) * 43758.5) % 1 + 1) % 1 * colors.length)]);

/**
 * A wall of upright boards facing +Z in `put`'s frame, from `x0` to `x1` at `z`: each one as tall as
 * `top` says it is there, and none of them quite level with the next. (Whatever's behind shows as the
 * dark between them.)
 */
function boarded(put: Put, colors: number[], x0: number, x1: number, z: number, yaw: number, foot: number, top: (x: number) => number, wide = 0.25): void {
  const n = Math.round((x1 - x0) / wide);
  const w = (x1 - x0) / n;
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * w;
    const tall = Math.min(top(x - w / 2), top(x + w / 2)) - foot;
    const proud = z + 0.007 * Math.sin(i * 12.9);
    put(box(w - 0.014, tall, 0.05), boards(colors, i + z * 3 + yaw), x * cos + proud * sin, foot + tall / 2, -x * sin + proud * cos, 0, yaw, 0);
  }
}

/** A pitched tin roof with its ridge along X at `ridge` metres up: two rows of sheets a side, boarded underneath, with a cap along the top. */
function tinRoof(put: Put, long: number, ridge: number, slope: number, pitch: number, tin: THREE.Material, wood: THREE.Material): void {
  const row = slope / 2 + 0.12;
  for (const s of [-1, 1]) {
    for (const [down, lift] of [[slope, 0], [row, 0.03]]) {
      put(corrugatedSheet(long, row, 0.2), tin, 0, ridge + lift - Math.sin(pitch) * down, s * Math.cos(pitch) * down, -s * (Math.PI / 2 - pitch), s > 0 ? 0 : Math.PI, 0);
    }
    put(box(long - 0.04, 0.04, slope - 0.06), wood, 0, ridge - 0.05 - Math.sin(pitch) * slope * 0.5, s * Math.cos(pitch) * slope * 0.5, s * pitch);
  }
  put(cyl(0.1, 0.1, long + 0.02, 10).rotateZ(Math.PI / 2), tin, 0, ridge + 0.01, 0);
}

/** A ledged and braced door leaf, hung by its left edge at (x, z), or by its right one if `side` is -1, and standing open by `ajar`. */
function doorLeaf(put: Put, colors: number[], x: number, z: number, wide: number, tall: number, side: number, ajar: number, foot = 0.08): void {
  const [sin, cos] = [Math.sin(ajar), Math.cos(ajar)];
  const n = Math.round(wide / 0.24);
  const w = wide / n;
  // `along` from the hinge towards the other edge, and `out` from the face.
  const lay = (g: THREE.BufferGeometry, mat: THREE.Material, along: number, y: number, out: number, lean = 0) =>
    put(g, mat, x + side * (along * cos - out * sin), y, z + along * sin + out * cos, 0, -side * ajar, lean);
  for (let i = 0; i < n; i++) lay(box(w - 0.012, tall, 0.045), boards(colors, i + x * 5), (i + 0.5) * w, foot + tall / 2, 0);
  const trim = timber(WHITE);
  const rails = [0.18, tall * 0.52, tall - 0.18];
  for (const y of rails) lay(box(wide - 0.03, 0.2, 0.04), trim, wide / 2, foot + y, 0.045);
  for (const a of [0.09, wide - 0.09]) lay(box(0.17, tall - 0.04, 0.038), trim, a, foot + tall / 2, 0.043);
  for (const [a, b] of [[rails[0], rails[1]], [rails[1], rails[2]]]) {
    const rise = b - a - 0.18;
    const run = wide - 0.3;
    lay(box(Math.hypot(rise, run), 0.15, 0.034), trim, wide / 2, foot + (a + b) / 2, 0.041, side * Math.atan2(rise, run));
  }
  const iron = ironwork(0x2b2a28, 0.4);
  for (const y of [rails[0], rails[2]]) lay(box(wide * 0.62, 0.07, 0.014), iron, wide * 0.31, foot + y, 0.072);
}

/** A window's surround and sill, on a wall that faces `yaw`; what's between is up to `windowPanes`. */
function surround(put: Put, trim: THREE.Material, x: number, y: number, z: number, yaw: number, w: number, h: number): void {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const lay = (g: THREE.BufferGeometry, a: number, b: number, out: number) => put(g, trim, x + a * cos + out * sin, y + b, z - a * sin + out * cos, 0, yaw, 0);
  for (const s of [-1, 1]) {
    lay(box(0.15, h + 0.3, 0.09), s * (w / 2 + 0.07), 0, 0.01);
    lay(box(w + 0.3, 0.15, 0.09), 0, s * (h / 2 + 0.07), 0.01);
  }
  lay(box(w + 0.42, 0.06, 0.17), 0, -h / 2 - 0.16, 0.04);
}

/** A red barn 16 m wide and 10 deep, its big doors facing +Z. Returns its windows, which are drawn all together. */
export function barn(p: PartBuilder, x: number, z: number): Glazing[] {
  const put = framed(p, x, 0, z, 0);
  const [hw, hd, eave, ridge] = [8, 5, 5.7, 9.3];
  const pitch = Math.atan2(ridge - eave, hw);
  const top = (a: number) => eave + (ridge - eave) * (1 - Math.min(1, Math.abs(a) / hw)) - 0.06;
  const trim = timber(WHITE);
  const dark = timber(0x33160f);
  const gable = new THREE.Shape([[-hw, 0], [hw, 0], [hw, eave - 0.1], [0, ridge - 0.1], [-hw, eave - 0.1]].map(([a, b]) => new THREE.Vector2(a * 0.995, b)));
  put(new THREE.ExtrudeGeometry(gable, { depth: hd * 2 - 0.06, bevelEnabled: false }).translate(0, 0, 0.03 - hd), dark);
  put(box(hw * 2 + 0.2, 0.55, hd * 2 + 0.2), masonry(0x8f8a7e, 0.27), 0, 0.27, 0);
  for (const yaw of [0, Math.PI]) boarded(put, REDS, -hw, hw, hd, yaw, 0.5, top);
  for (const yaw of [Math.PI / 2, -Math.PI / 2]) boarded(put, REDS, -hd, hd, hw, yaw, 0.5, () => eave - 0.1);
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    put(box(0.26, eave - 0.6, 0.06), trim, a * (hw - 0.1), eave / 2 + 0.22, b * (hd + 0.045));
    put(box(0.06, eave - 0.6, 0.26), trim, a * (hw + 0.045), eave / 2 + 0.22, b * (hd - 0.08));
  }
  // The roof hangs over all round, with white boards along the edges of the gables.
  const over = 0.6;
  const slope = (hw + over) / Math.cos(pitch);
  const along = framed(p, x, 0, z, Math.PI / 2);
  tinRoof(along, hd * 2 + over * 2, ridge + 0.1, slope, pitch, ironwork(0x7c8082, 0.9), timber(0x5e4a38));
  for (const s of [-1, 1]) for (const e of [-1, 1]) {
    put(box(slope, 0.3, 0.05), trim, (s * Math.cos(pitch) * slope) / 2, ridge - 0.08 - (Math.sin(pitch) * slope) / 2, e * (hd + over - 0.03), 0, 0, -s * pitch);
  }
  // The big doors, one of them not quite shut, with the dark of the barn behind it.
  const [doorW, doorH] = [2.1, 4.3];
  put(box(doorW * 2, doorH, 0.02), plastic(0x0d0a08), 0, 0.08 + doorH / 2, hd + 0.115);
  put(box(doorW * 2 + 0.5, 0.26, 0.16), trim, 0, doorH + 0.24, hd + 0.13);
  for (const s of [-1, 1]) put(box(0.2, doorH + 0.1, 0.14), trim, s * (doorW + 0.12), doorH / 2 + 0.05, hd + 0.12);
  doorLeaf(put, REDS.map((c) => shade(c, 0.86)), -doorW, hd + 0.16, doorW - 0.02, doorH, 1, 0);
  doorLeaf(put, REDS.map((c) => shade(c, 0.86)), doorW, hd + 0.16, doorW - 0.02, doorH, -1, 0.24);
  put(box(5.2, 0.1, 1.3), masonry(0x7d786c, 0), 0, 0.02, hd + 0.7);
  // The hayloft's door, and over it the beam that the bales go up on.
  surround(put, trim, 0, 6.45, hd + 0.04, 0, 1.5, 1.5);
  doorLeaf(put, REDS.map((c) => shade(c, 0.86)), -0.75, hd + 0.07, 1.5, 1.5, 1, 0, 5.7);
  put(box(0.24, 0.28, 2.4), timber(0x5a4430), 0, 7.95, hd + 0.5);
  const iron = ironwork(0x3a3733, 0.6);
  put(new THREE.TorusGeometry(0.17, 0.045, 8, 20).rotateY(Math.PI / 2), iron, 0, 7.52, hd + 1.5);
  for (const s of [-1, 1]) put(box(0.02, 0.42, 0.07), iron, s * 0.08, 7.64, hd + 1.5);
  const rope = timber(0x9a8458);
  put(cord([[0, 7.7, 1.33], [0, 6, 1.31], [0.05, 4.2, 1.34], [0, 2.7, 1.33]], 0.018, 20, 5), rope, 0, 0, hd);
  put(cord([[0, 7.69, 1.5], [0, 7.52, 1.68], [0, 6.2, 1.62], [0.12, 5.2, 1.2], [0.5, 4.75, 0.24]], 0.018, 24, 5), rope, 0, 0, hd);
  put(new THREE.TorusGeometry(0.08, 0.02, 6, 14, 4.2), iron, 0, 2.6, hd + 1.33);
  // A lamp over the doors.
  put(cord([[0, 5.15, 0.1], [0, 5.35, 0.35], [0, 5.3, 0.6]], 0.022, 14, 6), iron, 0, 0, hd);
  put(lathe([[0.2, 0], [0.17, 0.05], [0.07, 0.1], [0.05, 0.18], [0.001, 0.19]], 20), iron, 0, 5.1, hd + 0.62);
  put(new THREE.SphereGeometry(0.075, 12, 8), shining(0xffdf9e, 5), 0, 5.09, hd + 0.62);
  // A weathercock on the ridge.
  const vane = (g: THREE.BufferGeometry, px: number, py: number, pz: number, ry = 0, rz = 0) => put(g, iron, px, ridge + py, hd - 0.4 + pz, 0, ry, rz);
  vane(cyl(0.022, 0.03, 1.5, 8), 0, 0.75, 0);
  for (const ry of [0, Math.PI / 2]) vane(box(0.9, 0.02, 0.02), 0, 0.85, 0, ry);
  vane(box(1.3, 0.025, 0.025), 0, 1.2, 0, 0.6);
  const cock = new THREE.Shape();
  cock.moveTo(-0.42, 0.42);
  cock.quadraticCurveTo(-0.5, 0.12, -0.16, 0.02);
  cock.lineTo(0.02, 0);
  cock.quadraticCurveTo(0.24, 0.05, 0.27, 0.3);
  cock.lineTo(0.36, 0.33);
  cock.lineTo(0.27, 0.38);
  cock.quadraticCurveTo(0.24, 0.52, 0.12, 0.44);
  cock.quadraticCurveTo(0.12, 0.22, -0.06, 0.24);
  cock.quadraticCurveTo(-0.24, 0.28, -0.24, 0.5);
  cock.quadraticCurveTo(-0.34, 0.52, -0.42, 0.42);
  vane(new THREE.ExtrudeGeometry(cock, { depth: 0.02, bevelEnabled: false }), 0, 1.28, 0, 0.6);
  const windows: Glazing[] = [];
  const glaze = (a: number, y: number, face: number, yaw: number) => {
    const [px, pz] = [a * Math.cos(yaw) + face * Math.sin(yaw), -a * Math.sin(yaw) + face * Math.cos(yaw)];
    surround(put, trim, px, y, pz, yaw, 1.1, 1.2);
    windows.push({ x: x + px + Math.sin(yaw) * 0.02, y, z: z + pz + Math.cos(yaw) * 0.02, width: 1.1, height: 1.2, yaw, across: 2, up: 2, bare: true });
  };
  for (const s of [-1, 1]) {
    glaze(s * 5.2, 2.5, hd + 0.03, 0);
    for (const a of [-2.4, 2.4]) glaze(a, 2.6, hw + 0.03, (s * Math.PI) / 2);
    glaze(s * 4, 2.5, hd + 0.03, Math.PI);
  }
  return windows;
}

/** A shed 7 m wide and 5 deep with one slope to its roof, its door facing +Z, and a log pile and a water butt against it. */
export function shed(p: PartBuilder, x: number, z: number): Glazing[] {
  const put = framed(p, x, 0, z, 0);
  const [hw, hd, front, back] = [3.5, 2.5, 3.5, 2.75];
  const side = new THREE.Shape([[-hd, 0], [hd, 0], [hd, back - 0.05], [-hd, front - 0.05]].map(([a, b]) => new THREE.Vector2(a * 0.99, b)));
  put(new THREE.ExtrudeGeometry(side, { depth: hw * 2 - 0.05, bevelEnabled: false }).translate(0, 0, 0.025 - hw).rotateY(Math.PI / 2), timber(0x2c2620));
  const height = (a: number) => back + ((front - back) * (a + hd)) / (hd * 2) - 0.02;
  boarded(put, GREYS, -hw, hw, hd, 0, 0.06, () => front - 0.02, 0.2);
  boarded(put, GREYS, -hw, hw, hd, Math.PI, 0.06, () => back - 0.02, 0.2);
  boarded(put, GREYS, -hd, hd, hw, Math.PI / 2, 0.06, (a) => height(-a), 0.2);
  boarded(put, GREYS, -hd, hd, hw, -Math.PI / 2, 0.06, height, 0.2);
  const pitch = Math.atan2(front - back, hd * 2);
  const slope = (hd * 2 + 0.9) / Math.cos(pitch);
  const tin = ironwork(0x75685a, 1);
  const wood = timber(0x5e5344);
  const high = front + 0.06 + Math.tan(pitch) * 0.45;
  put(corrugatedSheet(hw * 2 + 0.7, slope, 0.16), tin, 0, high - Math.sin(pitch) * slope, hd + 0.45 - Math.cos(pitch) * slope, Math.PI / 2 - pitch, Math.PI, 0);
  put(box(hw * 2 + 0.66, 0.05, slope - 0.04), wood, 0, high - 0.05 - (Math.sin(pitch) * slope) / 2, hd + 0.45 - (Math.cos(pitch) * slope) / 2, -pitch);
  put(box(hw * 2 + 0.7, 0.18, 0.04), wood, 0, high - 0.06, hd + 0.44);
  // (Somebody's painted the door and the window, once.)
  put(box(1.42, 2.25, 0.05), plastic(0x0d0a08), -1.9, 1.15, hd + 0.02);
  doorLeaf(put, [0x4f6a66, 0x587570, 0x47605c], -2.55, hd + 0.06, 1.3, 2.1, 1, 0.09);
  const trim = timber(0xb9b09c);
  for (const s of [-1, 1]) put(box(0.13, 2.3, 0.1), trim, -1.9 + s * 0.74, 1.17, hd + 0.05);
  put(box(1.75, 0.14, 0.12), trim, -1.9, 2.35, hd + 0.05);
  surround(put, trim, 1.1, 1.75, hd + 0.03, 0, 1.3, 0.9);
  // Logs, sawn and split, stacked under the window.
  const rng = mulberry32(77);
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i < 13 - (row % 2); i++) {
      const r = 0.085 + rng() * 0.022;
      put(cyl(r, r * 1.06, 0.42 + rng() * 0.08, 9).rotateX(Math.PI / 2), timber([0x7a6248, 0x6a533c, 0x8a7152][Math.floor(rng() * 3)]), 0.05 + i * 0.19 + (row % 2) * 0.095, 0.1 + row * 0.165, hd + 0.3, 0, 0, rng() * 6);
    }
  }
  drum(p, x + hw - 0.35, 0, z + hd + 0.4, 0.95, 0x3f5f78);
  return [{ x: x + 1.1, y: 1.75, z: z + hd + 0.05, width: 1.3, height: 0.9, yaw: 0, across: 3, up: 2, bare: true }];
}

/** An old tractor that hasn't moved in years: 3.2 m long, nose toward its +X, with a flat tyre and rust coming through the paint. */
export function oldTractor(p: PartBuilder, x: number, z: number, yaw: number): void {
  const put = framed(p, x, 0, z, yaw + Math.PI / 2); // (its nose is along +Z in here)
  const paint = ironwork(0x58753c, 0.8);
  const iron = ironwork(0x3b3936, 0.7);
  const hub = ironwork(0xb08a35, 0.8);
  const rubber = plastic(0x23231f);
  const wheel = (wx: number, wz: number, r: number, wide: number, lugs: number, flat = 1) => {
    const h = wide / 2;
    const y = r * flat;
    const tyre = new THREE.LatheGeometry([[0.58, -0.8], [0.82, -1], [0.95, -0.86], [1, -0.5], [1, 0.5], [0.95, 0.86], [0.82, 1], [0.58, 0.8]].map(([a, b]) => new THREE.Vector2(a * r, b * h)), 32).rotateZ(Math.PI / 2);
    // A flat one spreads where it's on the ground.
    const at = tyre.attributes.position;
    for (let i = 0; i < at.count; i++) if (at.getY(i) < -y) at.setXYZ(i, at.getX(i) * (1 + (1 - flat) * 1.6), -y, at.getZ(i) * 1.04);
    put(tyre, rubber, wx, y, wz);
    for (let i = 0; i < lugs; i++) for (const s of [-1, 1]) {
      const a = ((i + (s > 0 ? 0.5 : 0)) / lugs) * Math.PI * 2;
      if (Math.cos(a) * r < -y * 0.97) continue;
      put(box(h * 0.98, 0.05, 0.055), rubber, wx + s * h * 0.45, y + Math.cos(a) * r, wz + Math.sin(a) * r, a, s * 0.55, 0);
    }
    const out = Math.sign(wx);
    put(lathe([[r * 0.6, 0], [r * 0.6, h * 0.5], [r * 0.52, h * 0.55], [r * 0.46, h * 0.2], [r * 0.2, h * 0.32], [r * 0.18, h * 0.7], [0.001, h * 0.74]], 28).rotateZ((-out * Math.PI) / 2), hub, wx, y, wz);
    put(cyl(r * 0.6, r * 0.6, h, 24).rotateZ(Math.PI / 2), iron, wx - out * h * 0.3, y, wz);
    for (let i = 0; i < 6; i++) put(cyl(0.018, 0.018, h * 1.7, 6).rotateZ(Math.PI / 2), iron, wx, y + Math.cos(i * 1.047) * r * 0.3, wz + Math.sin(i * 1.047) * r * 0.3);
  };
  for (const s of [-1, 1]) {
    wheel(s * 0.7, -0.78, 0.76, 0.36, 18);
    wheel(s * 0.62, 1.12, 0.4, 0.2, 0, s > 0 ? 0.8 : 1);
  }
  const soft = (w: number, h: number, d: number, r = 0.05) => new RoundedBoxGeometry(w, h, d, 3, r);
  // Engine, gearbox and axles, and the bonnet over them.
  put(soft(0.4, 0.42, 1.15), iron, 0, 0.72, 0.62);
  put(soft(0.46, 0.5, 0.95, 0.08), iron, 0, 0.74, -0.5);
  put(cyl(0.1, 0.1, 1.2, 14).rotateZ(Math.PI / 2), iron, 0, 0.76, -0.78);
  put(box(1.15, 0.09, 0.1), iron, 0, 0.47, 1.12);
  put(box(0.16, 0.28, 0.16), iron, 0, 0.56, 1.12);
  put(soft(0.5, 0.5, 1.42, 0.12), paint, 0, 1.13, 0.72);
  put(soft(0.52, 0.62, 0.14, 0.06), paint, 0, 1.03, 1.45);
  for (let i = 0; i < 7; i++) put(box(0.36, 0.022, 0.02), iron, 0, 0.84 + i * 0.062, 1.522);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) put(box(0.012, 0.2, 0.03), iron, s * 0.25, 1.1, 0.35 + i * 0.09);
    put(lathe([[0.03, 0], [0.1, 0.06], [0.11, 0.13], [0.115, 0.14]], 18).rotateX(Math.PI / 2), paint, s * 0.36, 1.18, 1.3);
    put(new THREE.SphereGeometry(0.105, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1).rotateX(Math.PI / 2), plastic(0xc9c5b4), s * 0.36, 1.18, 1.43);
    put(box(0.14, 0.03, 0.03), iron, s * 0.29, 1.13, 1.36);
    // Mudguards over the back wheels.
    const arc = new THREE.Shape();
    arc.absarc(0, 0, 0.86, -0.15, Math.PI * 0.82, false);
    arc.absarc(0, 0, 0.83, Math.PI * 0.82, -0.15, true);
    put(new THREE.ExtrudeGeometry(arc, { depth: 0.4, bevelEnabled: false, curveSegments: 20 }).translate(0, 0, -0.2).rotateY(-Math.PI / 2), paint, s * 0.7, 0.76, -0.78);
    const inner = new THREE.Shape();
    inner.absarc(0, 0, 0.84, 0.1, Math.PI * 0.72, false);
    put(new THREE.ExtrudeGeometry(inner, { depth: 0.02, bevelEnabled: false, curveSegments: 20 }).rotateY(-Math.PI / 2), paint, s * 0.5, 0.76, -0.78);
    put(box(0.3, 0.03, 0.42), iron, s * 0.36, 0.52, -0.02);
  }
  // Its chimney, with the cap that flaps; the wheel, the seat, the levers and the towing bar.
  put(cyl(0.035, 0.035, 0.85, 12), iron, 0.13, 1.72, 0.95);
  put(cyl(0.055, 0.055, 0.36, 12), iron, 0.13, 1.6, 0.95);
  put(cyl(0.042, 0.042, 0.012, 12), iron, 0.13, 2.17, 0.925, -0.6);
  put(cyl(0.05, 0.05, 0.16, 12), iron, -0.12, 1.44, 0.8);
  put(cyl(0.022, 0.026, 0.8, 10), iron, 0, 1.36, -0.13, -0.62);
  put(new THREE.TorusGeometry(0.23, 0.018, 8, 28).rotateX(Math.PI / 2), rubber, 0, 1.68, -0.36, -0.62);
  for (let i = 0; i < 3; i++) put(cyl(0.012, 0.012, 0.23, 6).rotateZ(Math.PI / 2).translate(0.115, 0, 0).rotateY(i * 2.094), iron, 0, 1.68, -0.36, -0.62);
  put(box(0.05, 0.4, 0.06), iron, 0, 1.13, -0.93, 0.35);
  put(new THREE.SphereGeometry(0.24, 22, 10, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.44).scale(1, 0.55, 0.85), iron, 0, 1.44, -0.92);
  put(new THREE.SphereGeometry(0.243, 22, 10, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.44).scale(1, 0.55, 0.85).applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0.012, 0)), paint, 0, 1.45, -0.92);
  for (const [lx, lz] of [[-0.18, -0.3], [0.2, -0.42]]) {
    put(cyl(0.011, 0.011, 0.45, 6), iron, lx, 1.16, lz, 0.2);
    put(new THREE.SphereGeometry(0.03, 10, 8), rubber, lx, 1.38, lz + 0.045);
  }
  put(box(0.1, 0.05, 0.55), iron, 0, 0.4, -1.4);
  put(new THREE.TorusGeometry(0.06, 0.02, 6, 14).rotateX(Math.PI / 2), iron, 0, 0.4, -1.7);
}

/** Bales stacked to fill a space `size` across, up and deep, standing at (x, z). */
export function baleStack(p: PartBuilder, x: number, z: number, yaw: number, size: [number, number, number], color: number): void {
  const high = Math.round(size[1] / 0.6);
  const each: [number, number, number] = [size[0], size[1] / high, size[2]];
  for (let i = 0; i < high; i++) {
    const off = i ? 0.05 * Math.sin(i * 7.1 + x) : 0;
    strawBale(p, x + off, z + off * 0.6, yaw + off * 0.8, { y: i * each[1], size: each, loose: 50, color: i % 2 ? shade(color, 0.92) : color });
  }
}

/**
 * The roadblock's fittings, its middle at (x, z), for a road `road` metres wide running along Z: two
 * thicknesses of sandbags on each verge, a pole across with a stop sign on it, and lamps on a mast.
 * Returns where the lamps are.
 */
export function roadblock(p: PartBuilder, x: number, z: number, road: number): THREE.Vector3 {
  const half = road / 2;
  for (const s of [-1, 1]) {
    for (const back of [0.24, -0.24]) {
      bagWall(p, (t) => new THREE.Vector3(x + s * (half + 2.2 + (back > 0 ? 0 : 0.2) + t * 4), 0, z + s * 0.2 + back), 4, back > 0 ? 5 : 4, s + back * 10);
    }
  }
  const put = framed(p, x, 0, z, 0);
  const iron = ironwork(0x3a3e42, 0.4);
  const concrete = masonry(0x9a978d);
  // The pole goes up and down on a pivot, with a weight at its short end.
  const px = -half - 0.6;
  put(box(0.8, 0.14, 0.8), concrete, px, 0.07, 0);
  for (const s of [-1, 1]) put(box(0.3, 1.02, 0.05), iron, px, 0.62, s * 0.16);
  put(box(0.24, 0.5, 0.28), iron, px, 0.38, 0);
  put(cyl(0.035, 0.035, 0.5, 12).rotateX(Math.PI / 2), iron, px, 1.05, 0);
  const paint = [plastic(0xd0302a), plastic(0xf0eee6)];
  const from = px + 0.15;
  const to = half + 0.55;
  const bands = 12;
  for (let i = 0; i < bands; i++) {
    const r = 0.062 - 0.018 * (i / bands);
    put(tubeX(r, (to - from) / bands + 0.001, 14), paint[i % 2], from + ((i + 0.5) / bands) * (to - from), 1.05, 0);
  }
  put(tubeX(0.066, 0.95, 14), iron, px - 0.32, 1.05, 0);
  put(new RoundedBoxGeometry(0.42, 0.4, 0.24, 2, 0.03), concrete, px - 0.66, 1.05, 0);
  // The post it comes down on, with a fork at the top.
  put(box(0.36, 0.1, 0.36), concrete, to - 0.12, 0.05, 0);
  put(box(0.09, 0.95, 0.09), iron, to - 0.12, 0.5, 0);
  for (const s of [-1, 1]) put(box(0.07, 0.24, 0.02), iron, to - 0.12, 1.06, s * 0.075);
  const sign = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    sign[i ? 'lineTo' : 'moveTo'](Math.cos(a) * 0.38, Math.sin(a) * 0.38);
  }
  const plate = (size: number, deep: number) => new THREE.ExtrudeGeometry(sign, { depth: deep, bevelEnabled: false }).translate(0, 0, -deep / 2).scale(size, size, 1);
  put(plate(1, 0.03), paint[1], 0, 0.98, 0.09);
  put(plate(0.92, 0.04), paint[0], 0, 0.98, 0.09);
  for (const g of signLetters('STOP', 0.185, 0.012, false)) put(g, paint[1], 0, 0.887, 0.105);
  for (const s of [-1, 1]) put(box(0.04, 0.3, 0.02), iron, s * 0.14, 1.02, 0.068);
  // The mast: a steel pole on a concrete foot, with two lamps on a bar looking down at the road.
  const [mx, mz, tall] = [-half - 3.2, -1.5, 5.5];
  put(cyl(0.3, 0.36, 0.3, 16), concrete, mx, 0.15, mz);
  put(cyl(0.05, 0.085, tall, 14), iron, mx, tall / 2, mz);
  put(cyl(0.13, 0.13, 0.04, 14), iron, mx, 0.32, mz);
  for (let i = 0; i < 11; i++) put(tubeX(0.012, 0.36, 6), iron, mx, 1.6 + i * 0.3, mz);
  put(new RoundedBoxGeometry(0.28, 0.4, 0.16, 2, 0.02), ironwork(0x7b7e78, 0.3), mx, 1.15, mz + 0.13);
  put(box(1.3, 0.07, 0.07), iron, mx, tall - 0.08, mz);
  for (const s of [-1, 1]) {
    // (Tipped down at the road, and turned in towards it a little.)
    const lamp = framed(p, x + mx + s * 0.45, tall - 0.02, z + mz + 0.1, 0.55 + s * 0.25);
    const tip = 0.62;
    const lay = (g: THREE.BufferGeometry, mat: THREE.Material, a: number, b: number, c: number) => lamp(g, mat, a, b * Math.cos(tip) - c * Math.sin(tip), b * Math.sin(tip) + c * Math.cos(tip), tip);
    lay(new RoundedBoxGeometry(0.52, 0.4, 0.16, 2, 0.03), iron, 0, 0, 0);
    for (let i = 0; i < 6; i++) lay(box(0.03, 0.34, 0.07), iron, -0.2 + i * 0.08, 0, -0.1);
    lay(box(0.44, 0.32, 0.02), shining(0xfff1c4, 6), 0, 0, 0.08);
    lay(box(0.56, 0.02, 0.2), iron, 0, 0.21, 0.13);
    for (const e of [-1, 1]) lay(box(0.02, 0.36, 0.16), iron, e * 0.27, 0.02, 0.11);
  }
  return new THREE.Vector3(x + mx + 0.6, tall, z + mz + 0.4);
}

/** The signpost by the road, pointing the way home: a board with its point to the left, lettered on the side you come from. */
export function signpost(p: PartBuilder, x: number, z: number, yaw: number): void {
  const put = framed(p, x, 0, z, yaw);
  const post = timber(0x6f5a42);
  put(box(0.15, 2.75, 0.15), post, 0, 1.37, 0);
  put(new THREE.ConeGeometry(0.115, 0.1, 4).rotateY(Math.PI / 4), post, 0, 2.79, 0);
  const white = timber(0xe9e1c8);
  const letter = plastic(0x2a4420);
  const arrow = (long: number, tall: number, point: number) => new THREE.Shape([[long / 2, tall / 2], [point - long / 2, tall / 2], [-long / 2, 0], [point - long / 2, -tall / 2], [long / 2, -tall / 2]].map(([a, b]) => new THREE.Vector2(a, b)));
  const [bx, by] = [-0.72, 2.3];
  put(new THREE.ExtrudeGeometry(arrow(2.42, 0.44, 0.24), { depth: 0.05, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 }), white, bx, by, 0.075);
  put(new THREE.ExtrudeGeometry(arrow(2.34, 0.36, 0.2), { depth: 0.004, bevelEnabled: false }), letter, bx, by, 0.132);
  put(new THREE.ExtrudeGeometry(arrow(2.29, 0.32, 0.18), { depth: 0.004, bevelEnabled: false }), white, bx, by, 0.134);
  for (const g of signLetters("COOPER'S BASE", 0.185, 0.008, false)) put(g, letter, bx + 0.09, by - 0.0925, 0.138);
  for (const [a, b] of [[-0.02, 0.13], [0.02, -0.13]]) put(new THREE.SphereGeometry(0.014, 8, 6), ironwork(0x3a3733, 0.6), a, by + b, 0.14);
}

/** A trunk that's come in on the tide, 3.4 m along X: bent, tapering, with the stubs of its branches, and bleached by the sun. */
export function driftwood(p: PartBuilder, x: number, z: number, yaw: number, which: number): void {
  const put = framed(p, x, 0.3, z, yaw);
  const wood = timber([0xa3988a, 0x968a7a, 0xaea392][which % 3]);
  const g = new THREE.CylinderGeometry(0.21, 0.31, 3.4, 16, 14).rotateZ(-Math.PI / 2);
  const at = g.attributes.position;
  const bend = (a: number) => 0.1 * Math.sin(a * 1.3 + which * 2);
  for (let i = 0; i < at.count; i++) {
    const [a, b, c] = [at.getX(i), at.getY(i), at.getZ(i)];
    const round = Math.atan2(c, b);
    const k = 1 + 0.07 * Math.sin(round * 3 + a * 1.7 + which) + 0.05 * Math.sin(round * 5 - a * 3.1) + 0.05 * Math.sin(a * 4 + which * 3);
    at.setXYZ(i, a + 0.05 * Math.sin(round * 2 + which) * Math.sign(a) * (Math.abs(a) > 1.6 ? 1 : 0), b * k - 0.03, c * k + bend(a));
  }
  g.computeVertexNormals();
  put(g, wood);
  for (const [a, turn, long] of [[0.5, 0.7, 0.5], [1.15, -0.9, 0.32], [-0.6, 0.3, 0.24]]) {
    put(cyl(0.035, 0.075, long, 9).translate(0, long / 2, 0), wood, a, 0.14, bend(a) + Math.sin(turn) * 0.12, turn, 0, -0.55);
  }
}
