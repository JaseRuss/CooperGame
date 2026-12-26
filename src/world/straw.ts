import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { sacking, straw } from '../look/aged';
import type { PartBuilder } from '../utils/modelKit';
import { shade } from '../utils/plastic';
import { cord } from '../utils/shapes';

/** Straw and hay: square bales, round ones, and heaps, with stalks coming loose all over. */

export const STRAW = 0xc9ad66;
const TWINE = 0x8a6f42;

/** Something different for each `n`, 0 to 1. */
const odd = (n: number): number => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Moves every point of a shape, and shades it smoothly afterwards, with no seams where its faces met. */
function reshaped(raw: THREE.BufferGeometry, move: (v: THREE.Vector3) => void): THREE.BufferGeometry {
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const g = mergeVertices(raw);
  const at = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) {
    move(v.fromBufferAttribute(at, i));
    at.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

const UP = new THREE.Vector3(0, 1, 0);
const stalk = new THREE.CylinderGeometry(0.007, 0.009, 1, 3, 1, true).translate(0, 0.35, 0);

/** Adds loose stalks, `n` of them; `lay` says where each one starts and which way it points, given four odd numbers. */
function stalks(p: PartBuilder, n: number, seed: number, color: number, place: THREE.Matrix4, long: number, lay: (i: number, odds: number[], from: THREE.Vector3, way: THREE.Vector3) => void): void {
  // (Every colour's something more to draw, so half of them are the same as what they stick out of.)
  const mats = [straw(color), straw(shade(color, 1.15))];
  const from = new THREE.Vector3();
  const way = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    const k = i + seed * 211;
    lay(i, [odd(k + 0.31), odd(k + 0.57), odd(k + 0.83), odd(k + 0.11), odd(k + 0.47)], from, way);
    turn.setFromUnitVectors(UP, way.normalize());
    p.addMatrix(stalk, mats[i % 2], new THREE.Matrix4().compose(from, turn, new THREE.Vector3(1, long * (0.6 + 0.9 * odd(k)), 1)).premultiply(place));
  }
}

/** Where the twine goes round a square bale, either side of its middle. */
const TWINE_Z = 0.3;
const kept = new Map<string, THREE.BufferGeometry>();
const keep = (key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry => {
  let g = kept.get(key);
  if (!g) kept.set(key, (g = make()));
  return g;
};

/** Pressed in slices, each a bit prouder or shallower than the next, and nipped in by the twine. */
function baleShape(seed: number, fine: boolean): THREE.BufferGeometry {
  const [hx, hy, hz, r] = [1.2, 0.6, 0.6, 0.13];
  const SLICES = 13;
  const core = new THREE.Vector3();
  const out = new THREE.Vector3();
  return reshaped(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2, SLICES * 3, 12, fine ? 24 : 12), (v) => {
    core.set(THREE.MathUtils.clamp(v.x, r - hx, hx - r), THREE.MathUtils.clamp(v.y, r - hy, hy - r), THREE.MathUtils.clamp(v.z, r - hz, hz - r));
    out.copy(v).sub(core).normalize();
    // The slices only show round the sides; the cut ends are just lumpy.
    const along = ((v.x / hx) * 0.5 + 0.5) * SLICES + 0.14 * Math.sin(v.y * 4 + seed * 3) + 0.14 * Math.sin(v.z * 5 + seed);
    const slice = Math.floor(along);
    const inIt = along - slice;
    let proud = (1 - Math.abs(out.x)) * (0.05 * odd(slice + seed * 17) - 0.045 * Math.exp(-Math.min(inIt, 1 - inIt) * 9));
    proud += 0.022 * Math.sin(v.x * 7 + v.z * 9 + seed) * Math.sin(v.y * 8 - v.z * 5 + seed * 2);
    // The twine runs the long way round: over the top, down the ends and back underneath.
    // (There are twelve points across the bale, or twice that, so that some of them are right under it.)
    const pull = Math.exp(-(((Math.abs(v.z) - TWINE_Z) / 0.055) ** 2)) * (1 - Math.abs(out.z));
    proud += (-0.045 - 0.015 * Math.abs(out.x) - proud) * pull;
    v.copy(core).addScaledVector(out, r - 0.02 + proud);
    v.y = Math.max(v.y, -hy);
  });
}

/**
 * A square bale standing at (x, z): 2.4 m long, which is along x until it's turned, and 1.2 m high and deep.
 * One of another `size` can stand on others, at `y`. `loose` is how many stalks are coming out of it.
 */
export function strawBale(p: PartBuilder, x: number, z: number, yaw: number, { color = STRAW, y = 0, size = [2.4, 1.2, 1.2], loose = 150 } = {}): void {
  const which = Math.floor(odd(x * 1.7 + z * 3.1 + y * 7.3) * 3);
  const place = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y + size[1] / 2, z).scale(new THREE.Vector3(size[0] / 2.4, size[1] / 1.2, size[2] / 1.2));
  p.addMatrix(keep(`square${which}${loose > 100}`, () => baleShape(which + 1, loose > 100)), straw(color), place);
  for (const s of [-1, 1]) {
    p.addMatrix(
      keep(`twine${s}`, () => {
        const loop: number[][] = [];
        for (let i = 0; i <= 40; i++) {
          // Round an oblong with rounded corners, just proud of the groove it's pulled into.
          const [c, d] = [Math.cos((i / 40) * Math.PI * 2), Math.sin((i / 40) * Math.PI * 2)];
          const k = (Math.abs(c) ** 7 + Math.abs(d) ** 7) ** (-1 / 7);
          loop.push([c * k * 1.13, d * k * 0.55, s * TWINE_Z]);
        }
        return cord(loop, 0.016, 80, 6);
      }),
      sacking(TWINE),
      place,
    );
  }
  stalks(p, loose, which, color, place, 0.17, (i, [a, b, c, d, e], from, way) => {
    if (y || i < loose * 0.7) {
      const face = i % 5;
      if (face < 2) from.set((a - 0.5) * 2.3, (b - 0.5) * 1.1, face ? 0.57 : -0.57);
      else if (face < 4) from.set(face === 2 ? 1.16 : -1.16, (a - 0.5) * 1.1, (b - 0.5) * 1.1);
      else from.set((a - 0.5) * 2.3, 0.57, (b - 0.5) * 1.1);
      way.set(face === 2 ? 0.55 : face === 3 ? -0.55 : 0, face === 4 ? 0.55 : 0, face === 1 ? 0.55 : face === 0 ? -0.55 : 0);
      way.add(new THREE.Vector3((c - 0.5) * 2, (d - 0.6) * 1.2, (e - 0.5) * 1.2));
    } else {
      // What's dropped off round about.
      const round = c * Math.PI * 2;
      from.set(Math.cos(round) * (1.3 + a * 0.55), -0.588, Math.sin(round) * (0.72 + a * 0.55));
      way.set(Math.cos(b * 9), 0.01, Math.sin(b * 9));
    }
  });
}

/** A round bale lying on its side at (x, z), its ends facing along x until it's turned: 1.8 m high and 1.3 m wide. */
export function roundBale(p: PartBuilder, x: number, z: number, yaw: number, color = STRAW): void {
  const [R, W] = [0.9, 0.65];
  const place = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, R - 0.05, z);
  const shape = keep('round', () => {
    const profile = [[0.001, -W + 0.05]];
    for (let i = 1; i <= 14; i++) profile.push([(i / 14) * (R - 0.09), -W + 0.03]);
    profile.push([R - 0.04, -W + 0.05], [R - 0.01, -W + 0.1]);
    for (let i = 1; i < 8; i++) profile.push([R, -W + 0.1 + (i / 8) * (2 * W - 0.2)]);
    const other = profile.slice(0, 17).map(([r, y]) => [r, -y]).reverse();
    const pts = [...profile, ...other].map(([r, y]) => new THREE.Vector2(r, y));
    return reshaped(new THREE.LatheGeometry(pts, 36).rotateZ(Math.PI / 2), (v) => {
      const r = Math.hypot(v.y, v.z);
      const round = Math.atan2(v.z, v.y);
      const face = THREE.MathUtils.smoothstep(Math.abs(v.x), W - 0.12, W - 0.06);
      // Rolled up like a carpet: a spiral at each end, and round it the bands of net it's wrapped in.
      v.x += Math.sign(v.x) * face * (0.028 * Math.sin((r / 0.2) * Math.PI * 2 - round * Math.sign(v.x)) + 0.012 * Math.sin(round * 9 + r * 21));
      const swell = 1 + (1 - face) * (0.014 * Math.sin(v.x * 29) + 0.009 * Math.sin(round * 11 + v.x * 6) + 0.009 * Math.sin(round * 5 - v.x * 9));
      v.y *= swell;
      v.z *= swell;
      // It's heavy, and sits down flat on the ground.
      v.y = Math.max(v.y, -R + 0.05);
    });
  });
  p.addMatrix(shape, straw(color), place);
  stalks(p, 90, 7, color, place, 0.15, (i, [a, b, c, d], from, way) => {
    const round = a * Math.PI * 2;
    if (i < 40) {
      from.set((b - 0.5) * 1.2, Math.cos(round) * (R - 0.02), Math.sin(round) * (R - 0.02));
      way.set((c - 0.5) * 0.8, Math.cos(round) * 0.35 - Math.sin(round) * (d - 0.3), Math.sin(round) * 0.35 + Math.cos(round) * (d - 0.3));
    } else if (i < 68) {
      const r = Math.sqrt(b) * 0.82;
      from.set(i % 2 ? W - 0.05 : 0.05 - W, Math.cos(round) * r, Math.sin(round) * r);
      way.set(i % 2 ? 0.5 : -0.5, -Math.sin(round) + (c - 0.5), Math.cos(round) + (d - 0.5));
    } else {
      from.set(Math.cos(round) * (0.7 + b * 0.5), -R + 0.06, Math.sin(round) * (0.6 + b * 0.6));
      way.set(Math.cos(c * 9), 0.01, Math.sin(c * 9));
    }
  });
}

/**
 * Loose hay heaped up in something `hx` by `hz` (half its size) at `y`, `tall` metres high: square
 * where it fills what it's in and rounded off above, with wisps hanging out of it all over.
 */
export function strawHeap(p: PartBuilder, hx: number, tall: number, hz: number, x: number, y: number, z: number, color = STRAW, seed = 1): void {
  const place = new THREE.Matrix4().makeTranslation(x, y, z);
  // Whereabouts on it a direction is, or a little way in or out of it.
  const on = (way: THREE.Vector3, out: number, at: THREE.Vector3): THREE.Vector3 => {
    const up = Math.max(way.y, 0);
    const flat = Math.hypot(way.x, way.z);
    const [c, d] = flat ? [way.x / flat, way.z / flat] : [1, 0];
    const square = (Math.abs(c) ** 5 + Math.abs(d) ** 5) ** (-1 / 5);
    const tufts = 0.035 * Math.sin(way.x * 9 + seed) * Math.sin(way.y * 11 + seed * 2) + 0.03 * Math.sin(way.z * 13 + way.x * 7 + seed * 5) + 0.03 * Math.sin(way.x * 23 + way.y * 17) * Math.sin(way.z * 21 - way.y * 15);
    const r = Math.sqrt(Math.max(0, 1 - up ** 2.6)) * (1 + 0.12 * Math.sin(up * 3)) * (1 + tufts + out);
    return at.set(c * square * r * hx * Math.min(1, flat * 3), (Math.min(way.y, 0) * 0.15 + up ** 0.9 * (1 + tufts * 1.6 + out)) * tall, d * square * r * hz * Math.min(1, flat * 3));
  };
  p.addMatrix(reshaped(new THREE.IcosahedronGeometry(1, 11), (v) => void on(v.clone().normalize(), 0, v)), straw(color), place);
  const tip = new THREE.Vector3();
  const wisp = new THREE.Vector3();
  stalks(p, 260, seed + 20, color, place, 0.34, (_, [a, b, c, d, e], from, way) => {
    const up = b * 0.98;
    const flat = Math.sqrt(1 - up * up);
    wisp.set(Math.cos(a * Math.PI * 2) * flat, up, Math.sin(a * Math.PI * 2) * flat);
    on(wisp, -0.02, from);
    // Lying along it more than sticking out of it, and hanging down where it's steep.
    wisp.add(way.set((c - 0.5) * 0.9, (d - 0.65) * 0.8, (e - 0.5) * 0.9)).normalize();
    way.copy(on(wisp, 0.05, tip)).sub(from);
  });
}
