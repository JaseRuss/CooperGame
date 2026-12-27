import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PartBuilder, tubeX, tubeZ } from '../utils/modelKit';
import { plastic, shade } from '../utils/plastic';
import { cord, lathe, sideways } from '../utils/shapes';
import { createPoseFigure } from '../entities/Soldier';
import { rockGeometry } from '../look/rock';

/** A road-building machine: its model (front toward +Z), and the parts that turn as it drives. */
export interface Machine {
  root: THREE.Group;
  /** Spun about X as it rolls (wheels, the steamroller's drum, the mixer's drum about Z). */
  spinners: THREE.Object3D[];
  /** Turned about its own axis whatever it's doing (the cement mixer's drum). */
  churn: THREE.Object3D | null;
}

const TYRE = 0x24262b;
const STEEL = 0x9aa0a8;
const HAZARD = 0xe8b92c;
const DARK = 0x33373e;

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const soft = (w: number, h: number, d: number, r = 0.06) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) * 0.45));
const BEACON = new THREE.MeshStandardMaterial({ color: 0xffa020, emissive: 0xff8a10, emissiveIntensity: 1.4, roughness: 0.3 });
const LAMP = new THREE.MeshStandardMaterial({ color: 0xfff4cc, emissive: 0xfff0c0, emissiveIntensity: 0.7, roughness: 0.2 });
const PANE = new THREE.MeshPhysicalMaterial({ color: 0x9cc4dc, transparent: true, opacity: 0.24, roughness: 0.05, clearcoat: 1, depthWrite: false });

/** Rocks on the move. (Not `stoneMaterial`, which is drawn by where it is in the world, so it'd swim as they're driven along.) */
export const LOAD = new THREE.MeshStandardMaterial({ color: 0x7d7c7a, roughness: 0.95 });

/** A chunky off-road wheel, axle along X, with lugs round its tyre and a dished rim with its nuts. */
function wheel(r: number, w: number): THREE.Group {
  const g = new THREE.Group();
  const p = new PartBuilder();
  const tyre = plastic(TYRE);
  const rim = plastic(HAZARD);
  const h = w / 2;
  p.add(lathe([[r * 0.56, -h * 0.86], [r * 0.7, -h], [r * 0.88, -h], [r * 0.94, -h * 0.8], [r * 0.95, 0], [r * 0.94, h * 0.8], [r * 0.88, h], [r * 0.7, h], [r * 0.56, h * 0.86]], 32).rotateZ(Math.PI / 2), tyre);
  const lugs = Math.round(r * 18);
  for (let i = 0; i < lugs; i++) for (const s of [-1, 1]) {
    const a = ((i + (s > 0 ? 0.5 : 0)) / lugs) * Math.PI * 2;
    p.addMatrix(new THREE.BoxGeometry(h * 1.04, r * 0.11, r * 0.15).rotateY(s * 0.42).translate(s * h * 0.5, r * 0.945, 0).rotateX(a), tyre, new THREE.Matrix4());
  }
  p.add(tubeX(r * 0.57, w * 0.62, 28), rim);
  for (const s of [-1, 1]) {
    p.add(lathe([[r * 0.58, 0], [r * 0.52, h * 0.1], [r * 0.4, -h * 0.05], [r * 0.24, h * 0.02], [r * 0.2, h * 0.24], [0, h * 0.28]], 28).rotateZ((-s * Math.PI) / 2), rim, s * h * 0.72);
    for (let i = 0; i < 6; i++) p.add(tubeX(r * 0.045, 0.05, 6), plastic(STEEL), s * h * 0.78, Math.cos((i / 6) * Math.PI * 2) * r * 0.32, Math.sin((i / 6) * Math.PI * 2) * r * 0.32);
  }
  p.buildInto(g);
  return g;
}

/** An army man in a space suit at the wheel. */
function driver(root: THREE.Group, color: number, x: number, y: number, z: number): void {
  const man = createPoseFigure(color, 'stand', true);
  man.scale.setScalar(0.62);
  man.position.set(x, y, z);
  man.rotation.y = Math.PI;
  root.add(man);
}

/** An amber lamp on a rubber foot. */
function beacon(p: PartBuilder, x: number, y: number, z: number): void {
  p.add(lathe([[0.17, 0], [0.17, 0.05], [0.12, 0.07], [0, 0.07]], 18), plastic(TYRE), x, y, z);
  p.add(lathe([[0.12, 0.06], [0.125, 0.2], [0.09, 0.27], [0, 0.29]], 18), BEACON, x, y, z);
}

/** Black and yellow stripes: `n` slanting bars across a board `w` wide and `h` high that faces +Z. */
function stripes(p: PartBuilder, w: number, h: number, n: number, x: number, y: number, z: number, rx = 0, ry = 0): void {
  const at = new THREE.Matrix4().compose(v(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0)), v(1, 1, 1));
  const step = w / n;
  for (let i = 0; i < n; i++) {
    const a = -w / 2 + i * step;
    const bar = new THREE.Shape([[a, 0], [a + step * 0.5, 0], [Math.min(w / 2, a + step), h], [a + step * 0.5, h]].map(([px, py]) => new THREE.Vector2(px, py)));
    p.addMatrix(new THREE.ShapeGeometry(bar), plastic(0x1d1f23), at);
  }
}

/** A cab with a roll cage, a seat, levers and an army man in a space suit at the wheel, added to `root`. */
function cab(p: PartBuilder, root: THREE.Group, color: number, x: number, y: number, z: number): void {
  const body = plastic(color);
  const steel = plastic(STEEL);
  const dark = plastic(DARK);
  p.add(soft(2, 0.24, 2), body, x, y, z);
  // Four posts in one bent bar each side, and a roof with a rolled edge and a rib along it.
  for (const dx of [-0.9, 0.9]) {
    p.add(cord([[x + dx, y + 0.1, z - 0.92], [x + dx, y + 1.75, z - 0.92], [x + dx, y + 2.06, z - 0.78], [x + dx, y + 2.08, z], [x + dx, y + 2.06, z + 0.78], [x + dx, y + 1.75, z + 0.92], [x + dx, y + 0.1, z + 0.92]], 0.065, 48, 10), steel);
    p.add(tubeZ(0.035, 0.035, 1.8, 8), steel, x + dx, y + 0.85, z);
  }
  p.add(soft(2.16, 0.17, 2.24, 0.08), body, x, y + 2.19, z);
  for (const dx of [-0.6, 0, 0.6]) p.add(soft(0.14, 0.06, 1.9, 0.03), body, x + dx, y + 2.3, z);
  beacon(p, x + 0.7, y + 2.27, z - 0.8);
  p.add(soft(0.9, 0.16, 0.6, 0.07), dark, x, y + 0.42, z - 0.55);
  p.add(soft(0.9, 0.8, 0.16, 0.07), dark, x, y + 0.8, z - 0.82, -0.12);
  p.beam(v(x, y + 0.1, z + 0.75), v(x, y + 0.72, z + 0.5), 0.07, dark, true);
  p.add(new THREE.TorusGeometry(0.23, 0.032, 8, 24), dark, x, y + 0.76, z + 0.48, 1.05);
  for (const dx of [-0.62, 0.55, 0.68]) {
    p.beam(v(x + dx, y + 0.1, z + 0.35), v(x + dx, y + 0.62, z + 0.25), 0.04, steel, true);
    p.add(new THREE.SphereGeometry(0.06, 12, 8), plastic(0xd8303a), x + dx, y + 0.64, z + 0.245);
  }
  driver(root, color, x, y + 0.12, z);
}

/** A hydraulic ram between two points: a fat dark cylinder and a bright rod sliding out of it. */
function ram(p: PartBuilder, a: THREE.Vector3, b: THREE.Vector3, r: number): void {
  p.beam(a, a.clone().lerp(b, 0.6), r * 2, plastic(DARK), true);
  p.beam(a.clone().lerp(b, 0.55), b, r * 1.1, plastic(0xd6dbe2), true);
}

/** A bulldozer with a big blade, on tracks. */
export function bulldozer(color: number): Machine {
  const root = new THREE.Group();
  const p = new PartBuilder();
  const body = plastic(color);
  const dark = plastic(shade(color, 0.6));
  const iron = plastic(0x4a4e56);
  // The bonnet slopes a little to the front, with louvres in its sides and a grille across its nose.
  const bonnet = new THREE.Shape();
  bonnet.moveTo(-2, 0.75);
  bonnet.lineTo(-2, 2.1);
  bonnet.lineTo(0.4, 2.2);
  bonnet.lineTo(1.75, 2.06);
  bonnet.quadraticCurveTo(2, 2.02, 2, 1.8);
  bonnet.lineTo(2, 0.75);
  bonnet.closePath();
  p.add(sideways(bonnet, 2.1, 0.1), body);
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) p.add(soft(0.06, 0.62, 0.09, 0.03), dark, s * 1.05, 1.68, 0.62 + i * 0.19);
  p.add(soft(1.7, 1.0, 0.08, 0.03), plastic(TYRE), 0, 1.38, 2.0);
  for (let i = 0; i < 8; i++) p.add(soft(0.06, 0.94, 0.07, 0.03), iron, -0.7 + i * 0.2, 1.38, 2.04);
  for (const s of [-1, 1]) {
    p.add(tubeZ(0.17, 0.17, 0.12, 20), iron, s * 0.8, 2.34, 1.9);
    p.add(new THREE.SphereGeometry(0.15, 18, 10).scale(1, 1, 0.35), LAMP, s * 0.8, 2.34, 1.97);
    // The tracks: a plate for each link, all the way round, over a sprocket, an idler and rollers.
    const [half, r] = [1.75, 0.56];
    const round = half * 4 + Math.PI * 2 * r;
    const links = 30;
    for (let i = 0; i < links; i++) {
      let d = (i / links) * round;
      const m = new THREE.Matrix4();
      const place = (z: number, y: number, a: number) => m.makeRotationX(a).setPosition(s * 1.6, y, z);
      if (d < half * 2) place(-half + d, 0.62 + r, 0);
      else if ((d -= half * 2) < Math.PI * r) place(half + Math.sin(d / r) * r, 0.62 + Math.cos(d / r) * r, d / r);
      else if ((d -= Math.PI * r) < half * 2) place(half - d, 0.62 - r, Math.PI);
      else { d -= half * 2; place(-half - Math.sin(d / r) * r, 0.62 - Math.cos(d / r) * r, Math.PI + d / r); }
      p.addMatrix(soft(0.9, 0.09, round / links - 0.04, 0.02), plastic(0x3a3d43), m);
      p.addMatrix(new THREE.BoxGeometry(0.9, 0.1, 0.05).translate(0, 0.08, 0), iron, m);
    }
    p.add(soft(0.5, 0.42, 3.5, 0.1), body, s * 1.6, 0.62, 0);
    for (const z of [-half, half]) {
      p.add(tubeX(0.44, 0.56, 28), iron, s * 1.6, 0.62, z);
      p.add(tubeX(0.24, 0.72, 20), body, s * 1.6, 0.62, z);
      for (let i = 0; i < 6; i++) p.add(tubeX(0.04, 0.6, 6), plastic(TYRE), s * 1.6, 0.62 + Math.cos(i * 1.047) * 0.34, z + Math.sin(i * 1.047) * 0.34);
    }
    for (let i = 0; i < 4; i++) p.add(tubeX(0.17, 0.62, 16), iron, s * 1.6, 0.25, -1.05 + i * 0.7);
    p.add(soft(0.98, 0.1, 3.0, 0.04), dark, s * 1.52, 1.36, -0.3);
    // The arms that carry the blade, and the rams that lift it.
    p.add(soft(0.24, 0.3, 3.6, 0.06), dark, s * 2.18, 0.72, 1.35);
    ram(p, v(s * 0.85, 1.95, 1.7), v(s * 1.25, 1.3, 2.95), 0.1);
  }
  // The blade: curved like a scoop, with a steel cutting edge and hazard stripes down its ends.
  const blade = new THREE.Shape();
  blade.moveTo(3.35, 0.05);
  blade.quadraticCurveTo(2.75, 0.85, 3.3, 1.8);
  blade.lineTo(3.2, 1.86);
  blade.quadraticCurveTo(2.55, 0.85, 3.12, 0.05);
  blade.closePath();
  p.add(sideways(blade, 4.5, 0.03), plastic(HAZARD));
  p.add(soft(4.56, 0.2, 0.12, 0.02), plastic(0xc4cad2), 0, 0.14, 3.26, 0.45);
  for (const s of [-1, 1]) p.add(soft(0.1, 1.86, 0.62, 0.04), plastic(HAZARD), s * 2.26, 0.95, 3.16);
  for (const x of [-1.4, -0.5, 0.5, 1.4]) p.add(soft(0.14, 1.3, 0.16, 0.04), plastic(shade(HAZARD, 0.75)), x, 0.9, 2.83, 0.05);
  // The exhaust with its flap, the air cleaner, and a ripper at the back.
  p.add(lathe([[0.17, 0], [0.17, 0.5], [0.1, 0.56], [0.1, 1.15], [0.12, 1.17], [0.08, 1.18], [0.08, 0.6]], 20), iron, 0.62, 2.16, 1.05);
  p.add(soft(0.24, 0.03, 0.24, 0.01), iron, 0.62, 3.42, 0.98, -0.6);
  p.add(lathe([[0.1, 0], [0.1, 0.4], [0.2, 0.44], [0.2, 0.62], [0.12, 0.7], [0, 0.71]], 20), plastic(TYRE), -0.6, 2.14, 1.15);
  p.add(soft(2.0, 0.3, 0.3, 0.06), dark, 0, 1.05, -2.35);
  for (const x of [-0.7, 0, 0.7]) {
    const tooth = new THREE.Shape([[-2.5, 1.1], [-2.72, 1.05], [-2.8, 0.4], [-2.5, 0.05], [-2.62, 0.42]].map(([a, b]) => new THREE.Vector2(a, b)));
    p.add(sideways(tooth, 0.16, 0.02), iron, x, 0, 0);
  }
  cab(p, root, color, 0, 2.2, -0.85);
  p.buildInto(root);
  return { root, spinners: [], churn: null };
}

/** A steamroller: a boiler with a tall chimney, a huge drum in front and big wheels behind. */
export function steamroller(color: number): Machine {
  const root = new THREE.Group();
  const p = new PartBuilder();
  const body = plastic(color);
  const dark = plastic(DARK);
  const brass = plastic(0xe0b040);
  const along = (pts: number[][], sides = 36) => lathe(pts, sides).rotateX(Math.PI / 2);
  // The boiler lies along the middle, banded in brass, with a smokebox and its door on the front.
  p.add(along([[0, -1.0], [0.78, -1.0], [0.8, -0.95], [0.8, 0.95], [0.78, 1.0], [0, 1.0]]), body, 0, 2.05, -0.1);
  for (const z of [-0.85, -0.2, 0.45]) p.add(new THREE.TorusGeometry(0.81, 0.035, 8, 40), brass, 0, 2.05, z);
  p.add(along([[0.84, 0], [0.86, 0.05], [0.86, 0.42], [0.8, 0.5], [0.72, 0.52], [0.7, 0.58], [0.35, 0.66], [0, 0.68]]), dark, 0, 2.05, 0.78);
  p.add(along([[0.1, 0], [0.1, 0.12], [0, 0.14]], 16), brass, 0, 2.05, 1.44);
  for (const a of [0.6, -0.9]) p.beam(v(0, 2.05, 1.54), v(Math.sin(a) * 0.3, 2.05 + Math.cos(a) * 0.3, 1.54), 0.05, brass, true);
  p.add(lathe([[0.36, 0], [0.26, 0.12], [0.22, 0.3], [0.2, 1.55], [0.23, 1.58], [0.34, 1.86], [0.35, 1.94], [0.28, 1.94], [0.17, 1.5], [0, 1.45]], 32), dark, 0, 2.78, 0.98);
  p.add(new THREE.TorusGeometry(0.225, 0.035, 8, 28).rotateX(Math.PI / 2), brass, 0, 4.3, 0.98);
  p.add(lathe([[0.32, 0], [0.24, 0.08], [0.22, 0.26], [0.2, 0.36], [0.1, 0.44], [0, 0.46]], 28), brass, 0, 2.8, 0.1);
  for (const x of [-0.1, 0.1]) p.add(lathe([[0.04, 0], [0.04, 0.26], [0.07, 0.28], [0.06, 0.36], [0, 0.38]], 12), brass, x, 2.82, -0.5);
  // A flywheel on one side, with the rods that drive it.
  p.add(new THREE.TorusGeometry(0.62, 0.08, 10, 40).rotateY(Math.PI / 2), body, 1.08, 2.55, -0.35);
  for (let i = 0; i < 3; i++) p.add(tubeX(0.05, 1.2, 10).rotateY(Math.PI / 2), brass, 1.08, 2.55, -0.35, (i / 3) * Math.PI);
  p.add(tubeX(0.1, 0.62, 16), dark, 0.9, 2.55, -0.35);
  p.beam(v(-0.9, 1.75, 0.8), v(-0.9, 2.35, -0.6), 0.09, plastic(0xd6dbe2), true);
  p.add(tubeZ(0.19, 0.19, 0.7, 20), body, -0.94, 1.72, 0.75);
  // The firebox and footplate, a coal bunker behind, and the frame.
  p.add(soft(2.0, 1.3, 1.6, 0.1), body, 0, 1.55, -1.5);
  p.add(soft(2.0, 0.9, 0.5, 0.08), body, 0, 2.0, -2.35);
  for (let i = 0; i < 9; i++) p.add(rockGeometry(i, false).clone().scale(0.2, 0.17, 0.2), plastic(0x1c1d21), -0.75 + (i % 5) * 0.37, 2.48, -2.42 + (i > 4 ? 0.2 : 0));
  for (const s of [-1, 1]) p.add(soft(0.16, 0.3, 3.0, 0.05), dark, s * 0.66, 1.2, -0.4);
  // The fork that holds the drum, out over the front from under the smokebox.
  p.add(soft(0.6, 0.34, 1.7, 0.1), body, 0, 2.86, 1.65);
  p.add(lathe([[0.36, 0], [0.36, 0.2], [0.2, 0.3], [0, 0.32]], 24), brass, 0, 3.0, 2.4);
  p.add(soft(3.5, 0.24, 0.5, 0.08), body, 0, 2.72, 2.4);
  for (const s of [-1, 1]) {
    p.add(soft(0.16, 1.7, 0.44, 0.06), body, s * 1.68, 1.95, 2.4);
    p.add(tubeX(0.24, 0.24, 24), brass, s * 1.7, 1.25, 2.4);
    // A scraper across the drum, and a mudguard over each back wheel.
    p.add(tubeZ(0.13, 0.13, 0.12, 18), brass, s * 0.62, 2.86, 2.52);
    p.add(new THREE.SphereGeometry(0.115, 16, 10).scale(1, 1, 0.4), LAMP, s * 0.62, 2.86, 2.58);
    p.add(new THREE.CylinderGeometry(1.24, 1.24, 0.8, 30, 1, true, -1.3, 2.4).rotateZ(Math.PI / 2).rotateX(Math.PI / 2 + 0.1), new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 1, side: THREE.DoubleSide }), s * 1.5, 1.1, -1.5);
  }
  p.add(soft(3.1, 0.12, 0.1, 0.03), dark, 0, 2.45, 2.05);
  cab(p, root, color, 0, 2.3, -1.35);
  p.buildInto(root);
  const drum = new THREE.Group();
  const d = new PartBuilder();
  const steel = plastic(STEEL);
  d.add(lathe([[1.05, -1.42], [1.12, -1.5], [1.21, -1.5], [1.25, -1.45], [1.25, 1.45], [1.21, 1.5], [1.12, 1.5], [1.05, 1.42]], 56).rotateZ(Math.PI / 2), steel);
  for (const s of [-1, 1]) {
    d.add(new THREE.CylinderGeometry(1.1, 1.1, 0.06, 40).rotateZ(Math.PI / 2), plastic(shade(STEEL, 0.6)), s * 1.38);
    for (let i = 0; i < 8; i++) d.add(soft(0.14, 0.16, 1.0, 0.04).translate(0, 0, 0.55), body, s * 1.42, 0, 0, (i / 8) * Math.PI * 2);
    d.add(tubeX(0.3, 0.22, 26), body, s * 1.45);
  }
  d.buildInto(drum);
  drum.position.set(0, 1.25, 2.4);
  root.add(drum);
  const wheels = [-1, 1].map((s) => {
    const w = wheel(1.1, 0.7);
    w.position.set(s * 1.5, 1.1, -1.5);
    root.add(w);
    return w;
  });
  return { root, spinners: [drum, ...wheels], churn: null };
}

/** The front of a truck, `w` wide with its nose at z 3.15: a cab with glass all round, lamps, a bumper, steps and mirrors. */
function truckFront(p: PartBuilder, root: THREE.Group, color: number, w: number): void {
  const body = plastic(color);
  const steel = plastic(0xd6dbe2);
  const dark = plastic(DARK);
  const low = new THREE.Shape();
  low.moveTo(1.3, 0.95);
  low.lineTo(1.3, 2.02);
  low.lineTo(3.0, 2.02);
  low.quadraticCurveTo(3.15, 1.98, 3.16, 1.8);
  low.lineTo(3.12, 0.95);
  // (An arch over the front wheel.)
  low.lineTo(2.88, 0.95);
  low.absarc(2.0, 0.95, 0.88, 0, Math.PI * 0.79, false);
  low.closePath();
  p.add(sideways(low, w, 0.08), body);
  // The roof with a sun visor, and the pillars.
  const roof = new THREE.Shape();
  roof.moveTo(1.28, 2.84);
  roof.lineTo(1.34, 3.02);
  roof.quadraticCurveTo(2.2, 3.1, 2.95, 2.98);
  roof.lineTo(3.12, 2.82);
  roof.closePath();
  p.add(sideways(roof, w, 0.05), body);
  p.add(soft(w - 0.1, 0.05, 0.4, 0.02), body, 0, 2.86, 3.18, 0.35);
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - 0.08);
    p.beam(v(x, 1.95, 3.04), v(x, 2.9, 2.9), 0.11, body);
    p.beam(v(x, 1.95, 1.36), v(x, 2.9, 1.36), 0.14, body);
    p.add(soft(0.03, 0.82, 1.45, 0.01), PANE, x, 2.42, 2.16);
    p.add(new THREE.BoxGeometry(0.02, 0.95, 0.02), plastic(shade(color, 0.45)), s * (w / 2 + 0.002), 1.5, 1.52);
    p.add(soft(0.05, 0.06, 0.2, 0.02), steel, s * (w / 2 + 0.02), 1.82, 1.72);
    p.beam(v(s * (w / 2), 2.7, 3.0), v(s * (w / 2 + 0.26), 2.65, 3.14), 0.04, dark, true);
    p.add(soft(0.07, 0.46, 0.22, 0.03), dark, s * (w / 2 + 0.28), 2.42, 3.16, 0, s * -0.3, 0);
    p.add(tubeZ(0.18, 0.18, 0.1, 22), steel, s * (w / 2 - 0.36), 1.42, 3.15);
    p.add(new THREE.SphereGeometry(0.155, 18, 10).scale(1, 1, 0.35), LAMP, s * (w / 2 - 0.36), 1.42, 3.2);
    p.add(soft(0.42, 0.06, 0.3, 0.02), steel, s * (w / 2 - 0.1), 0.72, 2.86);
  }
  p.add(soft(w - 0.36, 0.8, 0.03, 0.01), PANE, 0, 2.42, 2.99, -0.15);
  p.add(soft(w - 0.36, 0.7, 0.03, 0.01), PANE, 0, 2.45, 1.34);
  p.beam(v(-0.5, 2.06, 3.1), v(0.1, 2.35, 3.05), 0.03, dark, true);
  p.add(soft(1.2, 0.5, 0.06, 0.03), dark, 0, 1.45, 3.14);
  for (let i = 0; i < 4; i++) p.add(soft(1.14, 0.05, 0.06, 0.02), steel, 0, 1.28 + i * 0.115, 3.17);
  p.add(soft(w + 0.1, 0.32, 0.26, 0.08), plastic(HAZARD), 0, 0.85, 3.2);
  stripes(p, w - 0.1, 0.24, 9, 0, 0.73, 3.335);
  // Inside: a dashboard, a wheel and a seat.
  p.add(soft(w - 0.3, 0.2, 0.3, 0.05), dark, 0, 2.02, 2.78);
  p.add(new THREE.TorusGeometry(0.21, 0.03, 8, 22), dark, 0, 2.08, 2.52, 0.9);
  p.add(soft(0.8, 0.7, 0.14, 0.05), dark, 0, 1.95, 1.62);
  beacon(p, -w / 2 + 0.4, 3.02, 2.0);
  beacon(p, w / 2 - 0.4, 3.02, 2.0);
  driver(root, color, 0, 1.2, 2.08);
}

/** The chassis under a truck: two rails, cross-members, axles, a fuel tank each side and mud flaps. */
function chassis(p: PartBuilder, axles: number[], back: number): void {
  const dark = plastic(DARK);
  for (const s of [-1, 1]) {
    p.add(soft(0.2, 0.34, 3.05 - back, 0.05), dark, s * 0.6, 1.0, (3.05 + back) / 2);
    p.add(tubeZ(0.27, 0.27, 1.1, 24), plastic(0xb8bec6), s * 0.98, 0.86, 0.42);
    for (const z of [0.1, 0.74]) p.add(new THREE.TorusGeometry(0.28, 0.025, 6, 28), dark, s * 0.98, 0.86, z);
    p.add(soft(0.6, 0.62, 0.05, 0.02), plastic(TYRE), s * 1.05, 0.66, back + 0.06);
    p.add(soft(0.26, 0.13, 0.05, 0.02), new THREE.MeshStandardMaterial({ color: 0xff3a2a, emissive: 0xff2a1a, emissiveIntensity: 0.5, roughness: 0.3 }), s * 0.95, 1.06, back - 0.02);
  }
  for (let z = back + 0.1; z < 2.9; z += 0.9) p.add(soft(1.3, 0.2, 0.14, 0.04), dark, 0, 1.0, z);
  for (const z of axles) p.add(tubeX(0.13, 2.4, 14), dark, 0, 0.75, z);
}

function wheelsAt(root: THREE.Group, half: number, axles: number[]): THREE.Group[] {
  return axles.flatMap((z) => [-1, 1].map((s) => {
    const w = wheel(0.75, 0.6);
    w.position.set(s * half, 0.75, z);
    root.add(w);
    return w;
  }));
}

/** A dump truck with its tipper full of Moon rocks. */
export function dumpTruck(color: number): Machine {
  const root = new THREE.Group();
  const p = new PartBuilder();
  const yellow = plastic(HAZARD);
  const rib = plastic(shade(HAZARD, 0.82));
  const axles = [2.0, -1.0, -2.4];
  chassis(p, axles, -3.05);
  truckFront(p, root, color, 2.6);
  // The tipper: sides that lean out, with ribs down them and a rail along the top, a peak over the cab, and a tailgate.
  const lean = 0.09;
  for (const s of [-1, 1]) {
    p.add(soft(0.12, 1.45, 3.9, 0.04), yellow, s * 1.36, 2.12, -1.1, 0, 0, -s * lean);
    for (let i = 0; i < 6; i++) p.add(soft(0.14, 1.36, 0.16, 0.04), rib, s * 1.45, 2.12, -2.86 + i * 0.7, 0, 0, -s * lean);
    p.add(soft(0.22, 0.16, 4.0, 0.05), yellow, s * 1.44, 2.86, -1.1);
    ram(p, v(s * 0.45, 1.05, -0.2), v(s * 0.45, 1.5, 0.75), 0.11);
  }
  p.add(soft(2.7, 0.16, 3.9, 0.04), rib, 0, 1.38, -1.1);
  p.add(soft(2.86, 1.45, 0.12, 0.04), yellow, 0, 2.12, 0.85);
  p.add(soft(2.9, 0.14, 1.2, 0.05), yellow, 0, 3.18, 1.35, -0.1);
  p.add(soft(2.8, 0.42, 0.12, 0.04), yellow, 0, 3.0, 0.82);
  p.add(soft(2.74, 1.3, 0.12, 0.04), yellow, 0, 2.05, -3.06, 0.08);
  for (const x of [-0.9, 0, 0.9]) p.add(soft(0.16, 1.2, 0.14, 0.04), rib, x, 2.05, -3.14, 0.08);
  stripes(p, 2.5, 0.22, 9, 0, 1.52, -3.16, 0, Math.PI);
  for (let i = 0; i < 15; i++) {
    const s = 0.3 + (i % 4) * 0.055;
    p.add(rockGeometry(i, false).clone().scale(s, s, s), LOAD, -0.78 + (i % 3) * 0.78, 2.68 + ((i * 7) % 3) * 0.12 - Math.abs((i % 3) - 1) * 0.16, -2.55 + Math.floor(i / 3) * 0.72, i, i * 2, 0);
  }
  p.buildInto(root);
  return { root, spinners: wheelsAt(root, 1.2, axles), churn: null };
}

/** A cement mixer with a striped drum that turns all the time. */
export function cementMixer(color: number): Machine {
  const root = new THREE.Group();
  const p = new PartBuilder();
  const body = plastic(color);
  const steel = plastic(0xc4cad2);
  const dark = plastic(DARK);
  const axles = [2.0, -1.4];
  chassis(p, axles, -3.0);
  truckFront(p, root, color, 2.4);
  // Two trestles for the drum to turn on, a hopper over its mouth, and a chute that swings out behind.
  for (const [z, y] of [[0.72, 2.0], [-2.15, 2.6]]) {
    for (const s of [-1, 1]) p.beam(v(s * 0.62, 1.15, z), v(s * (y > 2.2 ? 0.62 : 0.4), y, z), 0.18, body);
    p.add(soft(1.5, 0.18, 0.26, 0.05), body, 0, y, z);
    for (const s of [-1, 1]) p.add(tubeZ(0.13, 0.13, 0.3, 16), steel, s * 0.42, y + 0.16, z);
  }
  p.add(new THREE.CylinderGeometry(0.72, 0.34, 0.75, 28, 1, true).scale(1, 1, 0.8), new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 1, side: THREE.DoubleSide }), 0, 4.0, -2.95);
  p.add(new THREE.TorusGeometry(0.72, 0.045, 8, 32).rotateX(Math.PI / 2).scale(1, 1, 0.8), steel, 0, 4.37, -2.95);
  for (const s of [-1, 1]) p.beam(v(s * 0.62, 1.15, -2.9), v(s * 0.6, 4.0, -2.95), 0.1, dark, true);
  const chute = new THREE.CylinderGeometry(0.34, 0.34, 1.9, 20, 1, true, Math.PI / 2, Math.PI);
  p.add(chute, new THREE.MeshPhysicalMaterial({ color: 0xc4cad2, roughness: 0.35, clearcoat: 0.6, side: THREE.DoubleSide }), 0, 1.95, -3.75, Math.PI / 2 - 0.62, 0, 0);
  // A ladder up to the hopper, and the water tank.
  for (const x of [-0.98, -0.66]) p.beam(v(x, 1.1, -3.02), v(x, 3.9, -3.02), 0.05, steel, true);
  for (let i = 0; i < 9; i++) p.beam(v(-0.98, 1.35 + i * 0.3, -3.02), v(-0.66, 1.35 + i * 0.3, -3.02), 0.04, steel, true);
  p.add(tubeX(0.26, 1.7, 24), steel, 0, 1.5, 1.12);
  for (const s of [-1, 1]) p.add(new THREE.CylinderGeometry(0.92, 0.92, 0.62, 28, 1, true, -1.25, 2.5).rotateZ(Math.PI / 2).rotateX(Math.PI / 2), new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 1, side: THREE.DoubleSide }), s * 1.12, 0.75, -1.4);
  p.buildInto(root);
  const drum = new THREE.Group();
  const d = new PartBuilder();
  const outline = [[0, -2.05], [0.5, -2.05], [0.56, -2.0], [0.6, -1.85], [0.96, -1.1], [1.32, -0.3], [1.4, 0.0], [1.4, 0.65], [1.3, 0.95], [0.92, 1.5], [0.8, 1.58], [0, 1.6]];
  d.add(lathe(outline, 52).rotateX(Math.PI / 2), plastic(0xf4f0e4));
  // Two broad stripes winding round it, so that you can see it turn.
  const radius = (z: number) => {
    for (let i = 2; i < outline.length - 1; i++) if (z <= outline[i][1]) return THREE.MathUtils.mapLinear(z, outline[i - 1][1], outline[i][1], outline[i - 1][0], outline[i][0]);
    return 0.8;
  };
  for (const start of [0, Math.PI]) {
    for (let k = -2; k <= 2; k++) {
      d.add(cord(Array.from({ length: 40 }, (_, i) => {
        const z = -1.8 + (i / 39) * 3.2;
        const a = start + (i / 39) * Math.PI * 2.6 + k * 0.085;
        const r = radius(z) - 0.02;
        return [Math.cos(a) * r, Math.sin(a) * r, z];
      }), 0.065, 90, 6), body);
    }
  }
  d.add(tubeZ(0.62, 0.62, 0.12, 36), steel, 0, 0, -1.86);
  d.add(new THREE.TorusGeometry(1.42, 0.06, 10, 52), steel, 0, 0, 0.32);
  d.buildInto(drum);
  drum.position.set(0, 2.78, -0.9);
  // (Its mouth, at the back, is higher than its other end.)
  drum.rotation.x = 0.24;
  root.add(drum);
  return { root, spinners: wheelsAt(root, 1.12, axles), churn: drum };
}
