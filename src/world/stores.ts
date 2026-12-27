import * as THREE from 'three';
import { ironwork, sacking, timber } from '../look/aged';
import { shining } from '../look/lights';
import { PartBuilder, sack, tubeZ } from '../utils/modelKit';
import { plastic, shade } from '../utils/plastic';

/** What an army leaves lying about: ammunition boxes, oil drums, shells and walls of sandbags, for `PartBuilder`. */

const PINE = 0x9c7b4e;

let marks: THREE.MeshStandardMaterial | null = null;
/** What's stencilled on the boxes: four labels, one above another. */
function labels(): THREE.MeshStandardMaterial {
  if (marks) return marks;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const c = canvas.getContext('2d') as CanvasRenderingContext2D;
  c.fillStyle = c.strokeStyle = '#241c12';
  c.textAlign = 'center';
  const lines = [
    ['105 MM HOW.', 'CARTRIDGE  HE', 'LOT 4-1944'],
    ['GRENADES', 'HAND FRAG', '25 PCS'],
    ['CAL .30', '1500 CARTRIDGES', 'IN BANDOLEERS'],
    ['RATIONS', 'TYPE C', 'KEEP DRY'],
  ];
  lines.forEach(([big, mid, small], i) => {
    const y = i * 256;
    c.font = 'bold 78px "Arial Narrow", Impact, Arial, sans-serif';
    c.fillText(big, 256, y + 96, 480);
    c.font = 'bold 48px "Arial Narrow", Arial, sans-serif';
    c.fillText(mid, 256, y + 154, 470);
    c.font = '34px "Arial Narrow", Arial, sans-serif';
    c.fillText(small, 256, y + 204, 440);
  });
  // Paint through a stencil on rough wood: it misses in places.
  c.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = `rgba(0,0,0,${0.25 + ((i * 37) % 60) / 100})`;
    c.fillRect((i * 197) % 512, (i * 421) % 1024, 2 + (i % 9), 1 + (i % 2));
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  marks = new THREE.MeshStandardMaterial({ map, transparent: true, opacity: 0.85, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  return marks;
}

/** A box of boards standing on the ground at (x, y, z): battens round every side, a brace, a lid, and what's in it stencilled on two sides (`which`, or -1 for a plain box). */
export function crate(p: PartBuilder, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, which = 0, color = PINE): void {
  const board = timber(color);
  const batten = timber(shade(color, 0.82));
  const at = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  const m = new THREE.Matrix4();
  const put = (g: THREE.BufferGeometry, mat: THREE.Material, px: number, py: number, pz: number, ry = 0, rz = 0) =>
    p.addMatrix(g, mat, m.makeRotationFromEuler(new THREE.Euler(0, ry, rz, 'YXZ')).setPosition(px, py, pz).premultiply(at));
  const T = 0.035 + Math.min(w, h, d) * 0.012; // the battens' thickness
  const B = Math.min(0.16, Math.min(w, h) * 0.15); // and how wide they are
  put(new THREE.BoxGeometry(w - T * 2, h - T * 2, d - T * 2), board, 0, h / 2, 0);
  for (const [long, deep, ry] of [[w, d, 0], [w, d, Math.PI], [d, w, Math.PI / 2], [d, w, -Math.PI / 2]]) {
    const out = deep / 2 - T / 2;
    const face = (g: THREE.BufferGeometry, u: number, v: number, rz = 0) => put(g, batten, Math.cos(ry) * u + Math.sin(ry) * out, v, -Math.sin(ry) * u + Math.cos(ry) * out, ry, rz);
    for (const s of [-1, 1]) {
      face(new THREE.BoxGeometry(long, B, T), 0, h / 2 + s * (h / 2 - B / 2));
      face(new THREE.BoxGeometry(B, h - B * 2, T), s * (long / 2 - B / 2), h / 2);
    }
    const label = which >= 0 && (ry === 0 || ry === Math.PI);
    if (!label) {
      // The brace, corner to corner on the ends.
      const run = long - B * 2;
      const rise = h - B * 2;
      face(new THREE.BoxGeometry(Math.hypot(run, rise) - B * 0.9, B * 0.85, T * 0.7), 0, h / 2, Math.atan2(rise, run));
      continue;
    }
    const tall = Math.min((h - B * 2) * 0.86, (long - B * 2) * 0.5);
    const g = new THREE.PlaneGeometry(tall * 2, tall);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - ((which % 4) + 1 - uv.getY(i)) / 4);
    const off = deep / 2 - T + 0.004;
    put(g, labels(), Math.sin(ry) * off, h / 2, Math.cos(ry) * off, ry);
  }
  // The lid's boards, with a gap between them, on two cleats.
  const planks = Math.max(2, Math.round(d / 0.32));
  for (let i = 0; i < planks; i++) put(new THREE.BoxGeometry(w + 0.02, 0.03, d / planks - 0.012), board, 0, h + 0.012, ((i + 0.5) / planks - 0.5) * d);
  for (const s of [-1, 1]) put(new THREE.BoxGeometry(B, 0.03, d * 0.96), batten, s * w * 0.3, h + 0.04, 0);
}

let drumShape: THREE.BufferGeometry | null = null;
/** An oil drum 1 m tall and 0.66 across, its foot at y 0: rolled rims, two hoops to roll it on, and a sunken lid. */
function drumGeometry(): THREE.BufferGeometry {
  if (drumShape) return drumShape;
  const profile: [number, number][] = [
    [0.3, 0.02], [0.325, 0], [0.335, 0.015], [0.325, 0.03], [0.32, 0.05],
    [0.32, 0.31], [0.328, 0.32], [0.337, 0.335], [0.328, 0.35], [0.32, 0.36],
    [0.32, 0.64], [0.328, 0.65], [0.337, 0.665], [0.328, 0.68], [0.32, 0.69],
    [0.32, 0.95], [0.325, 0.97], [0.335, 0.985], [0.325, 1], [0.312, 0.995], [0.306, 0.965], [0, 0.965],
  ];
  drumShape = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 20);
  return drumShape;
}

/** An oil drum `tall` metres high standing at (x, y, z), or lying along its `yaw` if it's `down`. */
export function drum(p: PartBuilder, x: number, y: number, z: number, tall: number, color: number, yaw = 0, down = false): void {
  const paint = ironwork(color, 0.35);
  const steel = plastic(shade(color, 0.6));
  const at = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(down ? Math.PI / 2 : 0, yaw, 0, 'YXZ'));
  at.scale(new THREE.Vector3(tall, tall, tall)).setPosition(x, y + (down ? 0.335 * tall : 0), z);
  const m = new THREE.Matrix4();
  p.addMatrix(drumGeometry(), paint, at);
  for (const [r, a, size] of [[0.21, 0.4, 0.038], [0.22, 3.6, 0.022]]) {
    p.addMatrix(new THREE.CylinderGeometry(size, size, 0.03, 10), steel, m.makeTranslation(Math.cos(a) * r, 0.975, Math.sin(a) * r).premultiply(at));
  }
}

/**
 * A fire in an old oil drum, as sentries keep going: the lid cut out, holes knocked round the bottom for
 * the draught with the embers showing through, and logs sticking out. Put a `flame` where it says.
 */
export function drumFire(p: PartBuilder, x: number, y: number, z: number, tall = 0.88): THREE.Vector3 {
  const r = tall * 0.33;
  const rusty = ironwork(0x7a4a34, 1);
  const embers = shining(0xff7a22, 2.4);
  const shell = new THREE.CylinderGeometry(r, r, tall, 20, 1, true);
  const inside = new THREE.CylinderGeometry(r * 0.96, r * 0.96, tall * 0.98, 20, 1, true).scale(-1, 1, 1);
  const facing = inside.attributes.normal;
  for (let i = 0; i < facing.count; i++) facing.setXYZ(i, -facing.getX(i), 0, -facing.getZ(i));
  p.add(shell, rusty, x, y + tall / 2, z);
  p.add(inside, rusty, x, y + tall / 2, z);
  for (const t of [0.01, 0.34, 0.66, 0.99]) p.add(new THREE.TorusGeometry(r * 1.01, tall * 0.016, 6, 20).rotateX(Math.PI / 2), rusty, x, y + tall * t, z);
  p.add(new THREE.CircleGeometry(r * 0.95, 18).rotateX(-Math.PI / 2), embers, x, y + tall * 0.8, z);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.2;
    p.add(new THREE.CircleGeometry(tall * 0.045, 8), embers, x + Math.sin(a) * r * 1.012, y + tall * (0.14 + 0.09 * (i % 2)), z + Math.cos(a) * r * 1.012, 0, a);
  }
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + 0.4;
    p.add(new THREE.CylinderGeometry(tall * 0.04, tall * 0.05, tall * 0.62, 7), timber(0x3a2a1e), x + Math.cos(a) * r * 0.45, y + tall * 0.95, z + Math.sin(a) * r * 0.45, Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
  }
  return new THREE.Vector3(x, y + tall * 0.82, z);
}

/** A field gun's shell standing on its base at (x, y, z): a brass case, and a shell `long` metres in all. */
export function shell(p: PartBuilder, x: number, y: number, z: number, long: number): void {
  const r = long * 0.075;
  const profile = ([[0, 0], [1.12, 0], [1.12, 0.02], [1, 0.03], [1, 0.5], [0.9, 0.52], [0.9, 0.55]] as [number, number][]).map(([a, h]) => new THREE.Vector2(a * r, h * long));
  p.add(new THREE.LatheGeometry(profile, 10), ironwork(0xb88f3e, 0), x, y, z);
  const nose = ([[0.9, 0.53], [0.98, 0.54], [0.98, 0.7], [0.86, 0.8], [0.62, 0.9], [0.34, 0.96], [0.3, 1], [0, 1]] as [number, number][]).map(([a, h]) => new THREE.Vector2(a * r, h * long));
  p.add(new THREE.LatheGeometry(nose, 10), plastic(0x5d6238), x, y, z);
}

const BAG = sack(1.08, 0.33, 0.48, 10, [0, 0.45, 0.8, 1]);
const SACKS = [0xb3a274, 0xa39263, 0xbba981, 0x978a60];

/**
 * A wall of sandbags, `rows` high, along a path on the ground: laid like bricks, half a bag along
 * from the row under it. `path(t)` says where it runs for `t` from 0 to 1.
 */
export function bagWall(p: PartBuilder, path: (t: number) => THREE.Vector3, long: number, rows: number, seed = 1): void {
  const count = Math.max(2, Math.round(long / 0.92));
  const here = new THREE.Vector3();
  let n = seed * 7;
  const jitter = (by: number) => ((Math.sin(++n * 127.1) * 43758.5453) % 1) * by;
  for (let row = 0; row < rows; row++) {
    const shift = row % 2 ? 0.5 : 0;
    for (let i = 0; i < count - (row % 2 ? 1 : 0); i++) {
      const t = (i + 0.5 + shift) / count;
      here.copy(path(t));
      const ahead = path(Math.min(1, t + 0.02)).sub(path(Math.max(0, t - 0.02)));
      const yaw = Math.atan2(-ahead.z, ahead.x);
      const which = Math.abs(Math.floor(jitter(97)));
      p.add(BAG, sacking(SACKS[which % SACKS.length]), here.x, here.y + 0.15 + row * 0.27, here.z, jitter(0.07), yaw + jitter(0.09), jitter(0.06));
    }
  }
}

/** A brass lamp with a handle, hanging from (x, y, z). */
export function lantern(p: PartBuilder, x: number, y: number, z: number, glass: THREE.Material): void {
  const metal = ironwork(0x5a4c30, 0.3);
  p.add(new THREE.TorusGeometry(0.09, 0.008, 5, 14), metal, x, y - 0.1, z);
  p.add(new THREE.CylinderGeometry(0.035, 0.075, 0.07, 10), metal, x, y - 0.21, z);
  p.add(new THREE.CylinderGeometry(0.06, 0.06, 0.15, 10), glass, x, y - 0.32, z);
  p.add(new THREE.CylinderGeometry(0.08, 0.09, 0.07, 12), metal, x, y - 0.43, z);
  for (const s of [-1, 1]) p.add(tubeZ(0.006, 0.006, 0.01, 5), metal, x + s * 0.07, y - 0.32, z, Math.PI / 2, 0, 0, 1, 1, 18);
}
