import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { footingAt } from '../world/footing';
import { plastic } from '../utils/plastic';
import type { Faction } from './Tank';
import { standingFigure, kneelingFigure, cheeringFigure, chargingFigure, plainly, HIPS, MUZZLE_HEIGHT } from './armyMen';
import { kneelingKnight, standingKnight } from './knights';
import { zombieFigure } from './zombies';
import { createJammedTag, createMuzzleGlob } from '../combat/JamCannon';
import { KNIGHTS, SIEGE } from '../core/config';
import { AA_ROCKET_SPEED, AA_TROOPER_RANGE, leadPoint } from '../combat/AntiAir';
import { costume, type Head } from '../look/costumes';
import { luminous, paintable } from '../look/shader';
import { viewDistance } from '../look/viewers';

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
export { CARRY_CRATE_AT, FLAG_POLE_AT, MUZZLE_AT } from './armyMen';
export const ZOMBIE_COLOR: Record<ZombieKind, number> = { walker: 0xa9d38e, runner: 0xd6cc6e, brute: 0xa98cc8 };

const zombieMaterials = new Map<number, THREE.MeshPhysicalMaterial>();

/** Glow-in-the-dark plastic: the zombies shine in the moonlight, so they're easy to pick out. */
function zombiePlastic(color: number): THREE.MeshPhysicalMaterial {
  let m = zombieMaterials.get(color);
  if (!m) {
    m = paintable(luminous(plastic(color).clone())); // (their eyes are painted)
    const glow = new THREE.Color(color);
    m.emissive = glow.clone().multiply(glow).multiplyScalar(0.3);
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
    // (Falls away like real light in damp air, with no edge to it.)
    for (let i = 0; i <= 10; i++) g.addColorStop(i / 10, `rgba(255,255,255,${(0.24 * (1 - i / 10) ** 2.6).toFixed(4)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    haloTexture = new THREE.CanvasTexture(c);
  }
  let mat = haloMaterials.get(color);
  if (!mat) {
    mat = new THREE.SpriteMaterial({ map: haloTexture, color, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending });
    haloMaterials.set(color, mat);
  }
  const halo = new THREE.Sprite(mat);
  halo.scale.set(3.4, 3.4, 1);
  halo.position.y = 1.15;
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
// They're sculpted in armyMen.ts, knights.ts and zombies.ts.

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

/** A figure's twin: the plain one of a detailed one, and the other way about. */
const twins = new Map<THREE.BufferGeometry, { other: THREE.BufferGeometry; near: boolean }>();
/** Closer than this you can see the detail (and it stays till he's a bit further off, so nobody flickers). */
const DETAIL_NEAR = 20;
const DETAIL_FAR = 25;

function pair(near: THREE.BufferGeometry, far: THREE.BufferGeometry): THREE.BufferGeometry {
  if (near === far) return near;
  twins.set(near, { other: far, near: true });
  twins.set(far, { other: near, near: false });
  return near;
}

/** Makes a figure and its plain twin; returns the detailed one. */
const figure = (make: () => THREE.BufferGeometry): THREE.BufferGeometry => pair(make(), plainly(make));

/** A figure in his Christmas hat, if it's Christmas, and so is his twin. */
function dressed(geo: THREE.BufferGeometry, color: number, hips: number, head?: Head): THREE.BufferGeometry {
  const near = costume(geo, color, hips, head);
  const twin = twins.get(geo);
  if (twin && !twins.has(near)) pair(near, costume(twin.other, color, hips, head));
  return near;
}

/** Gives a soldier the detailed figure when someone's near enough to see it, and the plain one when not. Call it each frame. */
export function showDetail(mesh: THREE.Mesh, at: THREE.Vector3): void {
  const twin = twins.get(mesh.geometry);
  if (!twin) return;
  const d = viewDistance(at);
  if (twin.near ? d > DETAIL_FAR : d < DETAIL_NEAR) mesh.geometry = twin.other;
}

const FIGURES = [figure(() => standingFigure()), figure(() => kneelingFigure())];
/** The knights mission's enemy crossbowmen, standing and kneeling. */
const KNIGHT_FIGURES = KNIGHTS ? [figure(() => standingKnight()), figure(kneelingKnight)] : FIGURES;
const ZOMBIE_FIGURES = [figure(() => zombieFigure(false)), figure(() => zombieFigure(true))];
/** A knight with his hands up and his crossbow on the floor (built the first time a siege knight gives up). */
let surrenderFigure: THREE.BufferGeometry | null = null;
const surrendering = () => (surrenderFigure ??= figure(() => standingKnight('handsUp')));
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
  const mesh = new THREE.Mesh(dressed(FIGURES[pose], color, HIPS[pose]), plastic(color));
  mesh.castShadow = true;
  return mesh;
}


let archerFigure: THREE.BufferGeometry | null = null;
const archer = () => (archerFigure ??= figure(() => standingKnight('longbow')));

/** A knight drawing a longbow (the same figure as the fire-arrow troopers), in the given plastic colour: an archer on a tower (siege level). */
export function createArcherMesh(color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(dressed(archer(), color, HIPS[0], 'kettleHat'), plastic(color));
  mesh.castShadow = true;
  return mesh;
}

/** A knight with his hands up and his crossbow at his feet, in the given plastic colour: a prisoner (siege level). */
export function createSurrenderedKnightMesh(color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(dressed(surrendering(), color, HIPS[0], 'greatHelm'), plastic(color));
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

/** Every pose an army man can strike. The officer (pistol and field glasses, standing or kneeling) is bare-headed: he needs a cap. */
export type Pose = 'stand' | 'kneel' | 'cheer' | 'wave' | 'salute' | 'carry' | 'point' | 'flag' | 'charge' | 'throw' | 'officer' | 'officerKneel';

const poseGeometries = new Map<string, THREE.BufferGeometry>();

/**
 * An army man in a pose, in the given plastic colour, standing on his stand at y 0; `space` puts
 * him in a space suit. `carry` and `flag` leave out the crate and (for flag) nothing else: see
 * `CARRY_CRATE_AT` for where a crate goes.
 */
export function createPoseFigure(color: number, pose: Pose, space = false): THREE.Mesh {
  const mesh = new THREE.Mesh(figureGeometry(color, pose, space), plastic(color));
  if (space) mesh.add(new THREE.Mesh(visorGeometry(pose === 'kneel' ? 0.6 : 0.95), visorMaterial));
  mesh.castShadow = true;
  return mesh;
}

/**
 * Just the geometry of an army man in a pose, shared by everyone in it: for changing a soldier from one pose to another.
 * `under` is what's on his head: his helmet, with a Santa hat on it at Christmas, or `bare` to go under something from the Toy Box.
 */
export function figureGeometry(color: number, pose: Pose, space = false, under: 'santa' | 'helmet' | 'bare' = 'santa'): THREE.BufferGeometry {
  const bare = under === 'bare' && !space;
  const key = `${pose}${space ? '-space' : bare ? '-bare' : ''}`;
  let geo = poseGeometries.get(key);
  if (!geo) {
    if (!space && !bare && (pose === 'stand' || pose === 'kneel')) geo = FIGURES[pose === 'kneel' ? 1 : 0];
    else {
      const hat = bare ? 'cap' : 'helmet';
      const make = () => {
        if (pose === 'kneel') return kneelingFigure(space, hat);
        if (pose === 'cheer') return cheeringFigure(space);
        if (pose === 'charge') return chargingFigure(hat);
        if (pose === 'officer') return standingFigure('pistol', false, 'cap');
        if (pose === 'officerKneel') return kneelingFigure(false, 'cap', 'pistol');
        return standingFigure(pose === 'stand' ? 'rifle' : pose, space, hat);
      };
      geo = figure(make);
    }
    poseGeometries.set(key, geo);
  }
  if (under !== 'santa') return geo;
  return dressed(geo, color, HIPS[pose === 'kneel' || pose === 'officerKneel' ? 1 : 0], space ? 'bubble' : 'helmet');
}

/** The plain version of a figure, for crowds that never come close. */
export const plainFigure = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
  const twin = twins.get(geo);
  return twin?.near ? twin.other : geo;
};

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
    const cast = antiAir ? (antiAirFigure ??= KNIGHTS ? archer() : figure(() => standingFigure('launcher'))) : figures[this.pose];
    const head = KNIGHTS && antiAir ? 'kettleHat' : KNIGHTS && faction === 'enemy' ? 'greatHelm' : 'helmet';
    this.mesh = new THREE.Mesh(zombie ? cast : dressed(cast, color, HIPS[this.pose], head), this.baseMaterial);
    this.mesh.castShadow = true;
    if (zombie) {
      this.hp = ZOMBIE_STATS[zombie].hp;
      this.mesh.scale.setScalar(ZOMBIE_STATS[zombie].scale * (0.95 + rng() * 0.1));
      this.attackTimer = rng() * ZOMBIE_ATTACK_TIME;
      this.halo = zombieHalo(color);
      this.mesh.add(this.halo);
    }
    this.pos.set(x, footingAt(x, z), z);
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
    this.pos.y = footingAt(this.pos.x, this.pos.z);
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
    this.mesh.geometry = surrendering();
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
    this.pos.y = footingAt(this.pos.x, this.pos.z);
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
      const ground = footingAt(this.pos.x, this.pos.z) + 0.15;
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
      this.pos.y = footingAt(this.pos.x, this.pos.z) - 0.06;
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

    this.pos.y = footingAt(this.pos.x, this.pos.z);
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
    this.pos.y = footingAt(this.pos.x, this.pos.z);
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
    showDetail(this.mesh, this.pos);
    this.mesh.position.set(this.pos.x, this.pos.y + hop, this.pos.z);
    const facing = new THREE.Quaternion().setFromAxisAngle(UP, this.heading);
    const tip = new THREE.Quaternion().setFromAxisAngle(this.tipAxis, this.tipAngle);
    this.mesh.quaternion.copy(tip).multiply(facing);
  }
}
