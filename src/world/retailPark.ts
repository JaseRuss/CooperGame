import * as THREE from 'three';
import { canvasCloth, ironwork, masonry, sheeting, windowGlass } from '../look/aged';
import { plastic } from '../utils/plastic';
import { PartBuilder } from '../utils/modelKit';
import { groundMaterial, linePaint, painted } from '../look/ground';
import { litByNight, streetLight, windowLight } from '../look/lights';
import { shopGlass, type ShopInside } from '../look/shopfront';
import { HEDGE, HEDGE_PIECE } from '../look/flora/species';
import { Grove } from '../look/flora/Grove';
import { underfoot } from './footing';
import { signLetters } from './letters';

/** A shop is this wide, deep and tall to its parapet, and the solid part of it is this tall. */
export const SHOP = { wide: 48, deep: 36, tall: 12, solid: 14.7 };
const HALF = SHOP.wide / 2;
const FRONT = SHOP.deep / 2;
/** The glass stands back from the front, behind the piers. */
const GLASS = FRONT - 1.5;
const HEAD = 5.4;
const PIERS = [-23.25, -14.4, -5.1, 5.1, 14.4, 23.25];

const RED = 0xd03a2c;
const YELLOW = 0xf2b632;
const BLUE = 0x2f6fd0;
const GREEN = 0x2f9a4a;
const TEAL = 0x1f8f94;
const PINK = 0xd8487a;

const steel = (): THREE.Material => ironwork(0x3b4044, 0.15);
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

interface Look {
  /** The walls up to the top of the windows, the sheeting above them, and what's round the glass. */
  wall: THREE.Material;
  sheet: THREE.Material;
  frame: THREE.Material;
  inside: ShopInside;
}

/** What all the shops have: walls, piers and glass at the front, a flat roof with its machinery, and the loading doors round the back. */
function shell(group: THREE.Group, p: PartBuilder, look: Look): void {
  const { wall, sheet, frame } = look;
  const stone = masonry(0xb4afa2, 0);
  const felt = masonry(0x7f8283, 0);
  const metal = ironwork(0xa3a7a6, 0.25);
  const dark = steel();
  p.add(box(SHOP.wide - 0.2, HEAD, GLASS + FRONT - 0.1), wall, 0, HEAD / 2, (GLASS - FRONT + 0.1) / 2);
  p.add(box(SHOP.wide - 0.3, 5.8, SHOP.deep - 0.3), felt, 0, HEAD + 2.9, 0);
  p.add(box(SHOP.wide - 0.12, 0.12, SHOP.deep - 0.12), stone, 0, HEAD + 0.03, 0);
  // Ribbed sheeting, and a parapet with a metal cap.
  for (const [long, x, z, yaw] of [[SHOP.wide - 0.1, 0, FRONT - 0.06, 0], [SHOP.wide - 0.1, 0, 0.06 - FRONT, Math.PI], [SHOP.deep - 0.1, HALF - 0.06, 0, Math.PI / 2], [SHOP.deep - 0.1, 0.06 - HALF, 0, -Math.PI / 2]]) {
    const walls = new THREE.PlaneGeometry(long, SHOP.tall - HEAD - 0.1).translate(0, (SHOP.tall - HEAD - 0.1) / 2, 0);
    p.add(walls, sheet, x, HEAD + 0.1, z, 0, yaw, 0);
    const across = yaw === 0 || yaw === Math.PI;
    p.add(box(long, 1, 0.24), sheet, x - (across ? 0 : Math.sign(x) * 0.17), SHOP.tall - 0.52, z - (across ? Math.sign(z) * 0.17 : 0), 0, yaw, 0);
    p.add(box(long + 0.24, 0.16, 0.5), dark, x - (across ? 0 : Math.sign(x) * 0.1), SHOP.tall + 0.04, z - (across ? Math.sign(z) * 0.1 : 0), 0, yaw, 0);
  }

  // The front: piers with the glass between them, in frames.
  for (const x of PIERS) {
    p.add(box(1.3, HEAD, 1.5), wall, x, HEAD / 2, FRONT - 0.76);
    p.add(box(1.42, 0.45, 1.6), stone, x, 0.22, FRONT - 0.74);
  }
  for (let i = 0; i + 1 < PIERS.length; i++) {
    const [a, b] = [PIERS[i] + 0.65, PIERS[i + 1] - 0.65];
    const mid = (a + b) / 2;
    const door = i === 2;
    p.add(box(b - a, 0.34, 0.2), frame, mid, HEAD - 0.17, GLASS + 0.09);
    p.add(box(b - a, 0.09, 0.14), frame, mid, 3.3, GLASS + 0.08);
    if (!door) {
      p.add(box(b - a, 0.42, 0.3), stone, mid, 0.21, GLASS + 0.12);
      p.add(box(b - a, 0.07, 0.16), frame, mid, 0.45, GLASS + 0.08);
    }
    const n = 5;
    for (let k = 0; k <= n; k++) p.add(box(0.09, HEAD, 0.14), frame, a + ((b - a) * k) / n, HEAD / 2, GLASS + 0.08);
  }
  // Sliding doors under a box for their works, with a mat.
  p.add(box(6.2, 0.42, 0.46), dark, 0, 2.86, GLASS + 0.24);
  for (const x of [-2.9, -1.46, 0, 1.46, 2.9]) p.add(box(x ? 0.12 : 0.2, 2.7, 0.1), frame, x, 1.35, GLASS + 0.2);
  p.add(box(5.9, 0.16, 0.1), frame, 0, 0.1, GLASS + 0.2);
  for (const x of [-0.32, 0.32]) p.add(box(0.05, 0.9, 0.05), metal, x, 1.15, GLASS + 0.28);

  const glass = new THREE.Mesh(new THREE.PlaneGeometry(SHOP.wide - 1.6, HEAD).translate(0, HEAD / 2, GLASS + 0.02), shopGlass(look.inside, GLASS + 0.02));
  glass.receiveShadow = true;
  glass.userData.noSnow = true;
  group.add(glass);

  // On the roof: rooflights, and the machines that keep the shop cool.
  const deck = HEAD + 5.8;
  for (const x of [-15, -5, 5, 15]) {
    p.add(box(2.6, 0.34, 1.7), stone, x, deck + 0.17, 6);
    p.add(box(2.3, 0.2, 1.4), windowGlass(0x8ea6ad), x, deck + 0.4, 6);
  }
  for (const [x, z] of [[-13, -7], [2, -10], [13, -5]]) {
    p.add(box(4, 1.7, 2.6), metal, x, deck + 1.2, z);
    for (const s of [-1, 1]) {
      p.add(box(4.2, 0.24, 0.24), dark, x, deck + 0.2, z + s * 0.9);
      p.add(new THREE.CylinderGeometry(0.82, 0.88, 0.22, 24), dark, x + s * 1, deck + 2.13, z);
      p.add(new THREE.CylinderGeometry(0.1, 0.1, 0.3, 10), metal, x + s * 1, deck + 2.18, z);
      for (let b = 0; b < 4; b++) p.add(box(1.4, 0.03, 0.16), metal, x + s * 1, deck + 2.25, z, 0.25, (b * Math.PI) / 4, 0);
    }
    for (let k = 0; k < 6; k++) p.add(box(3.6, 0.05, 0.08), dark, x, deck + 0.6 + k * 0.22, z + 1.31, 0.5, 0, 0);
    p.add(box(0.8, 0.7, 5), metal, x - 1, deck + 0.75, z + 3.4);
    p.add(box(1, 0.9, 1), metal, x - 1, deck + 0.45, z + 6);
  }

  // Round the back: roller shutters over the loading bay, a door, and pipes down from the gutters.
  const back = -FRONT + 0.02;
  for (const x of [-13, -6.5]) {
    p.add(box(4.6, 4.7, 0.16), dark, x, 2.35, back - 0.02);
    for (let k = 0; k < 14; k++) p.add(box(4.1, 0.27, 0.1), metal, x, 0.4 + k * 0.29, back - 0.08);
    for (const s of [-1, 1]) p.add(box(0.3, 0.9, 0.24), plastic(0x24262a), x + s * 2, 0.55, back - 0.12);
  }
  p.add(box(1.5, 2.5, 0.12), dark, 8, 1.25, back - 0.02);
  p.add(box(1.2, 2.25, 0.08), ironwork(0x44606a, 0.3), 8, 1.15, back - 0.07);
  p.add(box(2.2, 0.14, 0.9), metal, 8, 2.75, back - 0.3);
  for (const [x, z] of [[-20, back - 0.04], [0, back - 0.04], [20, back - 0.04], [HALF - 0.02, -9], [HALF - 0.02, 9], [0.02 - HALF, -9], [0.02 - HALF, 9]]) {
    p.add(new THREE.CylinderGeometry(0.09, 0.09, SHOP.tall - 0.6, 10), dark, x, (SHOP.tall - 0.6) / 2, z);
    p.add(box(0.42, 0.36, 0.36), dark, x, SHOP.tall - 0.7, z);
  }
}

/** Letters standing off the wall at `z`, with their feet at `y`: they light up at night. */
function sign(group: THREE.Group, text: string, tall: number, y: number, z: number, colors: number[], glow = 1.5): void {
  const byColor = new Map<number, PartBuilder>();
  signLetters(text, tall, 0.24).forEach((g, i) => {
    const color = colors[i % colors.length];
    const p = byColor.get(color) ?? new PartBuilder();
    byColor.set(color, p.add(g, plastic(color), 0, y, z));
  });
  for (const [color, p] of byColor) for (const mesh of p.buildInto(group)) litByNight(mesh, color, glow);
}

/** Lamps in the ceiling over the pavement in front of the glass, on all night, and what falls on the ground from them and the windows. */
function downlights(group: THREE.Group): void {
  const spill = windowLight(SHOP.wide, 10, 0xffedd2, 11);
  spill.position.set(0, 0.11, GLASS);
  group.add(spill);
  const p = new PartBuilder();
  for (let x = -21; x <= 21; x += 3.5) if (!PIERS.some((at) => Math.abs(at - x) < 1)) p.add(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 14), plastic(0xfff0d0), x, HEAD - 0.045, FRONT - 0.7);
  for (const mesh of p.buildInto(group, false, false)) litByNight(mesh, 0xffe2b0, 5);
}

/** A supermarket trolley, about a metre long along Z. */
function trolley(p: PartBuilder, x: number, z: number, grip: THREE.Material): void {
  const wire = ironwork(0xb9bdbc, 0.1);
  const bar = (a: [number, number, number], b: [number, number, number], t: number, mat = wire) =>
    p.beam(new THREE.Vector3(x + a[0], a[1], z + a[2]), new THREE.Vector3(x + b[0], b[1], z + b[2]), t, mat);
  for (const s of [-1, 1]) {
    bar([s * 0.28, 1, -0.46], [s * 0.22, 0.98, 0.46], 0.03);
    bar([s * 0.24, 0.62, -0.4], [s * 0.2, 0.7, 0.42], 0.022);
    bar([s * 0.26, 0.81, -0.43], [s * 0.21, 0.84, 0.44], 0.016);
    bar([s * 0.28, 1, -0.46], [s * 0.26, 0.16, -0.36], 0.03);
    bar([s * 0.26, 0.16, -0.38], [s * 0.2, 0.16, 0.42], 0.03);
    for (let k = 0; k < 6; k++) bar([s * (0.275 - k * 0.01), 1, -0.36 + k * 0.15], [s * (0.235 - k * 0.006), 0.63 + k * 0.012, -0.34 + k * 0.145], 0.012);
    for (const w of [-0.34, 0.38]) p.add(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 10), plastic(0x222428), x + s * 0.22, 0.07, z + w, 0, 0, Math.PI / 2);
  }
  for (let k = 0; k < 5; k++) bar([-0.2 + k * 0.1, 0.98, 0.45], [-0.18 + k * 0.09, 0.7, 0.42], 0.012);
  for (let k = 0; k < 6; k++) bar([-0.23, 0.62 + k * 0.014, -0.34 + k * 0.15], [0.23, 0.62 + k * 0.014, -0.34 + k * 0.15], 0.012);
  p.add(new THREE.CylinderGeometry(0.025, 0.025, 0.6, 8), grip, x, 1.03, z - 0.5, 0, 0, Math.PI / 2);
}

function toyTown(): THREE.Group {
  const group = new THREE.Group();
  const p = new PartBuilder();
  shell(group, p, {
    wall: masonry(0xe9dfc6, 0),
    sheet: sheeting(0xe4e0d4),
    frame: plastic(0xf1efe8),
    inside: { half: HALF - 0.8, tall: HEAD, deep: 15, kind: 'shelves', color: PINK },
  });
  // The parapet's made of toy bricks.
  const colors = [RED, YELLOW, BLUE, GREEN];
  for (let i = 0; i < 8; i++) {
    const brick = plastic(colors[(i * 3) % 4]);
    const x = -HALF + 3 + i * 6;
    p.add(box(5.95, 1.9, 1.5), brick, x, SHOP.tall - 0.55, FRONT - 0.55);
    for (const s of [-1.98, 0, 1.98]) p.add(new THREE.CylinderGeometry(0.56, 0.56, 0.4, 22), brick, x + s, SHOP.tall + 0.58, FRONT - 0.55);
  }
  // A rainbow over the door.
  [RED, YELLOW, GREEN, BLUE].forEach((color, i) => {
    const r = 6.1 - i * 0.62;
    p.add(new THREE.TorusGeometry(r, 0.33, 12, 40, Math.PI), plastic(color), 0, 1.1, FRONT + 0.06);
    for (const s of [-1, 1]) p.add(new THREE.CylinderGeometry(0.33, 0.33, 1.1, 14), plastic(color), s * r, 0.55, FRONT + 0.06);
  });
  p.buildInto(group);
  sign(group, 'TOY TOWN', 2.1, 7.7, FRONT, [RED, YELLOW, BLUE, PINK, GREEN]);
  downlights(group);
  return group;
}

function megaMart(): THREE.Group {
  const group = new THREE.Group();
  const p = new PartBuilder();
  shell(group, p, {
    wall: masonry(0x8a5646, 0.15),
    sheet: sheeting(0xcfd3d2),
    frame: ironwork(0x30363a, 0.05),
    inside: { half: HALF - 0.8, tall: HEAD, deep: 22, kind: 'shelves', color: TEAL },
  });
  const teal = plastic(TEAL);
  p.add(box(SHOP.wide + 0.3, 1.5, 0.6), teal, 0, SHOP.tall - 0.6, FRONT);
  for (const s of [-1, 1]) {
    p.add(box(0.6, 1.5, SHOP.deep), teal, s * HALF, SHOP.tall - 0.6, 0);
    p.add(box(1.5, 6.5, 0.7), teal, s * 5.1, 3.25, FRONT + 0.05);
  }
  p.add(box(11.7, 1.1, 0.8), teal, 0, 6, FRONT + 0.05);
  for (let row = 0; row < 3; row++) for (let k = 0; k < 7; k++) trolley(p, -12.6 + row * 0.95 + k * 0.26, GLASS + 0.95, teal);
  p.buildInto(group);
  sign(group, 'MEGA MART', 2.3, 7.35, FRONT, [TEAL]);
  downlights(group);
  return group;
}

/** A burger the size of a car, for the roof. */
function burger(p: PartBuilder, x: number, y: number, z: number): void {
  const round = (points: [number, number][], mat: THREE.Material, up: number) => p.add(new THREE.LatheGeometry(points.map(([r, h]) => new THREE.Vector2(r, h)), 36), mat, x, y + up, z);
  const bun = plastic(0xd18a3a);
  round([[0.001, 0], [2.3, 0], [2.62, 0.16], [2.72, 0.5], [2.6, 0.78], [0.001, 0.8]], bun, 0);
  round([[0.001, 0], [2.6, 0], [2.86, 0.14], [2.9, 0.36], [2.78, 0.58], [0.001, 0.62]], plastic(0x5a3018), 1);
  p.add(new THREE.BoxGeometry(4.5, 0.12, 4.5), plastic(0xf5b62a), x, y + 1.68, z, 0, 0.5, 0);
  round([[0.001, 0], [2.5, 0], [2.62, 0.15], [2.5, 0.3], [0.001, 0.3]], plastic(0xc8362a), 1.76);
  // Lettuce, crinkled all the way round.
  const leaf = new THREE.RingGeometry(1.4, 3.15, 90, 3);
  const at = leaf.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const [a, r] = [Math.atan2(at.getY(i), at.getX(i)), Math.hypot(at.getX(i), at.getY(i))];
    const out = Math.max(0, (r - 1.9) / 1.25);
    at.setZ(i, out * (0.15 * Math.sin(a * 17) + 0.09 * Math.sin(a * 29 + 1)) - out * out * 0.22);
  }
  leaf.computeVertexNormals();
  const green = plastic(0x5fae3a).clone();
  green.side = THREE.DoubleSide;
  p.add(leaf, green, x, y + 2.16, z, -Math.PI / 2, 0, 0);
  round([[0.001, 0], [2.6, 0], [2.78, 0.2], [2.74, 0.6], [2.45, 1.15], [1.9, 1.6], [1.1, 1.9], [0.001, 2]], bun, 2.2);
  const seed = new THREE.SphereGeometry(0.13, 8, 6).scale(0.75, 0.5, 1.25);
  for (let i = 0; i < 46; i++) {
    const [a, h] = [i * 2.399, 0.1 + (i / 46) * 0.86];
    const r = 2.5 * Math.sqrt(1 - (1 - h) ** 1.6) * 0.98;
    const up = 2 * (1 - (r / 2.78) ** 2.6) + 0.02;
    p.add(seed, plastic(0xf4e3b4), x + Math.cos(a) * r, y + 2.2 + up, z + Math.sin(a) * r, 0, i, 0);
  }
}

function burgerBox(): THREE.Group {
  const group = new THREE.Group();
  const p = new PartBuilder();
  const red = plastic(RED);
  shell(group, p, {
    wall: masonry(0xe3dccb, 0.3),
    sheet: sheeting(0xb23a2a),
    frame: plastic(0xefe9da),
    inside: { half: HALF - 0.8, tall: HEAD, deep: 12, kind: 'counter', color: 0xa82a20 },
  });
  // A skirt of roof along the top of the front, in sheets with raised seams.
  const seamed = plastic(0x7d241a);
  p.add(box(SHOP.wide + 0.5, 0.2, 2.9), seamed, 0, SHOP.tall - 0.6, FRONT - 0.5, 1.02, 0, 0);
  for (let x = -HALF; x <= HALF; x += 1.2) p.add(box(0.07, 0.3, 2.92), seamed, x, SHOP.tall - 0.6, FRONT - 0.5, 1.02, 0, 0);
  p.add(box(SHOP.wide + 0.4, 0.3, 0.5), plastic(YELLOW), 0, SHOP.tall - 1.85, FRONT + 0.06);
  // Striped awnings over the windows.
  const [stripe, plain] = [canvasCloth(0xc23428), canvasCloth(0xefe6d2)];
  for (let i = 0; i + 1 < PIERS.length; i++) {
    if (i === 2) continue;
    const [a, b] = [PIERS[i] + 0.55, PIERS[i + 1] - 0.55];
    const n = 11;
    const w = (b - a) / n;
    for (let k = 0; k < n; k++) {
      const x = a + (k + 0.5) * w;
      const cloth = k % 2 ? plain : stripe;
      p.add(new THREE.PlaneGeometry(w, 1.95), cloth, x, 4.35, FRONT + 0.6, -0.92, 0, 0);
      const drop = new THREE.CircleGeometry(w / 2, 8, Math.PI, Math.PI);
      p.add(drop, cloth, x, 3.62, FRONT + 1.38);
      p.add(box(w, 0.16, 0.02), cloth, x, 3.69, FRONT + 1.37);
    }
    for (const x of [a, b]) p.beam(new THREE.Vector3(x, 3.76, FRONT - 0.1), new THREE.Vector3(x, 3.76, FRONT + 1.36), 0.05, steel(), true);
  }
  p.add(box(11.6, 1, 0.8), red, 0, 5.9, FRONT + 0.05);
  for (const s of [-1, 1]) p.add(box(1.4, 5.5, 0.7), red, s * 5.1, 2.75, FRONT + 0.05);
  burger(p, -16.5, SHOP.tall - 0.6, 11.5);
  p.buildInto(group);
  sign(group, 'BURGER BOX', 2.2, 7.1, FRONT, [YELLOW]);
  downlights(group);
  return group;
}

/** The three shops, left to right. Each stands on y 0 with its middle at the origin and its front facing +Z. */
export const SHOPS: { name: string; build: () => THREE.Group }[] = [
  { name: 'TOY TOWN', build: toyTown },
  { name: 'MEGA MART', build: megaMart },
  { name: 'BURGER BOX', build: burgerBox },
];

/** The sign by the road, with all the shops on it, both sides. */
export function shopsTotem(): THREE.Group {
  const group = new THREE.Group();
  const p = new PartBuilder();
  const metal = steel();
  const plinth = masonry(0x8a5646, 0.15);
  const [wide, tall, deep] = [6.6, 12.6, 0.8];
  p.add(box(wide + 0.8, 1.1, 1.8), plinth, 0, 0.4, 0);
  p.add(box(wide + 1, 0.16, 2), masonry(0xb4afa2, 0), 0, 1, 0);
  for (const s of [-1, 1]) p.add(box(0.36, tall, deep + 0.2), metal, (s * wide) / 2, tall / 2, 0);
  p.add(box(wide, 0.3, deep + 0.2), metal, 0, tall, 0);
  const panels: [string, number, number, number, number][] = [
    ['SHOPPING', 10.9, 2.7, TEAL, 0xfff8ec],
    ['TOY TOWN', 8.05, 2.5, 0xf4efe2, PINK],
    ['MEGA MART', 5.45, 2.5, 0xf4efe2, TEAL],
    ['BURGER BOX', 2.85, 2.5, RED, YELLOW],
  ];
  const words: [string, number, number][] = [];
  for (const [text, y, h, back, front] of panels) {
    p.add(box(wide - 0.3, h - 0.12, deep), plastic(back), 0, y, 0);
    words.push([text, y, front]);
  }
  p.buildInto(group);
  for (const [text, y, front] of words) {
    const letters = new PartBuilder();
    const size = Math.min(1.1, 5.6 / text.length / 0.86);
    for (const g of signLetters(text, size, 0.07, false)) for (const s of [0, 1]) letters.add(g, plastic(front), 0, y - size / 2, s ? -deep / 2 : deep / 2, 0, s * Math.PI, 0);
    for (const mesh of letters.buildInto(group, false)) litByNight(mesh, front, 1.6);
  }
  return group;
}

/** A tall lamp for the car park: a tapered pole with a saucer of light on top. */
export function carParkLamp(): THREE.Group {
  const group = new THREE.Group();
  const p = new PartBuilder();
  const pole = ironwork(0x8d9399, 0.25);
  const dark = steel();
  p.add(new THREE.CylinderGeometry(0.3, 0.34, 0.5, 16), masonry(0x9d998e, 0), 0, 0.25, 0);
  p.add(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 16), dark, 0, 0.53, 0);
  p.add(new THREE.CylinderGeometry(0.075, 0.14, 8.6, 14), pole, 0, 4.8, 0);
  p.add(box(0.11, 0.5, 0.03), dark, 0, 1.2, 0.12);
  p.add(new THREE.LatheGeometry([[0.08, -0.1], [0.16, 0], [0.95, 0.12], [1, 0.17], [0.9, 0.24], [0.3, 0.4], [0.001, 0.42]].map(([r, y]) => new THREE.Vector2(r, y)), 28), dark, 0, 9.05, 0);
  p.buildInto(group);
  const lens = new PartBuilder().add(new THREE.RingGeometry(0.2, 0.8, 28), pole, 0, 9.14, 0, Math.PI / 2, 0, 0);
  for (const mesh of lens.buildInto(group, false, false)) litByNight(mesh, 0xfff1d6, 6);
  group.add(streetLight(new THREE.Vector3(0, 9, 0), 13, 0xffdca8));
  return group;
}

/** Somewhere to leave your trolley: hoops with a clear roof over them, the size of a parking bay, open at the +Z end. */
export function trolleyShelter(): THREE.Group {
  const group = new THREE.Group();
  const p = new PartBuilder();
  const hoop = plastic(TEAL);
  for (const z of [-2.1, 0, 2.1]) {
    p.add(new THREE.TorusGeometry(1.5, 0.05, 8, 20, Math.PI), hoop, 0, 1.2, z);
    for (const s of [-1, 1]) p.add(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 8), hoop, s * 1.5, 0.6, z);
  }
  for (const s of [-1, 1]) for (const y of [0.35, 1.2]) p.add(box(0.05, 0.05, 4.2), hoop, s * 1.5, y, 0);
  for (const s of [-0.7, 0.7]) for (let k = 0; k < 7; k++) trolley(p, s, -1.5 + k * 0.32, hoop);
  p.buildInto(group);
  const roof = new THREE.Mesh(
    new THREE.CylinderGeometry(1.47, 1.47, 4.3, 24, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 1.2, 0),
    new THREE.MeshStandardMaterial({ color: 0xaec4c8, roughness: 0.12, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }),
  );
  roof.userData.noSnow = true;
  group.add(roof);
  return group;
}

/** Where on the car park its kerbed islands are: the middle of each, and how long it is. The lamps stand on them. */
export const ISLANDS = [22, 68].flatMap((z) => [-1, 1].map((s) => ({ x: s * 40, z, long: 50, wide: 3.4 })));

/** An island's outline, pulled in by `inset`. */
function island(long: number, wide: number, inset: number): THREE.Shape {
  const r = wide / 2 - inset;
  const end = long / 2 - wide / 2;
  const s = new THREE.Shape();
  s.absarc(end, 0, r, -Math.PI / 2, Math.PI / 2, false);
  s.absarc(-end, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  return s;
}

/**
 * What's on the car park besides the cars: kerbs round it (with gaps where the roads come in), long
 * islands with clipped hedges on, arrows, and a crossing to the shops. `half` is half the size of the
 * site, `back` where the tarmac starts, and `side` where along its sides the roads come in, all in the
 * space of `g`. Returns the hedges, which go in the scene itself.
 */
export function carParkFittings(g: THREE.Group, half: { x: number; z: number }, back: number, side: number, road: number): Grove {
  g.updateMatrixWorld(true);
  const p = new PartBuilder();
  const stone = masonry(0xa5a299, 0);
  const KERB = 0.15;
  const kerb = (x0: number, z0: number, x1: number, z1: number) => p.add(box(Math.abs(x1 - x0) || 0.2, 0.5, Math.abs(z1 - z0) || 0.2), stone, (x0 + x1) / 2, KERB - 0.25, (z0 + z1) / 2);
  const gap = road / 2 + 0.6;
  for (const s of [-1, 1]) {
    kerb(s * gap, half.z, s * half.x, half.z);
    kerb(s * half.x, back, s * half.x, side - gap);
    kerb(s * half.x, side + gap, s * half.x, half.z);
  }
  const soil: THREE.BufferGeometry[] = [];
  // (They'd look bare from across the car park if the hedges stopped as soon as a garden's do.)
  const hedges = new Grove({ ...HEDGE_PIECE, reach: [13, 420, 420] });
  for (const { x, z, long, wide } of ISLANDS) {
    const ring = island(long, wide, 0);
    ring.holes.push(island(long, wide, 0.22));
    p.add(new THREE.ExtrudeGeometry(ring, { depth: 0.5, bevelEnabled: false, curveSegments: 10 }), stone, x, KERB - 0.5, z, -Math.PI / 2, 0, 0);
    soil.push(new THREE.ShapeGeometry(island(long, wide, 0.2), 10).rotateX(-Math.PI / 2).translate(x, KERB - 0.03, z));
    const step = HEDGE.long * 0.98;
    const n = Math.floor((long - 5) / step);
    for (let i = 0; i < n; i++) {
      const at = x + (i - (n - 1) / 2) * step;
      if ([20, 60].some((lamp) => Math.abs(Math.abs(at) - lamp) < 2.2)) continue;
      const tall = 0.52 + 0.05 * Math.sin(at * 0.7 + z);
      hedges.plant(new THREE.Matrix4().compose(new THREE.Vector3(at, KERB - 0.05, z), new THREE.Quaternion(), new THREE.Vector3(1, tall, 1.15)).premultiply(g.matrixWorld));
    }
  }
  for (const mesh of p.buildInto(g, false)) underfoot(mesh);
  const bark = groundMaterial('litter', { color: 0x6d5a48 });
  for (const geometry of soil) {
    const mesh = new THREE.Mesh(geometry, bark);
    mesh.receiveShadow = true;
    g.add(underfoot(mesh));
  }

  // Paint: which way to go round the islands, where to stop, and where to cross.
  const paint = new PartBuilder();
  const white = linePaint(0xf2f0e6);
  const arrow = new THREE.ShapeGeometry(new THREE.Shape([[-2, -0.16], [0.6, -0.16], [0.6, -0.62], [2.1, 0], [0.6, 0.62], [0.6, 0.16], [-2, 0.16]].map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(-Math.PI / 2);
  const flat = (geo: THREE.BufferGeometry, x: number, z: number, yaw = 0) => paint.add(geo, white, x, 0.1, z, 0, yaw, 0);
  const strip = (w: number, d: number) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
  for (const x of [-62, -24, 24, 62]) {
    flat(arrow, x, 13, Math.PI);
    flat(arrow, x, 31);
    flat(arrow, x, 58.5, Math.PI);
  }
  for (const s of [-1, 1]) {
    flat(arrow, 3 * s, 73, (s * Math.PI) / 2);
    for (let k = 0; k < 6; k++) flat(strip(0.6, 0.3), -5.2 + k * 1 + (s > 0 ? 5.4 : 0), half.z - 1);
    for (let k = 0; k < 11; k++) flat(strip(0.3, 0.6), s * (half.x - 1), side - 5 + k);
  }
  for (let k = 0; k < 14; k++) flat(strip(4.2, 0.62), 0, back + 5 + k * 1.3);
  for (const mesh of paint.buildInto(g, false)) painted(mesh).userData.noSnow = true;
  return hedges;
}
