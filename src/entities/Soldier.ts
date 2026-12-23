import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { surfaceHeightAt } from '../world/Terrain';
import { plastic } from '../utils/plastic';
import type { Faction } from './Tank';
import { createJammedTag, createMuzzleGlob } from '../combat/JamCannon';
import { KNIGHTS, SIEGE } from '../core/config';
import { AA_ROCKET_SPEED, AA_TROOPER_RANGE, leadPoint } from '../combat/AntiAir';
import { CHRISTMAS } from '../core/season';
import { costume } from '../look/costumes';
import { put, santaHat } from '../look/festive';

const UP = new THREE.Vector3(0, 1, 0);
const ENGAGE_RANGE = 120;
const WALK_SPEED = 1.8;
const LOS_CHECK_INTERVAL = 0.5;
const DOWN_LINGER = 14;
/** The siege level: an enemy soldier who's hit but not blasted flat gives up this often. */
const SURRENDER_CHANCE = 0.6;
/** A blast (or hit) harder than this still sends him flying. */
const SURRENDER_MAX_STRENGTH = 0.7;
/** Seconds the "WE SURRENDER!" tag stays over his head, and how fast a prisoner walks to the wagon. */
const SURRENDER_TAG_TIME = 3.5;
const CAPTIVE_WALK = 3.2;

/**
 * A shot fired: from `origin` along `direction`. A zombie's bite or swipe is a `melee` shot instead:
 * `origin` is the spot it lands on and `melee` how hard it hits.
 */
export type Shot = { origin: THREE.Vector3; direction: THREE.Vector3; melee?: number; antiAir?: boolean };

/** Zombies: walkers shamble, runners hurry, brutes are big, slow and take several hits. */
export type ZombieKind = 'walker' | 'runner' | 'brute';

/** The ground troops keep out of (the moat), and the way zombies go round it. */
export interface TroopRoute {
  outOfBounds(x: number, z: number): boolean;
  zombieWaypoint(p: THREE.Vector3): { x: number; z: number } | null;
}
export const ZOMBIE_COLOR: Record<ZombieKind, number> = { walker: 0xa9d38e, runner: 0xd6cc6e, brute: 0xa98cc8 };

const zombieMaterials = new Map<number, THREE.MeshPhysicalMaterial>();

/** Glow-in-the-dark plastic: the zombies shine in the moonlight, so they're easy to pick out. */
function zombiePlastic(color: number): THREE.MeshPhysicalMaterial {
  let m = zombieMaterials.get(color);
  if (!m) {
    m = plastic(color).clone();
    m.emissive = new THREE.Color(color).multiplyScalar(0.7);
    zombieMaterials.set(color, m);
  }
  return m;
}

let haloTexture: THREE.CanvasTexture | null = null;
const haloMaterials = new Map<number, THREE.SpriteMaterial>();

/** A soft glow round a zombie, in its own colour, that shows up from a long way off at night. */
function zombieHalo(color: number): THREE.Sprite {
  if (!haloTexture) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    haloTexture = new THREE.CanvasTexture(c);
  }
  let mat = haloMaterials.get(color);
  if (!mat) {
    mat = new THREE.SpriteMaterial({ map: haloTexture, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    haloMaterials.set(color, mat);
  }
  const halo = new THREE.Sprite(mat);
  halo.scale.set(2.6, 3, 1);
  halo.position.y = 0.95;
  return halo;
}
const ZOMBIE_STATS: Record<ZombieKind, { speed: number; hp: number; bite: number; scale: number }> = {
  walker: { speed: 2.6, hp: 1, bite: 1, scale: 1 },
  runner: { speed: 4.6, hp: 1, bite: 1, scale: 0.95 },
  brute: { speed: 2.1, hp: 4, bite: 3, scale: 1.6 },
};
/** A zombie goes for anything on the other side this close; otherwise it shambles on to its goal. */
const ZOMBIE_AGGRO = 24;
const ZOMBIE_REACH = 2.8;
const ZOMBIE_ATTACK_TIME = 1.1;

// ---------- figure geometry (built once, shared by every soldier) ----------
// Modelled on the classic bag-of-army-men rifleman: helmet with a net band, webbing, pack with a
// bedroll, boots and gaiters, all moulded in one colour on an oval stand.

type V = THREE.Vector3;
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function box(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.rotateX(rx);
  g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

function limb(a: V, b: V, r: number, taper = 0.9): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r * taper, r, len, 8);
  const dir = b.clone().sub(a).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
  const mid = a.clone().add(b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

function ball(r: number, at: V, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, 8, 6).scale(sx, sy, sz).translate(at.x, at.y, at.z);
}

/** Two-segment arm or leg with a rounded joint. */
function jointed(a: V, joint: V, b: V, r: number): THREE.BufferGeometry[] {
  return [limb(a, joint, r, 0.92), limb(joint, b, r * 0.9, 0.9), ball(r * 0.95, joint)];
}

/** A boot and gaiter planted at `ankle`, toe pointing -Z. */
function boot(ankle: V): THREE.BufferGeometry[] {
  return [
    box(0.15, 0.11, 0.28, ankle.x, ankle.y - 0.03, ankle.z - 0.06),
    box(0.17, 0.035, 0.31, ankle.x, ankle.y - 0.1, ankle.z - 0.065), // thick sole
    ball(0.075, v3(ankle.x, ankle.y - 0.03, ankle.z - 0.19), 1, 0.8, 0.9), // toe cap
    new THREE.CylinderGeometry(0.095, 0.1, 0.16, 8).translate(ankle.x, ankle.y + 0.08, ankle.z),
    new THREE.TorusGeometry(0.1, 0.013, 4, 10).rotateX(Math.PI / 2).translate(ankle.x, ankle.y + 0.15, ankle.z), // laces band
  ];
}

/** Rifle with stock, receiver, magazine and barrel, held at the shoulder pointing -Z. */
function rifle(x: number, y: number, z: number): THREE.BufferGeometry[] {
  return [
    box(0.07, 0.13, 0.32, x, y - 0.02, z + 0.02), // stock
    box(0.07, 0.1, 0.44, x, y, z - 0.34), // receiver and fore-end
    box(0.05, 0.16, 0.08, x, y - 0.11, z - 0.3, 0.15), // magazine
    new THREE.CylinderGeometry(0.024, 0.024, 0.52, 6).rotateX(Math.PI / 2).translate(x, y + 0.02, z - 0.8), // barrel
    box(0.02, 0.05, 0.02, x, y + 0.07, z - 1.02), // front sight
    box(0.018, 0.03, 0.2, x, y - 0.03, z - 1.12), // bayonet
    new THREE.TorusGeometry(0.05, 0.012, 4, 8, Math.PI).rotateY(Math.PI / 2).translate(x, y - 0.07, z - 0.18), // trigger guard
  ];
}

/** What a figure's arms are doing: holding the rifle, cheering with it overhead, or aiming a rocket launcher up at the sky. */
type Arms = 'rifle' | 'cheer' | 'launcher' | 'wave' | 'salute' | 'carry' | 'point' | 'flag';

/** Everything from the hips up, with the hips at height y. */
function upperBody(y: number, arms: Arms = 'rifle', suit = false): THREE.BufferGeometry[] {
  const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
  const helmet = new THREE.SphereGeometry(0.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.9, 1.05);
  helmet.translate(0, y + 0.72, 0);
  const army = !suit;
  return [
    box(0.4, 0.18, 0.25, 0, y, 0), // hips
    box(0.44, 0.52, 0.27, 0, y + 0.33, 0, -0.08), // torso
    box(0.46, 0.08, 0.3, 0, y + 0.06, 0), // belt
    ...(army
      ? [
          ball(0.1, v(0.26, 0.54, 0.01), 1, 0.8, 1), // shoulder pads
          ball(0.1, v(-0.26, 0.54, 0.01), 1, 0.8, 1),
          ...[-0.14, -0.05, 0.05, 0.14].map((x) => box(0.08, 0.1, 0.06, x, y + 0.07, -0.16)), // ammo pouches
          new THREE.CylinderGeometry(0.07, 0.07, 0.16, 8).translate(0.25, y + 0.03, 0.08), // canteen
          box(0.12, 0.11, 0.04, -0.11, y + 0.4, -0.15, -0.08), // breast pockets
          box(0.12, 0.11, 0.04, 0.11, y + 0.4, -0.15, -0.08),
          ball(0.055, v(-0.1, 0.24, -0.17)), // grenade clipped to the webbing
          box(0.05, 0.5, 0.03, -0.12, y + 0.35, -0.14, -0.08), // webbing straps
          box(0.05, 0.5, 0.03, 0.12, y + 0.35, -0.14, -0.08),
          // Pack with a rolled blanket on top, an entrenching tool strapped to the side and a radio aerial.
          box(0.34, 0.34, 0.15, 0, y + 0.36, 0.21),
          new THREE.CylinderGeometry(0.07, 0.07, 0.4, 8).rotateZ(Math.PI / 2).translate(0, y + 0.58, 0.22),
          box(0.03, 0.3, 0.04, 0.2, y + 0.3, 0.22),
          box(0.1, 0.12, 0.03, 0.2, y + 0.12, 0.22),
          new THREE.CylinderGeometry(0.008, 0.008, 0.7, 4).translate(-0.12, y + 0.75, 0.24),
          // Neck, face, helmet with goggles and a chin strap.
          new THREE.CylinderGeometry(0.06, 0.07, 0.1, 8).translate(0, y + 0.6, 0),
          ball(0.13, v(0, 0.68, 0), 1, 1.05, 1),
          box(0.04, 0.06, 0.05, 0, y + 0.66, -0.13), // nose
          ball(0.03, v(-0.13, 0.67, 0)), // ears
          ball(0.03, v(0.13, 0.67, 0)),
          helmet,
          new THREE.CylinderGeometry(0.23, 0.25, 0.035, 16).translate(0, y + 0.72, 0.01), // flared brim
          new THREE.TorusGeometry(0.2, 0.014, 4, 18).rotateX(Math.PI / 2).translate(0, y + 0.78, 0), // net band
          ...[-0.07, 0.07].map((x) => new THREE.CylinderGeometry(0.052, 0.052, 0.03, 10).rotateX(Math.PI / 2).translate(x, y + 0.79, -0.19)), // goggles on the brim
          box(0.18, 0.02, 0.02, 0, y + 0.79, -0.19),
        ]
      : spaceKit(y)),
    ...(arms === 'cheer' ? cheeringArms(y) : arms === 'launcher' ? launcherArms(y) : arms in POSE_ARMS ? POSE_ARMS[arms as PoseArms](y) : [
      // Arms bent to hold the rifle: right hand on the grip, left under the fore-end.
      ...jointed(v(0.25, 0.53, 0.01), v(0.33, 0.36, -0.05), v(0.14, 0.44, -0.2), 0.065),
      ...jointed(v(-0.25, 0.53, 0.01), v(-0.18, 0.37, -0.34), v(0.1, 0.46, -0.58), 0.065),
      ball(0.06, v(0.14, 0.44, -0.2)),
      ball(0.06, v(0.1, 0.46, -0.58)),
      ...rifle(0.12, y + 0.52, 0),
    ]),
  ];
}

/** A space suit's helmet, life-support pack with twin tanks, chest controls, hoses and ring joints (in place of the army kit). */
function spaceKit(y: number): THREE.BufferGeometry[] {
  const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
  return [
    new THREE.TorusGeometry(0.13, 0.035, 6, 16).rotateX(Math.PI / 2).translate(0, y + 0.58, 0), // neck ring
    new THREE.SphereGeometry(0.255, 16, 12).translate(0, y + 0.75, 0), // bubble helmet
    new THREE.CylinderGeometry(0.01, 0.01, 0.3, 4).translate(0.17, y + 1.0, 0.04), // helmet aerial
    ball(0.025, v(0.17, 1.16, 0.04)),
    box(0.1, 0.05, 0.05, -0.18, y + 0.9, -0.12), // helmet lamp
    box(0.46, 0.52, 0.22, 0, y + 0.36, 0.24), // life-support pack
    ...[-0.12, 0.12].map((x) => new THREE.CylinderGeometry(0.075, 0.075, 0.56, 10).translate(x, y + 0.36, 0.4)), // twin tanks
    ...[-0.12, 0.12].map((x) => ball(0.075, v(x, 0.64, 0.4))),
    new THREE.TorusGeometry(0.12, 0.02, 5, 12, Math.PI).rotateY(Math.PI / 2).translate(0.2, y + 0.55, -0.02), // hoses to the chest
    new THREE.TorusGeometry(0.12, 0.02, 5, 12, Math.PI).rotateY(Math.PI / 2).translate(-0.2, y + 0.55, -0.02),
    box(0.26, 0.16, 0.06, 0, y + 0.4, -0.17, -0.08), // chest control box
    ...[-0.07, 0, 0.07].map((x) => ball(0.022, v(x, 0.42, -0.21))),
    box(0.16, 0.05, 0.05, 0, y + 0.32, -0.17), // display strip
    new THREE.TorusGeometry(0.235, 0.025, 5, 18).rotateX(Math.PI / 2).translate(0, y + 0.05, 0), // waist ring
    ball(0.11, v(0.26, 0.54, 0.01)), // big shoulder joints
    ball(0.11, v(-0.26, 0.54, 0.01)),
  ];
}

/** The same cheering figure in a space suit: bulky boots, ringed ankles. */
function spaceCheeringFigure(): THREE.BufferGeometry {
  const frontAnkle = v3(-0.14, 0.13, -0.1);
  const backAnkle = v3(0.14, 0.13, 0.08);
  const ring = (at: V, r: number) => new THREE.TorusGeometry(r, 0.025, 5, 12).rotateX(Math.PI / 2).translate(at.x, at.y, at.z);
  return mergeGeometries([
    stand(),
    ...boot(frontAnkle),
    ...boot(backAnkle),
    ring(v3(-0.14, 0.2, -0.1), 0.115),
    ring(v3(0.14, 0.2, 0.08), 0.115),
    ...jointed(frontAnkle, v3(-0.13, 0.53, -0.08), v3(-0.1, 0.93, -0.01), 0.11),
    ...jointed(backAnkle, v3(0.13, 0.53, 0.06), v3(0.1, 0.93, 0.01), 0.11),
    ball(0.125, v3(-0.13, 0.53, -0.11), 1, 1.1, 0.8),
    ball(0.125, v3(0.13, 0.53, 0.03), 1, 1.1, 0.8),
    ...upperBody(0.95, 'cheer', true),
  ]);
}

/** The glossy dark visor on a space helmet (a second material, so it's its own mesh), for a figure whose hips are at height `hips`. */
const visorGeometries = new Map<number, THREE.BufferGeometry>();
function visorGeometry(hips: number): THREE.BufferGeometry {
  let g = visorGeometries.get(hips);
  if (!g) {
    g = new THREE.SphereGeometry(0.2, 14, 10).scale(1, 0.78, 0.9).translate(0, hips + 0.76, -0.125);
    visorGeometries.set(hips, g);
  }
  return g;
}
const visorMaterial = new THREE.MeshPhysicalMaterial({ color: 0x1b2a52, emissive: 0x0b1530, roughness: 0.08, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.03 });

type PoseArms = 'wave' | 'salute' | 'carry' | 'point' | 'flag';

/** Where a carried crate's middle sits relative to the figure's stand (it's added as a separate mesh by whoever uses the 'carry' pose). */
export const CARRY_CRATE_AT = v3(0, 1.38, -0.5);
/** The flag pole in the 'flag' pose, relative to the stand: its foot and its top. */
export const FLAG_POLE_AT = v3(0, 0, -0.42);

/** An arm hanging down at the side. */
function armDown(y: number, side: 1 | -1): THREE.BufferGeometry[] {
  const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
  return [...jointed(v(side * 0.25, 0.53, 0.01), v(side * 0.32, 0.33, 0), v(side * 0.28, 0.12, -0.05), 0.065), ball(0.06, v(side * 0.28, 0.12, -0.05))];
}

/** Arms for the other poses: one hand waving, a salute, carrying a crate, pointing the way, and planting a flag. */
const POSE_ARMS: Record<PoseArms, (y: number) => THREE.BufferGeometry[]> = {
  wave: (y) => {
    const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
    return [
      ...jointed(v(0.25, 0.53, 0.01), v(0.45, 0.72, -0.02), v(0.5, 1.0, -0.04), 0.065),
      ball(0.075, v(0.5, 1.03, -0.04), 1.1, 1.2, 0.5), // an open hand
      ...armDown(y, -1),
      box(0.07, 0.1, 0.55, -0.1, y + 0.45, 0.34, 0, 0), // rifle slung on the back
    ];
  },
  salute: (y) => {
    const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
    return [
      ...jointed(v(0.25, 0.53, 0.01), v(0.42, 0.66, 0), v(0.13, 0.88, -0.17), 0.065),
      box(0.12, 0.03, 0.1, 0.13, y + 0.9, -0.17, 0.2), // flat hand at the brim
      ...armDown(y, -1),
      box(0.07, 0.1, 0.55, -0.1, y + 0.45, 0.34), // rifle slung on the back
    ];
  },
  carry: (y) => {
    const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
    return [
      ...jointed(v(0.25, 0.53, 0.01), v(0.34, 0.36, -0.22), v(0.3, 0.44, -0.55), 0.065),
      ...jointed(v(-0.25, 0.53, 0.01), v(-0.34, 0.36, -0.22), v(-0.3, 0.44, -0.55), 0.065),
      ball(0.06, v(0.3, 0.44, -0.55)),
      ball(0.06, v(-0.3, 0.44, -0.55)),
    ];
  },
  point: (y) => {
    const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
    return [
      ...jointed(v(0.25, 0.53, 0.01), v(0.34, 0.58, -0.24), v(0.36, 0.64, -0.52), 0.065),
      limb(v(0.36, 0.64, -0.52), v(0.37, 0.66, -0.7), 0.025), // pointing finger
      ball(0.06, v(0.36, 0.64, -0.52)),
      ...jointed(v(-0.25, 0.53, 0.01), v(-0.36, 0.38, -0.02), v(-0.2, 0.28, -0.04), 0.065), // other hand on the hip
      ball(0.06, v(-0.2, 0.28, -0.04)),
      box(0.07, 0.1, 0.55, -0.1, y + 0.45, 0.34),
    ];
  },
  flag: (y) => {
    const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
    const pole = FLAG_POLE_AT;
    return [
      ...jointed(v(0.25, 0.53, 0.01), v(0.3, 0.4, -0.2), v3(pole.x + 0.06, y + 0.55, pole.z), 0.065),
      ...jointed(v(-0.25, 0.53, 0.01), v(-0.3, 0.3, -0.2), v3(pole.x - 0.06, y + 0.3, pole.z), 0.065),
      ball(0.06, v3(pole.x + 0.06, y + 0.55, pole.z)),
      ball(0.06, v3(pole.x - 0.06, y + 0.3, pole.z)),
      new THREE.CylinderGeometry(0.025, 0.03, 2.3, 6).translate(pole.x, 1.15, pole.z), // the pole, planted in the ground
      box(0.55, 0.36, 0.02, pole.x + 0.3, 2.1, pole.z), // the flag
    ];
  },
};

/** Both arms flung up in a V, the rifle held high across the hands: hooray! */
function cheeringArms(y: number): THREE.BufferGeometry[] {
  const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
  const gun = mergeGeometries(rifle(0, 0, 0.43)).rotateY(Math.PI / 2).translate(0.05, y + 1.1, -0.06);
  return [
    ...jointed(v(0.25, 0.53, 0.01), v(0.4, 0.8, -0.02), v(0.34, 1.06, -0.06), 0.065),
    ...jointed(v(-0.25, 0.53, 0.01), v(-0.4, 0.8, -0.02), v(-0.34, 1.06, -0.06), 0.065),
    ball(0.06, v(0.34, 1.06, -0.06)),
    ball(0.06, v(-0.34, 1.06, -0.06)),
    gun,
  ];
}

/** How far up the anti-aircraft troopers' launchers and bows point. */
const AA_AIM_PITCH = 0.5;

/**
 * A rocket launcher on the right shoulder, tilted up at the sky, with a warhead in the front and
 * a flared back end; the right hand on the grip and the left on the front grip.
 */
function launcherArms(y: number): THREE.BufferGeometry[] {
  const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
  const d = v3(0, Math.sin(AA_AIM_PITCH), -Math.cos(AA_AIM_PITCH)); // along the tube
  const down = v3(0, -Math.cos(AA_AIM_PITCH), -Math.sin(AA_AIM_PITCH)); // under it
  const shoulder = v(0.2, 0.6, 0.02);
  const along = (t: number, below = 0) => shoulder.clone().addScaledVector(d, t).addScaledVector(down, below);
  const tilt = (g: THREE.BufferGeometry, at: V) => g.rotateX(AA_AIM_PITCH - Math.PI / 2).translate(at.x, at.y, at.z);
  const grip = along(0.1, 0.1);
  const frontGrip = along(0.5, 0.09);
  return [
    tilt(new THREE.CylinderGeometry(0.075, 0.075, 1.35, 10), along(0.2)), // tube
    tilt(new THREE.CylinderGeometry(0.075, 0.105, 0.14, 10), along(-0.52)), // flared back end
    tilt(new THREE.ConeGeometry(0.1, 0.3, 10), along(1.05)), // warhead
    ball(0.1, along(0.9), 1, 1.2, 1),
    tilt(new THREE.BoxGeometry(0.05, 0.05, 0.16), along(0.3, 0.1)), // trigger housing
    box(0.04, 0.09, 0.1, 0.11, along(0.4).y, along(0.4).z), // sight
    ...jointed(v(0.25, 0.53, 0.01), v(0.36, 0.38, -0.02), grip, 0.065),
    ...jointed(v(-0.25, 0.53, 0.01), v(-0.1, 0.5, -0.35), frontGrip, 0.065),
    ball(0.06, grip),
    ball(0.06, frontGrip),
  ];
}

function stand(): THREE.BufferGeometry {
  const base = new THREE.CylinderGeometry(0.42, 0.44, 0.06, 20);
  base.scale(1, 1, 0.75);
  base.translate(0, 0.03, 0);
  return base;
}

function standingFigure(arms: Arms = 'rifle', suit = false): THREE.BufferGeometry {
  const frontAnkle = v3(-0.12, 0.13, -0.24);
  const backAnkle = v3(0.12, 0.13, 0.22);
  const r = suit ? 0.11 : 0.095;
  return mergeGeometries([
    stand(),
    ...boot(frontAnkle),
    ...boot(backAnkle),
    ...(suit ? [frontAnkle, backAnkle].map((a) => new THREE.TorusGeometry(0.115, 0.025, 5, 12).rotateX(Math.PI / 2).translate(a.x, a.y + 0.07, a.z)) : []),
    ...jointed(frontAnkle, v3(-0.12, 0.52, -0.15), v3(-0.1, 0.93, -0.02), r),
    ...jointed(backAnkle, v3(0.11, 0.53, 0.14), v3(0.1, 0.93, 0.02), r),
    ball(suit ? 0.125 : 0.115, v3(-0.12, 0.52, -0.18), 1, 1.1, 0.8), // knee pads
    ball(suit ? 0.125 : 0.115, v3(0.11, 0.53, 0.11), 1, 1.1, 0.8),
    ...upperBody(0.95, arms, suit),
  ]);
}

/** Standing, arms up, rifle held high over the head (the Moon base party at the end of the zombie mission). */
function cheeringFigure(): THREE.BufferGeometry {
  const frontAnkle = v3(-0.14, 0.13, -0.1);
  const backAnkle = v3(0.14, 0.13, 0.08);
  return mergeGeometries([
    stand(),
    ...boot(frontAnkle),
    ...boot(backAnkle),
    ...jointed(frontAnkle, v3(-0.13, 0.53, -0.08), v3(-0.1, 0.93, -0.01), 0.095),
    ...jointed(backAnkle, v3(0.13, 0.53, 0.06), v3(0.1, 0.93, 0.01), 0.095),
    ...upperBody(0.95, 'cheer'),
  ]);
}

function kneelingFigure(suit = false): THREE.BufferGeometry {
  const frontAnkle = v3(-0.12, 0.13, -0.32);
  const r = suit ? 0.11 : 0.095;
  return mergeGeometries([
    stand(),
    ...boot(frontAnkle),
    ...jointed(frontAnkle, v3(-0.12, 0.52, -0.3), v3(-0.1, 0.58, 0.04), r), // front leg, knee up
    limb(v3(0.12, 0.1, 0.05), v3(0.1, 0.58, 0.05), r), // thigh down to the kneeling knee
    ball(r * 0.95, v3(0.12, 0.1, 0.05)),
    limb(v3(0.12, 0.1, 0.05), v3(0.12, 0.12, 0.42), r * 0.9), // shin along the ground
    box(0.14, 0.1, 0.24, 0.12, 0.11, 0.55, -1.2), // boot, toe down
    ...upperBody(0.6, 'rifle', suit),
  ]);
}

/** A crossbow at the shoulder pointing -Z: stock, bow arms swept back, string, a bolt and the stirrup. */
function crossbow(x: number, y: number, z: number): THREE.BufferGeometry[] {
  return [
    box(0.08, 0.11, 0.85, x, y - 0.01, z - 0.3), // stock
    box(0.07, 0.15, 0.2, x, y - 0.09, z + 0.03), // butt
    box(0.6, 0.05, 0.05, x - 0.29, y + 0.03, z - 0.64, 0, 0.38), // bow arms
    box(0.6, 0.05, 0.05, x + 0.29, y + 0.03, z - 0.64, 0, -0.38),
    box(1.02, 0.015, 0.015, x, y + 0.04, z - 0.44), // string
    new THREE.CylinderGeometry(0.016, 0.016, 0.55, 4).rotateX(Math.PI / 2).translate(x, y + 0.07, z - 0.55), // bolt
    new THREE.TorusGeometry(0.06, 0.014, 4, 8).translate(x, y - 0.02, z - 0.8), // stirrup
  ];
}

/**
 * A toy knight from the hips up (hips at height y): mail shirt under a tabard, a great helm with a
 * crest, a sword at the hip, a kite shield slung on the back and a crossbow at the shoulder.
 */
function knightUpperBody(y: number, longbow = false, handsUp = false): THREE.BufferGeometry[] {
  const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
  return [
    box(0.4, 0.18, 0.25, 0, y, 0), // hips
    box(0.44, 0.52, 0.27, 0, y + 0.33, 0, -0.08), // mail shirt
    box(0.47, 0.6, 0.31, 0, y + 0.22, 0, -0.08), // tabard
    new THREE.CylinderGeometry(0.25, 0.31, 0.34, 12).scale(1, 1, 0.72).translate(0, y - 0.1, 0), // tabard skirt
    box(0.49, 0.07, 0.34, 0, y + 0.06, 0), // belt
    box(0.05, 0.08, 0.72, -0.27, y - 0.08, 0.14, 0.95), // scabbard
    box(0.22, 0.04, 0.05, -0.27, y + 0.13, -0.12), // crossguard
    ball(0.035, v(-0.27, 0.2, -0.16)), // pommel
    // Kite shield on the back: boss and a raised cross.
    box(0.42, 0.52, 0.05, 0, y + 0.34, 0.2, 0.08),
    box(0.06, 0.46, 0.03, 0, y + 0.34, 0.236, 0.08),
    box(0.36, 0.06, 0.03, 0, y + 0.44, 0.23, 0.08),
    ball(0.06, v(0, 0.34, 0.245)),
    ball(0.11, v(-0.25, 0.54, 0.01), 1.1, 0.75, 1.1), // pauldrons
    ball(0.11, v(0.25, 0.54, 0.01), 1.1, 0.75, 1.1),
    // Great helm: a flat-topped pot with an eye-slit brow, a nasal, breathing holes and a crest.
    new THREE.CylinderGeometry(0.06, 0.07, 0.1, 8).translate(0, y + 0.6, 0),
    new THREE.CylinderGeometry(0.15, 0.165, 0.32, 14).translate(0, y + 0.72, 0),
    new THREE.CylinderGeometry(0.157, 0.157, 0.03, 14).translate(0, y + 0.885, 0),
    box(0.3, 0.035, 0.05, 0, y + 0.76, -0.15),
    box(0.035, 0.2, 0.04, 0, y + 0.66, -0.165),
    ball(0.02, v(-0.07, 0.63, -0.16)),
    ball(0.02, v(0.07, 0.63, -0.16)),
    box(0.045, 0.15, 0.36, 0, y + 0.96, 0.02), // crest
    ...(handsUp ? surrenderArms(y) : longbow ? longbowArms(y) : [
      // Arms bent to hold the crossbow.
      ...jointed(v(0.25, 0.53, 0.01), v(0.33, 0.36, -0.05), v(0.14, 0.44, -0.2), 0.065),
      ...jointed(v(-0.25, 0.53, 0.01), v(-0.18, 0.37, -0.34), v(0.1, 0.46, -0.58), 0.065),
      ball(0.065, v(0.14, 0.44, -0.2)),
      ball(0.065, v(0.1, 0.46, -0.58)),
      ...crossbow(0.12, y + 0.52, 0),
    ]),
  ];
}

/** Both arms thrown up, empty hands open: "we surrender!" */
function surrenderArms(y: number): THREE.BufferGeometry[] {
  const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
  return [
    ...jointed(v(0.25, 0.53, 0.01), v(0.42, 0.82, -0.06), v(0.38, 1.12, -0.1), 0.065),
    ...jointed(v(-0.25, 0.53, 0.01), v(-0.42, 0.82, -0.06), v(-0.38, 1.12, -0.1), 0.065),
    ball(0.075, v(0.38, 1.16, -0.1)),
    ball(0.075, v(-0.38, 1.16, -0.1)),
  ];
}

/**
 * A longbow held out in the left hand, off to the side of the helm, drawn and aimed up at the
 * sky: the knights' answer to choppers (fire arrows).
 */
function longbowArms(y: number): THREE.BufferGeometry[] {
  const v = (x: number, yy: number, z: number) => v3(x, y + yy, z);
  const d = v3(0, Math.sin(AA_AIM_PITCH), -Math.cos(AA_AIM_PITCH)); // along the arrow
  const n = v3(0, Math.cos(AA_AIM_PITCH), Math.sin(AA_AIM_PITCH)); // up the bow
  const radius = 0.7;
  const halfArc = 1;
  const grip = v(-0.2, 0.53, 0.01).addScaledVector(d, 0.62);
  const nock = grip.clone().addScaledVector(d, -0.55);
  const tipBack = radius * (1 - Math.cos(halfArc));
  const tips = [1, -1].map((s) => grip.clone().addScaledVector(d, -tipBack).addScaledVector(n, s * radius * Math.sin(halfArc)));
  const centre = grip.clone().addScaledVector(d, -radius);
  const point = grip.clone().addScaledVector(d, 0.2);
  // The bow: an arc of a ring, bellied toward the sky, in the upright plane of the shot.
  const bow = new THREE.TorusGeometry(radius, 0.025, 4, 18, halfArc * 2).rotateZ(-halfArc).rotateY(Math.PI / 2).rotateX(AA_AIM_PITCH);
  bow.translate(centre.x, centre.y, centre.z);
  return [
    bow,
    ...tips.map((t) => limb(t, nock, 0.009, 1)), // drawn string
    limb(nock, grip.clone().addScaledVector(d, 0.15), 0.016, 1), // arrow
    new THREE.ConeGeometry(0.04, 0.1, 5).rotateX(AA_AIM_PITCH - Math.PI / 2).translate(point.x, point.y, point.z), // arrowhead
    ...jointed(v(-0.25, 0.53, 0.01), v(-0.26, 0.72, -0.24), grip, 0.065),
    ...jointed(v(0.25, 0.53, 0.01), v(0.3, 0.62, 0.12), nock, 0.065),
    ball(0.065, grip),
    ball(0.065, nock),
  ];
}

function standingKnight(longbow = false, handsUp = false): THREE.BufferGeometry {
  const frontAnkle = v3(-0.12, 0.13, -0.24);
  const backAnkle = v3(0.12, 0.13, 0.22);
  return mergeGeometries([
    stand(),
    ...boot(frontAnkle),
    ...boot(backAnkle),
    ...jointed(frontAnkle, v3(-0.12, 0.52, -0.15), v3(-0.1, 0.93, -0.02), 0.095),
    ...jointed(backAnkle, v3(0.11, 0.53, 0.14), v3(0.1, 0.93, 0.02), 0.095),
    ball(0.115, v3(-0.12, 0.52, -0.18), 1, 1.1, 0.8), // knee pads
    ball(0.115, v3(0.11, 0.53, 0.11), 1, 1.1, 0.8),
    ball(0.1, v3(-0.12, 0.52, -0.17), 1, 0.8, 1), // knee cops
    ball(0.1, v3(0.11, 0.53, 0.12), 1, 0.8, 1),
    ...knightUpperBody(0.95, longbow, handsUp),
    // A surrendering knight has dropped his crossbow on the ground beside him.
    ...(handsUp ? crossbow(0.68, 0.07, 0.15).map((g) => g.rotateY(0.5)) : []),
  ]);
}

function kneelingKnight(): THREE.BufferGeometry {
  const frontAnkle = v3(-0.12, 0.13, -0.32);
  return mergeGeometries([
    stand(),
    ...boot(frontAnkle),
    ...jointed(frontAnkle, v3(-0.12, 0.52, -0.3), v3(-0.1, 0.58, 0.04), 0.095),
    limb(v3(0.12, 0.1, 0.05), v3(0.1, 0.58, 0.05), 0.095),
    ball(0.09, v3(0.12, 0.1, 0.05)),
    limb(v3(0.12, 0.1, 0.05), v3(0.12, 0.12, 0.42), 0.085),
    box(0.14, 0.1, 0.24, 0.12, 0.11, 0.55, -1.2),
    ...knightUpperBody(0.6),
  ]);
}

/**
 * A toy zombie on its stand: hunched forward in a torn uniform, head lolling, one boot lost and
 * the bare foot dragging, both arms held straight out in front. `lurch` leans it right over with
 * one arm clawing up high.
 */
function zombieFigure(lurch: boolean): THREE.BufferGeometry {
  const hip = v3(0, 0.9, 0);
  const lean = lurch ? 0.5 : 0.26;
  const bend = new THREE.Matrix4()
    .makeTranslation(hip.x, hip.y, hip.z)
    .multiply(new THREE.Matrix4().makeRotationX(-lean))
    .multiply(new THREE.Matrix4().makeTranslation(-hip.x, -hip.y, -hip.z));
  const v = (x: number, y: number, z: number) => v3(x, hip.y + y, z);
  const upper: THREE.BufferGeometry[] = [
    box(0.4, 0.18, 0.25, 0, hip.y, 0),
    box(0.43, 0.5, 0.26, 0, hip.y + 0.33, 0),
    box(0.46, 0.07, 0.3, 0, hip.y + 0.06, 0), // belt
    ...[-0.16, -0.05, 0.07, 0.17].map((x, i) => new THREE.ConeGeometry(0.06, 0.16 + (i % 2) * 0.08, 4).rotateX(Math.PI).translate(x, hip.y - 0.12, -0.12)), // torn shirt tails
    box(0.12, 0.1, 0.03, 0.1, hip.y + 0.4, -0.14), // flapping pocket
    new THREE.CylinderGeometry(0.06, 0.07, 0.12, 8).translate(0.02, hip.y + 0.6, 0),
    ball(0.14, v(0.05, 0.72, -0.02), 1, 1.1, 1), // head, lolling to one side
    ball(0.075, v(-0.03, 0.84, 0.02), 1.3, 0.7, 1), // lumpy brain bump
    box(0.14, 0.05, 0.1, 0.05, hip.y + 0.6, -0.12), // hanging jaw
    box(0.12, 0.03, 0.04, 0.05, hip.y + 0.76, -0.13), // heavy brow
    ball(0.03, v(0.18, 0.71, -0.01)), // one ear left
    // At Christmas they're elves, gone wrong.
    ...(CHRISTMAS ? put(santaHat(0.15, 'green', 'red'), 0.05, hip.y + 0.81, -0.01, 0.5) : []),
    // Arms straight out, reaching.
    ...jointed(v(0.25, 0.53, 0), v(0.24, 0.52, -0.3), lurch ? v(0.2, 0.98, -0.42) : v(0.2, 0.5, -0.64), 0.065),
    ...jointed(v(-0.25, 0.53, 0), v(-0.24, 0.55, -0.3), v(-0.19, 0.56, -0.66), 0.065),
    ball(0.06, lurch ? v(0.2, 0.98, -0.42) : v(0.2, 0.5, -0.64)),
    ball(0.06, v(-0.19, 0.56, -0.66)),
    ...[-0.04, 0, 0.04].flatMap((d) => [
      limb(v(-0.19 + d, 0.56, -0.68), v(-0.19 + d * 1.4, 0.52, -0.8), 0.018),
      limb(lurch ? v(0.2 + d, 1.0, -0.45) : v(0.2 + d, 0.5, -0.66), lurch ? v(0.2 + d * 1.4, 1.1, -0.55) : v(0.2 + d * 1.4, 0.46, -0.78), 0.018),
    ]),
  ].map((g) => g.applyMatrix4(bend));
  const bootAnkle = v3(-0.12, 0.13, -0.16);
  const bareAnkle = v3(0.14, 0.12, 0.42);
  return mergeGeometries([
    stand(),
    ...boot(bootAnkle),
    ball(0.08, v3(0.14, 0.07, 0.5), 1, 0.6, 1.6), // bare foot, dragged
    ...jointed(bootAnkle, v3(-0.13, 0.5, -0.06), v3(-0.1, 0.9, 0), 0.095),
    ...jointed(bareAnkle, v3(0.13, 0.45, 0.26), v3(0.1, 0.9, 0.02), 0.09),
    box(0.2, 0.06, 0.2, 0.13, 0.62, 0.2, 0.4), // torn trouser leg
    ...upper,
  ]);
}

const FIGURES = [standingFigure(), kneelingFigure()];
/** How high their hips are. */
const HIPS = [0.95, 0.6];
/** The knights mission's enemy crossbowmen, standing and kneeling. */
const KNIGHT_FIGURES = KNIGHTS ? [standingKnight(), kneelingKnight()] : FIGURES;
const ZOMBIE_FIGURES = [zombieFigure(false), zombieFigure(true)];
/** A knight with his hands up and his crossbow on the floor (built the first time a siege knight gives up). */
let surrenderFigure: THREE.BufferGeometry | null = null;
const MUZZLE_HEIGHT = [1.49, 1.14];
/**
 * The enemy's anti-aircraft troopers: a bazooka man, or a longbowman with fire arrows on the
 * knights mission. They only ever stand, and their rockets leave from about this high.
 */
let antiAirFigure: THREE.BufferGeometry | null = null;
const LAUNCH_HEIGHT = 2;
/** Seconds between an AA trooper's rockets (plus up to three more). */
const AA_RELOAD = 7;
const AA_SPREAD = 0.05;

/** A static army-man figure (0 = standing, 1 = kneeling) in the given plastic colour, e.g. for base guards. */
export function createFigureMesh(pose: 0 | 1, color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(costume(FIGURES[pose], color, HIPS[pose]), plastic(color));
  mesh.castShadow = true;
  return mesh;
}


let archerFigure: THREE.BufferGeometry | null = null;

/** A knight drawing a longbow (the same figure as the fire-arrow troopers), in the given plastic colour: an archer on a tower (siege level). */
export function createArcherMesh(color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(costume((archerFigure ??= standingKnight(true)), color, HIPS[0], 'greatHelm'), plastic(color));
  mesh.castShadow = true;
  return mesh;
}

/** A knight with his hands up and his crossbow at his feet, in the given plastic colour: a prisoner (siege level). */
export function createSurrenderedKnightMesh(color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(costume((surrenderFigure ??= standingKnight(false, true)), color, HIPS[0], 'greatHelm'), plastic(color));
  mesh.castShadow = true;
  return mesh;
}

/** A toy zombie on its stand in the given plastic colour (`lurch` leans it over with one arm clawing high), standing at y 0 and facing -Z. */
export function createZombieFigure(color: number, lurch = false): THREE.Mesh {
  const mesh = new THREE.Mesh(ZOMBIE_FIGURES[lurch ? 1 : 0], plastic(color));
  mesh.castShadow = true;
  return mesh;
}

/** A cheering army man (arms up, rifle overhead) in the given plastic colour, standing on his stand at y 0; `space` puts him in a space suit. */
export function createCheeringFigure(color: number, space = false): THREE.Mesh {
  return createPoseFigure(color, 'cheer', space);
}

/** Every pose an army man can strike. */
export type Pose = 'stand' | 'kneel' | 'cheer' | 'wave' | 'salute' | 'carry' | 'point' | 'flag';

const poseGeometries = new Map<string, THREE.BufferGeometry>();

/**
 * An army man in a pose, in the given plastic colour, standing on his stand at y 0; `space` puts
 * him in a space suit. `carry` and `flag` leave out the crate and (for flag) nothing else: see
 * `CARRY_CRATE_AT` for where a crate goes.
 */
export function createPoseFigure(color: number, pose: Pose, space = false): THREE.Mesh {
  const key = `${pose}${space ? '-space' : ''}`;
  let geo = poseGeometries.get(key);
  if (!geo) {
    if (pose === 'kneel') geo = kneelingFigure(space);
    else if (pose === 'cheer') geo = space ? spaceCheeringFigure() : cheeringFigure();
    else geo = standingFigure(pose === 'stand' ? 'rifle' : pose, space);
    poseGeometries.set(key, geo);
  }
  const mesh = new THREE.Mesh(costume(geo, color, HIPS[pose === 'kneel' ? 1 : 0], space ? 'bubble' : 'helmet'), plastic(color));
  if (space) mesh.add(new THREE.Mesh(visorGeometry(pose === 'kneel' ? 0.6 : 0.95), visorMaterial));
  mesh.castShadow = true;
  return mesh;
}

/** Glossy strawberry jam, for soldiers caught by the jam cannon. */
export const JAM_MATERIAL = new THREE.MeshPhysicalMaterial({
  color: 0xe0294f,
  emissive: 0x5a0616,
  roughness: 0.1,
  clearcoat: 1,
  clearcoatRoughness: 0.05,
  sheen: 0.4,
  sheenColor: new THREE.Color(0xff5070),
});

/**
 * A plastic army man: hops around, shoots at the other side, gets knocked flat by blasts. On the
 * knights mission the enemy's men are knights with crossbows, and on the zombie mission they're
 * zombies, which shamble at the nearest target (or on toward their goal) and bite.
 */
export class Soldier {
  readonly mesh: THREE.Mesh;
  /** Set for a zombie: walker, runner or brute. */
  readonly zombie: ZombieKind | null;
  /** Hits left (brutes take several). */
  private hp = 1;
  private readonly baseMaterial: THREE.Material;
  private attackTimer = 0;
  /** Counted once toward the zombies knocked over. */
  counted = false;
  /** A zombie's glow; it goes out when it's knocked over. */
  private halo: THREE.Sprite | null = null;
  private state: 'active' | 'flying' | 'down' | 'surrendered' = 'active';
  /** A surrendered soldier's tag, how long it has left, and the spot he's walking to (the prisoner wagon). */
  private tag: THREE.Sprite | null = null;
  private tagTime = 0;
  private escort: THREE.Vector3 | null = null;
  private readonly pos = new THREE.Vector3();
  private heading: number;
  private readonly pose: number;
  private wanderTarget: THREE.Vector2 | null = null;
  private hopPhase = Math.random() * 10;
  private fireTimer: number;
  private losTimer = Math.random() * LOS_CHECK_INTERVAL;
  private seesTarget = false;
  private downTime = 0;
  private readonly fallVelocity = new THREE.Vector3();
  private readonly tipAxis = new THREE.Vector3(1, 0, 0);
  private tipAngle = 0;
  private tipTarget = Math.PI / 2;
  /** Seconds left stuck in jam (0 = free). */
  private jamTime = 0;
  private jamWobble = 0;
  /** Seconds left with jam blocking the rifle (friendly fire): he still moves, but can't shoot. */
  private gunJamTime = 0;
  private gunJamVisuals: THREE.Object3D[] = [];

  constructor(
    x: number,
    z: number,
    private readonly anchor: THREE.Vector2,
    private readonly wanderRadius: number,
    private readonly rng: () => number,
    readonly faction: Faction,
    color: number,
    zombie: ZombieKind | null = null,
    /** An anti-aircraft trooper: shoots unguided rockets at choppers, and at nothing else. */
    readonly antiAir = false,
    /** Hits it takes before going down (zombies use their own stats). */
    hp = 1,
  ) {
    this.hp = hp;
    this.zombie = zombie;
    this.pose = zombie ? (zombie === 'walker' ? (rng() < 0.3 ? 1 : 0) : 1) : rng() < 0.35 && !antiAir ? 1 : 0;
    const figures = zombie ? ZOMBIE_FIGURES : faction === 'enemy' ? KNIGHT_FIGURES : FIGURES;
    this.baseMaterial = zombie ? zombiePlastic(color) : plastic(color);
    const figure = antiAir ? (antiAirFigure ??= KNIGHTS ? standingKnight(true) : standingFigure('launcher')) : figures[this.pose];
    const head = KNIGHTS && (antiAir || faction === 'enemy') ? 'greatHelm' : 'helmet';
    this.mesh = new THREE.Mesh(zombie ? figure : costume(figure, color, HIPS[this.pose], head), this.baseMaterial);
    this.mesh.castShadow = true;
    if (zombie) {
      this.hp = ZOMBIE_STATS[zombie].hp;
      this.mesh.scale.setScalar(ZOMBIE_STATS[zombie].scale * (0.95 + rng() * 0.1));
      this.attackTimer = rng() * ZOMBIE_ATTACK_TIME;
      this.halo = zombieHalo(color);
      this.mesh.add(this.halo);
    }
    this.pos.set(x, surfaceHeightAt(x, z), z);
    this.heading = rng() * Math.PI * 2;
    this.fireTimer = 1 + rng() * 2;
    this.applyTransform(0);
  }

  get position(): THREE.Vector3 {
    return this.pos;
  }

  get isActive(): boolean {
    return this.state === 'active';
  }

  /** Knocked flat (not just flying through the air). */
  get isDown(): boolean {
    return this.state === 'down';
  }

  /** Standing and shooting at something it can see (a marching squad waits while anyone is). */
  get engaged(): boolean {
    return this.state === 'active' && this.seesTarget;
  }

  /**
   * Carried along by a marching squad whose anchor just moved (dx, dz): hops along with it, unless
   * it's stuck in jam or down. (The squad doesn't move while anyone's fighting.) Works for
   * soldiers too far off to be updated.
   */
  march(dx: number, dz: number): void {
    if (this.state !== 'active' || this.jamTime > 0) return;
    this.pos.x += dx;
    this.pos.z += dz;
    this.pos.y = surfaceHeightAt(this.pos.x, this.pos.z);
    if (this.wanderTarget) this.wanderTarget.set(this.wanderTarget.x + dx, this.wanderTarget.y + dz);
    this.heading = Math.atan2(-dx, -dz);
    this.hopPhase += Math.hypot(dx, dz) * 3;
    this.applyTransform(Math.abs(Math.sin(this.hopPhase)) * 0.22);
  }

  /** True once the fallen soldier has lain around long enough to be cleaned up. */
  get expired(): boolean {
    return this.state === 'down' && this.downTime > DOWN_LINGER;
  }

  get isJammed(): boolean {
    return this.jamTime > 0;
  }

  /**
   * Splattered by the jam cannon: coated in jam and stuck fast, unable to move or shoot, until
   * `duration` runs out and he slips over. Returns true if he wasn't already jammed.
   */
  jam(duration: number): boolean {
    if (this.state !== 'active' || this.jamTime > 0) return false;
    this.jamTime = duration;
    this.jamWobble = this.rng() * 10;
    this.mesh.material = JAM_MATERIAL;
    this.tipAxis.set(Math.cos(this.heading), 0, -Math.sin(this.heading)); // sways side to side
    return true;
  }

  /** Friendly fire from the jam cannon: a glob over the rifle's muzzle stops him shooting for a while. */
  jamGun(duration: number): boolean {
    if (this.state !== 'active' || this.jamTime > 0 || this.gunJamTime > 0) return false;
    this.gunJamTime = duration;
    const glob = createMuzzleGlob(0.55);
    glob.position.set(0.12, MUZZLE_HEIGHT[this.pose] + 0.02, -1.02);
    const tag = createJammedTag(2.4);
    tag.position.y = MUZZLE_HEIGHT[this.pose] + 1.0;
    this.mesh.add(glob, tag);
    this.gunJamVisuals = [glob, tag];
    return true;
  }

  private clearGunJam(): void {
    this.gunJamTime = 0;
    for (const v of this.gunJamVisuals) v.removeFromParent();
    this.gunJamVisuals = [];
  }

  /** Blast or run over: fly away from `from` and land flat on the ground. */
  knockDown(from: THREE.Vector3, strength: number): void {
    if (this.state !== 'active') return;
    if (SIEGE && this.faction === 'enemy' && !this.zombie && strength < SURRENDER_MAX_STRENGTH && this.rng() < SURRENDER_CHANCE) {
      this.giveUp();
      return;
    }
    if (this.hp > 1) {
      // A brute takes it on the chin: staggers back a step, shakes off any jam, and keeps coming.
      this.hp--;
      const away = new THREE.Vector3(this.pos.x - from.x, 0, this.pos.z - from.z);
      if (away.lengthSq() > 0.01) this.pos.addScaledVector(away.normalize(), 1.2);
      this.jamTime = 0;
      this.mesh.material = this.baseMaterial;
      this.tipAngle = 0;
      return;
    }
    if (this.halo) this.halo.visible = false;
    this.jamTime = 0;
    this.clearGunJam();
    const away = new THREE.Vector3(this.pos.x - from.x, 0, this.pos.z - from.z);
    if (away.lengthSq() < 0.01) away.set(this.rng() - 0.5, 0, this.rng() - 0.5);
    away.normalize();
    this.state = 'flying';
    this.fallVelocity.copy(away).multiplyScalar(3 + strength * 5).setY(3 + strength * 6);
    this.tipAxis.crossVectors(UP, away).normalize();
    this.tipTarget = Math.PI / 2 + (this.rng() - 0.5) * 0.3;
    this.pos.y += 0.05;
  }

  /** Beaten but not blasted flat: drops the crossbow, throws his hands up and shouts. */
  giveUp(): void {
    this.jamTime = 0;
    this.clearGunJam();
    this.state = 'surrendered';
    this.mesh.geometry = surrenderFigure ??= standingKnight(false, true);
    this.mesh.material = this.baseMaterial;
    this.tipAngle = 0;
    this.tag = createJammedTag(2.8, 'WE SURRENDER!');
    this.tag.position.y = 2.7;
    this.tagTime = SURRENDER_TAG_TIME;
    this.mesh.add(this.tag);
    this.applyTransform(0);
  }

  /** Standing with his hands up, waiting for the prisoner wagon. */
  get isSurrendered(): boolean {
    return this.state === 'surrendered';
  }

  /** Where a surrendered soldier walks to (the wagon that's collecting him), or null to stand still. */
  escortTo(target: THREE.Vector3 | null): void {
    this.escort = target;
  }

  /** Taken away: his figure is cleaned up (the caller removes the mesh). */
  dispose(): void {
    this.tag?.removeFromParent();
    this.tag = null;
  }

  private updateSurrendered(dt: number): void {
    if (this.tag) {
      this.tagTime -= dt;
      if (this.tagTime <= 0) {
        this.tag.removeFromParent();
        this.tag = null;
      }
    }
    let hop = 0;
    if (this.escort) {
      const dx = this.escort.x - this.pos.x;
      const dz = this.escort.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.4) {
        const step = Math.min(d, CAPTIVE_WALK * dt);
        this.pos.x += (dx / d) * step;
        this.pos.z += (dz / d) * step;
        this.heading = Math.atan2(-dx, -dz);
        this.hopPhase += dt * 8;
        hop = Math.abs(Math.sin(this.hopPhase)) * 0.18;
      }
    } else {
      this.hopPhase += dt * 3;
      this.tipAxis.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
      this.tipAngle = Math.sin(this.hopPhase) * 0.04; // trembling
    }
    this.pos.y = surfaceHeightAt(this.pos.x, this.pos.z);
    this.applyTransform(hop);
  }

  /** `target`: the nearest thing on the other side worth shooting at, or null to just wander. */
  /**
   * `blocked`: for zombies, true where they can't walk (the Fortress wall); they stop there and
   * batter it instead. For an anti-aircraft trooper `target` is a chopper and `targetVelocity`
   * how it's moving, so he can lead it. `route`: where the ground is out of bounds (the moat), a
   * soldier doesn't wander in, and a zombie is steered round it (the next spot to make for, or
   * null to go straight at its goal).
   */
  update(
    dt: number,
    world: RAPIER.World,
    target: THREE.Vector3 | null,
    blocked?: (x: number, z: number) => boolean,
    targetVelocity?: THREE.Vector3,
    route?: TroopRoute,
  ): Shot | null {
    if (this.state === 'flying') {
      this.fallVelocity.y -= 24 * dt;
      this.pos.addScaledVector(this.fallVelocity, dt);
      this.tipAngle = Math.min(this.tipTarget, this.tipAngle + dt * 9);
      const ground = surfaceHeightAt(this.pos.x, this.pos.z) + 0.15;
      if (this.pos.y <= ground && this.fallVelocity.y < 0) {
        this.pos.y = ground;
        this.tipAngle = this.tipTarget;
        this.state = 'down';
      }
      this.applyTransform(0);
      return null;
    }
    if (this.state === 'surrendered') {
      this.updateSurrendered(dt);
      return null;
    }
    if (this.state === 'down') {
      this.downTime += dt;
      if (this.downTime > DOWN_LINGER - 2) this.pos.y -= dt * 0.3; // sink away before removal
      this.applyTransform(0);
      return null;
    }

    if (this.jamTime > 0) {
      // Stuck in jam: struggling from side to side, sinking a little, then slipping over.
      this.jamTime -= dt;
      this.jamWobble += dt * (9 + (4 - Math.min(4, this.jamTime)) * 2);
      this.tipAngle = Math.sin(this.jamWobble) * 0.16;
      this.pos.y = surfaceHeightAt(this.pos.x, this.pos.z) - 0.06;
      this.applyTransform(0);
      if (this.jamTime <= 0) {
        this.jamTime = 0;
        const slip = new THREE.Vector3(this.rng() - 0.5, 0, this.rng() - 0.5).add(this.pos);
        this.knockDown(slip, 0.15);
      }
      return null;
    }

    if (this.zombie) return this.updateZombie(dt, target, blocked, route);

    const dx = target ? target.x - this.pos.x : 0;
    const dz = target ? target.z - this.pos.z : 0;
    const dist = target ? Math.hypot(dx, dz) : Infinity;
    const range = this.antiAir ? AA_TROOPER_RANGE : ENGAGE_RANGE;

    this.losTimer -= dt;
    if (this.losTimer <= 0) {
      this.losTimer = LOS_CHECK_INTERVAL;
      this.seesTarget = target !== null && dist < range && this.lineOfSight(world, target, dist);
    }

    let hop = 0;
    let shot: Shot | null = null;

    if (this.gunJamTime > 0) {
      this.gunJamTime -= dt;
      if (this.gunJamTime <= 0) this.clearGunJam();
    }

    if (this.seesTarget && target && dist < range) {
      this.heading = Math.atan2(-dx, -dz);
      this.fireTimer -= dt;
      if (this.fireTimer <= 0 && this.gunJamTime <= 0) {
        if (this.antiAir) {
          this.fireTimer = AA_RELOAD + this.rng() * 3;
          shot = this.launchAt(target, targetVelocity);
        } else {
          this.fireTimer = 1.4 + this.rng() * 1.6;
          shot = this.shootAt(target, dist);
        }
      }
    } else {
      if (!this.wanderTarget || this.wanderTarget.distanceTo(new THREE.Vector2(this.pos.x, this.pos.z)) < 1) {
        const a = this.rng() * Math.PI * 2;
        const r = this.rng() * this.wanderRadius;
        this.wanderTarget = new THREE.Vector2(this.anchor.x + Math.cos(a) * r, this.anchor.y + Math.sin(a) * r);
      }
      const tx = this.wanderTarget.x - this.pos.x;
      const tz = this.wanderTarget.y - this.pos.z;
      const tLen = Math.hypot(tx, tz);
      const step = Math.min(tLen, WALK_SPEED * dt);
      const intoMoat =
        tLen > 0.01 && route && !route.outOfBounds(this.pos.x, this.pos.z) && route.outOfBounds(this.pos.x + (tx / tLen) * step, this.pos.z + (tz / tLen) * step);
      if (intoMoat) {
        this.wanderTarget = null; // the edge of the moat: wander somewhere else
      } else if (tLen > 0.01) {
        this.pos.x += (tx / tLen) * step;
        this.pos.z += (tz / tLen) * step;
        this.heading = Math.atan2(-tx, -tz);
        this.hopPhase += dt * 9;
        hop = Math.abs(Math.sin(this.hopPhase)) * 0.22; // toy soldiers can't walk, they hop
      }
    }

    this.pos.y = surfaceHeightAt(this.pos.x, this.pos.z);
    this.applyTransform(hop);
    return shot;
  }

  /**
   * Shambles at the nearest target in reach and bites it, or on toward the anchor (the Fortress),
   * swaying as it goes. Where `blocked` stops it (the wall) it batters away at that instead.
   */
  private updateZombie(dt: number, target: THREE.Vector3 | null, blocked?: (x: number, z: number) => boolean, route?: TroopRoute): Shot | null {
    const stats = ZOMBIE_STATS[this.zombie as ZombieKind];
    const chase = target !== null && Math.hypot(target.x - this.pos.x, target.z - this.pos.z) < ZOMBIE_AGGRO;
    const via = chase ? null : route?.zombieWaypoint(this.pos);
    const gx = chase && target ? target.x : via ? via.x : this.anchor.x;
    const gz = chase && target ? target.z : via ? via.z : this.anchor.y;
    const dx = gx - this.pos.x;
    const dz = gz - this.pos.z;
    const dist = Math.hypot(dx, dz);
    this.hopPhase += dt * (this.zombie === 'runner' ? 11 : 6);
    this.attackTimer -= dt;
    let attacking = false;
    let shot: Shot | null = null;
    if (dist > 0.01) this.heading = Math.atan2(-dx, -dz);
    const strike = (at: THREE.Vector3) => {
      attacking = true;
      if (this.attackTimer > 0) return;
      this.attackTimer = ZOMBIE_ATTACK_TIME * (0.85 + this.rng() * 0.3);
      shot = { origin: at, direction: UP.clone(), melee: stats.bite };
    };
    if (chase && target && dist < ZOMBIE_REACH) {
      strike(target.clone());
    } else if (dist > 0.5) {
      const step = Math.min(dist, stats.speed * dt);
      const nx = this.pos.x + (dx / dist) * step;
      const nz = this.pos.z + (dz / dist) * step;
      if (blocked?.(nx, nz)) {
        // At the wall: hammer on it.
        strike(new THREE.Vector3(this.pos.x + (dx / dist) * 1.5, this.pos.y + 1, this.pos.z + (dz / dist) * 1.5));
      } else {
        this.pos.x = nx;
        this.pos.z = nz;
      }
    }
    this.pos.y = surfaceHeightAt(this.pos.x, this.pos.z);
    // Sway side to side as it lurches along, or bow into each swipe while attacking.
    const fwd = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    if (attacking) {
      this.tipAxis.crossVectors(UP, fwd).normalize();
      this.tipAngle = -Math.max(0, Math.sin(this.hopPhase * 1.6)) * 0.35;
    } else {
      this.tipAxis.copy(fwd);
      this.tipAngle = Math.sin(this.hopPhase) * 0.14;
    }
    this.applyTransform(Math.abs(Math.sin(this.hopPhase)) * (this.zombie === 'runner' ? 0.18 : 0.08));
    return shot;
  }

  private lineOfSight(world: RAPIER.World, target: THREE.Vector3, dist: number): boolean {
    const eye = this.pos.clone().setY(this.pos.y + MUZZLE_HEIGHT[this.pose]);
    const dir = target.clone().setY(target.y + 0.8).sub(eye).normalize();
    return world.castRay(new RAPIER.Ray(eye, dir), Math.max(0, dist - 3), true) === null;
  }

  private shootAt(playerPos: THREE.Vector3, dist: number): Shot {
    const forward = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    const origin = this.pos.clone().setY(this.pos.y + MUZZLE_HEIGHT[this.pose]).addScaledVector(forward, 0.9);
    const spread = 0.02 + dist * 0.0004;
    const aim = playerPos.clone().setY(playerPos.y + 0.3).sub(origin).normalize();
    aim.x += (this.rng() - 0.5) * spread * 2;
    aim.y += (this.rng() - 0.5) * spread;
    aim.z += (this.rng() - 0.5) * spread * 2;
    return { origin, direction: aim.normalize() };
  }

  /** An AA trooper's rocket, aimed where the chopper will be when it gets there (roughly). */
  private launchAt(chopper: THREE.Vector3, velocity = new THREE.Vector3()): Shot {
    const forward = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    const origin = this.pos.clone().setY(this.pos.y + LAUNCH_HEIGHT).addScaledVector(forward, 0.8);
    const aim = leadPoint({ position: chopper, velocity }, origin, AA_ROCKET_SPEED).sub(origin).normalize();
    aim.x += (this.rng() - 0.5) * AA_SPREAD * 2;
    aim.y += (this.rng() - 0.5) * AA_SPREAD * 2;
    aim.z += (this.rng() - 0.5) * AA_SPREAD * 2;
    return { origin, direction: aim.normalize(), antiAir: true };
  }

  private applyTransform(hop: number): void {
    this.mesh.position.set(this.pos.x, this.pos.y + hop, this.pos.z);
    const facing = new THREE.Quaternion().setFromAxisAngle(UP, this.heading);
    const tip = new THREE.Quaternion().setFromAxisAngle(this.tipAxis, this.tipAngle);
    this.mesh.quaternion.copy(tip).multiply(facing);
  }
}
