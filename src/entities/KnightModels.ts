import * as THREE from 'three';
import { PartBuilder, tubeX, tubeZ } from '../utils/modelKit';
import { plastic, shade } from '../utils/plastic';
import { WOOD, WOOD_DARK } from '../world/Medieval';
import { CHRISTMAS } from '../core/season';
import { antlers, hang, lightString, put as place, redNose, santaHat } from '../look/festive';
import { paint } from '../look/shader';
import { dragonBody, dragonHead, dragonTail, dragonWing, type DragonSkin } from './dragon';
import { gunner } from './knights';

/**
 * The knights mission's enemy vehicles, moulded like the army men: an old field cannon wheeled
 * about by two gunners (standing in for the enemy tanks), and a toy dragon (for the helicopters).
 * Geometry is built once per army colour and shared.
 */

type Shapes = Map<THREE.Material, THREE.BufferGeometry>;
const cache = new Map<string, Shapes>();

function shapes(key: string, build: (p: PartBuilder) => void): Shapes {
  let s = cache.get(key);
  if (!s) {
    const p = new PartBuilder();
    build(p);
    s = p.buildGeometries();
    cache.set(key, s);
  }
  return s;
}

function dress(geos: Shapes, parent: THREE.Object3D): void {
  for (const [mat, geo] of geos) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    // A sheet with nothing behind it (a wing) would only speckle itself with its own shadow.
    mesh.receiveShadow = mat.side !== THREE.DoubleSide;
    parent.add(mesh);
  }
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const BRONZE = 0xb08a3a;
const IRON = 0x4a4d52;

// ---------- the cannon ----------

/** Where the cannon's parts sit in the tank rig's space (the hull collider's centre; ground at y = -0.5). */
export const CANNON_LAYOUT = {
  wheelRadius: 0.95,
  wheelX: 1.12,
  axle: new THREE.Vector3(0, 0.45, -0.45),
  /** The gun's trunnions, where it pivots. */
  trunnion: new THREE.Vector3(0, 1.05, -0.45),
  muzzle: -2.05,
};

export interface CannonParts {
  /** Carriage and trail, fixed to the hull. */
  carriage: THREE.Group;
  wheels: THREE.Group[];
  /** The barrel, to go on the barrel pivot (pointing -Z). */
  gun: THREE.Group;
  /** The two gunners pushing the trail. */
  crew: THREE.Group[];
}

/** A spoked wooden wheel with an iron tyre, round the X axis. */
function wheel(p: PartBuilder, r: number): void {
  p.add(new THREE.TorusGeometry(r - 0.06, 0.1, 6, 22).rotateY(Math.PI / 2), plastic(IRON));
  p.add(new THREE.TorusGeometry(r - 0.2, 0.09, 6, 22).rotateY(Math.PI / 2), plastic(WOOD));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    p.beam(v(0, Math.cos(a) * 0.18, Math.sin(a) * 0.18), v(0, Math.cos(a) * (r - 0.2), Math.sin(a) * (r - 0.2)), 0.08, plastic(WOOD));
  }
  p.add(tubeX(0.2, 0.34, 12), plastic(WOOD_DARK));
  p.add(tubeX(0.08, 0.42, 8), plastic(IRON));
}

/** One of the gunners (see `gunner` in knights.ts), his tabard and hat in the army's colour. */
function crewman(p: PartBuilder, body: THREE.Material, kit: THREE.Material, step: number): void {
  const man = gunner(step);
  for (const g of man.body) p.add(g, body);
  for (const g of man.kit) p.add(g, kit);
  if (CHRISTMAS) for (const g of place(santaHat(0.18, 'green', 'red'), 0, 0.1, 0.01, 0.4)) hang(p, body, [g.applyMatrix4(man.head)]);
}

export function buildCannonParts(color: number): CannonParts {
  const L = CANNON_LAYOUT;
  const armyDark = shade(color, 0.7);
  const carriage = new THREE.Group();
  dress(
    shapes(`cannon-carriage-${color}`, (p) => {
      const wood = plastic(WOOD);
      const woodDark = plastic(WOOD_DARK);
      // Two cheeks running from the axle down to the trail on the ground behind.
      for (const s of [-1, 1]) {
        p.beam(v(s * 0.42, 0.72, -1.1), v(s * 0.3, -0.25, 2.3), 0.2, wood);
        p.add(new THREE.BoxGeometry(0.2, 0.55, 1.2), wood, s * 0.42, 0.8, -0.55);
        p.add(new THREE.BoxGeometry(0.24, 0.1, 0.3), plastic(IRON), s * 0.42, 1.1, -0.45); // cap-square over the trunnion
      }
      for (const z of [-1, 0.5, 1.6]) p.add(new THREE.BoxGeometry(0.8, 0.14, 0.24), woodDark, 0, 0.62 - (z + 1) * 0.3, z);
      p.add(tubeX(0.09, L.wheelX * 2 + 0.2, 8), plastic(IRON), L.axle.x, L.axle.y, L.axle.z);
      // Trail end: a spade and the push handle the gunners hold.
      p.add(new THREE.BoxGeometry(0.8, 0.3, 0.3), woodDark, 0, -0.3, 2.35);
      p.add(new THREE.BoxGeometry(0.8, 0.06, 0.34), plastic(IRON), 0, -0.47, 2.4);
      for (const s of [-1, 1]) p.beam(v(s * 0.32, -0.2, 2.3), v(s * 0.22, 0.45, 2.75), 0.08, woodDark, true);
      p.add(tubeX(0.05, 0.62, 8), woodDark, 0, 0.45, 2.75);
      // Ammunition box on the trail with the army's badge, a rammer and a bucket.
      p.add(new THREE.BoxGeometry(0.7, 0.4, 0.55), plastic(color), 0, 0.2, 1.1, -0.3);
      p.add(new THREE.BoxGeometry(0.74, 0.07, 0.59), plastic(armyDark), 0, 0.4, 1.05, -0.3);
      for (const [x, z] of [[-0.14, 0.95], [0.14, 0.95], [0, 1.2]]) p.add(new THREE.SphereGeometry(0.13, 8, 6), plastic(0x2e3036), x, 0.55, z);
      p.beam(v(0.55, 0.8, 0.9), v(0.4, -0.2, 2.1), 0.07, woodDark, true);
      p.add(new THREE.CylinderGeometry(0.16, 0.16, 0.25, 8), plastic(IRON), 0.52, 0.82, 0.8, 0.4);
      p.add(new THREE.CylinderGeometry(0.2, 0.17, 0.3, 10), wood, -0.62, -0.35, 1.6);
      // A pennant on a staff at the back.
      p.add(new THREE.CylinderGeometry(0.03, 0.035, 2.2, 6), woodDark, -0.5, 0.9, 1.9);
      const flag = new THREE.BufferGeometry();
      flag.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -0.5, 0, 0, -0.25, 0.9, 0, 0, 0, 0, -0.25, 0.9, 0, -0.5, 0], 3));
      flag.computeVertexNormals();
      p.add(flag, plastic(color), -0.5, 2, 1.9);
    }),
    carriage,
  );
  const wheels = [-1, 1].map((s) => {
    const g = new THREE.Group();
    g.position.set(s * L.wheelX, L.axle.y, L.axle.z);
    dress(shapes('cannon-wheel', (p) => wheel(p, L.wheelRadius)), g);
    carriage.add(g);
    return g;
  });
  const gun = new THREE.Group();
  dress(
    shapes('cannon-gun', (p) => {
      const bronze = plastic(BRONZE);
      const dark = plastic(shade(BRONZE, 0.7));
      // Barrel pointing -Z from the trunnions: a swelling breech, rings, a flared muzzle.
      p.add(tubeZ(0.22, 0.33, 2.5, 18), bronze, 0, 0, -0.55);
      p.add(tubeZ(0.3, 0.3, 0.7, 18), bronze, 0, 0, 0.8);
      p.add(new THREE.SphereGeometry(0.3, 16, 10), bronze, 0, 0, 1.15);
      p.add(new THREE.SphereGeometry(0.12, 10, 8), dark, 0, 0, 1.52); // cascabel knob
      for (const z of [-1.7, -0.9, 0.2, 0.6]) p.add(tubeZ(0.3 - (z < 0 ? 0.04 : -0.04), 0.3 - (z < 0 ? 0.04 : -0.04), 0.1, 18), dark, 0, 0, z);
      p.add(tubeZ(0.3, 0.24, 0.3, 18), bronze, 0, 0, -1.9); // muzzle swell
      p.add(new THREE.CircleGeometry(0.17, 14), plastic(0x1c1a18), 0, 0, -2.06, Math.PI);
      if (CHRISTMAS) {
        hang(p, bronze, place(antlers(0.32), 0, 0.12, -1.35));
        hang(p, bronze, place(redNose(0.2), 0, 0.08, -2.12));
      }
      p.add(tubeX(0.1, 0.8, 10), dark, 0, 0, 0); // trunnions
      for (const s of [-1, 1]) p.add(new THREE.TorusGeometry(0.1, 0.035, 6, 10, Math.PI).rotateY(Math.PI / 2), dark, s * 0.12, 0.3, 0.1); // lifting dolphins
      p.add(new THREE.SphereGeometry(0.05, 6, 4), plastic(0x2e3036), 0, 0.3, 0.9); // touch hole
    }),
    gun,
  );
  const crew = [-1, 1].map((s) => {
    const g = new THREE.Group();
    g.position.set(s * 0.26, -0.5, 3.35);
    dress(
      shapes(`gunner-${color}-${s}`, (p) => crewman(p, plastic(shade(color, 1.15)), plastic(shade(color, 0.72)), s)),
      g,
    );
    carriage.add(g);
    return g;
  });
  return { carriage, wheels, gun, crew };
}

// ---------- the dragon ----------

export interface DragonParts {
  body: THREE.Group;
  wings: THREE.Group[];
  tail: THREE.Group;
  /** The head, to go on the barrel pivot (facing -Z) so it turns to look at what it breathes on. */
  head: THREE.Group;
}

/** Where the dragon's head sits on the airframe (the Tank rig's turret pivot). */
export const DRAGON_NECK = new THREE.Vector3(0, 2.2, -5.4);
/** The head's size on the body (it's modelled small), and where its mouth ends up: fireballs come from there. */
const HEAD_SCALE = 1.3;
export const DRAGON_MOUTH = -2.1 * HEAD_SCALE;

const membraneMats = new Map<number, THREE.MeshPhysicalMaterial>();

/** The fire down its throat. */
let fire: THREE.MeshPhysicalMaterial | undefined;
function throat(): THREE.MeshPhysicalMaterial {
  if (!fire) {
    fire = plastic(0xff7a1e).clone();
    fire.emissive.set(0xff5a10);
    fire.emissiveIntensity = 1.6;
  }
  return fire;
}

/** The plastic, but double-sided, for the wing membranes. */
function membrane(color: number): THREE.MeshPhysicalMaterial {
  let m = membraneMats.get(color);
  if (!m) {
    m = plastic(color).clone();
    m.side = THREE.DoubleSide;
    membraneMats.set(color, m);
  }
  return m;
}

/**
 * The dragon (see dragon.ts) in pieces that move: its body, with the wings on to flap and the tail
 * to swish, and its head by itself.
 */
export function buildDragonParts(color: number): DragonParts {
  const skin: DragonSkin = { scales: plastic(color), dark: plastic(shade(color, 0.62)), belly: plastic(0xe8cf8c), claw: plastic(0xdccfa6) };
  const { scales } = skin;
  const body = new THREE.Group();
  dress(
    shapes(`dragon-body-${color}`, (p) => {
      dragonBody(p, skin);
      // A collar of bells and a string of lights at Christmas.
      if (CHRISTMAS) {
        hang(p, scales, place([paint(new THREE.TorusGeometry(0.72, 0.12, 7, 20), 'red')], 0, 1.95, -4.75, 0, 1, -0.5));
        for (let i = -2; i <= 2; i++) hang(p, scales, place([paint(new THREE.SphereGeometry(0.15, 9, 7), 'gold', 0.3)], Math.sin(i * 0.5) * 0.78, 1.95 - Math.cos(i * 0.5) * 0.72, -4.95));
        for (const s of [-1, 1]) hang(p, scales, lightString(v(s * 1.5, 0.95, -2), v(s * 1.2, 0.95, 2.6), 0.5, 0.35, 0.1));
      }
    }),
    body,
  );
  const tail = new THREE.Group();
  tail.position.set(0, 0.55, 3.5);
  dress(shapes(`dragon-tail-${color}`, (p) => dragonTail(p, skin)), tail);
  body.add(tail);
  const wings = [-1, 1].map((s) => {
    const g = new THREE.Group();
    g.position.set(s * 1.0, 1.1, -1.4);
    // Paler, warmer skin between the bones, so the wings stand out against the body.
    const web = membrane(new THREE.Color(color).lerp(new THREE.Color(0xfff0cc), 0.38).getHex());
    dress(shapes(`dragon-wing-${color}-${s}`, (p) => dragonWing(p, plastic(shade(color, 0.72)), web, skin.claw, s)), g);
    body.add(g);
    return g;
  });
  const head = new THREE.Group();
  dress(
    shapes(`dragon-head-${color}`, (p) => {
      dragonHead(p, skin, plastic(0xffc21f), plastic(0x14110f), plastic(0xa8322a), throat());
      if (CHRISTMAS) {
        hang(p, scales, place(redNose(0.24), 0, 0.12, -2.16));
        hang(p, scales, place(antlers(0.62), 0, 0.12, 0.05));
      }
    }),
    head,
  );
  head.scale.setScalar(HEAD_SCALE);
  return { body, wings, tail, head };
}
