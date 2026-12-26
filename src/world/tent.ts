import * as THREE from 'three';
import { canvasCloth, timber } from '../look/aged';
import { PartBuilder } from '../utils/modelKit';

const ACROSS = 24;
const DOWN = 10;

export interface TentLook {
  /** Along the ridge (X), from eave to eave (Z), and up to the ridge and to the eaves. */
  long: number;
  wide: number;
  ridge: number;
  eave: number;
  color: number;
  /** Paints a red cross this many metres across on both slopes. */
  cross?: number;
  /** How far it's turned about Y. */
  turn?: number;
}

/**
 * A ridge tent: canvas that sags between its poles, is scalloped where the guy ropes pull it out,
 * and hangs in walls to the ground, laced shut at one end (-X) and tied back at the other.
 */
export function ridgeTent(p: PartBuilder, at: THREE.Vector3, look: TentLook): void {
  const { long, wide, ridge, eave, color, turn = 0 } = look;
  const cloth = canvasCloth(color);
  const pole = timber(0x7a5a38);
  const rope = canvasCloth(0xb5a27c);
  const half = wide / 2;
  const guys = Math.max(3, Math.round(long / 1.4));
  /** Where the canvas is: `u` from -1 to 1 along the ridge, `v` from 0 at the ridge to 1 at the eave, on the side `s`. */
  const roof = (u: number, v: number, s: number, lift = 0): THREE.Vector3 => {
    const pulled = Math.abs(Math.sin(((u + 1) / 2) * Math.PI * (guys - 1))); // 0 at a guy rope, 1 midway to the next
    const saddle = 0.045 * long * (1 - v) * (1 - u * u) * 0.4;
    const belly = 0.045 * wide * Math.sin(Math.PI * v) * (0.75 + 0.25 * Math.abs(u));
    const out = half * v - 0.05 * wide * v * v * pulled * 0.6;
    const y = THREE.MathUtils.lerp(ridge, eave, v) - saddle - belly + 0.04 * pulled * v + Math.sin(u * 9 + v * 5 + s) * 0.008 * v;
    return new THREE.Vector3((u * long) / 2, y + lift, s * (out + lift * 0.6));
  };
  const sheet = (columns: number, rows: number, spot: (u: number, v: number) => THREE.Vector3): THREE.BufferGeometry => {
    const g = new THREE.PlaneGeometry(1, 1, columns, rows);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const q = spot((i % (columns + 1)) / columns, Math.floor(i / (columns + 1)) / rows);
      pos.setXYZ(i, q.x, q.y, q.z);
    }
    g.computeVertexNormals();
    return g;
  };
  const add = (g: THREE.BufferGeometry, mat: THREE.Material) => p.add(g, mat, at.x, at.y, at.z, 0, turn, 0);
  const placed = (v: THREE.Vector3) => v.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), turn).add(at);
  const beam = (a: THREE.Vector3, b: THREE.Vector3, thick: number, mat: THREE.Material) => p.beam(placed(a), placed(b), thick, mat, true);
  for (const s of [-1, 1]) {
    // (Wound so that the canvas's outside is the front, on both slopes.)
    add(sheet(ACROSS, DOWN, (c, r) => roof((c * 2 - 1) * s, r, s)), cloth);
    // The valance along the eave, and the wall inside it.
    add(sheet(ACROSS * 2, 2, (c, r) => {
      const u = (c * 2 - 1) * s;
      return roof(u, 1, s).add(new THREE.Vector3(0, -0.17 * r * (0.7 + 0.3 * Math.abs(Math.sin(u * guys * 6))), s * 0.015 * Math.sin(u * 40) * r));
    }), cloth);
    add(sheet(ACROSS * 3, 4, (c, r) => {
      const u = (c * 2 - 1) * s;
      const top = roof(u, 0.97, s);
      const fold = Math.sin(u * 31) * 0.02 + Math.sin(u * 13 + 1) * 0.025;
      return new THREE.Vector3(top.x, THREE.MathUtils.lerp(top.y - 0.02, -0.06, r), top.z - s * 0.05 + s * (fold + 0.05) * r);
    }), cloth);
    if (look.cross) {
      const [c, t] = [look.cross / 2, look.cross / 6];
      const slope = Math.hypot(half, ridge - eave);
      const red = canvasCloth(0xb5261f);
      for (const [w, h] of [[c, t], [t, c]]) add(sheet(10, 10, (x, y) => roof(((x * 2 - 1) * s * w * 2) / long, 0.5 + ((y * 2 - 1) * h) / slope, s, 0.012)), red);
    }
    // Guy ropes, and the pegs they're tied to.
    for (let i = 0; i < guys; i++) {
      const u = (i / (guys - 1)) * 2 - 1;
      const from = roof(u, 1, s);
      const peg = new THREE.Vector3(from.x + u * 0.12, 0.04, from.z + s * (0.75 + eave * 0.35));
      beam(from, peg, 0.014, rope);
      beam(peg.clone().add(new THREE.Vector3(0, -0.12, -s * 0.05)), peg.clone().add(new THREE.Vector3(0, 0.1, s * 0.05)), 0.035, pole);
      beam(new THREE.Vector3(from.x, 0, from.z - s * 0.07), from.clone().add(new THREE.Vector3(0, 0.1, -s * 0.03)), 0.045, pole);
    }
  }
  // The ends: canvas hanging in folds from the slopes, shut at one, drawn back to either side at the other.
  for (const e of [-1, 1]) {
    for (const s of [-1, 1]) {
      const open = e > 0 ? 0.42 : 0;
      add(sheet(14, 8, (c, r) => {
        const v = e * s > 0 ? 1 - c : c;
        const top = roof(e * 0.985, v, s);
        const fold = Math.sin(v * 26 + s) * 0.03 * (0.3 + r);
        // (The flap's free edge swings out and back as it comes down.)
        const back = open * (1 - v) * Math.sqrt(r) * half * 1.5;
        return new THREE.Vector3(top.x + e * (fold + back * 0.35), THREE.MathUtils.lerp(top.y, -0.04, r), top.z * (1 - 0.03 * r) + s * back);
      }), cloth);
    }
    const x = (e * long) / 2;
    beam(new THREE.Vector3(x * 0.97, 0, 0), new THREE.Vector3(x * 0.97, ridge + 0.14, 0), 0.07, pole);
    const peg = new THREE.Vector3(x + e * (1 + ridge * 0.45), 0.04, 0);
    beam(new THREE.Vector3(x * 0.99, ridge + 0.02, 0), peg, 0.016, rope);
    beam(peg.clone().add(new THREE.Vector3(-e * 0.05, -0.12, 0)), peg.clone().add(new THREE.Vector3(e * 0.05, 0.12, 0)), 0.035, pole);
  }
}

/** A stretcher on its feet: two poles through a sling of canvas. Along Z, `long` metres of it. */
export function stretcher(p: PartBuilder, x: number, y: number, z: number, long = 2.1): void {
  const pole = timber(0x7a5a38);
  const cloth = canvasCloth(0x8c8562);
  for (const s of [-1, 1]) {
    p.beam(new THREE.Vector3(x + s * 0.28, y + 0.3, z - long / 2 - 0.14), new THREE.Vector3(x + s * 0.28, y + 0.3, z + long / 2 + 0.14), 0.045, pole, true);
    for (const e of [-1, 1]) p.beam(new THREE.Vector3(x + s * 0.28, y, z + e * long * 0.36), new THREE.Vector3(x + s * 0.28, y + 0.3, z + e * long * 0.36), 0.035, pole);
  }
  for (const e of [-1, 1]) p.beam(new THREE.Vector3(x - 0.28, y + 0.19, z + e * long * 0.36), new THREE.Vector3(x + 0.28, y + 0.19, z + e * long * 0.36), 0.03, pole);
  const g = new THREE.PlaneGeometry(0.6, long, 8, 8).rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, 0.32 - 0.07 * Math.cos((pos.getX(i) / 0.6) * Math.PI));
  g.computeVertexNormals();
  p.add(g, cloth, x, y, z);
  // A rolled blanket at the head of it.
  p.add(new THREE.CylinderGeometry(0.09, 0.09, 0.46, 12), canvasCloth(0x6c6250), x, y + 0.36, z - long / 2 + 0.16, 0, 0, Math.PI / 2);
}
