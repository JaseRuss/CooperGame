import * as THREE from 'three';
import type { PartBuilder } from '../../utils/modelKit';
import { P, ball, box, built, cyl, glow, panel, shade, signTexture, v3 } from './kit';
import { sideways } from '../../utils/shapes';

const TYRE = 0x1d1e21;
const CHROME = 0xd6dbe2;
const WINDOW = 0x1b2831;

/** A road wheel, axle along X: a tyre with a rounded shoulder, a painted rim and a hubcap on each side. */
export function roadWheel(p: PartBuilder, x: number, y: number, z: number, r: number, wide: number, hub = CHROME): void {
  const h = wide / 2;
  const tyre = new THREE.LatheGeometry([[r * 0.6, -h * 0.8], [r * 0.9, -h], [r * 0.98, -h * 0.75], [r, -h * 0.4], [r, h * 0.4], [r * 0.98, h * 0.75], [r * 0.9, h], [r * 0.6, h * 0.8]].map(([a, b]) => new THREE.Vector2(a, b)), 28).rotateZ(Math.PI / 2);
  p.add(tyre, P(TYRE), x, y, z);
  p.add(cyl(r * 0.62, r * 0.62, wide * 0.78, 24).rotateZ(Math.PI / 2), P(0xc9ced6), x, y, z);
  for (const s of [-1, 1]) p.add(ball(r * 0.34, 16, 8), P(hub), x + s * h * 0.74, y, z, 0, 0, 0, 0.42, 1, 1);
}

/** Cuts an arch for a wheel at `z` into the bottom edge of a side view that's being drawn toward -z. */
function arch(shape: THREE.Shape, z: number, y: number, r: number): void {
  shape.lineTo(z + r, y);
  shape.absarc(z, y, r, 0, Math.PI, false);
}

export type CarKind = 'saloon' | 'estate' | 'hatch' | 'taxi' | 'pickup';

/** A toy car 4 m long, nose toward -Z, with its windows, lamps, bumpers and doors. */
export function toyCar(color: number, kind: CarKind = 'saloon'): THREE.Group {
  return built((p) => {
    const body = P(color);
    const seam = P(shade(color, 0.42));
    const chrome = P(CHROME);
    const glass = P(WINDOW);
    const side = new THREE.Shape();
    side.moveTo(-1.98, 0.42);
    side.lineTo(-2.0, 0.78);
    side.quadraticCurveTo(-1.98, 0.98, -1.76, 1.02);
    side.lineTo(-0.9, 1.13);
    side.lineTo(1.75, 1.13);
    side.quadraticCurveTo(1.98, 1.1, 2.0, 0.86);
    side.lineTo(1.98, 0.42);
    arch(side, 1.25, 0.42, 0.5);
    arch(side, -1.25, 0.42, 0.5);
    side.closePath();
    p.add(sideways(side, 1.94, 0.12), body);
    // The cabin: glass all round, a roof over it, and pillars between.
    const back = { saloon: [1.45, 0.75], taxi: [1.45, 0.75], estate: [1.92, 1.6], hatch: [1.75, 1.0], pickup: [0.45, 0.3] }[kind];
    const cabin = new THREE.Shape([new THREE.Vector2(-0.92, 1.08), new THREE.Vector2(-0.3, 1.82), new THREE.Vector2(back[1], 1.82), new THREE.Vector2(back[0], 1.08)]);
    p.add(sideways(cabin, 1.6, 0.05), glass);
    const roof = new THREE.Shape();
    roof.moveTo(-0.4, 1.76);
    roof.quadraticCurveTo(-0.3, 1.9, 0, 1.92);
    roof.lineTo(back[1] - 0.25, 1.92);
    roof.quadraticCurveTo(back[1] + 0.05, 1.9, back[1] + 0.1, 1.76);
    roof.closePath();
    p.add(sideways(roof, 1.66, 0.06), body);
    for (const s of [-1, 1]) {
      const x = s * 0.78;
      p.beam(v3(x, 1.1, -0.94), v3(x, 1.8, -0.33), 0.09, body);
      p.beam(v3(x, 1.1, back[0] + 0.01), v3(x, 1.8, back[1] + 0.03), 0.12, body);
      if (kind !== 'pickup') p.beam(v3(x, 1.1, 0.42), v3(x, 1.8, 0.36), 0.08, body);
      // Doors, handles, a rubbing strip and a mirror.
      for (const z of kind === 'pickup' ? [-0.68, 0.42] : [-0.68, 0.42, 1.0]) p.add(new THREE.BoxGeometry(0.02, 0.56, 0.018), seam, s * 0.965, 0.8, z);
      for (const z of kind === 'pickup' ? [0.26] : [0.24, 0.84]) p.add(box(0.05, 0.05, 0.17), chrome, s * 0.985, 0.98, z);
      p.add(box(0.03, 0.05, 1.5), chrome, s * 0.975, 0.62, 0);
      p.add(box(0.2, 0.14, 0.08), body, s * 1.03, 1.2, -0.72);
      // Lamps, front and back.
      p.add(cyl(0.17, 0.17, 0.08, 20).rotateX(Math.PI / 2), chrome, s * 0.66, 0.8, -1.99);
      p.add(ball(0.14, 18, 10), glow(0xfff3c0, 0.8), s * 0.66, 0.8, -2.02, 0, 0, 0, 1, 1, 0.3);
      p.add(box(0.26, 0.13, 0.05), glow(0xff3a2a, 0.35), s * 0.72, 0.86, 1.99);
      p.add(box(0.14, 0.07, 0.05), P(0xf09a2a), s * 0.78, 0.6, -1.99);
      for (const z of [-1.25, 1.25]) roadWheel(p, s * 0.86, 0.42, z, 0.42, 0.28);
    }
    // Wheel wells, bumpers, grille, number plates and wipers.
    for (const z of [-1.25, 1.25]) p.add(box(1.5, 0.6, 0.98), P(0x15161a), 0, 0.62, z);
    for (const z of [-2.06, 2.06]) p.add(box(1.92, 0.13, 0.13), chrome, 0, 0.5, z);
    p.add(box(0.8, 0.24, 0.04), P(0x15161a), 0, 0.79, -2.0);
    for (let i = 0; i < 4; i++) p.add(box(0.76, 0.025, 0.05), chrome, 0, 0.71 + i * 0.055, -2.01);
    p.add(box(0.52, 0.13, 0.03), P(0xf4f2ea), 0, 0.5, -2.14);
    p.add(box(0.52, 0.13, 0.03), P(0xffd23a), 0, 0.5, 2.14);
    if (kind === 'taxi') {
      p.add(box(0.7, 0.2, 0.24), glow(0xffe9a0, 0.9), 0, 2.02, 0.1);
      for (let i = 0; i < 12; i++) for (const s of [-1, 1]) p.add(new THREE.BoxGeometry(0.02, 0.07, 0.1), P(i % 2 ? 0x15161a : 0xf4f2ea), s * 0.973, 0.72, -0.62 + i * 0.1);
    }
    if (kind === 'estate') {
      // A roof rack, packed for a very long journey.
      for (const s of [-1, 1]) p.add(box(0.05, 0.05, 1.5), chrome, s * 0.62, 2.02, 0.65);
      p.add(box(0.95, 0.34, 0.6), P(0x8a5426), -0.05, 2.2, 0.35, 0, 0.12, 0);
      p.add(box(0.7, 0.26, 0.5), P(0x2aa8a0), 0.08, 2.16, 1.05, 0, -0.2, 0);
      p.add(cyl(0.14, 0.14, 1.1, 16).rotateZ(Math.PI / 2), P(0xe0503f), 0, 2.5, 0.35, 0, 0.1, 0);
    }
    if (kind === 'pickup') {
      // An open back with a load of hay for whoever's at the front of the queue.
      p.add(box(1.6, 0.06, 1.25), P(0x2a2c31), 0, 1.13, 1.18);
      for (const s of [-1, 1]) p.add(box(0.12, 0.28, 1.4), body, s * 0.87, 1.24, 1.2);
      p.add(box(1.8, 0.28, 0.12), body, 0, 1.24, 1.87);
      for (let i = 0; i < 3; i++) p.add(cyl(0.3, 0.3, 0.95, 20).rotateZ(Math.PI / 2), P(0xe2c25a), 0, 1.4 + (i === 2 ? 0.46 : 0), i === 2 ? 1.18 : 0.9 + i * 0.58);
    }
  });
}

/** A single-decker bus 9 m long, nose toward -Z and standing on y 0. `route` goes on the front. */
export function bus(color: number, route: string): THREE.Group {
  const g = built((p) => {
    const body = P(color);
    const cream = P(0xfbf3e0);
    const glass = P(WINDOW);
    const chrome = P(CHROME);
    const side = new THREE.Shape();
    side.moveTo(-4.5, 0.45);
    side.lineTo(-4.5, 2.7);
    side.quadraticCurveTo(-4.45, 3.2, -3.9, 3.22);
    side.lineTo(4.1, 3.22);
    side.quadraticCurveTo(4.5, 3.18, 4.5, 2.75);
    side.lineTo(4.5, 0.45);
    arch(side, 2.9, 0.45, 0.68);
    arch(side, -2.9, 0.45, 0.68);
    side.closePath();
    p.add(sideways(side, 2.6, 0.16), body);
    for (const z of [-2.9, 2.9]) {
      p.add(box(2.3, 0.8, 1.34), P(0x15161a), 0, 0.72, z);
      for (const s of [-1, 1]) roadWheel(p, s * 1.13, 0.56, z, 0.56, 0.34);
    }
    // Cream round the windows, the windows, and the bars between them.
    p.add(box(2.64, 1.24, 8.5), cream, 0, 2.2, 0);
    p.add(box(2.66, 0.96, 8.2), glass, 0, 2.22, 0);
    for (let i = 0; i <= 6; i++) p.add(box(2.69, 1.0, 0.11), cream, 0, 2.22, -3.6 + i * 1.23);
    p.add(box(2.64, 0.07, 8.9), chrome, 0, 1.5, 0);
    p.add(box(2.64, 0.07, 8.9), chrome, 0, 0.95, 0);
    // The windscreen in two halves, and the back window.
    for (const s of [-1, 1]) p.add(box(1.08, 1.05, 0.08), glass, s * 0.58, 2.1, -4.5);
    p.add(box(1.7, 0.75, 0.08), glass, 0, 2.3, 4.5);
    p.add(box(1.8, 0.4, 0.1), P(0x15161a), 0, 2.92, -4.44);
    // The door, folded shut.
    p.add(box(0.05, 2.0, 0.95), P(shade(color, 0.6)), 1.3, 1.55, -4.0 + 0.35);
    for (const o of [-0.23, 0.23]) p.add(box(0.05, 1.5, 0.36), glass, 1.33, 1.7, -3.65 + o);
    // Lamps, bumpers, a grille.
    for (const s of [-1, 1]) {
      p.add(cyl(0.2, 0.2, 0.1, 20).rotateX(Math.PI / 2), chrome, s * 0.92, 0.95, -4.5);
      p.add(ball(0.17, 18, 10), glow(0xfff3c0, 0.8), s * 0.92, 0.95, -4.54, 0, 0, 0, 1, 1, 0.3);
      p.add(box(0.2, 0.34, 0.06), glow(0xff3a2a, 0.35), s * 1.0, 1.1, 4.5);
    }
    for (const z of [-4.56, 4.56]) p.add(box(2.5, 0.2, 0.18), chrome, 0, 0.5, z);
    for (let i = 0; i < 5; i++) p.add(box(1.1, 0.04, 0.06), chrome, 0, 0.78 + i * 0.09, -4.51);
    for (const z of [-2.4, 0, 2.4]) p.add(box(0.8, 0.1, 0.8), cream, 0, 3.25, z);
  });
  const blind = panel(signTexture([route], 1.7, 0.34, { bg: '#15161a', fg: '#ffd24a', border: '#15161a' }), 1.7, 0.34, true);
  blind.position.set(0, 2.92, -4.5);
  blind.rotation.y = Math.PI;
  g.add(blind);
  return g;
}

/** An ice cream van 10.6 m long, nose toward -Z: pink below, cream above, open for business on its +X side. */
export function iceVan(): THREE.Group {
  const g = built((p) => {
    const pink = P(0xf58fb8);
    const cream = P(0xfdf3e3);
    const glass = P(WINDOW);
    const chrome = P(CHROME);
    const low = new THREE.Shape();
    low.moveTo(-6.3, 0.55);
    low.lineTo(-6.4, 1.3);
    low.quadraticCurveTo(-6.4, 1.95, -6.05, 2.0);
    low.lineTo(4.3, 2.0);
    low.lineTo(4.3, 0.55);
    arch(low, 2.8, 0.55, 0.95);
    arch(low, -4.6, 0.55, 0.95);
    low.closePath();
    p.add(sideways(low, 4.2, 0.18), pink);
    const high = new THREE.Shape();
    high.moveTo(-6.05, 1.95);
    high.lineTo(-5.25, 3.7);
    high.quadraticCurveTo(-5.0, 4.2, -4.3, 4.22);
    high.lineTo(3.9, 4.22);
    high.quadraticCurveTo(4.3, 4.2, 4.3, 3.8);
    high.lineTo(4.3, 1.95);
    high.closePath();
    p.add(sideways(high, 4.12, 0.2), cream);
    p.add(box(4.26, 0.1, 10.5), chrome, 0, 2.0, -0.95);
    for (const z of [-4.6, 2.8]) {
      p.add(box(3.7, 1.1, 1.86), P(0x15161a), 0, 0.95, z);
      for (const s of [-1, 1]) roadWheel(p, s * 1.82, 0.78, z, 0.78, 0.44, 0xf58fb8);
    }
    // The windscreen, lying on the slope, with a wiper; and the cab's side windows and doors.
    const lean = Math.atan2(0.8, 1.75);
    for (const s of [-1, 1]) p.add(box(1.7, 1.42, 0.06), glass, s * 0.89, 2.85, -5.66, lean, 0, 0);
    for (const s of [-1, 1]) {
      const pane = new THREE.Shape([new THREE.Vector2(-5.5, 2.2), new THREE.Vector2(-5.0, 3.35), new THREE.Vector2(-3.6, 3.35), new THREE.Vector2(-3.6, 2.2)]);
      p.add(sideways(pane, 0.06, 0.02), glass, s * 2.06, 0, 0);
      p.add(new THREE.BoxGeometry(0.02, 1.9, 0.03), P(0xb8628a), s * 2.105, 1.35, -3.45);
      p.add(box(0.06, 0.1, 0.34), chrome, s * 2.13, 1.72, -3.85);
      p.add(box(0.34, 0.5, 0.12), cream, s * 2.35, 2.55, -5.3);
      p.add(cyl(0.32, 0.32, 0.12, 24).rotateX(Math.PI / 2), chrome, s * 1.45, 1.35, -6.36);
      p.add(ball(0.27, 20, 10), glow(0xfff3c0, 1), s * 1.45, 1.35, -6.42, 0, 0, 0, 1, 1, 0.3);
      p.add(box(0.3, 0.5, 0.08), glow(0xff3a2a, 0.4), s * 1.7, 1.3, 4.3);
    }
    for (const z of [-6.46, 4.4]) p.add(box(4.1, 0.24, 0.24), chrome, 0, 0.62, z);
    for (let i = 0; i < 4; i++) p.add(box(1.7, 0.06, 0.08), chrome, 0, 1.12 + i * 0.13, -6.4);
    // The hatch: a lit inside with tubs of ice cream on the counter, under a striped awning.
    p.add(box(0.12, 1.5, 3.7), P(0x6a4a5a), 2.05, 2.86, 0.6);
    p.add(new THREE.PlaneGeometry(3.5, 1.32).rotateY(Math.PI / 2), glow(0xffe2b8, 0.35), 2.12, 2.86, 0.6);
    for (const y of [2.16, 3.58]) p.add(box(0.16, 0.12, 3.9), cream, 2.1, y, 0.6);
    for (const z of [-1.3, 2.5]) p.add(box(0.16, 1.5, 0.12), cream, 2.1, 2.86, z);
    p.add(box(0.85, 0.1, 3.9), chrome, 2.45, 2.12, 0.6);
    const scoops = [0xf7a8c8, 0xfff0c8, 0x8a5426, 0xa8e0b0, 0xb0c8ff];
    scoops.forEach((c, i) => {
      p.add(cyl(0.24, 0.2, 0.3, 20), P(0xf4f2ea), 2.5, 2.32, -0.7 + i * 0.66);
      p.add(ball(0.23, 18, 12), P(c), 2.5, 2.5, -0.7 + i * 0.66);
    });
    for (let i = 0; i < 10; i++) {
      p.add(box(1.1, 0.06, 0.39), P(i % 2 ? 0xfdf3e3 : 0xe8407a), 2.52, 3.66, -1.15 + i * 0.39, 0, 0, -0.42);
      p.add(cyl(0.195, 0.195, 0.07, 16).rotateZ(Math.PI / 2), P(i % 2 ? 0xfdf3e3 : 0xe8407a), 3.02, 3.43, -1.15 + i * 0.39);
    }
    // Sprinkles all over the cream.
    const colors = [0xe8407a, 0x3a9ae8, 0xffd23a, 0x5ac04a];
    for (let i = 0; i < 46; i++) {
      const s = i % 2 ? -1 : 1;
      const z = -3.0 + ((i * 0.618) % 1) * 7;
      const y = 2.3 + ((i * 0.377) % 1) * 1.6;
      if (s > 0 && z > -1.7 && z < 2.9) continue;
      p.add(new THREE.CapsuleGeometry(0.045, 0.2, 3, 8), P(colors[i % 4]), s * 2.07, y, z, i * 1.3, 0, 0, 0.6, 1, 1);
    }
  });
  return g;
}
