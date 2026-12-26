import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Building } from './Building';
import type { HitRegistry } from '../combat/HitRegistry';
import { heightAt } from './Terrain';
import { plastic, shade, ARMY_TAN } from '../utils/plastic';
import { ironwork, masonry, sacking, timber } from '../look/aged';
import type { Shot } from '../entities/Soldier';
import type { Faction } from '../entities/Tank';
import { PartBuilder, sandbagGeometry, tubeZ } from '../utils/modelKit';
import { KNIGHTS } from '../core/config';
import { createArcherMesh } from '../entities/Soldier';
import { STONE, STONE_DARK, WOOD, WOOD_DARK } from './Medieval';
import { frost } from '../look/ground';

const BUNKER_COLOR = 0xa99f86;
const BUNKER_HEALTH = 180;
/** The archer towers (siege level): tough, tall, and they shoot all round. */
const ARCHER_HEALTH = 340;
const ARCHER_RANGE = 200;
const ARCHER_VOLLEY = 3;
const ARCHER_GAP = 0.32;
const ARCHER_COOLDOWN = 2.8;
/** Where an archer tower's arrows leave it (local), and how many archers stand on top. */
const ARCHER_MUZZLE_Y = 22.4;
const ARCHER_COUNT = 4;
const ARCHER_FLOOR = 21.1
const GUN_RANGE = 170;
const GUN_ARC = (80 * Math.PI) / 180; // either side of the firing slit
const BURST_SIZE = 6;
const BURST_GAP = 0.09;
const BURST_COOLDOWN = 2.2;
const LOS_INTERVAL = 0.5;
const GUN_TURN_RATE = 1.8;

const shapeCache = new Map<number, Map<THREE.Material, THREE.BufferGeometry>>();
const netMaterials = new Map<number, THREE.Material>();

/** The pillbox's fixed parts for a given sandbag colour, merged once and shared. */
function bunkerShapes(trim: number): Map<THREE.Material, THREE.BufferGeometry> {
  const cached = shapeCache.get(trim);
  if (cached) return cached;
  const concrete = masonry(BUNKER_COLOR);
  const lip = masonry(shade(BUNKER_COLOR, 0.85));
  const dark = plastic(shade(BUNKER_COLOR, 0.35));
  const metal = ironwork(0x5b5f58);
  const wood = timber(0x9a7a4a);
  const sandbag = sacking(shade(trim, 0.85));
  let net = netMaterials.get(trim);
  if (!net) {
    net = new THREE.MeshStandardMaterial({ color: shade(trim, 0.55), roughness: 1, side: THREE.DoubleSide });
    netMaterials.set(trim, net);
  }
  const p = new PartBuilder();
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

  // Cast concrete: walls, a thick roof with a bevelled top, and corner buttresses.
  p.add(box(7, 2.4, 6), concrete, 0, 1.2, 0);
  p.add(box(7.8, 0.45, 6.8), concrete, 0, 2.62, 0);
  p.add(box(7.1, 0.25, 6.1), lip, 0, 2.96, 0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) p.add(box(0.7, 2.3, 0.7), lip, sx * 3.45, 1.15, sz * 2.95, 0, sx * sz * 0.785);
  }
  // Shuttering lines left by the wooden formwork.
  for (const y of [0.6, 1.2, 1.8]) {
    p.add(box(7.04, 0.05, 0.04), lip, 0, y, 3.01);
    p.add(box(0.04, 0.05, 6.04), lip, -3.51, y, 0);
    p.add(box(0.04, 0.05, 6.04), lip, 3.51, y, 0);
  }

  // Firing slit set in a stepped embrasure frame.
  p.add(box(4.2, 0.45, 0.3), dark, 0, 1.6, -2.92);
  p.add(box(4.8, 0.14, 0.4), lip, 0, 1.92, -3.0);
  p.add(box(4.8, 0.14, 0.4), lip, 0, 1.28, -3.0);
  for (const s of [-1, 1]) p.add(box(0.14, 0.78, 0.4), lip, s * 2.4, 1.6, -3.0);

  // Armoured rear door with rivets, a blast wall of sandbags in front of it, and steps.
  p.add(box(1.4, 2.0, 0.12), lip, 1.8, 1.0, 3.04);
  p.add(box(1.2, 1.8, 0.14), metal, 1.8, 0.9, 3.08);
  for (let i = 0; i < 4; i++) {
    for (const s of [-1, 1]) p.add(new THREE.SphereGeometry(0.035, 6, 4), dark, 1.8 + s * 0.48, 0.3 + i * 0.44, 3.16);
  }
  p.add(box(0.08, 0.12, 0.06), dark, 2.25, 0.95, 3.17); // handle

  const bag = sandbagGeometry(0.7, 0.28);
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 3; i++) p.add(bag, sandbag, 1.1 + i * 0.75 + (row % 2) * 0.35, 0.2 + row * 0.38, 4.4);
  }
  for (let row = 0; row < 3; row++) p.add(bag, sandbag, 3.3, 0.2 + row * 0.38, 3.7 + (row % 2) * 0.2, 0, Math.PI / 2);

  // Three rows of sandbags wrapped round the front, and a row along each side.
  for (let row = 0; row < 3; row++) {
    const r = 4.4 - row * 0.12;
    for (let i = -6; i <= 6; i++) {
      const a = (i / 6) * 1.15 + (row % 2) * 0.09;
      p.add(bag, sandbag, Math.sin(a) * r, 0.2 + row * 0.38, -Math.cos(a) * r - 0.3, 0, a);
    }
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) p.add(bag, sandbag, s * 3.95, 0.2, -1.6 + i * 0.8, 0, Math.PI / 2);
  }

  // Ammunition crates and a jerry can stacked by the door.
  for (const [x, y, z, r] of [[-0.3, 0.3, 3.6, 0.1], [-1.1, 0.3, 3.55, -0.05], [-0.7, 0.9, 3.58, 0.3]]) {
    p.add(box(0.8, 0.6, 0.5), wood, x, y, z, 0, r);
    p.add(box(0.82, 0.08, 0.52), dark, x, y + 0.1, z, 0, r);
  }
  p.add(box(0.3, 0.46, 0.18), metal, -1.8, 0.23, 3.45);

  // Roof fittings: periscope, vent pipe with a rain cap, radio aerial.
  p.add(box(0.3, 0.5, 0.3), metal, -1.6, 3.3, -1.8);
  p.add(box(0.34, 0.16, 0.44), dark, -1.6, 3.6, -1.9);
  p.add(new THREE.CylinderGeometry(0.14, 0.14, 0.9, 10), metal, 2.2, 3.5, 1.6);
  p.add(new THREE.ConeGeometry(0.28, 0.2, 10), metal, 2.2, 4.05, 1.6);
  p.add(new THREE.CylinderGeometry(0.025, 0.03, 1.4, 5), dark, 2.9, 3.8, 2.6);

  // Camouflage net thrown over the back half of the roof, lumpy and sagging over one edge.
  const netGeo = new THREE.PlaneGeometry(5.6, 3.8, 12, 8).rotateX(-Math.PI / 2);
  const pos = netGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const lumps = 0.1 * Math.sin(x * 2.3 + z * 1.7) + 0.07 * Math.sin(x * 5.1 - z * 3.3);
    const overhang = Math.max(0, z - 1.3) * 1.4; // drapes down over the rear edge
    pos.setY(i, lumps - overhang);
  }
  netGeo.computeVertexNormals();
  p.add(netGeo, net, -0.6, 3.2, 1.35);

  const shapes = p.buildGeometries();
  shapeCache.set(trim, shapes);
  return shapes;
}

/**
 * The knights mission's enemy pillbox: a squat stone guardhouse the same size as the concrete one,
 * battlements on top, an arrow slit where the gun slit is (so it's still the weak point), a corner
 * turret with a pointed roof and a banner in the army's colour.
 */
function guardhouseShapes(trim: number): Map<THREE.Material, THREE.BufferGeometry> {
  const key = -1 - trim;
  const cached = shapeCache.get(key);
  if (cached) return cached;
  const stone = plastic(STONE);
  const dark = plastic(STONE_DARK);
  const gloom = plastic(0x2a2620);
  const wood = plastic(WOOD);
  const woodDark = plastic(WOOD_DARK);
  const army = plastic(trim);
  const p = new PartBuilder();
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  p.add(box(7, 3.2, 6), stone, 0, 1.6, 0);
  p.add(box(7.8, 0.8, 6.8), dark, 0, 0.4, 0);
  p.add(box(7.5, 0.4, 6.5), dark, 0, 3.3, 0);
  // Battlements all round the roof.
  for (let i = 0; i < 6; i++) {
    for (const z of [-3.05, 3.05]) p.add(box(0.7, 0.9, 0.5), stone, -3.1 + i * 1.24, 3.95, z);
  }
  for (let i = 0; i < 5; i++) {
    for (const x of [-3.55, 3.55]) p.add(box(0.5, 0.9, 0.7), stone, x, 3.95, -2.4 + i * 1.2);
  }
  for (const y of [1.1, 2.1]) p.add(box(7.04, 0.07, 6.04), dark, 0, y, 0);
  // The wide arrow slit in front, in a stone frame.
  p.add(box(4.2, 0.45, 0.3), gloom, 0, 1.6, -2.92);
  p.add(box(4.8, 0.16, 0.42), dark, 0, 1.92, -3.0);
  p.add(box(4.8, 0.16, 0.42), dark, 0, 1.28, -3.0);
  for (const s of [-1, 1]) p.add(box(0.16, 0.8, 0.42), dark, s * 2.4, 1.6, -3.0);
  // A round corner turret with a pointed roof and a pennant.
  p.add(new THREE.CylinderGeometry(1.2, 1.35, 5.6, 12), stone, 2.9, 2.8, 2.4);
  p.add(new THREE.ConeGeometry(1.6, 2.4, 12), army, 2.9, 6.8, 2.4);
  p.add(new THREE.CylinderGeometry(0.05, 0.06, 1.6, 6), woodDark, 2.9, 8.6, 2.4);
  p.add(box(1.1, 0.6, 0.04), army, 3.45, 9.1, 2.4);
  // Wooden door at the back with iron studs, and a banner over the front.
  p.add(box(1.4, 2.2, 0.14), wood, -1.6, 1.1, 3.05);
  for (let i = 0; i < 3; i++) p.add(box(1.44, 0.1, 0.18), woodDark, -1.6, 0.4 + i * 0.7, 3.06);
  p.add(box(1.6, 2.2, 0.08), army, -2.4, 2.3, -3.06);
  p.add(new THREE.ConeGeometry(0.8, 0.7, 3).rotateZ(Math.PI), army, -2.4, 0.95, -3.06, 0, 0, 0, 1, 1, 0.1);
  p.add(new THREE.CylinderGeometry(0.4, 0.4, 0.06, 12).rotateX(Math.PI / 2), plastic(0xd9a520), -2.4, 2.5, -3.12);
  // Firewood and a barrel by the door.
  for (let i = 0; i < 5; i++) p.add(new THREE.CylinderGeometry(0.15, 0.15, 1.2, 6).rotateZ(Math.PI / 2), woodDark, 1.1, 0.2 + Math.floor(i / 3) * 0.28, 3.4 + (i % 3) * 0.3);
  p.add(new THREE.CylinderGeometry(0.45, 0.45, 1, 10), wood, 0.2, 0.5, 3.6);
  const shapes = p.buildGeometries();
  shapeCache.set(key, shapes);
  return shapes;
}

/**
 * A big archer tower: a tall stone drum with a flared base, bands, spiralling arrow slits and a
 * corbelled platform with a timber palisade, under a conical roof in the army's colour held up on
 * posts so the archers can be seen. About 30 m tall: taller than anything else in a castle.
 */
function archerTowerShapes(trim: number): Map<THREE.Material, THREE.BufferGeometry> {
  const key = -1000 - trim;
  const cached = shapeCache.get(key);
  if (cached) return cached;
  const stone = plastic(STONE);
  const dark = plastic(STONE_DARK);
  const gloom = plastic(0x2a2620);
  const wood = plastic(WOOD);
  const woodDark = plastic(WOOD_DARK);
  const army = plastic(trim);
  const p = new PartBuilder();
  const r = 4.2;
  const h = 20;
  p.add(new THREE.CylinderGeometry(r + 1.5, r + 2.1, 1.6, 20), dark, 0, 0.8, 0);
  p.add(new THREE.CylinderGeometry(r, r + 0.9, h, 20), stone, 0, h / 2, 0);
  for (let y = 4; y < h; y += 4) p.add(new THREE.CylinderGeometry(r + 0.35 - (y / h) * 0.5, r + 0.35 - (y / h) * 0.5, 0.3, 20), dark, 0, y, 0);
  for (let i = 0; i < 14; i++) {
    const a = i * 0.95;
    const rr = r + 0.6 - ((3 + i * 1.2) / h) * 0.7;
    p.add(new THREE.BoxGeometry(0.28, 1.3, 0.3), gloom, Math.cos(a) * rr, 3 + i * 1.2, Math.sin(a) * rr);
  }
  // A door at the foot, with steps.
  p.add(new THREE.BoxGeometry(2.2, 3.2, 0.3), woodDark, 0, 1.9, r + 0.7);
  p.add(new THREE.BoxGeometry(3.4, 0.5, 1.4), dark, 0, 0.25, r + 1.5);
  // The corbelled platform and its palisade.
  for (let ring = 0; ring < 3; ring++) p.add(new THREE.CylinderGeometry(r + 0.7 + ring * 0.45, r + 0.3 + ring * 0.35, 0.5, 20), dark, 0, h - 0.5 + ring * 0.5, 0);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    p.add(new THREE.ConeGeometry(0.34, 1.1, 5).rotateX(Math.PI), dark, Math.cos(a) * (r + 0.5), h - 1.0, Math.sin(a) * (r + 0.5));
  }
  p.add(new THREE.CylinderGeometry(r + 1.8, r + 1.8, 0.5, 20), wood, 0, ARCHER_FLOOR - 0.28, 0);
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    p.add(new THREE.BoxGeometry(0.62, 1.6, 0.18), wood, Math.cos(a) * (r + 1.7), ARCHER_FLOOR + 0.8, Math.sin(a) * (r + 1.7), 0, -a + Math.PI / 2);
  }
  p.add(new THREE.TorusGeometry(r + 1.7, 0.1, 5, 22).rotateX(Math.PI / 2), woodDark, 0, ARCHER_FLOOR + 1.65, 0);
  // Posts and the conical roof.
  const roofY = ARCHER_FLOOR + 5.2;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    p.add(new THREE.CylinderGeometry(0.2, 0.24, 5.2, 6), woodDark, Math.cos(a) * (r + 1.5), ARCHER_FLOOR + 2.6, Math.sin(a) * (r + 1.5));
  }
  p.add(new THREE.CylinderGeometry(r + 2.3, r + 2.3, 0.4, 20), woodDark, 0, roofY, 0);
  p.add(new THREE.ConeGeometry(r + 2.6, 5, 20), army, 0, roofY + 2.7, 0);
  p.add(new THREE.CylinderGeometry(0.06, 0.08, 2.4, 6), woodDark, 0, roofY + 6.4, 0);
  p.add(new THREE.BoxGeometry(1.8, 0.9, 0.05), army, 0.9, roofY + 7.3, 0);
  // A ladder of rungs hanging down the front, and arrow barrels up top.
  for (let i = 0; i < 10; i++) p.add(new THREE.BoxGeometry(1, 0.1, 0.1), woodDark, 0, 3 + i * 1.6, r + 0.9);
  for (const s of [-1, 1]) p.add(new THREE.BoxGeometry(0.1, 17, 0.1), woodDark, s * 0.5, 11.2, r + 0.9);
  for (const a of [0.8, 2.4, 4.0]) p.add(new THREE.CylinderGeometry(0.4, 0.4, 0.9, 8), wood, Math.cos(a) * (r + 0.5), ARCHER_FLOOR + 0.45, Math.sin(a) * (r + 0.5));
  const shapes = p.buildGeometries();
  shapeCache.set(key, shapes);
  return shapes;
}

/** A little ballista on the swivel: bow arms, a string, a bolt and a crank, pointing along -Z. */
function buildBallista(pivot: THREE.Group): void {
  const wood = plastic(WOOD);
  const woodDark = plastic(WOOD_DARK);
  const b = new PartBuilder();
  b.add(new THREE.BoxGeometry(0.28, 0.22, 1.6), wood, 0, 0, -0.5);
  for (const s of [-1, 1]) {
    b.add(new THREE.BoxGeometry(0.9, 0.09, 0.09), woodDark, s * 0.45, 0, -1.2, 0, s * 0.35);
    b.beam(new THREE.Vector3(s * 0.85, 0, -0.9), new THREE.Vector3(0, 0.02, -0.3), 0.025, plastic(0xe8e0c8));
  }
  b.add(tubeZ(0.035, 0.035, 1.5, 6), woodDark, 0, 0.14, -0.9);
  b.add(new THREE.ConeGeometry(0.07, 0.22, 6).rotateX(-Math.PI / 2), plastic(0x6a6d72), 0, 0.14, -1.74);
  b.add(new THREE.CylinderGeometry(0.12, 0.12, 0.4, 8).rotateZ(Math.PI / 2), woodDark, 0, 0, 0.2);
  b.buildInto(pivot);
}

function buildBunkerMesh(trim: number, medieval = false): { root: THREE.Group; gunPivot: THREE.Group } {
  const root = new THREE.Group();
  for (const [mat, geo] of medieval ? guardhouseShapes(trim) : bunkerShapes(trim)) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  // Machine gun on a swivel, with a shield, cooling jacket and ammo belt box.
  const gunPivot = new THREE.Group();
  gunPivot.position.set(0, 1.6, -2.7);
  root.add(gunPivot);
  if (medieval) {
    buildBallista(gunPivot);
    return { root: frost(root), gunPivot };
  }
  const dark = plastic(shade(BUNKER_COLOR, 0.35));
  const metal = plastic(0x5b5f58);
  const gun = new PartBuilder();
  gun.add(tubeZ(0.07, 0.08, 1.5, 8), dark, 0, 0, -0.75);
  gun.add(tubeZ(0.11, 0.11, 0.6, 10), metal, 0, 0, -0.55);
  gun.add(tubeZ(0.1, 0.07, 0.12, 8), dark, 0, 0, -1.5);
  gun.add(new THREE.BoxGeometry(0.3, 0.25, 0.5), dark, 0, 0, 0);
  gun.add(new THREE.BoxGeometry(0.2, 0.2, 0.26), metal, 0.24, -0.05, 0.05);
  gun.add(new THREE.BoxGeometry(0.9, 0.5, 0.05), metal, 0, 0.05, -0.36);
  gun.buildInto(gunPivot);

  return { root: frost(root), gunPivot };
}

function buildArcherMesh(trim: number): { root: THREE.Group; gunPivot: THREE.Group } {
  const root = new THREE.Group();
  for (const [mat, geo] of archerTowerShapes(trim)) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  // The archers standing round the platform, each looking outward until there's something to shoot at.
  frost(root);
  const gunPivot = new THREE.Group();
  gunPivot.position.y = ARCHER_FLOOR;
  root.add(gunPivot);
  for (let i = 0; i < ARCHER_COUNT; i++) {
    const a = (i / ARCHER_COUNT) * Math.PI * 2 + 0.4;
    const archer = createArcherMesh(trim);
    archer.position.set(Math.cos(a) * 3.3, 0, Math.sin(a) * 3.3);
    archer.rotation.y = -a - Math.PI / 2;
    gunPivot.add(archer);
  }
  return { root, gunPivot };
}

/**
 * A destructible pillbox whose machine gun fires bursts at the other side within its front arc.
 * On the siege level there's also a tall archer tower, built the same way: it shoots all round
 * from the top, in volleys, much further, and takes more to knock down.
 */
export class Bunker {
  readonly building: Building;
  private readonly gunPivot: THREE.Group;
  private readonly facing: number;
  private gunYaw = 0;
  private burstLeft = 0;
  private burstTimer = 0;
  private cooldown = Math.random() * BURST_COOLDOWN;
  private losTimer = Math.random() * LOS_INTERVAL;
  private seesTarget = false;
  private readonly root: THREE.Group;
  /** A tall archer tower rather than a pillbox. */
  readonly archer: boolean;

  constructor(
    world: RAPIER.World,
    scene: THREE.Scene,
    hitRegistry: HitRegistry,
    x: number,
    z: number,
    facing: number,
    readonly faction: Faction = 'enemy',
    /** Army colour of the sandbags. */
    trim: number = ARMY_TAN,
    /** `archer`: a tall tower with archers on top (siege level). */
    kind: 'pillbox' | 'archer' = 'pillbox',
  ) {
    this.archer = kind === 'archer';
    const { root, gunPivot } = this.archer ? buildArcherMesh(trim) : buildBunkerMesh(trim, KNIGHTS && faction === 'enemy');
    this.gunPivot = gunPivot;
    this.root = root;
    this.facing = facing;
    root.rotation.y = facing;
    root.position.set(x, heightAt(x, z) - 0.4, z); // sunk a little so slopes don't leave it floating
    scene.add(root);

    const box = new THREE.Box3().setFromObject(root);
    this.building = new Building(
      world,
      scene,
      hitRegistry,
      root,
      box.getSize(new THREE.Vector3()).multiplyScalar(0.5),
      box.getCenter(new THREE.Vector3()),
      this.archer ? ARCHER_HEALTH : BUNKER_HEALTH,
      BUNKER_COLOR,
    );
    this.building.faction = faction;
    if (this.archer) {
      this.building.explosionSize = 3.4;
      return; // no gun slit: the whole tower is the target
    }
    // Weak point: a shell through the firing slit (local -Z face, around slit height).
    // The shell has to be travelling into the slit (from the front, not dropping onto the roof).
    const local = new THREE.Vector3();
    const inward = new THREE.Vector3();
    this.building.critSpots.push({
      label: 'Gun slit',
      test: (p, dir) => {
        root.worldToLocal(local.copy(p));
        inward.copy(dir).applyQuaternion(root.quaternion.clone().invert());
        return inward.z > 0.55 && Math.abs(local.x) < 2.6 && local.y > 1.15 && local.y < 2.15 && local.z < -2.5 && local.z > -3.3;
      },
    });
    this.building.critExplosionScale = 1.4;
  }

  /**
   * True when a jam glob that hit the bunker at `point`, flying along `velocity`, splats onto its
   * front wall round the gun slit. Jam gums up the gun for good, so it counts as a critical hit.
   * Much more forgiving than a shell's weak point: anywhere on the front face, from the front.
   */
  jamCritAt(point: THREE.Vector3, velocity: THREE.Vector3): boolean {
    if (!this.alive || this.building.locked) return false;
    const inverse = this.root.quaternion.clone().invert();
    const inward = velocity.clone().normalize().applyQuaternion(inverse);
    if (inward.z < 0.2) return false; // has to be heading into the front, not across or out of it
    const dir = velocity.clone().normalize();
    const local = new THREE.Vector3();
    // The collider is a box round everything (sandbags too), so follow the glob on in.
    for (let k = 0; k <= 18; k++) {
      this.root.worldToLocal(local.copy(point).addScaledVector(dir, k * 0.25));
      if (Math.abs(local.x) < 3.7 && local.y > 0.9 && local.y < 3.1 && local.z < -2.2 && local.z > -3.8) return true;
    }
    return false;
  }

  /** An archer tower: every archer turns to face the target, and they loose a volley now and then. */
  private updateArchers(dt: number, world: RAPIER.World, target: THREE.Vector3): Shot | null {
    const muzzle = this.root.localToWorld(new THREE.Vector3(0, ARCHER_MUZZLE_Y, 0));
    const toTarget = target.clone().setY(target.y + 0.6).sub(muzzle);
    const dist = toTarget.length();
    if (dist > ARCHER_RANGE * 1.5) return null;
    this.losTimer -= dt;
    if (this.losTimer <= 0) {
      this.losTimer = LOS_INTERVAL;
      const exclude = this.building.physicsCollider ?? undefined;
      this.seesTarget = dist < ARCHER_RANGE && world.castRay(new RAPIER.Ray(muzzle, toTarget.clone().normalize()), Math.max(0, dist - 3), true, undefined, undefined, exclude) === null;
    }
    if (this.seesTarget) {
      const yaw = Math.atan2(-toTarget.x, -toTarget.z) - this.facing;
      for (const archer of this.gunPivot.children) {
        const turn = Math.atan2(Math.sin(yaw - archer.rotation.y), Math.cos(yaw - archer.rotation.y));
        archer.rotation.y += THREE.MathUtils.clamp(turn, -3 * dt, 3 * dt);
      }
    }
    this.cooldown -= dt;
    if (this.seesTarget && this.burstLeft === 0 && this.cooldown <= 0) {
      this.burstLeft = ARCHER_VOLLEY;
      this.burstTimer = 0;
    }
    if (this.burstLeft === 0) return null;
    this.burstTimer -= dt;
    if (this.burstTimer > 0) return null;
    this.burstTimer = ARCHER_GAP;
    this.burstLeft--;
    if (this.burstLeft === 0) this.cooldown = ARCHER_COOLDOWN;
    // A little loft, since the arrow's coming down from a long way up.
    const dir = toTarget.normalize();
    dir.x += (Math.random() - 0.5) * 0.06;
    dir.y += (Math.random() - 0.5) * 0.04;
    dir.z += (Math.random() - 0.5) * 0.06;
    dir.normalize();
    return { origin: muzzle.clone().addScaledVector(dir, 3.2), direction: dir };
  }

  get alive(): boolean {
    return !this.building.destroyed;
  }

  get position(): THREE.Vector3 {
    return this.building.center;
  }

  /** 	arget: the nearest thing on the other side, or null when there's nothing to shoot at. */
  update(dt: number, world: RAPIER.World, target: THREE.Vector3 | null): Shot | null {
    if (!this.alive || !target) return null;
    if (this.archer) return this.updateArchers(dt, world, target);

    const muzzle = this.gunPivot.localToWorld(new THREE.Vector3(0, 0, -1.5));
    const toPlayer = target.clone().setY(target.y + 0.6).sub(muzzle);
    const dist = toPlayer.length();
    if (dist > GUN_RANGE * 1.5) return null;

    // Angle of the player relative to the slit, in the bunker's own frame.
    const worldYaw = Math.atan2(-toPlayer.x, -toPlayer.z);
    let rel = worldYaw - this.facing;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const inArc = Math.abs(rel) < GUN_ARC;

    this.losTimer -= dt;
    if (this.losTimer <= 0) {
      this.losTimer = LOS_INTERVAL;
      const exclude = this.building.physicsCollider ?? undefined;
      this.seesTarget =
        inArc &&
        dist < GUN_RANGE &&
        world.castRay(new RAPIER.Ray(muzzle, toPlayer.clone().normalize()), Math.max(0, dist - 3), true, undefined, undefined, exclude) === null;
    }

    const targetYaw = this.seesTarget ? THREE.MathUtils.clamp(rel, -GUN_ARC, GUN_ARC) : 0;
    const maxStep = GUN_TURN_RATE * dt;
    this.gunYaw += THREE.MathUtils.clamp(targetYaw - this.gunYaw, -maxStep, maxStep);
    this.gunPivot.rotation.y = this.gunYaw;
    this.gunPivot.rotation.x = this.seesTarget ? Math.atan2(toPlayer.y, Math.hypot(toPlayer.x, toPlayer.z)) : 0;

    this.cooldown -= dt;
    if (this.seesTarget && this.burstLeft === 0 && this.cooldown <= 0 && Math.abs(targetYaw - this.gunYaw) < 0.15) {
      this.burstLeft = BURST_SIZE;
      this.burstTimer = 0;
    }
    if (this.burstLeft > 0) {
      this.burstTimer -= dt;
      if (this.burstTimer <= 0) {
        this.burstTimer = BURST_GAP;
        this.burstLeft--;
        if (this.burstLeft === 0) this.cooldown = BURST_COOLDOWN;
        const dir = toPlayer.normalize();
        dir.x += (Math.random() - 0.5) * 0.05;
        dir.y += (Math.random() - 0.5) * 0.03;
        dir.z += (Math.random() - 0.5) * 0.05;
        return { origin: muzzle, direction: dir.normalize() };
      }
    }
    return null;
  }
}
