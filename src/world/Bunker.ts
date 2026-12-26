import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Building } from './Building';
import type { HitRegistry } from '../combat/HitRegistry';
import { heightAt } from './Terrain';
import { plastic, shade, ARMY_TAN } from '../utils/plastic';
import { canvasCloth, ironwork, masonry, sacking, tiles, timber } from '../look/aged';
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
  const stone = masonry(STONE, 0.42);
  const dark = masonry(STONE_DARK, 0.42);
  const gloom = plastic(0x14110e);
  const wood = timber(WOOD);
  const woodDark = timber(WOOD_DARK);
  const iron = ironwork(0x3f4146);
  const cloth = canvasCloth(trim);
  const gold = plastic(0xd9a520);
  const p = new PartBuilder();
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  // The front wall's built round the arrow slit, so there's a real hole to shoot out of, splayed on the outside.
  p.add(box(7, 3.2, 5.2), stone, 0, 1.6, 0.4);
  p.add(box(7, 1.33, 0.8), stone, 0, 0.665, -2.6);
  p.add(box(7, 1.33, 0.8), stone, 0, 2.535, -2.6);
  for (const s of [-1, 1]) p.add(box(1.4, 0.54, 0.8), stone, s * 2.8, 1.6, -2.6);
  p.add(box(4.2, 0.54, 0.1), gloom, 0, 1.6, -2.18);
  p.add(box(4.9, 0.24, 0.5), dark, 0, 1.99, -2.96, 0.16); // lintel and sill, sloping away
  p.add(box(4.9, 0.2, 0.5), dark, 0, 1.23, -2.96, -0.2);
  for (const s of [-1, 1]) p.add(box(0.26, 0.6, 0.46), dark, s * 2.24, 1.6, -2.96, 0, s * 0.25);
  // A battered foot, and buttresses at the corners.
  p.add(new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2 * 1.09, 0.8, 4).rotateY(Math.PI / 4), dark, 0, 0.4, 0, 0, 0, 0, 7.2, 1, 6.2);
  for (const x of [-3.5, 3.5]) for (const z of x > 0 ? [-3] : [-3, 3]) {
    p.add(box(0.75, 2.5, 0.75), dark, x, 1.25, z);
    p.add(new THREE.CylinderGeometry(0.28, 0.53, 0.5, 4).rotateY(Math.PI / 4), dark, x, 2.75, z);
  }
  // The parapet stands out on a row of corbels.
  for (let i = 0; i < 11; i++) for (const z of [-3.12, 3.12]) p.add(box(0.26, 0.34, 0.36), dark, -3.2 + i * 0.64, 2.98, z);
  for (let i = 0; i < 9; i++) for (const x of [-3.62, 3.62]) p.add(box(0.36, 0.34, 0.26), dark, x, 2.98, -2.56 + i * 0.64);
  p.add(box(7.6, 0.4, 6.6), stone, 0, 3.32, 0);
  // Battlements all round the roof, with weathered caps.
  const merlon = (x: number, z: number, w: number, d: number) => {
    p.add(box(w, 0.86, d), stone, x, 3.93, z);
    p.add(new THREE.CylinderGeometry(Math.SQRT1_2 * 0.72, Math.SQRT1_2 * 1.12, 0.16, 4).rotateY(Math.PI / 4), dark, x, 4.42, z, 0, 0, 0, w, 1, d);
  };
  for (let i = 0; i < 6; i++) for (const z of [-3.05, 3.05]) if (!(z > 0 && i > 3)) merlon(-3.1 + i * 1.24, z, 0.7, 0.5);
  for (let i = 1; i < 4; i++) for (const x of [-3.55, 3.55]) merlon(x, -2.4 + i * 1.2, 0.5, 0.7);
  // A round corner turret, corbelled out under a pointed roof of tiles, with slits and a pennant.
  p.add(new THREE.CylinderGeometry(1.2, 1.38, 5.2, 22), stone, 2.9, 2.6, 2.4);
  p.add(new THREE.CylinderGeometry(1.42, 1.2, 0.32, 22), dark, 2.9, 5.16, 2.4);
  p.add(new THREE.CylinderGeometry(1.42, 1.42, 0.34, 22), stone, 2.9, 5.48, 2.4);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    p.add(box(0.18, 0.26, 0.3), dark, 2.9 + Math.sin(a) * 1.26, 4.98, 2.4 + Math.cos(a) * 1.26, 0, a);
  }
  for (const a of [0.2, 1.5, 2.9, 4.2]) p.add(box(0.14, 0.8, 0.12), gloom, 2.9 + Math.sin(a) * 1.23, 4.3, 2.4 + Math.cos(a) * 1.23, 0, a);
  const roof = new THREE.LatheGeometry([[1.72, 5.56], [1.66, 5.66], [1.2, 6.35], [0.72, 7.2], [0.3, 8.0], [0.06, 8.5]].map(([r, y]) => new THREE.Vector2(r, y)), 26);
  p.add(roof, tiles(trim, 0.3), 2.9, 0, 2.4);
  p.add(new THREE.CylinderGeometry(1.7, 1.42, 0.08, 26), woodDark, 2.9, 5.6, 2.4);
  p.add(new THREE.CylinderGeometry(0.035, 0.05, 1.5, 7), iron, 2.9, 9.1, 2.4);
  p.add(new THREE.SphereGeometry(0.1, 10, 8), gold, 2.9, 8.55, 2.4);
  p.add(new THREE.SphereGeometry(0.07, 10, 8), gold, 2.9, 9.88, 2.4);
  p.add(hanging(1.25, 0.56, 8, 3, (u, v) => new THREE.Vector3(u * 1.25, -v * 0.56 * (1 - u * 0.55) - 0.1 * u * u, 0.1 * Math.sin(u * 6.5) * u)), cloth, 2.93, 9.76, 2.4);
  // An iron-bound plank door at the back, in an arch.
  p.add(new THREE.CylinderGeometry(0.95, 0.95, 0.24, 18, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), dark, -1.6, 1.62, 3.0);
  for (const s of [-1, 1]) p.add(box(0.26, 1.62, 0.24), dark, -1.6 + s * 0.82, 0.81, 3.0);
  p.add(new THREE.CylinderGeometry(0.7, 0.7, 0.1, 16, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), wood, -1.6, 1.62, 3.12);
  for (let i = 0; i < 5; i++) p.add(box(0.27, 1.64, 0.1), i % 2 ? woodDark : wood, -2.16 + i * 0.28, 0.82, 3.13);
  for (const y of [0.42, 1.5]) {
    p.add(box(1.2, 0.1, 0.05), iron, -1.68, y, 3.2);
    for (let i = 0; i < 4; i++) p.add(new THREE.SphereGeometry(0.035, 6, 4), iron, -2.12 + i * 0.28, y, 3.23);
  }
  p.add(new THREE.TorusGeometry(0.09, 0.02, 6, 14), iron, -1.2, 1.02, 3.21);
  p.add(box(1.9, 0.18, 0.7), dark, -1.6, 0.09, 3.35);
  // The army's banner hanging from a pole over the front, swallow-tailed.
  p.add(new THREE.CylinderGeometry(0.045, 0.045, 1.8, 8).rotateZ(Math.PI / 2), woodDark, -2.5, 3.28, -3.42);
  for (const s of [-1, 1]) p.add(new THREE.SphereGeometry(0.08, 10, 8), gold, -2.5 + s * 0.92, 3.28, -3.42);
  p.add(hanging(1.5, 2.1, 10, 10, (u, v) => new THREE.Vector3((u - 0.5) * 1.5, -v * (1.72 + 0.4 * Math.abs(u * 2 - 1)), 0.045 * Math.sin(u * 11 + 1) * (0.3 + v))), cloth, -2.5, 3.26, -3.43);
  p.add(new THREE.TorusGeometry(0.3, 0.05, 6, 24), gold, -2.5, 2.42, -3.47);
  for (const [w, h] of [[0.09, 0.52], [0.52, 0.09]]) p.add(box(w, h, 0.05), gold, -2.5, 2.42, -3.47);
  // Firewood stacked by the door, and a barrel.
  for (let i = 0; i < 9; i++) {
    const row = i < 4 ? 0 : i < 7 ? 1 : 2;
    const k = i < 4 ? i : i < 7 ? i - 4 : i - 7;
    p.add(new THREE.CylinderGeometry(0.13 + (i % 3) * 0.012, 0.14, 1.1 + (i % 2) * 0.12, 9).rotateZ(Math.PI / 2), woodDark, 0.95 + ((i * 7) % 3) * 0.04, 0.14 + row * 0.24, 3.2 + (k + row * 0.5) * 0.28, (i * 1.3) % 1);
  }
  const staves = new THREE.LatheGeometry([[0, 0], [0.33, 0], [0.4, 0.2], [0.43, 0.48], [0.4, 0.76], [0.33, 0.96], [0.3, 0.96], [0.3, 0.9], [0, 0.9]].map(([r, y]) => new THREE.Vector2(r, y)), 18);
  p.add(staves, wood, -0.12, 0, 3.75);
  for (const [r, y] of [[0.385, 0.14], [0.428, 0.36], [0.428, 0.6], [0.385, 0.82]]) p.add(new THREE.CylinderGeometry(r + 0.012, r + 0.012, 0.055, 18, 1, true), iron, -0.12, y, 3.75);
  const shapes = p.buildGeometries();
  shapeCache.set(key, shapes);
  return shapes;
}

/** A sheet of cloth in `nu` by `nv` pieces, wherever `at` puts each point of it (`u` across, `v` down). */
function hanging(w: number, h: number, nu: number, nv: number, at: (u: number, v: number) => THREE.Vector3): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, nu, nv);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const q = at(uv.getX(i), 1 - uv.getY(i));
    pos.setXYZ(i, q.x, q.y, q.z);
  }
  g.computeVertexNormals();
  return g;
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
  const stone = masonry(STONE, 0.5);
  const dark = masonry(STONE_DARK, 0.5);
  const gloom = plastic(0x14110e);
  const wood = timber(WOOD);
  const woodDark = timber(WOOD_DARK);
  const iron = ironwork(0x3f4146);
  const gold = plastic(0xd9a520);
  const p = new PartBuilder();
  const r = 4.2;
  const h = 20;
  const box = (w: number, hh: number, d: number) => new THREE.BoxGeometry(w, hh, d);
  const lathe = (outline: [number, number][], n = 40) => new THREE.LatheGeometry(outline.map(([x, y]) => new THREE.Vector2(x, y)), n);
  /** Puts something on the outside of the drum, `out` from its middle, facing outwards. */
  const round = (g: THREE.BufferGeometry, mat: THREE.Material, a: number, y: number, out: number, tip = 0) => {
    p.add(tip ? g.rotateX(tip) : g, mat, Math.sin(a) * out, y, Math.cos(a) * out, 0, a);
  };
  const wall = (y: number) => r + 0.9 * (1 - y / h);
  // The drum, on a battered foot, with a string course every so often.
  p.add(lathe([[r + 2.1, 0], [r + 1.75, 1.1], [r + 1.3, 1.5], [r + 0.84, 1.62]]), dark, 0, 0, 0);
  p.add(new THREE.CylinderGeometry(r, r + 0.9, h, 40), stone, 0, h / 2, 0);
  for (const y of [6.4, 12.8]) p.add(lathe([[wall(y) - 0.05, y - 0.2], [wall(y) + 0.2, y - 0.08], [wall(y) + 0.2, y + 0.06], [wall(y) - 0.05, y + 0.22]]), dark, 0, 0, 0);
  // Arrow slits going up round it with the stair inside, each in a frame of its own.
  for (let i = 0; i < 14; i++) {
    const a = i * 0.95 + 0.6;
    const y = 3 + i * 1.12;
    const out = wall(y);
    round(box(0.2, 1.3, 0.12), gloom, a, y, out + 0.0);
    round(box(0.62, 0.2, 0.12), gloom, a, y + 0.15, out + 0.0);
    round(box(0.95, 0.24, 0.3), dark, a, y + 0.82, out);
    round(box(0.95, 0.2, 0.36), dark, a, y - 0.78, out);
    for (const s of [-1, 1]) for (const [up, tall] of [[-0.32, 0.72], [0.48, 0.46]]) round(box(0.17, tall, 0.2).translate(s * 0.4, up, 0), dark, a, y, out + 0.02);
  }
  // A plank door at the foot, up two steps, in a stone arch.
  const face = r + 1.0;
  p.add(new THREE.CylinderGeometry(1.5, 1.5, 0.9, 24, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), dark, 0, 2.5, face - 0.1);
  for (const s of [-1, 1]) p.add(box(0.42, 2.5, 0.9), dark, s * 1.29, 1.25, face - 0.1);
  p.add(new THREE.CylinderGeometry(1.1, 1.1, 0.3, 22, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), wood, 0, 2.5, face + 0.24);
  for (let i = 0; i < 6; i++) p.add(box(0.355, 2.5, 0.3), i % 2 ? woodDark : wood, -0.9 + i * 0.36, 1.25, face + 0.25);
  for (const y of [0.9, 2.3]) {
    p.add(box(1.9, 0.14, 0.06), iron, -0.1, y, face + 0.43);
    for (let i = 0; i < 6; i++) p.add(new THREE.SphereGeometry(0.05, 6, 4), iron, -0.9 + i * 0.36, y, face + 0.47);
  }
  p.add(box(3.4, 0.25, 1.9), dark, 0, 0.125, r + 2.1);
  p.add(box(2.8, 0.25, 1.4), dark, 0, 0.375, r + 1.9);
  // The platform stands out on stepped stone corbels, with a timber hoarding round it.
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    for (let k = 0; k < 3; k++) round(box(0.46, 0.42, 0.7 + k * 0.5), dark, a, h - 0.62 + k * 0.42, r + 0.12 + k * 0.25);
  }
  p.add(new THREE.CylinderGeometry(r + 1.55, r + 1.4, 0.3, 40), dark, 0, h + 0.6, 0);
  p.add(new THREE.CylinderGeometry(r + 1.8, r + 1.8, 0.24, 40), woodDark, 0, ARCHER_FLOOR - 0.12, 0);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const odd = Math.sin(i * 12.9) * 0.5 + 0.5;
    round(box(0.72, 1.62 + odd * 0.1, 0.12), i % 3 ? wood : woodDark, a, ARCHER_FLOOR + 0.72, r + 1.76 + (i % 2) * 0.03);
  }
  for (const y of [0.25, 1.2]) p.add(new THREE.TorusGeometry(r + 1.86, 0.075, 6, 48).rotateX(Math.PI / 2), iron, 0, ARCHER_FLOOR + y, 0);
  p.add(lathe([[r + 1.62, 1.52], [r + 1.94, 1.52], [r + 1.94, 1.64], [r + 1.62, 1.64], [r + 1.62, 1.52]], 48), woodDark, 0, ARCHER_FLOOR, 0);
  // Posts with braces, and a tall tiled roof, kicked out at the eaves.
  const roofY = ARCHER_FLOOR + 5.2;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 3;
    round(box(0.4, 5.2, 0.4), woodDark, a, ARCHER_FLOOR + 2.6, r + 1.5);
    for (const s of [-1, 1]) p.beam(new THREE.Vector3(Math.sin(a) * (r + 1.5), roofY - 1.5, Math.cos(a) * (r + 1.5)), new THREE.Vector3(Math.sin(a + s * 0.24) * (r + 1.5), roofY - 0.2, Math.cos(a + s * 0.24) * (r + 1.5)), 0.22, woodDark);
  }
  p.add(new THREE.CylinderGeometry(r + 2.3, r + 2.2, 0.3, 40), woodDark, 0, roofY, 0);
  p.add(lathe([[r + 2.75, 0.05], [r + 2.7, 0.3], [r + 1.9, 1.0], [r + 0.7, 2.25], [r - 1.1, 4.0], [1.35, 5.8], [0.12, 7.4]], 44), tiles(trim, 0.5), 0, roofY, 0);
  p.add(new THREE.CylinderGeometry(0.06, 0.08, 2.6, 8), iron, 0, roofY + 8.5, 0);
  p.add(new THREE.SphereGeometry(0.26, 14, 10), gold, 0, roofY + 7.45, 0);
  p.add(new THREE.SphereGeometry(0.14, 12, 8), gold, 0, roofY + 9.85, 0);
  p.add(hanging(2.6, 1.1, 10, 4, (u, v) => new THREE.Vector3(u * 2.6, -v * 1.15 * (1 - u * 0.5) - 0.28 * u * u, 0.22 * Math.sin(u * 6.5) * u)), canvasCloth(trim), 0.07, roofY + 9.65, 0);
  // A ladder up the front, and barrels of arrows up top.
  const ladder = (y: number) => wall(y) + 0.28;
  for (let i = 0; i < 27; i++) {
    const y = 4.6 + i * 0.58;
    p.add(new THREE.CylinderGeometry(0.045, 0.045, 1, 6).rotateZ(Math.PI / 2), woodDark, 0, y, ladder(y));
  }
  for (const s of [-1, 1]) p.beam(new THREE.Vector3(s * 0.5, 4.0, ladder(4.0)), new THREE.Vector3(s * 0.5, h - 0.2, ladder(h - 0.2)), 0.12, wood);
  for (const a of [0.8, 2.4, 4.0]) {
    p.add(lathe([[0, 0], [0.33, 0], [0.41, 0.25], [0.41, 0.6], [0.34, 0.9], [0.29, 0.9], [0.29, 0.8], [0, 0.8]], 16), wood, Math.cos(a) * (r + 0.5), ARCHER_FLOOR, Math.sin(a) * (r + 0.5));
    for (const y of [0.18, 0.7]) p.add(new THREE.CylinderGeometry(0.405, 0.405, 0.06, 16, 1, true), iron, Math.cos(a) * (r + 0.5), ARCHER_FLOOR + y, Math.sin(a) * (r + 0.5));
    for (let i = 0; i < 7; i++) p.add(new THREE.CylinderGeometry(0.014, 0.014, 0.9, 4), wood, Math.cos(a) * (r + 0.5) + Math.cos(i * 0.9) * 0.18, ARCHER_FLOOR + 1.1, Math.sin(a) * (r + 0.5) + Math.sin(i * 0.9) * 0.18, Math.sin(i) * 0.14, 0, Math.cos(i * 2) * 0.14);
  }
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
