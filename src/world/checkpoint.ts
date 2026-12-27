import * as THREE from 'three';
import { canvasCloth, ironwork, masonry, timber } from '../look/aged';
import { PartBuilder } from '../utils/modelKit';
import { plastic, shade } from '../utils/plastic';
import { corrugatedSheet } from './yard';

/** Adds things to `p` in a frame of their own, standing at (x, y, z) and turned `yaw` about Y. */
export function framed(p: PartBuilder, x: number, y: number, z: number, yaw: number) {
  const frame = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  const m = new THREE.Matrix4();
  const e = new THREE.Euler();
  return (g: THREE.BufferGeometry, mat: THREE.Material, px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0) =>
    p.addMatrix(g, mat, m.makeRotationFromEuler(e.set(rx, ry, rz)).setPosition(px, py, pz).premultiply(frame));
}

/** Half of the outline of a concrete road barrier: how far out it is, and how high up. */
const PROFILE: [number, number][] = [[0.36, 0], [0.36, 0.09], [0.345, 0.11], [0.2, 0.38], [0.125, 0.97], [0.1, 1]];

/** A cast-concrete road barrier `long` metres along X, 1 m tall: a splayed foot, slots for a forklift, lifting eyes, and hazard stripes along the top. */
export function roadBarrier(p: PartBuilder, x: number, y: number, z: number, yaw: number, long = 1.9): void {
  const put = framed(p, x, y, z, yaw);
  const concrete = masonry(0xb4b1a8);
  const outline = new THREE.Shape([...PROFILE.map(([u, v]) => new THREE.Vector2(u, v)), ...[...PROFILE].reverse().map(([u, v]) => new THREE.Vector2(-u, v))]);
  put(new THREE.ExtrudeGeometry(outline, { depth: long, bevelEnabled: false }).translate(0, 0, -long / 2).rotateY(Math.PI / 2), concrete);
  const shadow = plastic(0x1d1d1b);
  for (const s of [-1, 1]) {
    put(new THREE.BoxGeometry(0.3, 0.075, 0.724), shadow, s * long * 0.26, 0.036, 0);
    put(new THREE.TorusGeometry(0.05, 0.011, 6, 12, Math.PI), ironwork(0x5a5148, 1), s * long * 0.3, 0.99, 0);
  }
  // Slanting stripes, painted on both faces and lined up across the top.
  const paint = [plastic(0xe0ab1c), plastic(0x24241f)];
  const outAt = (v: number) => 0.2 + ((v - 0.38) / 0.59) * (0.125 - 0.2) + 0.004;
  const bands = Math.round(long / 0.24);
  const wide = long / bands;
  const lean = 0.16;
  for (let i = -1; i <= bands; i++) for (const s of [-1, 1]) {
    const at = (t: number) => THREE.MathUtils.clamp(-long / 2 + t, -long / 2, long / 2);
    const u0 = i * wide;
    const corners = [[at(u0), 0.7], [at(u0 + wide), 0.7], [at(u0 + wide + lean), 0.965], [at(u0 + lean), 0.965]];
    if (corners[1][0] - corners[0][0] < 0.01 && corners[2][0] - corners[3][0] < 0.01) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(([a, v]) => [a, v, s * outAt(v)]), 3));
    g.setIndex(s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
    g.computeVertexNormals();
    put(g, paint[(i + 2) % 2]);
  }
}

/** A sentry box, 1.3 m square and 2.3 m to its eaves, its doorway facing +Z: boarded walls on a frame, a slot to look out of on each side, and a tin roof. */
export function sentryBox(p: PartBuilder, x: number, y: number, z: number, yaw: number, color: number): void {
  const put = framed(p, x, y, z, yaw);
  const board = timber(color);
  const post = timber(shade(color, 0.72));
  const W = 1.3;
  const H = 2.25;
  const half = W / 2;
  // The three walls, board by board; the side ones have a slot.
  const board1 = (s: number, from: number, to: number, side: number) => {
    const g = new THREE.BoxGeometry(0.152, to - from, 0.025);
    if (side === 0) put(g, board, s, (from + to) / 2, -half + 0.02);
    else put(g, board, side * (half - 0.02), (from + to) / 2, s, 0, Math.PI / 2);
  };
  for (let i = 0; i < 8; i++) {
    const s = (i - 3.5) * 0.158;
    board1(s, 0.08, H, 0);
    for (const side of [-1, 1]) {
      const slot = Math.abs(s) < 0.32;
      board1(s, 0.08, slot ? 1.32 : H, side);
      if (slot) board1(s, 1.72, H, side);
    }
  }
  // The frame: corner posts, rails, a sill under each slot, and the doorway's header.
  for (const a of [-1, 1]) for (const b of [-1, 1]) put(new THREE.BoxGeometry(0.075, H + 0.06, 0.075), post, a * (half - 0.02), H / 2 + 0.03, b * (half - 0.02));
  for (const a of [-1, 1]) {
    put(new THREE.BoxGeometry(0.11, 0.05, 0.74), post, a * (half + 0.01), 1.3, 0);
    put(new THREE.BoxGeometry(0.05, 0.06, 0.74), post, a * (half + 0.005), 1.74, 0);
    put(new THREE.BoxGeometry(0.06, 0.08, W), post, a * (half - 0.02), H, 0);
    put(new THREE.BoxGeometry(W, 0.08, 0.06), post, 0, H, a * (half - 0.02));
    put(new THREE.BoxGeometry(0.14, H - 0.1, 0.03), board, a * (half - 0.13), H / 2, half - 0.02);
  }
  put(new THREE.BoxGeometry(W - 0.1, 0.2, 0.03), board, 0, H - 0.14, half - 0.02);
  put(new THREE.BoxGeometry(W + 0.08, 0.08, W + 0.08), post, 0, 0.04, 0);
  // A canvas blind rolled up over the door.
  put(new THREE.CylinderGeometry(0.055, 0.055, 0.86, 10).rotateZ(Math.PI / 2), canvasCloth(shade(color, 0.85)), 0, H - 0.29, half + 0.02);
  // Tin, pitched both ways from a ridge along X.
  const tin = ironwork(shade(color, 0.62), 0.9);
  const slope = 0.95;
  const pitch = 0.42;
  for (const s of [-1, 1]) {
    const sheet = corrugatedSheet(W + 0.44, slope, 0.12);
    put(sheet, tin, 0, H + 0.42 - Math.sin(pitch) * slope, s * Math.cos(pitch) * slope, -s * (Math.PI / 2 - pitch), s > 0 ? 0 : Math.PI, 0);
    // (Boarded underneath.)
    put(new THREE.BoxGeometry(W + 0.4, 0.015, slope - 0.04), post, 0, H + 0.395 - Math.sin(pitch) * slope * 0.5, s * Math.cos(pitch) * slope * 0.5, s * pitch, 0, 0);
  }
  const gable = new THREE.Shape([new THREE.Vector2(-half, 0), new THREE.Vector2(half, 0), new THREE.Vector2(0, 0.31)]);
  for (const s of [-1, 1]) put(new THREE.ExtrudeGeometry(gable, { depth: 0.025, bevelEnabled: false }), board, s * (half - 0.03), H + 0.04, 0, 0, (s * Math.PI) / 2, 0);
  put(new THREE.CylinderGeometry(0.035, 0.035, W + 0.46, 8).rotateZ(Math.PI / 2), tin, 0, H + 0.43, 0);
}
