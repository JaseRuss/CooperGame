import * as THREE from 'three';
import { ironwork } from '../look/aged';
import { PartBuilder, loftGeometry, tubeX, tubeZ, type LoftSection } from '../utils/modelKit';
import { plastic, shade } from '../utils/plastic';

/** One end of a wing or a fin: where its leading edge is, how long it is from front to back, and how thick. */
interface Rib {
  x: number;
  y: number;
  z: number;
  chord: number;
  thick: number;
}

/** An aerofoil's top half: how far back, and how thick there. */
const FOIL: [number, number][] = [[0, 0], [0.012, 0.3], [0.05, 0.62], [0.14, 0.9], [0.32, 1], [0.55, 0.84], [0.78, 0.46], [1, 0.04]];

/** A wing between two ribs and more, rounded in front and sharp behind, with its outer end closed. Its thickness is along `up`. */
function wing(ribs: Rib[], up: THREE.Vector3): THREE.BufferGeometry {
  const position: number[] = [];
  const at = (r: Rib, [back, half]: [number, number], side: number) => new THREE.Vector3(r.x, r.y, r.z + back * r.chord).addScaledVector(up, side * half * r.thick * 0.5);
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    for (const v of [a, b, c, a, c, d]) position.push(v.x, v.y, v.z);
  };
  // Which way round each face goes depends on which way the wing points.
  const out = new THREE.Vector3(ribs[1].x - ribs[0].x, ribs[1].y - ribs[0].y, 0);
  const flip = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, 1), out).dot(up) < 0;
  for (const side of [1, -1]) {
    for (let k = 0; k + 1 < ribs.length; k++) for (let i = 0; i + 1 < FOIL.length; i++) {
      const [a, b, c, d] = [at(ribs[k], FOIL[i], side), at(ribs[k], FOIL[i + 1], side), at(ribs[k + 1], FOIL[i + 1], side), at(ribs[k + 1], FOIL[i], side)];
      if (side > 0 !== flip) quad(a, b, c, d);
      else quad(a, d, c, b);
    }
  }
  const tip = ribs[ribs.length - 1];
  for (let i = 0; i + 1 < FOIL.length; i++) {
    const [a, b, c, d] = [at(tip, FOIL[i], 1), at(tip, FOIL[i + 1], 1), at(tip, FOIL[i + 1], -1), at(tip, FOIL[i], -1)];
    if (flip) quad(a, d, c, b);
    else quad(a, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.computeVertexNormals();
  // Smooth across the skin, where faces nearly agree.
  const seen = new Map<string, THREE.Vector3[]>();
  const n = g.attributes.normal;
  const key = (i: number) => `${position[i * 3].toFixed(3)},${position[i * 3 + 1].toFixed(3)},${position[i * 3 + 2].toFixed(3)}`;
  const own = Array.from({ length: n.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(n, i));
  own.forEach((v, i) => seen.set(key(i), [...(seen.get(key(i)) ?? []), v]));
  own.forEach((v, i) => {
    const sum = new THREE.Vector3();
    for (const w of seen.get(key(i)) as THREE.Vector3[]) if (w.dot(v) > 0.55) sum.add(w);
    sum.normalize();
    n.setXYZ(i, sum.x, sum.y, sum.z);
  });
  return g;
}

let sticker: THREE.MeshStandardMaterial | null = null;
/** The stickers from the box: a star on a disc (left half), and numbers (right half, two of them). */
function stickers(): THREE.MeshStandardMaterial {
  if (sticker) return sticker;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const c = canvas.getContext('2d') as CanvasRenderingContext2D;
  c.fillStyle = '#23303c';
  c.beginPath();
  c.arc(128, 128, 120, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#f0ede2';
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 41 : 107;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    c.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
  }
  c.fill();
  c.textAlign = 'center';
  c.font = 'bold 118px "Arial Narrow", Impact, Arial, sans-serif';
  c.fillText('407', 384, 108, 230);
  c.fillText('413', 384, 236, 230);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  sticker = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6 });
  return sticker;
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * A moulded-plastic jet fighter, the sort that comes in a bag with the soldiers: two engines side
 * by side, intakes with splitter plates, a long canopy, cranked swept wings, drooping tailplanes,
 * and tanks and missiles slung under it. Nose toward -Z, wheels on the ground at y 0, 18 m long
 * and 16 across. `which` picks its number.
 */
export function toyJet(color: number, which = 0): THREE.Group {
  const g = new THREE.Group();
  const p = new PartBuilder();
  const body = plastic(color);
  const line = plastic(shade(color, 0.66));
  const dark = plastic(shade(color, 0.42));
  const black = plastic(0x17181a);
  const steel = ironwork(0x7b7f82, 0.15);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x1b2a33, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03 });
  const white = plastic(0xe9e6da);
  const red = plastic(0xb5342a);
  const loft = (s: [number, number, number, number][], round = 2.4, segments = 22, arc?: [number, number]) =>
    loftGeometry(s.map(([z, w, h, y]): LoftSection => ({ z, w, h, y })), segments, round, arc);

  // The fuselage: a black radome, then swelling to the cockpit and thinning to a tail cone over the engines.
  p.add(loft([[-9, 0.05, 0.05, 2.78], [-8.75, 0.3, 0.3, 2.79], [-8.2, 0.62, 0.62, 2.81], [-7.5, 0.94, 0.95, 2.86]], 2), black);
  p.add(loft([[-7.5, 0.94, 0.95, 2.86], [-6.6, 1.26, 1.34, 2.92], [-5.2, 1.52, 1.76, 3.0], [-3.6, 1.66, 1.98, 3.06], [-1, 1.8, 1.96, 3.06], [2, 1.86, 1.8, 3.02], [5, 1.62, 1.56, 3.06], [7.2, 1.0, 1.12, 3.2], [8.9, 0.34, 0.5, 3.34]]), body);
  p.add(loft([[8.85, 0.36, 0.52, 3.34], [9.15, 0.2, 0.3, 3.36]]), dark);
  p.add(tubeZ(0.025, 0.04, 1.1, 8), steel, 0, 2.78, -9.5);
  // The spine behind the canopy.
  p.add(loft([[-2.7, 0.9, 1.1, 3.78], [-1.2, 0.86, 1.0, 3.74], [2, 0.7, 0.76, 3.66], [5.4, 0.36, 0.4, 3.62]], 2.2), body);
  // The canopy, in two panes, with the frames between them.
  p.add(loft([[-6.5, 0.2, 0.1, 3.52], [-5.9, 0.72, 0.62, 3.6], [-5.1, 0.94, 1.02, 3.68], [-4, 1.0, 1.2, 3.74], [-2.95, 0.94, 1.14, 3.78]], 2.1, 22), glass);
  for (const [z, w, h, y] of [[-5.55, 0.86, 0.85, 3.64], [-4.2, 1.02, 1.2, 3.735], [-2.86, 0.97, 1.17, 3.78]]) p.add(loft([[z - 0.05, w, h, y], [z + 0.05, w, h, y]], 2.1, 22), line, 0, 0.012, 0, 0, 0, 0, 1.02, 1.004, 1);

  for (const s of [-1, 1]) {
    // An intake standing off the side behind a plate, its trunk, and the engine it feeds.
    p.add(new THREE.BoxGeometry(0.05, 1.36, 1.1), line, s * 0.93, 2.98, -3.1);
    p.add(loft([[-2.95, 0.7, 1.32, 2.96], [-2.2, 0.82, 1.42, 2.93], [0, 1.02, 1.46, 2.86], [3, 1.16, 1.34, 2.78], [5.6, 1.12, 1.18, 2.72], [7.3, 0.98, 0.98, 2.7]], 3.2), body, s * 1.3);
    p.add(loft([[-2.97, 0.58, 1.18, 2.96], [-2.9, 0.58, 1.18, 2.96]], 3.2), black, s * 1.3);
    p.add(new THREE.CylinderGeometry(0.49, 0.4, 0.95, 20, 1, true).rotateX(Math.PI / 2), steel, s * 1.3, 2.7, 7.7);
    p.add(new THREE.CylinderGeometry(0.44, 0.36, 0.9, 20, 1, true).rotateX(Math.PI / 2).scale(-1, 1, 1), black, s * 1.3, 2.7, 7.7);
    p.add(new THREE.CircleGeometry(0.42, 20), black, s * 1.3, 2.7, 7.5);
    for (const z of [7.45, 7.75]) p.add(new THREE.TorusGeometry(z < 7.6 ? 0.475 : 0.435, 0.018, 5, 20), dark, s * 1.3, 2.7, z);
    // Wings, cranked up at the ends, with the line where the flaps hinge.
    p.add(wing([{ x: s * 1.0, y: 2.5, z: -1.6, chord: 5.4, thick: 0.34 }, { x: s * 5.6, y: 2.5, z: 1.55, chord: 2.55, thick: 0.18 }, { x: s * 7.7, y: 2.92, z: 3.15, chord: 1.35, thick: 0.1 }, { x: s * 7.95, y: 2.98, z: 3.6, chord: 0.75, thick: 0.05 }], UP), body);
    p.beam(new THREE.Vector3(s * 1.95, 2.605, 3.02), new THREE.Vector3(s * 5.5, 2.545, 3.55), 0.03, line);
    p.beam(new THREE.Vector3(s * 5.58, 2.58, 1.72), new THREE.Vector3(s * 5.58, 2.52, 4.0), 0.035, line);
    p.add(wing([{ x: s * 0.6, y: 3.0, z: 5.9, chord: 2.3, thick: 0.16 }, { x: s * 2.95, y: 2.55, z: 7.7, chord: 1.0, thick: 0.08 }, { x: s * 3.1, y: 2.52, z: 7.95, chord: 0.6, thick: 0.04 }], UP), body);
    // A drop tank with its fins, and a missile, under each wing.
    p.add(loft([[-2.4, 0.05, 0.05, 1.72], [-1.9, 0.38, 0.38, 1.72], [-0.9, 0.62, 0.62, 1.72], [1.3, 0.62, 0.62, 1.72], [2.5, 0.34, 0.34, 1.74], [3.1, 0.06, 0.06, 1.76]], 2, 16), body, s * 4.9);
    p.add(new THREE.BoxGeometry(0.09, 0.62, 1.9), line, s * 4.9, 2.2, 0.9);
    for (const r of [0.6, -0.6]) p.add(new THREE.BoxGeometry(0.75, 0.02, 0.5), line, s * 4.9, 1.75, 2.6, 0, 0, r);
    p.add(new THREE.BoxGeometry(0.08, 0.34, 1.3), line, s * 3.2, 2.28, 0.6);
    p.add(tubeZ(0.1, 0.1, 2.5, 12), white, s * 3.2, 2.02, 0.4);
    p.add(new THREE.SphereGeometry(0.1, 12, 8).scale(1, 1, 2.6), red, s * 3.2, 2.02, -0.85);
    for (const z of [-0.35, 1.45]) for (const r of [Math.PI / 4, -Math.PI / 4]) p.add(new THREE.BoxGeometry(0.62, 0.015, 0.26), white, s * 3.2, 2.02, z, 0, 0, r);
    // Main wheels, on legs that splay out, with their doors.
    p.beam(new THREE.Vector3(s * 2.35, 2.45, 1.7), new THREE.Vector3(s * 2.75, 0.62, 1.75), 0.15, steel, true);
    p.beam(new THREE.Vector3(s * 2.2, 2.3, 2.6), new THREE.Vector3(s * 2.62, 1.2, 1.76), 0.07, steel, true);
    wheel(p, s * 2.95, 0.5, 1.75, 0.5, 0.3, black, steel);
    p.add(new THREE.BoxGeometry(0.04, 1.25, 0.8), body, s * 2.92, 1.72, 1.75, 0, 0, s * 0.21);
    // The star on the wing.
    const star = new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2);
    half(star, 0, 0, 0.5, 1);
    p.add(star, stickers(), s * 4.35, 2.645, 1.72, 0.012, 0, -s * -0.012);
    const number = new THREE.PlaneGeometry(1.15, 0.58).rotateY((s * Math.PI) / 2);
    half(number, 0.5, which % 2 ? 0 : 0.5, 1, which % 2 ? 0.5 : 1);
    p.add(number, stickers(), s * 0.125, 5.0, 7.25);
  }
  // The fin, its rudder and the bullet on top.
  p.add(wing([{ x: 0, y: 3.45, z: 4.0, chord: 4.1, thick: 0.26 }, { x: 0, y: 6.1, z: 7.0, chord: 1.5, thick: 0.13 }, { x: 0, y: 6.25, z: 7.3, chord: 1.1, thick: 0.06 }], new THREE.Vector3(1, 0, 0)), body);
  p.beam(new THREE.Vector3(0, 3.75, 7.35), new THREE.Vector3(0, 6.05, 8.1), 0.14, line);
  // Nose wheels.
  p.beam(new THREE.Vector3(0, 2.3, -5.6), new THREE.Vector3(0, 0.4, -5.9), 0.13, steel, true);
  p.beam(new THREE.Vector3(0, 2.2, -4.6), new THREE.Vector3(0, 1.1, -5.78), 0.06, steel, true);
  for (const s of [-1, 1]) {
    wheel(p, s * 0.2, 0.36, -5.92, 0.36, 0.17, black, steel);
    p.add(new THREE.BoxGeometry(0.035, 0.62, 1.4), body, s * 0.42, 1.95, -5.2, 0, 0, s * 0.14);
  }
  p.buildInto(g);
  return g;
}

/** Cuts a plane's texture down to a rectangle of it. */
function half(g: THREE.BufferGeometry, u0: number, v0: number, u1: number, v1: number): void {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
}

/** A tyre with rounded shoulders on a dished hub, its axle along X. */
function wheel(p: PartBuilder, x: number, y: number, z: number, r: number, wide: number, tyre: THREE.Material, hub: THREE.Material): void {
  const w = wide / 2;
  const profile = ([[0.55, -w * 0.8], [0.86, -w], [0.96, -w * 0.72], [1, -w * 0.3], [1, w * 0.3], [0.96, w * 0.72], [0.86, w], [0.55, w * 0.8]] as [number, number][]).map(([a, b]) => new THREE.Vector2(a * r, b));
  p.add(new THREE.LatheGeometry(profile, 20).rotateZ(Math.PI / 2), tyre, x, y, z);
  p.add(tubeX(r * 0.56, wide * 0.66, 16), hub, x, y, z);
  p.add(tubeX(r * 0.2, wide * 0.92, 10), hub, x, y, z);
}
