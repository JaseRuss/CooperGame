import * as THREE from 'three';
import { pyramidRoof } from '../world/roofs';
import RAPIER from '@dimforge/rapier3d-compat';
import { PartBuilder, sandbagGeometry } from '../utils/modelKit';
import { lightColumn } from '../look/lights';
import { plastic, shade } from '../utils/plastic';
import { CHRISTMAS } from '../core/season';
import { christmasTree, festiveMesh, put, snowman } from '../look/festive';
import { frost, linePaint, painted, roadMaterial, wornGround, type Worn } from '../look/ground';
import { flagCloth, streaming } from '../look/flag';
import { canvasCloth, ironwork, masonry, sacking, thatch, timber, windowGlass } from '../look/aged';
import { fieldGun } from '../trench/Guns';
import { underfoot } from '../world/footing';
import { toyJet } from '../world/jet';
import { skidMarks } from '../world/skids';
import { bagWall, crate, drum, shell } from '../world/stores';
import { ridgeTent } from '../world/tent';
import { corrugatedArch, corrugatedSheet } from '../world/yard';
import { ammoDump, hut, type HutLook } from './huts';
import { flame } from '../look/fire';
import { rockGeometry, stoneMaterial } from '../look/rock';

const WOOD = 0x8b5e38;
const WOOD_DARK = 0x5a3b24;
/** Bare ground: the same as the roads. */
const EARTH = 0x6a5236;

/** Fixed colliders in one body, in the default (walls) collision group. */
export class Solids {
  private readonly body: RAPIER.RigidBody;
  constructor(private readonly world: RAPIER.World) {
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  }
  box(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw = 0): RAPIER.Collider {
    return this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }),
      this.body,
    );
  }
  cylinder(x: number, z: number, r: number, h: number, y0 = 0): RAPIER.Collider {
    return this.world.createCollider(RAPIER.ColliderDesc.cylinder(h / 2, r).setTranslation(x, y0 + h / 2, z), this.body);
  }
  remove(c: RAPIER.Collider): void {
    this.world.removeCollider(c, false);
  }
}

/** Something that can be blown up: a hut's ammo dump, a parked jet. */
export class Target {
  hp: number;
  alive = true;
  /** Set to run something when it goes up. */
  onDestroyed: (() => void) | null = null;
  private readonly colliders: RAPIER.Collider[];

  constructor(
    readonly name: string,
    readonly root: THREE.Object3D,
    readonly pos: THREE.Vector3,
    /** How far from its middle a blast still reaches it. */
    readonly radius: number,
    hp: number,
    colliders: RAPIER.Collider[],
    private readonly solids: Solids,
  ) {
    this.hp = hp;
    this.colliders = colliders;
  }

  hurt(n: number): void {
    if (!this.alive) return;
    this.hp -= n;
    if (this.hp > 0) return;
    this.alive = false;
    for (const c of this.colliders) this.solids.remove(c);
    this.root.visible = false;
    this.onDestroyed?.();
  }
}

// ---------- lookout towers ----------

const LOOKOUT_TOP = 15.2;

/**
 * A wooden lookout tower standing over the canopy: four slanting legs, braces, a platform with a
 * rail (and a gap at the head of the ladder) and a roof. Climb the ladder on its south side to
 * see a long way and put the country round it on the map.
 */
export class Lookout {
  readonly top = LOOKOUT_TOP;
  /** Where he stands to start climbing, where he steps off at the top, and the spot at the head of the ladder that takes him down. */
  readonly foot: THREE.Vector3;
  readonly arrive: THREE.Vector3;
  readonly hatch: THREE.Vector3;
  constructor(solids: Solids, scene: THREE.Scene, readonly x: number, readonly z: number) {
    this.foot = new THREE.Vector3(x, 0, z + 4.4);
    this.arrive = new THREE.Vector3(x, LOOKOUT_TOP, z + 0.2);
    this.hatch = new THREE.Vector3(x, LOOKOUT_TOP, z + 2.9);
    const wood = timber(WOOD);
    const dark = timber(WOOD_DARK);
    const plank = timber(shade(WOOD, 1.15));
    const stone = masonry(0x8d8f88, 0.3, 0);
    const roofMat = thatch(0x8a6a3a);
    const roofDark = thatch(shade(0x8a6a3a, 0.72));
    const cloth = canvasCloth(0xc4a468);
    const bagMat = sacking(0xb5a47a);
    const iron = ironwork(0x4a4d52);
    const lamp = plastic(0xffe9a8);
    const p = new PartBuilder();
    const T = LOOKOUT_TOP;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const v = (px: number, py: number, pz: number) => new THREE.Vector3(px, py, pz);
    for (const [sx, sz] of corners) {
      // Stone footing, then a leg that leans in towards the platform.
      p.add(new THREE.BoxGeometry(1.5, 0.5, 1.5), stone, x + sx * 3.9, 0.25, z + sz * 3.9);
      p.add(new THREE.BoxGeometry(1.1, 0.2, 1.1), stone, x + sx * 3.9, 0.6, z + sz * 3.9);
      p.beam(v(x + sx * 3.9, 0, z + sz * 3.9), v(x + sx * 2.9, T, z + sz * 2.9), 0.7, dark, true);
      // Iron straps where the braces meet the leg.
      for (const y of [4.5, 9, 13]) {
        const inset = 3.9 - (y / T) * 1.0;
        p.add(new THREE.BoxGeometry(0.85, 0.22, 0.85), iron, x + sx * inset, y, z + sz * inset);
      }
      solids.cylinder(x + sx * 3.4, z + sz * 3.4, 0.55, T);
    }
    // Ring beams and cross braces on each face, at three heights.
    for (const y of [4.5, 9, 13]) {
      const inset = 3.9 - (y / T) * 1.0;
      for (let i = 0; i < 4; i++) {
        const [ax, az] = corners[i];
        const [bx, bz] = corners[(i + 1) % 4];
        p.beam(v(x + ax * inset, y, z + az * inset), v(x + bx * inset, y, z + bz * inset), 0.34, dark);
        p.beam(v(x + ax * inset, y, z + az * inset), v(x + bx * inset, y + 2.2, z + bz * inset), 0.3, wood);
        p.beam(v(x + ax * inset, y + 2.2, z + az * inset), v(x + bx * inset, y, z + bz * inset), 0.3, wood);
      }
    }
    // Under the deck: joists, with a fascia round the edge.
    p.add(new THREE.BoxGeometry(7.8, 0.3, 7.8), dark, x, T - 0.55, z);
    for (let i = -3; i <= 3; i++) p.add(new THREE.BoxGeometry(0.22, 0.4, 7.4), wood, x + i, T - 0.35, z);
    // The deck itself: planks in two tones.
    for (let i = 0; i < 16; i++) {
      p.add(new THREE.BoxGeometry(0.46, 0.14, 7.6), i % 2 ? plank : wood, x - 3.5 + i * 0.467, T - 0.13, z);
    }
    solids.box(x, T - 0.2, z, 3.8, 0.2, 3.8);
    // Rails: top and middle on every side, the south ones split at the gap, with posts between.
    for (const h of [1.05, 0.55]) {
      p.add(new THREE.BoxGeometry(7.6, 0.14, 0.14), wood, x, T + h, z - 3.7);
      for (const sx of [-1, 1]) p.add(new THREE.BoxGeometry(0.14, 0.14, 7.6), wood, x + sx * 3.7, T + h, z);
    }
    for (const h of [1.05, 0.55]) {
      p.add(new THREE.BoxGeometry(3.2, 0.14, 0.14), wood, x - 2.5, T + h, z + 3.7);
      p.add(new THREE.BoxGeometry(3.2, 0.14, 0.14), wood, x + 2.5, T + h, z + 3.7);
    }
    for (const [sx, sz] of corners) {
      p.add(new THREE.BoxGeometry(0.3, 5, 0.3), dark, x + sx * 3.6, T + 2.5, z + sz * 3.6);
      p.add(new THREE.BoxGeometry(0.42, 0.14, 0.42), iron, x + sx * 3.6, T + 0.1, z + sz * 3.6);
    }
    for (let i = -3; i <= 3; i++) {
      p.add(new THREE.BoxGeometry(0.1, 1, 0.1), wood, x + i, T + 0.5, z - 3.7);
      p.add(new THREE.BoxGeometry(0.1, 1, 0.1), wood, x - 3.7, T + 0.5, z + i);
      p.add(new THREE.BoxGeometry(0.1, 1, 0.1), wood, x + 3.7, T + 0.5, z + i);
      if (Math.abs(i) > 1) p.add(new THREE.BoxGeometry(0.1, 1, 0.1), wood, x + i, T + 0.5, z + 3.7);
    }
    solids.box(x, T + 0.7, z - 3.7, 3.8, 0.7, 0.15);
    solids.box(x - 3.7, T + 0.7, z, 0.15, 0.7, 3.8);
    solids.box(x + 3.7, T + 0.7, z, 0.15, 0.7, 3.8);
    solids.box(x - 2.4, T + 0.7, z + 3.7, 1.4, 0.7, 0.15);
    solids.box(x + 2.4, T + 0.7, z + 3.7, 1.4, 0.7, 0.15);
    // The ladder's gap is open to the eye but shut to feet: the way down is the hatch spot just inside it.
    solids.box(x, T + 0.7, z + 3.75, 1.1, 0.7, 0.1);
    // Sandbags stacked along the north rail, and a crate in the corner (just for looks).
    const bag = sandbagGeometry(0.75, 0.26);
    for (let i = 0; i < 5; i++) {
      p.add(bag, bagMat, x - 2.2 + i * 0.85, T + 0.18, z - 3.1, 0, i % 2 ? 0.08 : -0.06);
      if (i > 0 && i < 4) p.add(bag, bagMat, x - 1.8 + (i - 1) * 0.85, T + 0.6, z - 3.1, 0, 0.05);
    }
    p.add(new THREE.BoxGeometry(0.9, 0.7, 0.9), wood, x - 2.8, T + 0.35, z + 2.6, 0, 0.3);
    // Roof: a stepped hip roof of shingle layers on a fascia, with a finial.
    p.add(new THREE.BoxGeometry(7.4, 0.2, 0.2), dark, x, T + 5.05, z - 3.6);
    p.add(new THREE.BoxGeometry(7.4, 0.2, 0.2), dark, x, T + 5.05, z + 3.6);
    p.add(new THREE.BoxGeometry(0.2, 0.2, 7.4), dark, x - 3.6, T + 5.05, z);
    p.add(new THREE.BoxGeometry(0.2, 0.2, 7.4), dark, x + 3.6, T + 5.05, z);
    for (let k = 0; k < 3; k++) {
      p.add(pyramidRoof(6.6 - k * 1.45, 1.5), k % 2 ? roofMat : roofDark, x, T + 5.75 + k * 0.85, z);
    }
    p.add(new THREE.ConeGeometry(0.35, 0.9, 6), iron, x, T + 8.65, z);
    // A lamp on a bracket at the north-east corner, pointing out over the canopy.
    p.beam(v(x + 3.6, T + 4.4, z - 3.6), v(x + 4.3, T + 4.2, z - 4.3), 0.14, iron);
    p.add(new THREE.CylinderGeometry(0.4, 0.3, 0.6, 10), iron, x + 4.4, T + 4.2, z - 4.4, Math.PI / 2 - 0.4, Math.PI / 4);
    p.add(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 10), lamp, x + 4.62, T + 4.14, z - 4.62, Math.PI / 2 - 0.4, Math.PI / 4);
    // The ladder up the south face, braced off the legs every few metres.
    for (const s of [-0.5, 0.5]) p.add(new THREE.BoxGeometry(0.14, T, 0.14), dark, x + s, T / 2, z + 3.9 + 0.35);
    for (let y = 0.5; y < T; y += 0.6) p.add(new THREE.BoxGeometry(1, 0.1, 0.1), wood, x, y, z + 4.25);
    for (const y of [3, 6.5, 10, 13.5]) {
      const inset = 3.9 - (y / T) * 1.0;
      for (const s of [-0.5, 0.5]) p.beam(v(x + s, y, z + 4.25), v(x + s, y, z + inset), 0.12, iron);
    }
    // A sack-cloth flag on a pole from the roof.
    p.add(new THREE.CylinderGeometry(0.06, 0.08, 3.2, 6), dark, x + 3.6, T + 6.9, z - 3.6);
    p.add(new THREE.BoxGeometry(1.5, 0.9, 0.04), cloth, x + 4.4, T + 8.1, z - 3.6);
    for (const m of p.buildInto(scene as unknown as THREE.Object3D)) frost(m);
  }
}

// ---------- huts and outposts ----------

/** Stands a hut somewhere, with a collider round it, and returns it. */
function placeHut(obj: THREE.Group, scene: THREE.Scene, solids: Solids, x: number, z: number, yaw: number): { obj: THREE.Object3D; colliders: RAPIER.Collider[]; center: THREE.Vector3; height: number } {
  obj.rotation.y = yaw;
  obj.position.set(x, 0, z);
  scene.add(frost(obj));
  obj.updateMatrixWorld(true);
  const placed = new THREE.Box3().setFromObject(obj);
  const size = placed.getSize(new THREE.Vector3());
  const collider = solids.box(x, size.y / 2, z, (size.x / 2) * 0.82, size.y / 2, (size.z / 2) * 0.82);
  return { obj, colliders: [collider], center: new THREE.Vector3(x, 0, z), height: size.y };
}

/** A column of light over something to find, visible through the trees. */
export function beacon(scene: THREE.Scene, x: number, z: number, color = 0xffc040): THREE.Mesh {
  const m = lightColumn(0.9, 70, color, 0.45);
  m.position.set(x, 0, z);
  scene.add(m);
  return m;
}

/** A flagpole with the army's plain colours streaming from it. Returns the cloth's material, to change when the place changes hands. */
function flag(scene: THREE.Scene, x: number, z: number, color: number): THREE.MeshStandardMaterial {
  const p = new PartBuilder();
  const paint = plastic(0xd8d8d0);
  p.add(new THREE.CylinderGeometry(0.055, 0.1, 9, 10), paint, x, 4.5, z);
  p.add(new THREE.SphereGeometry(0.13, 14, 10), ironwork(0xb88f3e, 0), x, 9.08, z);
  for (let i = 0; i < 9; i++) p.add(rockGeometry(i % 4, false), stoneMaterial(0x85837a, 0.2), x + Math.cos(i * 0.7) * 0.42, 0.08, z + Math.sin(i * 0.7) * 0.42, i, i * 1.7, 0, 0.2, 0.17, 0.2);
  // The halyard, and the cleat it's tied to.
  p.beam(new THREE.Vector3(x + 0.1, 1.2, z), new THREE.Vector3(x + 0.075, 8.95, z), 0.012, canvasCloth(0xcfc6a8));
  p.add(new THREE.BoxGeometry(0.05, 0.2, 0.05), paint, x + 0.11, 1.2, z);
  for (const m of p.buildInto(scene as unknown as THREE.Object3D)) frost(m);
  const material = streaming(new THREE.MeshStandardMaterial({ color, roughness: 0.8 }), 3);
  const cloth = new THREE.Mesh(flagCloth(3, 1.9), material);
  cloth.position.set(x + 0.07, 7.95, z);
  cloth.castShadow = true;
  scene.add(cloth);
  return material;
}

export interface Outpost {
  readonly name: string;
  readonly army: 'tan' | 'blue';
  readonly x: number;
  readonly z: number;
  /** The clearing's radius. */
  readonly r: number;
  readonly dump: Target;
  /** The outbuildings round the dump, and the stacks of crates beside it (for when it goes up). */
  readonly huts: { obj: THREE.Object3D; colliders: RAPIER.Collider[]; center: THREE.Vector3; height: number }[];
  readonly crates: { meshes: THREE.Mesh[]; colliders: RAPIER.Collider[]; points: THREE.Vector3[] };
  readonly beacon: THREE.Mesh;
  /** Where the ground's worn bare. */
  readonly worn: Worn[];
  readonly flagMaterial: THREE.MeshStandardMaterial;
}

/**
 * An enemy outpost: a ring of huts and shacks round a clearing, a flag, stacks of crates, and in
 * the middle the ammunition dump (a storage hut) that has to be blown up.
 */
export function buildOutpost(scene: THREE.Scene, solids: Solids, name: string, army: 'tan' | 'blue', color: number, x: number, z: number): Outpost {
  const r = 24;
  const seed = Math.round(Math.abs(x) + Math.abs(z));
  const huts: [Omit<HutLook, 'seed'>, number, number, number][] = [
    [{ wide: 6.4, deep: 5, floor: 0.75, wall: 2, ridge: 4.3, walls: 'low' }, -13, -6, 0.9],
    [{ wide: 5.6, deep: 5, floor: 0.95, wall: 2.1, ridge: 4, walls: 'full', porch: 1.5 }, 12, -9, -0.7],
    [{ wide: 5.4, deep: 4.2, floor: 0.6, wall: 2.1, ridge: 3.8, walls: 'full' }, -9, 12, 2.4],
    [{ wide: 5, deep: 4.2, floor: 0.45, wall: 2, ridge: 3.7, walls: 'none' }, 13, 11, -2.2],
  ];
  const outbuildings = huts.map(([look, dx, dz, yaw], i) => placeHut(hut({ ...look, seed: seed + i }), scene, solids, x + dx, z + dz, yaw));
  // Bare earth round the dump and in front of every hut, and the paths between them.
  const worn: Worn[] = [{ x, z: z + 1, r: 6.5 }, { x: x - 3, z: z - 9, r: 1.6 }];
  for (const [look, dx, dz, yaw] of huts) {
    const door = { x: x + dx + Math.sin(yaw) * (look.deep / 2 + 0.6), z: z + dz + Math.cos(yaw) * (look.deep / 2 + 0.6) };
    worn.push({ x: x + dx, z: z + dz, r: 2.6 }, { ...door, r: 1.6 }, { ...door, r: 0.8, to: { x, z: z + 1 } });
  }
  scene.add(wornGround(worn, 0.02, EARTH));
  const dumpHut = placeHut(ammoDump(color), scene, solids, x, z, 0.3);
  // Crates and barrels stacked about the dump.
  const p = new PartBuilder();
  const crateColliders: RAPIER.Collider[] = [];
  const cratePoints: THREE.Vector3[] = [];
  for (const [dx, dz, s, yaw] of [[4.8, 3.6, 1.2, 0.3], [5.4, 5.2, 0.9, -0.2], [-5.2, 4.2, 1.1, 0.5], [-5.6, -3.8, 1.0, 0.1], [3.8, -5.4, 1.1, -0.4]] as [number, number, number, number][]) {
    // (Two boxes, one on the other, and a small one on top or a drum beside it.)
    crate(p, x + dx, 0, z + dz, 2 * s, 0.86 * s, 1.9 * s, yaw, Math.round(s * 10) % 4);
    crate(p, x + dx + 0.06, 0.86 * s + 0.05, z + dz, 1.8 * s, 0.66 * s, 1.5 * s, yaw + 0.12, Math.round(dz) & 3, 0x8f7146);
    crateColliders.push(solids.box(x + dx, 0.8 * s, z + dz, s, 0.8 * s, s, yaw));
    cratePoints.push(new THREE.Vector3(x + dx, 0, z + dz));
  }
  const crateMeshes = p.buildInto(scene as unknown as THREE.Object3D).map((m) => frost(m));
  if (CHRISTMAS) scene.add(festiveMesh([...put(christmasTree(6, name.length), x + 3.5, 0, z - 14), ...put(snowman(army === 'tan' ? 'top' : 'santa'), x - 1.5, 0, z + 9, 2.6)]));
  const flagMaterial = flag(scene, x - 3, z - 9, color);
  const dump = new Target(`${name} ammo dump`, dumpHut.obj, new THREE.Vector3(x, 1.5, z), 4.5, 8, dumpHut.colliders, solids);
  return { name, army, x, z, r, dump, huts: outbuildings, crates: { meshes: crateMeshes, colliders: crateColliders, points: cratePoints }, beacon: beacon(scene, x, z), worn, flagMaterial };
}

// ---------- the airbase ----------

export interface Airbase {
  readonly x: number;
  readonly z: number;
  readonly jets: Target[];
  /** Cleared ground: a rectangle round the strip. */
  readonly clearing: { x0: number; x1: number; z0: number; z1: number };
  /** The runway itself. */
  readonly strip: { x0: number; x1: number; z0: number; z1: number };
}

/** A jungle airstrip: a runway cut through the trees, a hangar, fuel drums and three parked enemy jets. */
export function buildAirbase(scene: THREE.Scene, solids: Solids, x: number, z: number, color: number): Airbase {
  // The strip: tarmac breaking up at the edges, with a threshold painted at each end and years of rubber on it.
  const LONG = 100;
  const WIDE = 16;
  const laid = new THREE.PlaneGeometry(LONG, WIDE, 50, 8).rotateX(-Math.PI / 2);
  const at = laid.attributes.position;
  for (let i = 0; i < at.count; i++) laid.attributes.uv.setXY(i, at.getZ(i), at.getX(i));
  const under = { polygonOffset: true, polygonOffsetFactor: -0.3, polygonOffsetUnits: -2 };
  const strip = new THREE.Mesh(laid, roadMaterial(WIDE, { tarmac: 0x4a4d50, line: 0.2, ragged: 0.9, weeds: 0x566b33 }, under));
  strip.position.set(x, 0.03, z);
  strip.receiveShadow = true;
  scene.add(underfoot(strip));
  const rubber = new THREE.Mesh(new THREE.PlaneGeometry(LONG * 0.8, 9).rotateX(-Math.PI / 2), skidMarks());
  rubber.position.set(x, 0.04, z);
  rubber.receiveShadow = true;
  scene.add(rubber);
  const bars = new PartBuilder();
  const white = linePaint(0xd8d4c4);
  for (const e of [-1, 1]) for (let i = 0; i < 8; i++) bars.add(new THREE.PlaneGeometry(6, 0.9).rotateX(-Math.PI / 2), white, x + e * 44.5, 0.036, z - 5.6 + i * 1.6);
  bars.buildInto(scene as unknown as THREE.Object3D, false).forEach(painted);
  // The hangar at the far end.
  const shed = hangar();
  frost(shed);
  shed.position.set(x + 58, 0, z);
  shed.rotation.y = Math.PI / 2;
  scene.add(shed);
  solids.box(x + 58, 3.5, z, 9.2, 3.5, 7.2);
  // Fuel drums, with a few on their sides, and a windsock.
  const dp = new PartBuilder();
  for (let i = 0; i < 6; i++) {
    const dx = x - 56 + (i % 3) * 1.4;
    const dz = z + 11 + Math.floor(i / 3) * 1.4;
    drum(dp, dx, 0, dz, 1.2, i % 2 ? 0x9c2f24 : 0x35506b, i * 2.1);
    solids.cylinder(dx, dz, 0.5, 1.1);
  }
  for (const [dx, dz, yaw] of [[-52.2, 12, 0.2], [-52, 13, 0.05]]) drum(dp, x + dx, 0, z + dz, 1.2, 0x4d5a3a, yaw, true);
  crate(dp, x - 53.8, 0, z + 14.6, 1.5, 0.7, 1, 0.3, 1);
  dp.add(new THREE.CylinderGeometry(0.05, 0.08, 6, 8), plastic(0xe8e4d0), x - 44, 3, z - 11);
  dp.add(new THREE.TorusGeometry(0.42, 0.025, 6, 20).rotateY(Math.PI / 2), ironwork(0x4a4d52), x - 43.9, 5.75, z - 11);
  for (const m of dp.buildInto(scene as unknown as THREE.Object3D)) frost(m);
  const sock = new THREE.CylinderGeometry(0.42, 0.2, 2.6, 20, 12, true).rotateZ(Math.PI / 2).translate(1.3, 0, 0);
  const windsock = new THREE.Mesh(sock, streaming(new THREE.MeshStandardMaterial({ map: hoops(), roughness: 0.85 }), 2.6));
  windsock.position.set(x - 43.9, 5.75, z - 11);
  windsock.rotation.z = -0.22;
  windsock.castShadow = true;
  scene.add(windsock);
  const jets: Target[] = [];
  [-30, -4, 22].forEach((dx, i) => {
    const jet = toyJet(color, i);
    jet.scale.setScalar(0.56);
    jet.position.set(x + dx, 0.03, z + 4.5);
    jet.rotation.y = Math.PI + (i - 1) * 0.12;
    scene.add(frost(jet));
    const c = solids.box(x + dx, 1.5, z + 4.5, 4.4, 1.5, 4.2);
    jets.push(new Target(`jet ${i + 1}`, jet, new THREE.Vector3(x + dx, 1.6, z + 4.5), 5, 3, [c], solids));
  });
  return { x, z, jets, clearing: { x0: x - 62, x1: x + 70, z0: z - 15, z1: z + 18 }, strip: { x0: x - LONG / 2, x1: x + LONG / 2, z0: z - WIDE / 2, z1: z + WIDE / 2 } };
}

let hoopMap: THREE.CanvasTexture | null = null;
/** A windsock's red and white hoops. */
function hoops(): THREE.CanvasTexture {
  if (hoopMap) return hoopMap;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 160;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 ? '#ece7da' : '#d9481f';
    ctx.fillRect(0, i * 32, 4, 32);
  }
  hoopMap = new THREE.CanvasTexture(c);
  hoopMap.colorSpace = THREE.SRGBColorSpace;
  return hoopMap;
}

/** A corrugated-iron hangar 14 m across and 18 deep, its sliding doors (at -Z) pulled to but for a gap, on a concrete slab. */
function hangar(): THREE.Group {
  const g = new THREE.Group();
  const p = new PartBuilder();
  const iron = ironwork(0x7a8070, 0.7);
  const frame = ironwork(0x4b5046, 0.6);
  const [R, D] = [7, 18];
  p.add(corrugatedArch(R, D, 0.32), iron);
  // Doors, taller in the middle where the arch lets them be: sheets of ribs in steel frames, on a rail.
  const HIGH = 4.6;
  for (const s of [-1, 1]) {
    const w = 4.3;
    const mid = s * (w / 2 + 0.22);
    const front = -D / 2 - 0.12;
    p.add(corrugatedSheet(w, HIGH, 0.32), iron, mid, 0.08, front, 0, Math.PI);
    for (const y of [0.16, HIGH / 2, HIGH]) p.add(new THREE.BoxGeometry(w, 0.14, 0.08), frame, mid, y, front - 0.05);
    for (const x of [-w / 2 + 0.07, w / 2 - 0.07]) p.add(new THREE.BoxGeometry(0.14, HIGH, 0.08), frame, mid + x, HIGH / 2 + 0.08, front - 0.05);
    for (const y of [0, 1]) p.beam(new THREE.Vector3(mid - w / 2, 0.2 + (y * HIGH) / 2, front - 0.05), new THREE.Vector3(mid + w / 2, HIGH / 2 + (y * HIGH) / 2, front - 0.05), 0.07, frame);
    p.add(new THREE.BoxGeometry(0.06, 0.5, 0.1), frame, s * 0.42, 1.25, front - 0.12);
  }
  p.add(new THREE.BoxGeometry(0.5, HIGH, 0.05), plastic(0x0b0c0c), 0, HIGH / 2 + 0.05, -D / 2 - 0.06);
  p.add(new THREE.BoxGeometry(11.4, 0.2, 0.22), frame, 0, HIGH + 0.2, -D / 2 - 0.12);
  // Ribs over the outside, a row of windows over the doors, two vents on the ridge, and lamps.
  for (const z of [-D / 2, -D / 6, D / 6, D / 2]) p.add(new THREE.TorusGeometry(R + 0.06, 0.09, 6, 40, Math.PI), frame, 0, 0, z);
  for (const x of [-2.1, -0.7, 0.7, 2.1]) {
    p.add(new THREE.BoxGeometry(1.2, 0.75, 0.06), windowGlass(), x, 5.5, -D / 2 - 0.05);
    p.add(new THREE.BoxGeometry(1.3, 0.06, 0.1), frame, x, 5.5, -D / 2 - 0.06);
    p.add(new THREE.BoxGeometry(0.06, 0.8, 0.1), frame, x, 5.5, -D / 2 - 0.06);
  }
  for (const z of [-3.5, 3.5]) {
    p.add(new THREE.CylinderGeometry(0.42, 0.42, 0.7, 16), iron, 0, R + 0.25, z);
    p.add(new THREE.ConeGeometry(0.72, 0.36, 16), iron, 0, R + 0.85, z);
  }
  p.add(new THREE.BoxGeometry(15, 0.16, D + 1.6), masonry(0x6a6b66, 0), 0, 0, 0);
  p.buildInto(g);
  return g;
}

// ---------- roadside camps ----------

export interface Camp {
  readonly x: number;
  readonly z: number;
  /** The clearing's radius. */
  readonly r: number;
  /** Where the fire burns, and where the gun emplacements are (a soldier or two stands behind each). */
  readonly fire: THREE.Vector3;
  readonly guns: THREE.Vector3[];
  /** Where the ground's worn bare. */
  readonly worn: Worn[];
}

/**
 * A small enemy camp beside the road: a fire, a couple of tents, crates and barrels, and two sandbag
 * gun emplacements facing the road. The guns are for show: whoever stands behind them is a soldier
 * like any other, and he's caught napping when you walk up.
 */
export function buildCamp(scene: THREE.Scene, solids: Solids, x: number, z: number, facing: THREE.Vector2, color: number): Camp {
  const yaw = Math.atan2(-facing.x, -facing.y);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const at = (lx: number, lz: number) => new THREE.Vector3(x + lx * c + lz * s, 0, z - lx * s + lz * c);
  const p = new PartBuilder();

  // Fire pit.
  const fire = at(0, 2.5);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    p.add(rockGeometry(i, false), stoneMaterial(0x7a7970, 0.2), fire.x + Math.cos(a) * 0.82, 0.12, fire.z + Math.sin(a) * 0.82, i, i * 2.1, 0, 0.3, 0.24, 0.28);
  }
  p.add(new THREE.CylinderGeometry(0.1, 0.1, 1.3, 5).rotateZ(Math.PI / 2), timber(WOOD_DARK), fire.x, 0.25, fire.z, 0, 0.6);
  p.add(new THREE.CylinderGeometry(0.1, 0.1, 1.3, 5).rotateZ(Math.PI / 2), timber(WOOD_DARK), fire.x, 0.25, fire.z, 0, -0.6);
  const flames = flame(1.25, 1.7);
  flames.position.set(fire.x, 0.22, fire.z);
  scene.add(flames);

  // Two tents.
  for (const [lx, lz, ry] of [[-6.2, 3.8, 0.3], [6.0, 4.6, -0.4]] as [number, number, number][]) {
    const t = at(lx, lz);
    // (Its open end is toward the road, where the guns are.)
    ridgeTent(p, t, { long: 4.2, wide: 3.1, ridge: 2.15, eave: 0.75, color, turn: yaw + ry + Math.PI / 2 });
    solids.box(t.x, 0.7, t.z, 1.4, 0.7, 1.7, yaw + ry);
  }

  // Crates and barrels.
  for (const [lx, lz, size] of [[-3, 6.6, 1.1], [-1.4, 7.2, 0.9], [3.6, 6.8, 1.2]] as [number, number, number][]) {
    const t = at(lx, lz);
    crate(p, t.x, 0, t.z, 2 * size, 0.8 * size, 1.8 * size, yaw + lx, Math.round(size * 10) % 4);
    crate(p, t.x, 0.8 * size + 0.05, t.z, 1.7 * size, 0.6 * size, 1.4 * size, yaw + lx + 0.14, 3, 0x8f7146);
    solids.box(t.x, 0.75 * size, t.z, size, 0.75 * size, size, yaw + lx);
  }
  for (const [lx, lz] of [[1.2, 7], [2.2, 7.4]] as [number, number][]) {
    const t = at(lx, lz);
    drum(p, t.x, 0, t.z, 1.15, 0x4d5a3a, lx * 3);
  }

  // Sandbag gun emplacements, one either side, a toy gun behind each.
  const guns: THREE.Vector3[] = [];
  for (const side of [-1, 1]) {
    const gun = at(side * 5.4, -3.8);
    // (He stands beside the trail, not on it.)
    guns.push(at(side * 6.7, -3.6));
    // An arc of bags round the front of the gun.
    bagWall(p, (t) => at(side * 5.4 + Math.sin((t * 2 - 1) * 1.3) * 3.1, -3.8 - Math.cos((t * 2 - 1) * 1.3) * 3.1), 8.1, 3, side + 3);
    for (let i = -4; i <= 4; i++) {
      const a = (i / 4) * 1.15;
      const w = at(side * 5.4 + Math.sin(a) * 3.1, -3.8 - Math.cos(a) * 3.1);
      solids.box(w.x, 0.42, w.z, 0.6, 0.42, 0.3, yaw - a);
    }
    const piece = fieldGun(color);
    piece.scale.setScalar(0.85);
    const stand = at(side * 5.4, -4.35);
    piece.position.copy(stand);
    piece.rotation.y = yaw;
    (piece.getObjectByName('barrel') as THREE.Object3D).rotation.x = 0.1;
    scene.add(frost(piece));
    solids.box(gun.x, 0.6, gun.z, 0.5, 0.6, 0.9, yaw);
    for (let i = 0; i < 5; i++) {
      const s0 = at(side * 5.4 - side * 1.75, -3.9 + i * 0.26);
      shell(p, s0.x, 0, s0.z, 0.85);
    }
  }
  for (const m of p.buildInto(scene as unknown as THREE.Object3D)) frost(m);
  const spot = (lx: number, lz: number, r: number, to?: THREE.Vector3): Worn => ({ x: at(lx, lz).x, z: at(lx, lz).z, r, to });
  const worn = [spot(0, 2.5, 3), spot(-5.4, -3.2, 1.9), spot(5.4, -3.2, 1.9), spot(-6.2, 3.8, 1.7), spot(6, 4.6, 1.7), spot(0, 2.5, 0.8, at(0, -13)), spot(0, 2.5, 0.7, at(-5.4, -3)), spot(0, 2.5, 0.7, at(5.4, -3)), spot(0, 2.5, 0.7, at(-3, 6))];
  scene.add(wornGround(worn, 0.02, EARTH));
  return { x, z, r: 13, fire, guns, worn };
}
