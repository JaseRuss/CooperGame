import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PartBuilder, tubeX } from '../utils/modelKit';
import { matt, plastic } from '../utils/plastic';
import { cord, lathe } from '../utils/shapes';
import type { GearId, GearSpot } from './Facility';
import { canvasCloth, timber } from '../look/aged';
import { beamMaterial, lightColumn } from '../look/lights';

/** What each piece of gear is, for the checklist. */
export const GEAR_INFO: Record<GearId, { name: string; what: string }> = {
  raincoats: { name: 'Raincoats', what: 'to stitch the raft from' },
  jackets: { name: 'Life jackets', what: 'so a hit from the air does not sink you' },
  pump: { name: 'Bellows pump', what: 'to blow the raft up' },
  paddles: { name: 'Paddles', what: 'to get across before the sun comes up' },
  cement: { name: 'Contact cement', what: 'to seal the raft' },
};

const PICKUP_RANGE = 1.7;
const BEAM_HEIGHT = 9;

interface Item {
  readonly spot: GearSpot;
  readonly group: THREE.Group;
  readonly model: THREE.Group;
  taken: boolean;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const soft = (w: number, h: number, d: number, r = 0.04) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) * 0.45));

/** One layer of a folded coat: a flat bundle, thicker at the fold and creased across. */
function folded(w: number, h: number, d: number, seed: number): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(w, h, d, 5, h * 0.34);
  const at = g.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const crease = 0.008 * Math.sin(x * 17 + seed * 3 + z * 6) + 0.006 * Math.sin(z * 25 - x * 9 + seed);
    at.setXYZ(i, x * (1 + 0.03 * Math.sin(z * 9 + seed)), y * (1 - 0.22 * (z / d)) + crease, z * (1 + 0.03 * Math.sin(x * 8 + seed * 2)));
  }
  g.computeVertexNormals();
  return g;
}

/** A life jacket lying on its back, 0.8 m across: two padded fronts, a collar, tapes and buckles. */
function lifeJacket(b: PartBuilder, y: number, yaw: number): void {
  const orange = matt(0xe25a18);
  const tape = matt(0xe9e2cd);
  const at = (g: THREE.BufferGeometry, mat: THREE.Material, x: number, up: number, z: number, ry = 0) =>
    b.addMatrix(g, mat, new THREE.Matrix4().makeRotationY(yaw).setPosition(0, y, 0).multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, up, z)));
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) at(soft(0.31, 0.15, 0.19, 0.06), orange, s * 0.19, 0, -0.19 + k * 0.185);
    at(soft(0.2, 0.16, 0.36, 0.07), orange, s * 0.35, 0.005, -0.05, s * 0.1);
    at(soft(0.035, 0.158, 0.56, 0.015), tape, s * 0.12, 0.002, 0);
    at(soft(0.09, 0.03, 0.07, 0.012), plastic(0x2a2c30), s * 0.05, 0.085, 0.06);
  }
  at(new THREE.TorusGeometry(0.2, 0.075, 12, 26, Math.PI).rotateX(Math.PI / 2).rotateY(Math.PI), orange, 0, 0.02, -0.27);
  at(soft(0.8, 0.02, 0.05, 0.008), tape, 0, 0.081, 0.06);
}

/** One piece of gear, modelled in plastic: about a metre across, standing on the ground at the origin. */
function buildModel(id: GearId): THREE.Group {
  const group = new THREE.Group();
  const b = new PartBuilder();
  const steel = plastic(0x8a9096);
  const wood = timber(0x8a6a3e);
  const dark = plastic(0x24262a);
  if (id === 'raincoats') {
    // A canvas kit bag, laced at one end, with a bundle of folded yellow raincoats strapped on top.
    const bag = canvasCloth(0x646c3e);
    b.add(lathe([[0, -0.47], [0.2, -0.47], [0.27, -0.44], [0.3, -0.36], [0.305, -0.1], [0.295, 0.12], [0.3, 0.3], [0.27, 0.39], [0.17, 0.45], [0.09, 0.47], [0.12, 0.52], [0.07, 0.5], [0, 0.46]], 36).rotateZ(-Math.PI / 2), bag, 0, 0.3, 0, 0, 0, 0, 1, 0.94, 1.04);
    b.add(new THREE.TorusGeometry(0.1, 0.014, 8, 24).rotateY(Math.PI / 2), matt(0xd9d0b4), 0.465, 0.3, 0);
    b.add(cord([[0.47, 0.22, 0.08], [0.56, 0.14, 0.12], [0.58, 0.04, 0.16], [0.52, 0.015, 0.24], [0.44, 0.015, 0.2]], 0.012, 30, 7), matt(0xd9d0b4));
    for (const x of [-0.24, 0.2]) b.add(new THREE.TorusGeometry(0.303, 0.012, 6, 40).rotateY(Math.PI / 2), matt(0x3a3a24), x, 0.3, 0, 0, 0, 0, 1.6, 0.94, 1.04);
    b.add(cord([[-0.3, 0.56, 0.1], [-0.16, 0.65, 0.2], [0.06, 0.65, 0.24], [0.2, 0.56, 0.14]], 0.022, 24, 8), matt(0x4b5130));
    const coats = [0xe2b526, 0xd8a81e, 0xe8bd34, 0xdcae22];
    for (let i = 0; i < 7; i++) b.add(folded(0.78 - i * 0.015 - (i % 2) * 0.03, 0.062, 0.54 - (i % 3) * 0.02, i), plastic(coats[i % 4]), 0, 0.63 + i * 0.053, (i % 2) * 0.012, 0, Math.sin(i * 2.3) * 0.07, 0);
    for (const x of [-0.2, 0.2]) {
      b.add(soft(0.055, 0.014, 0.6, 0.006), matt(0x33281d), x, 0.99, 0);
      for (const s of [-1, 1]) b.add(soft(0.055, 0.42, 0.014, 0.006), matt(0x33281d), x, 0.79, s * 0.3);
      b.add(soft(0.08, 0.02, 0.07, 0.008), plastic(0xc9b26a), x, 1.0, 0.14);
    }
  } else if (id === 'jackets') {
    for (let i = 0; i < 3; i++) lifeJacket(b, 0.09 + i * 0.17, i * 0.6 - 0.3);
  } else if (id === 'pump') {
    // A squeezebox: end boards with brass corners and buttons, pleated bellows, and a hose coiled off it.
    for (const s of [-1, 1]) {
      b.add(soft(0.52, 0.5, 0.09, 0.03), plastic(0x7a3a22), 0, 0.36, s * 0.42);
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.add(soft(0.09, 0.09, 0.1, 0.02), plastic(0xc9a850), x * 0.225, 0.36 + y * 0.215, s * 0.42);
      b.add(new THREE.RingGeometry(0.07, 0.135, 6).rotateY(s > 0 ? 0 : Math.PI), plastic(0xc9a850), 0, 0.36, s * 0.4665);
      for (let i = 0; i < 10; i++) b.add(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 10).rotateX(Math.PI / 2), plastic(0xefe8d6), (i % 5) * 0.055 - 0.11, 0.2 - Math.floor(i / 5) * 0.05 + 0.05, s * 0.47);
      b.add(cord([[-0.2, 0.52, s * 0.465], [-0.1, 0.52, s * 0.54], [0.1, 0.52, s * 0.54], [0.2, 0.52, s * 0.465]], 0.022, 20, 8), matt(0x33281d));
    }
    const pleats = 9;
    for (let i = 0; i < pleats; i++) {
      const z = -0.33 + (i / (pleats - 1)) * 0.66;
      // (Each pleat is two shallow pyramids base to base, square on.)
      for (const s of [-1, 1]) b.add(new THREE.CylinderGeometry(0.298, 0.333, 0.0412, 4, 1, true).rotateY(Math.PI / 4).rotateX((s * Math.PI) / 2), matt(i % 2 ? 0xa8302a : 0xd9cfb4), 0, 0.36, z + s * 0.0205);
    }
    const hose: number[][] = [[0.24, 0.3, 0.3], [0.36, 0.24, 0.32], [0.42, 0.1, 0.26]];
    for (let i = 0; i <= 44; i++) { const a = 0.9 + (i / 44) * Math.PI * 4.4; const r = 0.23 - (i / 44) * 0.1; hose.push([0.5 + Math.cos(a) * r, 0.035 + (i / 44) * 0.05, 0.02 + Math.sin(a) * r]); }
    b.add(cord(hose, 0.026, 170, 9), dark);
    b.add(tubeX(0.034, 0.1, 14), plastic(0xc9a850), 0.27, 0.3, 0.3);
  } else if (id === 'paddles') {
    // Two paddles hacked out of plywood, leant on a crate.
    for (let i = 0; i < 3; i++) for (const z of [-0.21, 0.21]) b.add(soft(0.56, 0.12, 0.025, 0.008), wood, 0, 0.07 + i * 0.135, z);
    for (let i = 0; i < 3; i++) for (const x of [-0.27, 0.27]) b.add(soft(0.025, 0.12, 0.4, 0.008), wood, x, 0.07 + i * 0.135, 0);
    for (const x of [-0.245, 0.245]) for (const z of [-0.18, 0.18]) b.add(soft(0.045, 0.4, 0.045, 0.008), wood, x, 0.2, z);
    b.add(soft(0.54, 0.02, 0.42, 0.006), wood, 0, 0.05, 0);
    const outline = new THREE.Shape();
    outline.moveTo(-0.03, 0);
    outline.lineTo(0.03, 0);
    outline.quadraticCurveTo(0.05, 0.1, 0.125, 0.16);
    outline.lineTo(0.135, 0.5);
    outline.quadraticCurveTo(0.13, 0.58, 0.05, 0.585);
    outline.lineTo(-0.06, 0.575);
    outline.quadraticCurveTo(-0.135, 0.56, -0.132, 0.49);
    outline.lineTo(-0.12, 0.17);
    outline.quadraticCurveTo(-0.05, 0.1, -0.03, 0);
    const blade = new THREE.ExtrudeGeometry(outline, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 10 }).translate(0, 0, -0.01);
    for (const [x, lean, roll] of [[-0.14, 0.24, 0.1], [0.15, 0.3, -0.13]]) {
      const m = new THREE.Matrix4().compose(v(x, 0.02, 0.345), new THREE.Quaternion().setFromEuler(new THREE.Euler(-lean, 0, roll)), v(1, 1, 1));
      const put = (g: THREE.BufferGeometry, mat: THREE.Material, y: number, z = 0) => b.addMatrix(g, mat, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, y, z)));
      put(new THREE.CylinderGeometry(0.026, 0.029, 1.2, 12), wood, 0.62);
      put(new THREE.CapsuleGeometry(0.034, 0.12, 5, 12).rotateZ(Math.PI / 2), wood, 0.03);
      put(blade, plastic(0xb98f56), 1.12);
      for (const y of [1.17, 1.22]) put(new THREE.TorusGeometry(0.036, 0.009, 6, 16).rotateX(Math.PI / 2), matt(0xe2dac0), y);
    }
  } else {
    // A big tin of contact cement, dribbled down its side, with a brush resting on the lid.
    b.add(lathe([[0, 0], [0.235, 0], [0.247, 0.008], [0.247, 0.02], [0.238, 0.028], [0.238, 0.39], [0.247, 0.398], [0.247, 0.412], [0.236, 0.42], [0.205, 0.42], [0.2, 0.408], [0, 0.408]], 44), steel);
    b.add(new THREE.CylinderGeometry(0.2395, 0.2395, 0.26, 44, 1, true), matt(0xb8302a), 0, 0.2, 0);
    b.add(new THREE.CylinderGeometry(0.2402, 0.2402, 0.1, 44, 1, true), matt(0xf0e6c8), 0, 0.215, 0);
    b.add(new THREE.CylinderGeometry(0.2408, 0.2408, 0.05, 20, 1, true, -0.9, 1.8), matt(0x24262a), 0, 0.215, 0);
    b.add(cord(Array.from({ length: 25 }, (_, i) => { const a = (i / 24) * Math.PI; return [Math.cos(a) * 0.25, 0.36 - Math.sin(a) * 0.2, 0.05 + Math.sin(a) * 0.19]; }), 0.008, 40, 6), steel);
    const glue = plastic(0xd9a848);
    b.add(new THREE.SphereGeometry(0.11, 22, 12), glue, 0.08, 0.412, 0.09, 0, 0, 0, 1.1, 0.14, 1);
    for (const [a, len, r] of [[0.75, 0.2, 0.022], [0.95, 0.11, 0.017], [0.5, 0.07, 0.015]]) b.add(new THREE.CapsuleGeometry(r, len, 5, 12), glue, Math.sin(a) * 0.242, 0.41 - len / 2, Math.cos(a) * 0.242, 0, 0, 0, 1, 1, 0.8);
    b.add(cord([[0.3, 0.44, -0.12], [0.1, 0.45, -0.03], [-0.06, 0.445, 0.05]], 0.016, 20, 10), wood);
    b.add(soft(0.12, 0.03, 0.09, 0.01), steel, 0.03, 0.446, 0.004, 0, 0.42, 0);
    b.add(soft(0.12, 0.026, 0.085, 0.012), matt(0x2a221a), -0.075, 0.44, 0.055, 0, 0.42, 0.05);
    b.add(soft(0.05, 0.028, 0.088, 0.012), glue, -0.13, 0.436, 0.08, 0, 0.42, 0.05);
  }
  b.buildInto(group);
  return group;
}

/**
 * The escape gear lying about the prison, as at Alcatraz in 1962: raincoats for the raft, life
 * jackets, a squeezebox for a pump, paddles and contact cement. Each is marked with a tall
 * golden beam (so it can be found in the dark from across the yard); walk over one to take it.
 */
export class Gear {
  readonly group = new THREE.Group();
  private readonly items: Item[] = [];
  private readonly beamMaterial = beamMaterial(0xffc040, 0.32, 0.1, true);
  private readonly ringMaterial = new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });

  constructor(spots: GearSpot[]) {
    const beam = lightColumn(0.45, BEAM_HEIGHT, 0xffffff, 1).geometry;
    const ring = new THREE.RingGeometry(0.92, 1.06, 72).rotateX(-Math.PI / 2);
    for (const spot of spots) {
      const group = new THREE.Group();
      group.position.set(spot.x, 0, spot.z);
      const model = buildModel(spot.id);
      model.scale.setScalar(1.25);
      const b = new THREE.Mesh(beam, this.beamMaterial);
      const r = new THREE.Mesh(ring, this.ringMaterial);
      r.position.y = 0.06;
      group.add(model, b, r);
      this.group.add(group);
      this.items.push({ spot, group, model, taken: false });
    }
  }

  get total(): number {
    return this.items.length;
  }

  get collected(): GearId[] {
    return this.items.filter((i) => i.taken).map((i) => i.spot.id);
  }

  has(id: GearId): boolean {
    return this.items.some((i) => i.spot.id === id && i.taken);
  }

  get complete(): boolean {
    return this.items.every((i) => i.taken);
  }

  /** What's still to find, in the order it's listed. */
  get missing(): GearId[] {
    return this.items.filter((i) => !i.taken).map((i) => i.spot.id);
  }

  /** The nearest piece still lying about, or null. */
  nearest(from: THREE.Vector3): THREE.Vector3 | null {
    let best: Item | null = null;
    let bestD = Infinity;
    for (const i of this.items) {
      const d = Math.hypot(i.spot.x - from.x, i.spot.z - from.z);
      if (!i.taken && d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best ? new THREE.Vector3(best.spot.x, 1.2, best.spot.z) : null;
  }

  /** Spins and bobs each piece once, while allowing either player to collect it. */
  update(time: number, player: THREE.Vector3 | null, player2: THREE.Vector3 | null = null): GearId[] {
    const got: GearId[] = [];
    for (const i of this.items) {
      if (i.taken) continue;
      i.model.rotation.y = time * 0.9;
      i.model.position.y = 0.12 + Math.sin(time * 2.2 + i.spot.x) * 0.08;
      const playerNear = player !== null && Math.hypot(i.spot.x - player.x, i.spot.z - player.z) < PICKUP_RANGE && Math.abs(player.y) < 2;
      const player2Near = player2 !== null && Math.hypot(i.spot.x - player2.x, i.spot.z - player2.z) < PICKUP_RANGE && Math.abs(player2.y) < 2;
      if (playerNear || player2Near) {
        i.taken = true;
        i.group.visible = false;
        got.push(i.spot.id);
      }
    }
    this.beamMaterial.opacity = 0.17 + Math.sin(time * 3) * 0.05;
    return got;
  }
}
