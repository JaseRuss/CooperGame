import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PartBuilder } from '../utils/modelKit';
import { plastic } from '../utils/plastic';
import { mulberry32 } from '../utils/rng';

const WHITE = 0xe9e6dd;
const STEEL = 0x767e88;
const DARK = 0x23272d;
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const soft = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 3, r);

let rooms: THREE.Texture | null = null;
/** Four lit rooms seen through portholes, side by side: a bunk, a plant on a sill, someone at a desk, and shelves. */
function roomPictures(): THREE.Texture {
  if (rooms) return rooms;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size * 4;
  c.height = size;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const rng = mulberry32(77);
  for (let i = 0; i < 4; i++) {
    const at = i * size;
    const wall = ctx.createRadialGradient(at + 128, 40, 8, at + 128, 90, 210);
    wall.addColorStop(0, '#fff6dc');
    wall.addColorStop(0.35, '#f0c987');
    wall.addColorStop(1, '#8a5a2c');
    ctx.fillStyle = wall;
    ctx.fillRect(at, 0, size, size);
    ctx.fillStyle = 'rgba(90,60,30,0.35)';
    for (let k = 1; k < 5; k++) ctx.fillRect(at + k * 52, 0, 3, size);
    ctx.fillStyle = '#fffdf2';
    ctx.fillRect(at + 78, 30, 100, 13);
    ctx.fillStyle = '#4a3220';
    if (i === 0) {
      ctx.fillRect(at, 176, size, 12);
      ctx.fillStyle = '#b8483a';
      ctx.fillRect(at, 188, size, 40);
      ctx.fillStyle = '#efe6d2';
      ctx.fillRect(at + 20, 158, 62, 22);
    } else if (i === 1) {
      ctx.fillRect(at, 196, size, 60);
      ctx.fillStyle = '#a7512e';
      ctx.fillRect(at + 98, 158, 52, 40);
      ctx.strokeStyle = '#3e5a26';
      ctx.lineWidth = 11;
      for (const [dx, dy] of [[-58, -48], [-30, -82], [4, -96], [36, -78], [62, -42]]) {
        ctx.beginPath();
        ctx.moveTo(at + 124, 160);
        ctx.quadraticCurveTo(at + 124 + dx * 0.3, 160 + dy, at + 124 + dx, 160 + dy * 0.86);
        ctx.stroke();
      }
    } else if (i === 2) {
      ctx.fillStyle = '#3b4a35';
      ctx.beginPath();
      ctx.arc(at + 108, 128, 32, 0, Math.PI * 2);
      ctx.ellipse(at + 108, 214, 62, 58, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#20303c';
      ctx.fillRect(at + 164, 130, 74, 52);
      ctx.fillStyle = '#8fd6e8';
      ctx.fillRect(at + 169, 135, 64, 42);
      ctx.fillStyle = '#4a3220';
      ctx.fillRect(at, 210, size, 46);
    } else {
      for (const y of [92, 148, 204]) {
        ctx.fillStyle = '#4a3220';
        ctx.fillRect(at, y, size, 9);
        for (let x = 8; x < 236; ) {
          const w = 14 + rng() * 26;
          const h = 20 + rng() * 24;
          ctx.fillStyle = ['#b8483a', '#3f6f8f', '#dcd2ba', '#5b7a3e', '#c58c35'][Math.floor(rng() * 5)];
          ctx.fillRect(at + x, y - h, w, h);
          x += w + 4 + rng() * 14;
        }
      }
    }
  }
  rooms = new THREE.CanvasTexture(c);
  rooms.colorSpace = THREE.SRGBColorSpace;
  rooms.anisotropy = 4;
  return rooms;
}

/** The glass of a dome's portholes, with lit rooms behind it: `lit` is how bright they are. */
export function porthole(lit = 0.9): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0x14100c, roughness: 0.08, emissive: 0xffffff, emissiveMap: roomPictures(), emissiveIntensity: lit });
  mat.name = 'porthole';
  return mat;
}
let glassy: THREE.MeshStandardMaterial | null = null;
const sharedGlass = () => (glassy ??= porthole());

/** A round pane showing one of the rooms. */
function pane(r: number, room: number): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(r, 24);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + (room % 4)) / 4);
  return g;
}

/** A curved plate of a dome of radius `r`, between two bearings and two heights (as angles from straight up), rounded over at its edges. */
function plate(r: number, a0: number, a1: number, t0: number, t1: number): THREE.BufferGeometry {
  const gap = 0.045 / r;
  const lip = 0.1 / r;
  const thick = 0.12;
  const steps = (from: number, to: number, n: number, k: number) => {
    const out = [from + gap * k, from + (gap + lip * 0.35) * k, from + (gap + lip) * k];
    for (let i = 1; i < n; i++) out.push(from + (gap + lip) * k + ((to - from - 2 * (gap + lip) * k) * i) / n);
    return [...out, to - (gap + lip) * k, to - (gap + lip * 0.35) * k, to - gap * k];
  };
  const round = 1 / Math.max(0.25, Math.sin((t0 + t1) / 2)); // a bearing covers less ground higher up
  const as = steps(a0, a1, Math.max(2, Math.ceil((a1 - a0) / 0.13)), round);
  const ts = steps(t0, t1, Math.max(2, Math.ceil((t1 - t0) / 0.13)), 1);
  const down = (i: number, n: number) => [1, 0.3, 0][Math.min(i, n - 1 - i, 2)];
  const [pos, index]: number[][] = [[], []];
  ts.forEach((t, j) => as.forEach((a, i) => {
    const rr = r - thick * Math.max(down(i, as.length), down(j, ts.length));
    pos.push(Math.sin(a) * Math.sin(t) * rr, Math.cos(t) * rr, Math.cos(a) * Math.sin(t) * rr);
    if (i && j) {
      const n = j * as.length + i;
      index.push(n, n - as.length - 1, n - 1, n, n - as.length, n - as.length - 1);
    }
  }));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * A dome to live in on the Moon: moulded plates on a frame, a ring of portholes low down, and an
 * airlock that sticks out to the side `porchYaw` points to (0 is +Z), with steps and a lamp. An army's
 * own has its colour on.
 */
export function dome(p: PartBuilder, x: number, z: number, r: number, porchYaw: number, army?: number): void {
  const white = plastic(WHITE);
  const grey = plastic(0xb9bab6);
  const steel = plastic(STEEL);
  const dark = plastic(DARK);
  const yellow = plastic(0xe8b52a);
  const badge = army === undefined ? steel : plastic(army);
  const glass = sharedGlass();
  const floor = 1.3;
  const rng = mulberry32(Math.round(r * 91 + porchYaw * 17));

  // What it stands on: a ring with a sloping skirt, and jacks all round.
  const skirt = [[0, 0], [r + 1.25, 0], [r + 1.2, 0.14], [r + 0.62, 0.62], [r + 0.6, 1.16], [r + 0.42, 1.36], [r - 0.6, 1.36]].map(([a, b]) => new THREE.Vector2(a, b));
  p.add(new THREE.LatheGeometry(skirt, 56), steel, x, 0, z);
  p.add(new THREE.SphereGeometry(r - 0.13, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), dark, x, floor, z);

  // The plates, in four rows and a cap, fewer to a row higher up.
  const around = r > 12 ? 20 : 14;
  const rows: [number, number, number][] = [[1.19, Math.PI / 2, around], [0.86, 1.19, around], [0.53, 0.86, around], [0.2, 0.53, around / 2]];
  rows.forEach(([t0, t1, n], row) => {
    for (let i = 0; i < n; i++) {
      const [a0, a1] = [((i - 0.5) / n) * Math.PI * 2 + porchYaw, ((i + 0.5) / n) * Math.PI * 2 + porchYaw];
      p.add(plate(r, a0, a1, t0, t1), row && rng() < 0.13 ? grey : row === 2 && army !== undefined && i % 2 ? badge : white, x, floor, z);
    }
  });
  p.add(new THREE.LatheGeometry([[0, r + 0.42], [r * 0.11, r + 0.4], [r * 0.12, r + 0.16], [r * 0.19, r * 0.985 + 0.06], [r * 0.2, r * 0.96]].map(([a, b]) => new THREE.Vector2(a, b)).reverse(), 32), badge, x, floor, z);
  if (army !== undefined) p.add(new THREE.TorusGeometry(r + 0.62, 0.2, 8, 64).rotateX(Math.PI / 2), badge, x, 0.92, z);
  p.add(new THREE.CylinderGeometry(0.035, 0.07, 3.2, 8), steel, x + r * 0.05, floor + r + 1.9, z);
  for (let k = 0; k < 3; k++) p.add(new THREE.CylinderGeometry(0.02, 0.02, 0.9 - k * 0.2, 6).rotateZ(Math.PI / 2), steel, x + r * 0.05, floor + r + 2.2 + k * 0.45, z);

  // Portholes in collars, in every other plate of the bottom row.
  const drop = 1.36;
  for (let i = 0; i < around; i++) {
    const a = ((i + 0.0) / around) * Math.PI * 2 + porchYaw;
    if (i % 2 || i === 0) continue; // (the airlock's at 0)
    const y = floor + Math.cos(drop) * r;
    const out = Math.sin(drop) * r;
    const at = (d: number, up = 0) => [x + Math.sin(a) * (out + d), y + up, z + Math.cos(a) * (out + d)] as const;
    const collar = new THREE.LatheGeometry([[0.72, 0.16], [0.74, 0.36], [0.84, 0.42], [0.98, 0.36], [1.02, 0.2], [1.02, -0.5]].map(([q, h]) => new THREE.Vector2(q, h)).reverse(), 28).rotateX(Math.PI / 2);
    p.add(collar, steel, ...at(0), 0, a, 0);
    p.add(pane(0.75, Math.floor(rng() * 4)), glass, ...at(0.17), 0, a, 0);
    for (let k = 0; k < 8; k++) {
      const b = (k / 8) * Math.PI * 2;
      const [across, up] = [Math.sin(b) * 0.9, Math.cos(b) * 0.9];
      p.add(new THREE.SphereGeometry(0.045, 6, 4), dark, x + Math.sin(a) * (out + 0.4) + Math.cos(a) * across, y + up, z + Math.cos(a) * (out + 0.4) - Math.sin(a) * across);
    }
  }

  // The airlock. Everything here is placed by how far out it is, and how far to the side.
  const [s, c] = [Math.sin(porchYaw), Math.cos(porchYaw)];
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, side: number, y: number, out: number, rx = 0) => p.add(geo, mat, x + s * (r + out) + c * side, y, z + c * (r + out) - s * side, rx, porchYaw, 0);
  const deep = r * 0.12 + 4.4;
  put(soft(4.8, 4.3, deep, 0.45), white, 0, 2.55, 3.6 - deep / 2);
  put(soft(5.1, 0.55, 0.5, 0.12), steel, 0, 0.95, 3.4);
  for (const d of [0.9, 2.3]) put(soft(4.98, 4.48, 0.3, 0.14), badge, 0, 2.55, d);
  // Its door: set back in a frame, with a round window, a wheel to turn, and stripes round it.
  put(soft(3.1, 3.5, 0.4, 0.3), dark, 0, 2.55, 3.62);
  for (const side of [-1, 1]) put(box(0.18, 2.9, 0.06), yellow, side * 1.38, 2.5, 3.83);
  put(soft(2.35, 3, 0.24, 0.26), grey, 0, 2.4, 3.78);
  put(new THREE.TorusGeometry(0.44, 0.09, 8, 24), steel, 0, 3.1, 3.9);
  put(pane(0.42, 3), glass, 0, 3.1, 3.91);
  put(new THREE.TorusGeometry(0.27, 0.04, 6, 20), yellow, 0, 1.95, 4.02);
  put(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 8).rotateX(Math.PI / 2), steel, 0, 1.95, 3.94);
  for (let k = 0; k < 2; k++) put(box(0.5, 0.035, 0.035).rotateZ((k * Math.PI) / 2), yellow, 0, 1.95, 4.02);
  // A lamp over it, and the steps down.
  put(soft(1.5, 0.3, 0.5, 0.1), steel, 0, 4.52, 3.75);
  put(box(1.2, 0.1, 0.06).rotateX(-0.5), glass, 0, 4.4, 3.97);
  put(soft(3.4, 0.16, 1.5, 0.05), grey, 0, 0.82, 4.3);
  for (let k = 0; k < 2; k++) put(soft(2.4, 0.12, 0.42, 0.04), grey, 0, 0.55 - k * 0.27, 5.25 + k * 0.4);
  for (const side of [-1, 1]) {
    put(box(0.1, 0.12, 1.5), steel, side * 1.22, 0.42, 5.3, 0.62);
    for (const d of [3.75, 4.95]) put(new THREE.CylinderGeometry(0.035, 0.035, 1.1, 8), steel, side * 1.6, 1.4, d);
    put(new THREE.CylinderGeometry(0.035, 0.035, 1.25, 8).rotateX(Math.PI / 2), steel, side * 1.6, 1.95, 4.35);
  }
  // Air bottles down one side of it.
  for (let k = 0; k < 3; k++) {
    put(new THREE.CapsuleGeometry(0.24, 1.3, 6, 14), [yellow, white, plastic(0xc8402f)][k], 2.72, 1.75, 0.55 + k * 0.56);
    put(new THREE.CylinderGeometry(0.06, 0.06, 0.25, 8), steel, 2.72, 2.72, 0.55 + k * 0.56);
  }
}

/** A covered walkway between two points on the ground: a ribbed tube on trestles, with windows. */
export function tube(p: PartBuilder, a: THREE.Vector2, b: THREE.Vector2): void {
  const white = plastic(WHITE);
  const steel = plastic(STEEL);
  const len = a.distanceTo(b);
  const yaw = Math.atan2(b.x - a.x, b.y - a.y);
  const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, side: number, y: number, along: number) => p.add(geo, mat, a.x + s * along + c * side, y, a.y + c * along - s * side, 0, yaw, 0);
  // It bulges a little between the hoops, blown up by the air inside.
  const count = Math.max(2, Math.round(len / 1.5));
  const bay = len / count;
  const outline: THREE.Vector2[] = [];
  for (let i = 0; i < count; i++) for (let k = 0; k < 6; k++) outline.push(new THREE.Vector2(1.55 + 0.12 * Math.sin((k / 6) * Math.PI), (i + k / 6) * bay));
  outline.push(new THREE.Vector2(1.55, len));
  put(new THREE.LatheGeometry(outline, 28).rotateX(Math.PI / 2), white, 0, 2, 0);
  for (let i = 0; i <= count; i++) {
    put(new THREE.TorusGeometry(1.6, 0.09, 8, 32), steel, 0, 2, i * bay);
    if (i % 2 === 0) for (const side of [-1, 1]) put(box(0.14, 1.3, 0.14).rotateZ(side * 0.25), steel, side * 1.05, 0.5, i * bay);
  }
  for (let i = 1; i < count; i += 2) {
    for (const side of [-1, 1]) {
      const [at, turn] = [(i + 0.5) * bay, (side * Math.PI) / 2];
      put(new THREE.TorusGeometry(0.4, 0.08, 8, 22).rotateY(turn), steel, side * 1.66, 2.25, at);
      put(pane(0.4, i).rotateY(turn), sharedGlass(), side * 1.67, 2.25, at);
    }
  }
}

/** A tent to breathe in: fat quilted segments blown up between white ribs, pegged down, with a round way in towards +Z. It stands on its own spot, about 6 m across. */
export function airTent(p: PartBuilder, color: number): void {
  const cloth = plastic(color);
  const pale = plastic(WHITE);
  const steel = plastic(STEEL);
  const lobes = 10;
  const [r, tall] = [2.7, 2.7];
  // Where the skin is, for a height angle `t` up from the ground and a bearing `a`; `out` is how far it bulges.
  const skin = (a: number, t: number, out: number) => {
    const puff = 1 + out * 0.09 * Math.cos(t) ** 0.5;
    const rr = r * Math.cos(t) ** 0.72 * puff;
    return new THREE.Vector3(Math.sin(a) * rr, 0.12 + Math.sin(t) ** 0.86 * tall * (1 + out * 0.03), Math.cos(a) * rr);
  };
  const [wide, high] = [8, 10];
  for (let i = 0; i < lobes; i++) {
    const [pos, index]: number[][] = [[], []];
    for (let j = 0; j <= high; j++) {
      const t = (j / high) * Math.PI * 0.5;
      // Each lobe is quilted across as well as up.
      const quilt = 0.72 + 0.28 * Math.abs(Math.sin((j / high) * Math.PI * 2.5));
      for (let k = 0; k <= wide; k++) {
        const v = skin(((i + k / wide) / lobes) * Math.PI * 2, t, Math.sin((k / wide) * Math.PI) ** 0.6 * quilt);
        pos.push(v.x, v.y, v.z);
        if (j && k) {
          const n = j * (wide + 1) + k;
          index.push(n, n - 1, n - wide - 2, n, n - wide - 2, n - wide - 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    p.add(g, cloth, 0, 0, 0);
    // A rib up the seam, and a rope from it to a peg.
    const a = (i / lobes) * Math.PI * 2;
    for (let j = 0; j < 7; j++) p.beam(skin(a, (j / 7) * Math.PI * 0.49, 0.1), skin(a, ((j + 1) / 7) * Math.PI * 0.49, 0.1), 0.1, pale, true);
    if (Math.abs(Math.sin(a / 2)) > 0.35) {
      const from = skin(a, 0.75, 0.1);
      const peg = new THREE.Vector3(Math.sin(a) * 4.1, 0.05, Math.cos(a) * 4.1);
      p.beam(from, peg, 0.03, pale);
      p.add(new THREE.CylinderGeometry(0.05, 0.03, 0.4, 6), steel, peg.x, 0.1, peg.z);
    }
  }
  p.add(new THREE.TorusGeometry(r + 0.06, 0.17, 8, 40).rotateX(Math.PI / 2), pale, 0, 0.14, 0);
  p.add(new THREE.SphereGeometry(0.34, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), pale, 0, tall + 0.06, 0);
  // The way in: a short tunnel with a zipped-up door and a window in it.
  p.add(new THREE.CylinderGeometry(0.95, 0.95, 1.5, 24).rotateX(Math.PI / 2), cloth, 0, 0.98, 2.6);
  for (const z of [2.75, 3.32]) p.add(new THREE.TorusGeometry(0.96, 0.09, 8, 28), pale, 0, 0.98, z);
  p.add(new THREE.CircleGeometry(0.92, 24), plastic(DARK), 0, 0.98, 3.36);
  p.add(new THREE.TorusGeometry(0.34, 0.05, 8, 20), pale, 0, 1.18, 3.37);
  p.add(pane(0.33, 1), sharedGlass(), 0, 1.18, 3.38);
  p.add(box(0.05, 0.62, 0.04), pale, 0, 0.5, 3.38);
}

/** A pallet lying on the ground: boards with gaps between, over three bearers. */
export function pallet(p: PartBuilder, x: number, z: number, wide: number, deep: number, tall: number): void {
  const wood = [0xb98d58, 0xa97d4a, 0xc29a66].map((c) => plastic(c));
  const thick = tall * 0.26;
  for (const s of [-1, 0, 1]) p.add(box(wide, tall - thick * 2, 0.22), wood[1], x, tall / 2, z + s * (deep / 2 - 0.11));
  const boards = Math.round(wide / 0.42);
  for (let i = 0; i < boards; i++) {
    const at = x + ((i + 0.5) / boards - 0.5) * wide;
    p.add(soft((wide / boards) * 0.8, thick, deep, 0.02), wood[(i * 7) % 3], at, tall - thick / 2, z);
    if (i % 3 === 0) p.add(box((wide / boards) * 0.8, thick, deep), wood[1], at, thick / 2, z);
  }
}

/** A marker post with a light in a cage on top, `tall` metres to the light. */
export function markerPost(p: PartBuilder, x: number, z: number, color: number, light: THREE.Material, tall = 1.75): void {
  const steel = plastic(STEEL);
  p.add(new THREE.CylinderGeometry(0.3, 0.38, 0.14, 18), plastic(DARK), x, 0.07, z);
  for (let i = 0; i < 4; i++) p.add(new THREE.CylinderGeometry(0.105, 0.115, (tall - 0.14) / 4, 16), plastic(i % 2 ? WHITE : color), x, 0.14 + ((i + 0.5) * (tall - 0.14)) / 4, z);
  p.add(new THREE.CylinderGeometry(0.19, 0.15, 0.1, 16), steel, x, tall + 0.03, z);
  p.add(new THREE.CapsuleGeometry(0.12, 0.12, 6, 14), light, x, tall + 0.22, z);
  for (let i = 0; i < 3; i++) p.add(new THREE.TorusGeometry(0.185, 0.012, 5, 12, Math.PI), steel, x, tall + 0.2, z, 0, (i / 3) * Math.PI, 0);
  p.add(new THREE.CylinderGeometry(0.06, 0.09, 0.05, 10), steel, x, tall + 0.41, z);
}

let scorching: THREE.MeshStandardMaterial | null = null;
/** Black streaks thrown out from the middle, where rockets have come and gone. */
function scorch(): THREE.MeshStandardMaterial {
  if (scorching) return scorching;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const rng = mulberry32(41);
  ctx.translate(size / 2, size / 2);
  const middle = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.4);
  middle.addColorStop(0, 'rgba(12,11,10,0.85)');
  middle.addColorStop(0.4, 'rgba(18,16,15,0.5)');
  middle.addColorStop(1, 'rgba(18,16,15,0)');
  ctx.fillStyle = middle;
  ctx.fillRect(-size / 2, -size / 2, size, size);
  for (let i = 0; i < 150; i++) {
    const long = size * (0.2 + rng() * 0.29);
    const streak = ctx.createLinearGradient(0, 0, long, 0);
    streak.addColorStop(0, `rgba(10,9,8,${0.1 + rng() * 0.16})`);
    streak.addColorStop(1, 'rgba(10,9,8,0)');
    ctx.fillStyle = streak;
    ctx.save();
    ctx.rotate(rng() * Math.PI * 2);
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.lineTo(long, -3 - rng() * 12);
    ctx.lineTo(long, 3 + rng() * 12);
    ctx.lineTo(0, 2);
    ctx.fill();
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return (scorching = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }));
}

/**
 * A round pad to land on, `r` metres in radius and `tall` high with its middle at (x, z): cast in
 * wedges, with a painted ring of `paint` and a white one, and lamps let into its edge. With `burnt`,
 * rockets have used it.
 */
export function landingPad(p: PartBuilder, x: number, z: number, r: number, tall: number, paint: number, burnt = true): void {
  const concrete = plastic(0x9a978e);
  const seam = plastic(0x4c4b48);
  const edge = Math.min(0.12, tall * 0.4);
  p.add(new THREE.LatheGeometry([[0, tall], [r - edge, tall], [r - edge * 0.3, tall - edge * 0.3], [r, tall - edge], [r + 0.16, 0]].map(([a, b]) => new THREE.Vector2(a, b)).reverse(), 72), concrete, x, 0, z);
  const flat = (from: number, to: number, mat: THREE.Material, up: number, start = 0, long = Math.PI * 2) => p.add(new THREE.RingGeometry(from, to, Math.max(6, Math.ceil(long * 14)), 1, start, long).rotateX(-Math.PI / 2), mat, x, tall + up, z);
  const wedges = Math.max(8, Math.round((r * Math.PI * 2) / 6));
  for (let i = 0; i < wedges; i++) p.add(box(r * 0.55, 0.012, 0.06).translate(r * 0.7, 0, 0), seam, x, tall, z, 0, (i / wedges) * Math.PI * 2, 0);
  flat(r * 0.42, r * 0.42 + 0.06, seam, 0.006);
  flat(r * 0.84, r * 0.9, plastic(paint), 0.008);
  for (let i = 0; i < 24; i++) flat(r * 0.6, r * 0.62, plastic(WHITE), 0.008, (i / 24) * Math.PI * 2, 0.17);
  if (burnt) p.add(new THREE.PlaneGeometry(r * 1.9, r * 1.9).rotateX(-Math.PI / 2), scorch(), x, tall + 0.014, z);
  const lamps = 12;
  for (let i = 0; i < lamps; i++) {
    const a = ((i + 0.5) / lamps) * Math.PI * 2;
    p.add(new THREE.CylinderGeometry(0.17, 0.2, 0.07, 14), plastic(STEEL), x + Math.sin(a) * r * 0.95, tall + 0.03, z + Math.cos(a) * r * 0.95);
    p.add(new THREE.SphereGeometry(0.12, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), padLamp(), x + Math.sin(a) * r * 0.95, tall + 0.06, z + Math.cos(a) * r * 0.95);
  }
}
let padLight: THREE.MeshStandardMaterial | null = null;
const padLamp = () => (padLight ??= new THREE.MeshStandardMaterial({ color: 0xffb84a, emissive: 0xff9a2a, emissiveIntensity: 2.6, roughness: 0.2 }));

/** The stage the party's round, 12 m by 6 and 1.2 m high with its front towards +Z: decking on a scaffold, a skirt in the armies' colours, loudspeakers, footlights and a microphone. */
export function stage(p: PartBuilder, x: number, z: number, armies: number[]): void {
  const steel = plastic(STEEL);
  const dark = plastic(DARK);
  const [half, front, top] = [6, 3, 1.2];
  for (let i = 0; i < 12; i++) p.add(soft(0.97, 0.1, front * 2, 0.02), plastic(i % 3 ? 0xa67c4c : 0x9a7042), x - half + i + 0.5, top - 0.05, z);
  p.add(soft(half * 2 + 0.1, 0.24, 0.12, 0.03), steel, x, top - 0.16, z + front + 0.03);
  p.add(box(half * 2 - 0.3, top - 0.14, front * 2 - 0.3), dark, x, (top - 0.14) / 2, z - 0.05);
  for (const s of [-1, 1]) {
    p.add(soft(0.12, 0.24, front * 2 + 0.1, 0.03), steel, x + s * (half + 0.03), top - 0.16, z);
    for (const d of [-1, 0, 1]) {
      p.add(new THREE.CylinderGeometry(0.06, 0.06, top - 0.2, 10), steel, x + s * half, (top - 0.2) / 2, z + d * (front - 0.1));
      if (d < 1) p.beam(new THREE.Vector3(x + s * half, 0.1, z + d * (front - 0.1)), new THREE.Vector3(x + s * half, top - 0.3, z + (d + 1) * (front - 0.1)), 0.05, steel);
    }
  }
  // The skirt hangs in folds, in swags of the four colours.
  const drape = new THREE.PlaneGeometry(1.5, 0.86, 18, 1);
  const pos = drape.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.abs(Math.sin(pos.getX(i) * Math.PI * 2)) * (pos.getY(i) < 0 ? 0.13 : 0.03));
  drape.computeVertexNormals();
  for (let i = 0; i < 8; i++) {
    if (i === 3 || i === 4) continue; // (the steps)
    p.add(drape, plastic(armies[i % armies.length]), x - half + (i + 0.5) * 1.5, 0.55, z + front + 0.05);
  }
  for (let i = 0; i < 3; i++) p.add(soft(3.2, 0.12, 0.42, 0.03), steel, x, top - 0.36 * (i + 1) + 0.06, z + front + 0.28 + i * 0.4);
  for (const s of [-1, 1]) p.beam(new THREE.Vector3(x + s * 1.5, 0.02, z + front + 1.45), new THREE.Vector3(x + s * 1.5, top - 0.12, z + front + 0.1), 0.1, dark);
  for (const s of [-1, 1]) {
    // A stack of loudspeakers on each corner.
    for (const [y, h] of [[top + 0.62, 1.24], [top + 1.72, 0.92]]) {
      p.add(soft(1.1, h, 0.8, 0.06), dark, x + s * 5.2, y, z + 1.7, 0, -s * 0.22, 0);
      const n = new THREE.Vector3(-s * Math.sin(0.22), 0, Math.cos(0.22));
      const r = h > 1 ? 0.42 : 0.3;
      p.add(new THREE.TorusGeometry(r, 0.045, 8, 26), steel, x + s * 5.2 + n.x * 0.41, y, z + 1.7 + n.z * 0.41, 0, -s * 0.22, 0);
      p.add(new THREE.ConeGeometry(r, 0.16, 26, 1, true).rotateX(-Math.PI / 2), plastic(0x3d4249), x + s * 5.2 + n.x * 0.33, y, z + 1.7 + n.z * 0.33, 0, -s * 0.22, 0);
      p.add(new THREE.SphereGeometry(r * 0.36, 14, 10), steel, x + s * 5.2 + n.x * 0.36, y, z + 1.7 + n.z * 0.36);
    }
  }
  for (let i = 0; i < 9; i++) {
    const at = x - 4 + i;
    p.add(soft(0.36, 0.16, 0.24, 0.05), dark, at, top + 0.08, z + front - 0.2);
    p.add(box(0.28, 0.02, 0.12), padLamp(), at, top + 0.165, z + front - 0.24);
  }
  p.add(new THREE.CylinderGeometry(0.2, 0.24, 0.05, 18), dark, x + 0.6, top + 0.03, z + 1.9);
  p.add(new THREE.CylinderGeometry(0.025, 0.025, 1.6, 8), steel, x + 0.6, top + 0.83, z + 1.9);
  p.add(new THREE.CapsuleGeometry(0.06, 0.1, 6, 12), dark, x + 0.6, top + 1.7, z + 1.94, 0.6, 0, 0);
}

/** Thin flag cloth: the sun behind it shows through. */
export function flagStuff(map: THREE.Texture): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.8, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.16 });
}
