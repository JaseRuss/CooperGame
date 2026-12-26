import * as THREE from 'three';
import { ironwork, timber } from '../look/aged';
import { type PartBuilder, tubeX, tubeZ } from '../utils/modelKit';
import { plastic } from '../utils/plastic';
import { crate, drum } from './stores';

/**
 * The fittings of a tank workshop. Each stands on the floor at (0, 0) against a wall behind it at -X,
 * reaches 1.6 m either way along Z and 1.1 m out from the wall, and turns round for the other wall.
 * Everything's built into `p` through a `Stand`, which knows where that is.
 */
export class Stand {
  private readonly turn: THREE.Quaternion;
  constructor(private readonly p: PartBuilder, private readonly x: number, private readonly z: number, private readonly yaw: number) {
    this.turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  }
  add(g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    this.p.add(g, m, this.x, 0, this.z, 0, this.yaw, 0);
  }
  at(x: number, z: number): [number, number] {
    const v = new THREE.Vector3(x, 0, z).applyQuaternion(this.turn);
    return [this.x + v.x, this.z + v.z];
  }
  get parts(): PartBuilder { return this.p; }
  get facing(): number { return this.yaw; }
}

const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
const rod = (r: number, long: number, sides = 8): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, long, sides);

const WOOD = 0x9a7a4a;
const RED = 0xa82a20;
const looks = () => ({
  wood: timber(WOOD),
  board: timber(0xb9ab8a),
  steel: ironwork(0x7a807a, 0.25),
  dark: ironwork(0x3a3f3e, 0.35),
  red: plastic(RED),
  black: plastic(0x1f2122),
  yellow: plastic(0xe0ac2a),
  cream: plastic(0xd8cfb4),
});

/** A tin toolbox, with its tray lid, catches and handle, on whatever is `y` high. */
function toolbox(s: Stand, x: number, y: number, z: number, turn = 0): void {
  const { red, steel, black } = looks();
  const g = (geo: THREE.BufferGeometry, m: THREE.Material, dx: number, dy: number, dz: number, rx = 0) => s.add(geo.rotateX(rx).translate(dx, dy, dz).rotateY(turn), m, x, y, z);
  g(box(0.36, 0.22, 0.78), red, 0, 0.11, 0);
  g(box(0.38, 0.015, 0.8), black, 0, 0.225, 0);
  g(box(0.36, 0.07, 0.78), red, 0, 0.265, 0);
  g(box(0.2, 0.05, 0.7), red, 0, 0.32, 0);
  for (const dz of [-0.2, 0.2]) {
    g(box(0.02, 0.08, 0.06), steel, 0.19, 0.22, dz);
    g(box(0.03, 0.09, 0.02), steel, 0, 0.38, dz * 0.8);
  }
  g(rod(0.016, 0.36), steel, 0, 0.42, 0, Math.PI / 2);
}

/** Hammers, spanners, screwdrivers and a hacksaw, hung in rows on a board `z` along the wall. */
function tools(s: Stand, face: number): void {
  const { board, wood, steel, red, yellow, black } = looks();
  s.add(box(0.05, 1.45, 3.0), board, face, 2.32, 0);
  for (const y of [1.6, 3.04]) s.add(box(0.07, 0.07, 3.06), wood, face + 0.01, y, 0);
  for (const z of [-1.5, 1.5]) s.add(box(0.07, 1.45, 0.07), wood, face + 0.01, 2.32, z);
  const f = face + 0.06;
  // Spanners, biggest first.
  for (let i = 0; i < 6; i++) {
    const long = 0.52 - i * 0.055;
    const z = -1.32 + i * 0.13;
    s.add(box(0.018, long, 0.035), steel, f, 2.85 - long / 2, z);
    s.add(new THREE.TorusGeometry(0.036, 0.014, 5, 10).rotateY(Math.PI / 2), steel, f, 2.88, z);
    s.add(new THREE.TorusGeometry(0.036, 0.014, 5, 8, 4.4).rotateZ(-1.0).rotateY(Math.PI / 2), steel, f, 2.83 - long, z);
  }
  // Two hammers.
  for (const [z, long] of [[-0.36, 0.55], [-0.08, 0.42]]) {
    s.add(rod(0.022, long, 6), wood, f, 2.72 - long / 2, z);
    s.add(box(0.07, 0.08, 0.2), steel, f, 2.74, z);
  }
  // Screwdrivers.
  for (let i = 0; i < 5; i++) {
    const z = 0.2 + i * 0.12;
    s.add(rod(0.026, 0.16, 7), i % 2 ? yellow : red, f, 2.78, z);
    s.add(rod(0.008, 0.2 + (i % 3) * 0.05, 5), steel, f, 2.6 - (i % 3) * 0.025, z);
  }
  // A hacksaw, a G-clamp and a coil of hose.
  s.add(box(0.02, 0.03, 0.56), steel, f, 2.28, -0.95);
  s.add(box(0.02, 0.02, 0.5), black, f, 2.12, -0.98);
  s.add(box(0.02, 0.17, 0.025), steel, f, 2.2, -1.22);
  s.add(box(0.03, 0.2, 0.09), red, f, 2.2, -0.68);
  s.add(new THREE.TorusGeometry(0.13, 0.025, 5, 12, 4.2).rotateZ(0.9).rotateY(Math.PI / 2), steel, f, 2.12, -0.3);
  s.add(rod(0.014, 0.34, 6), steel, f, 2.0, -0.2);
  for (const r of [0.21, 0.26]) s.add(new THREE.TorusGeometry(r, 0.03, 6, 20).rotateY(Math.PI / 2), r > 0.23 ? black : yellow, f + 0.02, 2.62, 1.12);
}

/** A stout bench with drawers, a vice at one end and the day's work left on it. */
function bench(s: Stand): void {
  const { wood, steel, dark, red } = looks();
  for (let i = 0; i < 4; i++) s.add(box(0.27, 0.09, 3.2), wood, 0.14 + i * 0.275, 1.0, 0);
  s.add(box(0.05, 0.16, 3.1), wood, 1.02, 0.88, 0);
  for (const z of [-1.45, 0, 1.45]) {
    for (const x of [0.12, 0.98]) s.add(box(0.09, 0.96, 0.09), dark, x, 0.48, z);
    s.add(box(0.86, 0.06, 0.06), dark, 0.55, 0.3, z);
  }
  for (let i = 0; i < 3; i++) s.add(box(0.3, 0.03, 3.0), wood, 0.24 + i * 0.32, 0.34, 0);
  for (const z of [-0.95, -0.45]) {
    s.add(box(0.5, 0.2, 0.46), steel, 0.78, 0.84, z);
    s.add(box(0.03, 0.03, 0.16), dark, 1.05, 0.85, z);
  }
  // The vice.
  s.add(box(0.3, 0.07, 0.24), dark, 0.78, 1.08, 1.05);
  s.add(rod(0.1, 0.1, 10), dark, 0.78, 1.16, 1.05);
  s.add(box(0.34, 0.12, 0.16), red, 0.78, 1.25, 1.05);
  for (const x of [0.7, 0.92]) s.add(box(0.07, 0.17, 0.26), steel, x, 1.35, 1.05);
  s.add(tubeX(0.025, 0.4, 8), steel, 1.08, 1.25, 1.05);
  s.add(tubeZ(0.014, 0.014, 0.34, 6), steel, 1.24, 1.25, 1.05);
}

/** A tall roller cabinet of drawers, with a box of more on top, and another beside it. */
function cabinets(s: Stand): void {
  const { red, black, steel, yellow } = looks();
  for (const [z, wide, tall, drawers] of [[-0.8, 1.45, 1.45, 6], [0.72, 1.3, 1.05, 4]]) {
    s.add(box(0.95, tall, wide), red, 0.52, 0.14 + tall / 2, z);
    s.add(box(0.98, 0.05, wide + 0.04), black, 0.52, 0.16 + tall, z);
    for (let i = 0; i < drawers; i++) {
      const step = (tall - 0.1) / drawers;
      const y = 0.2 + step * (i + 0.5);
      s.add(box(0.03, step - 0.03, wide - 0.08), red, 1.0, y, z);
      s.add(box(0.05, 0.03, wide - 0.3), steel, 1.03, y + step * 0.28, z);
      s.add(box(0.005, 0.025, wide - 0.06), black, 1.0, y - step / 2 + 0.002, z);
    }
    for (const x of [0.16, 0.88]) for (const dz of [-1, 1]) s.add(tubeZ(0.07, 0.07, 0.06, 10), black, x, 0.07, z + dz * (wide / 2 - 0.14));
  }
  toolbox(s, 0.6, 1.63, -0.85, 0.12);
  // Oil tins and a funnel on the lower one.
  for (const [x, z, r, h, m] of [[0.4, 0.4, 0.12, 0.3, yellow], [0.42, 0.72, 0.1, 0.24, steel], [0.7, 0.55, 0.09, 0.2, red]] as const) {
    s.add(rod(r, h, 12), m, x, 1.23 + h / 2, z);
    s.add(rod(0.03, 0.05, 8), steel, x, 1.25 + h, z);
  }
  s.add(new THREE.CylinderGeometry(0.13, 0.02, 0.2, 12, 1, true), steel, 0.55, 1.33, 1.08);
}

/** Steel shelving with spares, tins and boxes on it. */
function shelves(s: Stand): void {
  const { dark, steel, yellow, black, cream } = looks();
  for (const x of [0.1, 0.96]) for (const z of [-1.5, 0, 1.5]) s.add(box(0.06, 2.6, 0.06), dark, x, 1.3, z);
  for (const y of [0.25, 1.05, 1.8, 2.55]) s.add(box(0.92, 0.04, 3.06), steel, 0.53, y, 0);
  const wood = (x: number, y: number, z: number, w: number, h: number, d: number, which: number) => {
    const [px, pz] = s.at(x, z);
    crate(s.parts, px, y, pz, w, h, d, s.facing, which);
  };
  wood(0.5, 0.27, -0.95, 0.7, 0.55, 0.9, 1);
  wood(0.5, 1.07, 0.9, 0.7, 0.5, 0.95, 3);
  const [dx, dz] = s.at(0.5, 0.62);
  drum(s.parts, dx, 0.27, dz, 0.68, 0x5c6b3a);
  for (let i = 0; i < 5; i++) s.add(rod(0.12, 0.26, 12), [yellow, cream, black, steel, cream][i], 0.68 - (i % 2) * 0.24, 1.2, -1.25 + i * 0.27);
  // Track links on one shelf, road wheels leaning on another.
  for (let i = 0; i < 9; i++) s.add(box(0.5, 0.09, 0.2), dark, 0.52, 1.87 + (i % 3) * 0.1, -1.2 + Math.floor(i / 3) * 0.26);
  for (const z of [0.5, 0.95]) {
    s.add(tubeX(0.31, 0.12, 18), black, 0.5, 2.13, z);
    s.add(tubeX(0.17, 0.15, 12), steel, 0.5, 2.13, z);
  }
  for (const z of [-0.9, 0.1, 0.85]) s.add(box(0.55, 0.26, 0.6), z > 0.5 ? dark : cream, 0.5, 2.7, z);
}

/** An engine up on a stand, with its fan and pipes showing. */
function engine(s: Stand): void {
  const { dark, steel, red, black } = looks();
  for (const z of [-0.85, 0.85]) {
    s.add(box(1.0, 0.1, 0.12), red, 0.55, 0.1, z);
    for (const x of [0.2, 0.9]) s.add(box(0.1, 0.65, 0.1), red, x, 0.42, z);
    s.add(box(0.85, 0.08, 0.1), red, 0.55, 0.74, z);
  }
  for (const x of [0.2, 0.9]) s.add(box(0.08, 0.08, 1.7), red, x, 0.13, 0);
  s.add(box(0.56, 0.44, 1.5), dark, 0.55, 1.0, 0);
  s.add(box(0.36, 0.16, 1.2), dark, 0.55, 0.72, 0);
  for (const tilt of [-1, 1]) {
    s.add(box(0.24, 0.4, 1.36), steel, 0.55 + tilt * 0.24, 1.36, 0, 0, 0, -tilt * 0.6);
    s.add(box(0.27, 0.07, 1.3), dark, 0.55 + tilt * 0.38, 1.56, 0, 0, 0, -tilt * 0.6);
    for (let i = 0; i < 4; i++) s.add(rod(0.05, 0.3, 7), steel, 0.55 + tilt * 0.47, 1.24, -0.5 + i * 0.33, 0, 0, tilt * 1.1);
    s.add(tubeZ(0.065, 0.065, 1.3, 9), dark, 0.55 + tilt * 0.6, 1.14, 0);
  }
  s.add(rod(0.16, 0.2, 14), black, 0.55, 1.62, 0.2);
  for (const [r, y] of [[0.17, 0.92], [0.1, 1.2]]) s.add(tubeZ(r, r, 0.08, 16), steel, 0.55, y, 0.82);
  for (let i = 0; i < 6; i++) s.add(box(0.1, 0.34, 0.02).translate(0, 0.2, 0).rotateY(0.5).rotateZ((i / 6) * Math.PI * 2), steel, 0.55, 1.2, 0.93);
}

/** Fits out one side of a bay. `wall` is the x of the inside of the wall, `z` where each fitting goes (the ones nearer the gate and further from it are different). */
export function fitOut(p: PartBuilder, wall: number, z: number, which: number): void {
  const s = new Stand(p, wall, z, wall < 0 ? 0 : Math.PI);
  if (which === 0) {
    bench(s);
    toolbox(s, 0.5, 1.045, -0.3, 0.2);
    tools(s, 0.06);
  } else if (which === 1) {
    cabinets(s);
    tools(s, 0.06);
  } else if (which === 2) {
    shelves(s);
  } else {
    engine(s);
    tools(s, 0.06);
  }
}
