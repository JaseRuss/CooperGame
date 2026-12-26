import * as THREE from 'three';
import { PartBuilder, tubeX, tubeZ } from '../utils/modelKit';
import { plastic, shade } from '../utils/plastic';
import { ironwork } from '../look/aged';
import type { Solids } from '../jungle/Props';
import { frost } from '../look/ground';
import { createPoseFigure, CARRY_CRATE_AT } from '../entities/Soldier';

/** The big gun's barrel pivots this high, and its muzzle is this far out in front of the pivot. */
export const GUN_PIVOT_Y = 1.32;
export const GUN_MUZZLE = 3.45;

/**
 * A toy WWI field gun facing -Z: big spoked wheels with iron tyres on a steel axle, a pair of
 * axle-tree seats, a box trail back to the spade, an armoured shield with a sight window and a
 * barrel slot, and the barrel on its cradle with the recoil buffer under it and the recuperator
 * over it, a breech block, a dial sight and the elevating and traversing handwheels. The cradle
 * group is named "barrel" (it pivots at the trunnions to elevate); inside it, the part named
 * "recoil" (barrel and breech) slides back along +Z when the gun fires.
 */
export function fieldGun(color: number): THREE.Group {
  const g = new THREE.Group();
  const body = plastic(color);
  const dark = plastic(shade(color, 0.62));
  const steel = plastic(0x4a4d50);
  const black = plastic(0x1e2022);
  const p = new PartBuilder();
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const WHEEL_R = 0.85;
  // The wheels: an iron tyre round a wooden rim, fourteen spokes, a hub and its cap.
  for (const x of [-1.08, 1.08]) {
    p.add(new THREE.TorusGeometry(WHEEL_R - 0.03, 0.05, 6, 28), steel, x, WHEEL_R, 0, 0, Math.PI / 2, 0);
    p.add(new THREE.TorusGeometry(WHEEL_R - 0.11, 0.065, 5, 28), dark, x, WHEEL_R, 0, 0, Math.PI / 2, 0);
    for (let k = 0; k < 7; k++) p.add(box(0.05, (WHEEL_R - 0.1) * 2, 0.08), dark, x, WHEEL_R, 0, (k / 7) * Math.PI, 0, 0);
    p.add(tubeX(0.17, 0.34, 12), steel, x, WHEEL_R, 0);
    p.add(tubeX(0.1, 0.46, 10), black, x, WHEEL_R, 0);
  }
  p.add(tubeX(0.075, 2.3, 10), steel, 0, WHEEL_R, 0);
  // Axle-tree seats for two of the crew, either side of the cradle.
  for (const x of [-0.66, 0.66]) {
    p.add(box(0.36, 0.06, 0.32), dark, x, 1.22, 0.3);
    p.add(box(0.36, 0.32, 0.05), dark, x, 1.4, 0.47, -0.15, 0, 0);
    p.beam(new THREE.Vector3(x, WHEEL_R, 0.1), new THREE.Vector3(x, 1.2, 0.3), 0.05, steel);
  }
  // The carriage cheeks under the cradle, then the box trail tapering back to the spade.
  for (const x of [-0.3, 0.3]) p.add(box(0.1, 0.5, 1.3), body, x, 1.0, 0.05);
  for (const x of [-0.24, 0.24]) p.beam(new THREE.Vector3(x, 0.98, 0.5), new THREE.Vector3(x * 0.45, 0.2, 3.55), 0.22, body);
  for (const z of [1.2, 2.2, 3.0]) {
    const k = (z - 0.5) / 3.05;
    p.add(box(0.48 * (1 - k * 0.55), 0.12, 0.12), dark, 0, 0.98 - k * 0.78, z);
  }
  p.add(box(0.95, 0.5, 0.08), steel, 0, 0.2, 3.62, -0.35, 0, 0);
  p.add(new THREE.TorusGeometry(0.11, 0.03, 4, 10), steel, 0, 0.32, 3.45, Math.PI / 2, 0, 0);
  for (const sx of [-1, 1]) p.beam(new THREE.Vector3(sx * 0.12, 0.35, 3.2), new THREE.Vector3(sx * 0.65, 0.45, 3.35), 0.05, dark);
  // The shield: the main plate, a top plate leaned back, an apron between the wheels, rivets.
  p.add(box(2.15, 1.15, 0.06), body, 0, 1.55, -0.62);
  p.add(box(2.15, 0.36, 0.06), body, 0, 2.27, -0.58, -0.25, 0, 0);
  p.add(box(1.75, 0.5, 0.05), body, 0, 0.62, -0.66);
  for (const sx of [-1, 1]) p.add(box(0.35, 1.45, 0.06), body, sx * 1.2, 1.55, -0.5, 0, -sx * 0.5, 0);
  p.add(box(0.42, 0.55, 0.08), black, 0, 1.34, -0.62);
  p.add(box(0.24, 0.12, 0.08), black, -0.5, 1.82, -0.62);
  for (let i = 0; i < 9; i++) {
    for (const y of [1.0, 2.1]) p.add(new THREE.SphereGeometry(0.025, 5, 4), dark, -0.96 + i * 0.24, y, -0.66);
  }
  // Handwheels: elevation on the left, traverse on the right.
  for (const sx of [-1, 1]) {
    p.add(new THREE.TorusGeometry(0.16, 0.022, 4, 12), steel, sx * 0.48, 1.18, 0.55, 0, Math.PI / 2, 0);
    p.add(box(0.03, 0.3, 0.03), steel, sx * 0.48, 1.18, 0.55);
    p.add(box(0.03, 0.03, 0.3), steel, sx * 0.48, 1.18, 0.55);
    p.add(tubeX(0.025, 0.18, 6), steel, sx * 0.4, 1.18, 0.55);
  }
  p.buildInto(g);

  const cradle = new THREE.Group();
  cradle.name = 'barrel';
  cradle.position.set(0, GUN_PIVOT_Y, 0);
  const c = new PartBuilder();
  c.add(box(0.44, 0.3, 2.3), body, 0, -0.17, -0.25);
  c.add(tubeZ(0.11, 0.11, 2.1, 12), dark, 0, -0.36, -0.45);
  c.add(tubeZ(0.095, 0.095, 1.9, 12), body, 0, 0.27, -0.75);
  c.add(box(0.12, 0.08, 1.7), dark, 0, 0.17, -0.75);
  c.add(tubeX(0.08, 0.7, 10), steel, 0, -0.08, 0.05);
  // The dial sight on its bracket, on the left.
  c.add(box(0.06, 0.32, 0.06), steel, -0.3, 0.1, 0.25);
  c.add(tubeZ(0.045, 0.045, 0.22, 8), black, -0.3, 0.3, 0.25);
  c.add(new THREE.SphereGeometry(0.06, 8, 6), steel, -0.3, 0.32, 0.38);
  c.buildInto(cradle);
  const recoil = new THREE.Group();
  recoil.name = 'recoil';
  const r = new PartBuilder();
  r.add(tubeZ(0.12, 0.165, 3.0, 16), steel, 0, 0.05, -1.75);
  r.add(tubeZ(0.185, 0.185, 1.1, 16), steel, 0, 0.05, -0.65);
  r.add(tubeZ(0.15, 0.15, 0.2, 16), steel, 0, 0.05, -GUN_MUZZLE + 0.12);
  r.add(tubeZ(0.08, 0.08, 0.06, 12), black, 0, 0.05, -GUN_MUZZLE);
  r.add(box(0.42, 0.42, 0.5), dark, 0, 0.05, 0.22);
  r.add(box(0.06, 0.06, 0.35), steel, 0.24, 0.12, 0.42, 0, 0, 0.6);
  r.add(new THREE.SphereGeometry(0.05, 6, 4), black, 0.33, 0.18, 0.58);
  r.buildInto(recoil);
  cradle.add(recoil);
  g.add(cradle);
  return g;
}

/** A gun's ammunition limber (a two-wheeled box on a pole), a stack of shells, and two of its crew, round a gun at `gun` facing `face` (-1: -Z). */
export function gunPit(scene: THREE.Scene, solids: Solids, gun: THREE.Vector3, face: number, color: number): void {
  const g = new THREE.Group();
  g.position.copy(gun);
  g.rotation.y = face < 0 ? 0 : Math.PI;
  const body = plastic(color);
  const dark = plastic(shade(color, 0.62));
  const steel = plastic(0x4a4d50);
  const brass = plastic(0xc9a144);
  const p = new PartBuilder();
  // The limber, off to the left behind the gun.
  p.add(new THREE.BoxGeometry(1.5, 0.9, 1), body, -4.6, 1.05, 6.5);
  p.add(new THREE.BoxGeometry(1.56, 0.08, 1.06), dark, -4.6, 1.52, 6.5);
  for (const x of [-5.5, -3.7]) {
    p.add(new THREE.TorusGeometry(0.58, 0.05, 5, 20), steel, x, 0.6, 6.5, 0, Math.PI / 2, 0);
    for (let k = 0; k < 5; k++) p.add(new THREE.BoxGeometry(0.04, 1.05, 0.06), dark, x, 0.6, 6.5, (k / 5) * Math.PI, 0, 0);
  }
  p.add(tubeX(0.05, 2.1, 8), steel, -4.6, 0.6, 6.5);
  p.beam(new THREE.Vector3(-4.6, 0.7, 5.95), new THREE.Vector3(-4.6, 0.12, 3.6), 0.08, dark);
  // Shells stacked on a pallet to the right: brass cases with grey noses.
  p.add(new THREE.BoxGeometry(1.4, 0.12, 0.9), dark, 3.4, 0.06, 3.2);
  for (let i = 0; i < 5; i++) {
    for (const z of [2.95, 3.2, 3.45]) {
      const x = 2.9 + i * 0.25;
      p.add(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 10), brass, x, 0.33, z);
      p.add(new THREE.ConeGeometry(0.075, 0.2, 10), steel, x, 0.64, z);
    }
  }
  for (const mesh of p.buildInto(g)) frost(mesh);
  // Two of the crew: one bringing up a shell, one kneeling by the trail.
  const loader = createPoseFigure(color, 'carry');
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.55, 10).rotateX(Math.PI / 2), brass);
  shell.position.copy(CARRY_CRATE_AT);
  loader.add(shell);
  loader.position.set(1.7, 0, 2.6);
  const kneeler = createPoseFigure(color, 'kneel');
  kneeler.position.set(-1.4, 0, 1.8);
  kneeler.rotation.y = 0.3;
  g.add(loader, kneeler);
  scene.add(g);
  const at = (x: number, z: number) => new THREE.Vector3(x, 0, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y).add(gun);
  const limber = at(-4.6, 6.5);
  solids.box(limber.x, limber.y + 0.75, limber.z, 1.2, 0.75, 0.8);
}

/** A water-cooled machine gun on a tripod, pointing -Z. */
export function machineGun(color = 0x5d6a3a): THREE.Group {
  const g = new THREE.Group();
  const steel = plastic(0x3d4144);
  const drab = plastic(color);
  const p = new PartBuilder();
  const black = plastic(0x26292b);
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // The tripod: a head with a pintle, three legs with feet, and a brace between the back two.
  for (const a of [Math.PI, 0.95, -0.95]) {
    const foot = v(Math.sin(a) * 0.78, 0.03, Math.cos(a) * 0.72 + 0.12);
    p.beam(v(Math.sin(a) * 0.05, 0.72, 0.05), foot, 0.026, steel);
    p.add(new THREE.CylinderGeometry(0.07, 0.08, 0.03, 10), steel, foot.x, 0.015, foot.z);
  }
  p.beam(v(-0.36, 0.36, 0.3), v(0.36, 0.36, 0.3), 0.015, steel);
  p.add(new THREE.CylinderGeometry(0.075, 0.1, 0.14, 12), steel, 0, 0.74, 0.05);
  p.add(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 8), steel, 0, 0.88, 0.05);
  p.add(new THREE.BoxGeometry(0.13, 0.05, 0.3), steel, 0, 0.955, 0.05);
  // The body, its hinged top cover and rear sight, and the barrel in a jacket full of holes.
  p.add(new THREE.BoxGeometry(0.14, 0.2, 0.72), black, 0, 1.07, 0.06);
  p.add(new THREE.BoxGeometry(0.125, 0.035, 0.5), steel, 0, 1.185, 0.0);
  p.add(new THREE.BoxGeometry(0.05, 0.07, 0.012), black, 0, 1.235, 0.2);
  p.add(tubeZ(0.052, 0.052, 0.72, 14), steel, 0, 1.09, -0.65);
  for (let i = 0; i < 6; i++) for (let k = 0; k < 6; k++) p.add(new THREE.CylinderGeometry(0.013, 0.013, 0.004, 7), black, Math.cos((k * Math.PI) / 3 + (i % 2) * 0.5) * 0.052, 1.09 + Math.sin((k * Math.PI) / 3 + (i % 2) * 0.5) * 0.052, -0.36 - i * 0.115, 0, 0, (k * Math.PI) / 3 + (i % 2) * 0.5 - Math.PI / 2);
  p.add(tubeZ(0.026, 0.026, 0.42, 10), black, 0, 1.09, -1.2);
  p.add(tubeZ(0.042, 0.036, 0.1, 10), black, 0, 1.09, -1.42);
  p.add(new THREE.BoxGeometry(0.012, 0.06, 0.02), black, 0, 1.165, -0.98);
  // Two spade grips and the trigger between them, and a cocking handle.
  for (const x of [-0.075, 0.075]) p.add(new THREE.CylinderGeometry(0.02, 0.02, 0.17, 8), black, x, 1.07, 0.53);
  for (const y of [0.985, 1.155]) p.add(new THREE.BoxGeometry(0.17, 0.02, 0.13), steel, 0, y, 0.48);
  p.add(tubeZ(0.014, 0.014, 0.09, 6), steel, 0.1, 1.1, 0.12, 0, Math.PI / 2);
  // The ammunition box on its bracket, and the belt running up into the gun.
  p.add(new THREE.BoxGeometry(0.17, 0.22, 0.32), drab, -0.24, 0.97, 0.02);
  p.add(new THREE.BoxGeometry(0.18, 0.02, 0.33), plastic(shade(color, 0.75)), -0.24, 1.09, 0.02);
  const brass = ironwork(0xb88f3e, 0);
  for (let i = 0; i < 6; i++) p.add(tubeZ(0.011, 0.011, 0.13, 6), brass, -0.2 + i * 0.026, 1.105 + Math.sin((i / 5) * Math.PI) * 0.035, 0.0);
  p.buildInto(g);
  return g;
}
