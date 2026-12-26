import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { initPhysics, createWorld } from '../physics/PhysicsWorld';
import { InputManager, type InputState } from '../input/InputManager';
import { HUD, type HUDState, type PrisonHUD } from '../ui/HUD';
import type { MapView } from '../ui/WorldMap';
import { Sound } from '../audio/Sound';
import { ImpactEffects } from '../combat/ImpactEffects';
import { AssetLibrary } from '../world/AssetLibrary';
import { loadSettings, saveSettings, AIM_SPEED_SCALE, GRAPHICS_QUALITY, type Settings } from '../core/Settings';
import { Atmosphere } from '../look/Atmosphere';
import { MISSION, MISSIONS, levelNumber, nextMission, startMission } from '../core/config';
import { PlayerSoldier, MAX_HEALTH } from '../prison/PlayerSoldier';
import { ShoulderCam } from '../prison/ShoulderCam';
import { FRIEND_SHOTS, ENEMY_SHOTS, WALLS_ONLY } from '../prison/groups';
import { ARMY_GREEN, ARMY_TAN, plastic } from '../utils/plastic';
import { tubeZ } from '../utils/modelKit';
import { Trooper } from '../jungle/Trooper';
import { Forest } from '../jungle/Forest';
import { Solids } from '../jungle/Props';
import { Explosives, type Blast } from '../jungle/Explosives';
import {
  AID_POST, AMMO_DUMP, DUGOUTS, ENEMY_GUN, FRONT, GUN, NESTS, OFFICER_POSTS, PITS, RACK_STEP, RAIDERS, RESPAWN, SCENERY_HALF, SIDE_WALL, TRENCH_HEAD, X_HALF,
  breaches, cleared, grounded, heightAt, ladderNear, ladders, onStep, onto, ourStepNear, posts, route, runs, stepTop, stroll, walkLength, zoneOf, type Ladder, type Spot,
} from './Plan';
import { buildBattlefield, MG_AT, MG_STAND } from './Battlefield';
import { GUN_MUZZLE, GUN_PIVOT_Y } from './Guns';
import { Troops, type Front, type Man, type Phase, type Place, type Role, type Target } from './Troops';
import { Medic, officerCap, fallenFigure } from './Figures';
import { Gas } from './Gas';
import { Mist } from './Mist';

const SHADOW_HALF = 40;
/** The level after this one, started this many seconds after the victory screen. */
const NEXT = nextMission();
const VICTORY_DELAY = 12;
const SHOT_RANGE = 160;
const TRACER_TIME = 0.06;
/** What one of their rounds takes off the player (there's no healing here). */
const ENEMY_DAMAGE = 8;
/** The same for a round from a machine gun, and a bayonet. */
const MG_DAMAGE = 7;
const BAYONET_DAMAGE = 22;
/** Hit points: their riflemen, their officers, our men in the trench (and in the assault). */
const ENEMY_HP = 2;
/** Raiders take one more: they come on through a hit. */
const RAIDER_HP = ENEMY_HP + 1;
const OFFICER_HP = 3;
const OFFICER_VS_TROOPS = 0.12;
const OUR_HP = 3;
/** Their riflemen in the front, support and reserve lines. */
const ENEMY_LINES_MEN = [18, 10, 7];
/** Out in no man's land: the crew of each machine gun, the riflemen in each shell hole, and the raiders in each party. */
const GUN_CREW = 2;
const PIT_MEN = 2;
const RAIDING_PARTY = 4;
const ENEMY_MEN =
  ENEMY_LINES_MEN.reduce((a, b) => a + b, 0) + OFFICER_POSTS.length + DUGOUTS.length + NESTS.length * GUN_CREW + PITS.length * PIT_MEN + RAIDERS.length * RAIDING_PARTY;
const OUR_LINE = 18;
/**
 * Both sides have a fixed number of men. Every man of theirs who falls stays down, so the battle
 * can always be won in the end; our medics bring ours in and patch them up. Ours are the line,
 * plus a reserve waiting in the support trench for the whistle (fifty in all).
 */
const OUR_RESERVE = 32;
/** The big gun: shells, how far it reaches, and how big a hole a shell makes. */
const SHELLS = 6;
const GUN_MIN = 118;
const GUN_MAX = 228;
const GUN_YAW = 0.42;
const SHELL_RADIUS = 5;
const ENEMY_SHELL_RADIUS = 6;
const ENEMY_SHELL_DAMAGE = 35;
/** Seconds between their shells (least, and up to how many more): on our trench, and on whoever's crossing. */
const SHELL_EVERY = [28, 17];
const SHELL_EVERY_CROSSING = [13, 8];
/** Our medics in the front line, by where along it each has his post: how fast they run out to a man, carry him in, and how long they take over him. */
const MEDIC_POSTS = [-42, -14, 14, 42];
const MEDIC_RUN = 5;
const MEDIC_CARRY = 3.8;
const LIFT_TIME = 1.2;
const PATCH_TIME = 4;
/** A medic who's taken this long over one leg of it is stuck on something. */
const MEDIC_STUCK = 60;
/** The weapons: seconds between shots and rounds to start with. */
const RIFLE_EVERY = 0.42;
const SNIPER_EVERY = 1.3;
const LEWIS_EVERY = 0.11;
const MG_EVERY = 0.085;
const RIFLE_START = 30;
const MG_BELT = 150;
const GRENADE_MAX = 6;
/** A gas attack this long after reaching the front line, and then every so often. */
const GAS_FIRST = 38;
const GAS_EVERY = 105;
/** Damage per second breathing gas. */
const GAS_HURT = 6;
/** The camera's field of view through the sniper scope, and normally. */
const SCOPE_FOV = 14;
const FOV = 70;
const USE_REACH = 1.8;
/** The camera keeps this far off the trench walls: the planks and sandbags stand proud of them. */
const CAMERA_GAP = 0.55;
/** The nearest machine gun to a player in no man's land is pointed out from this far off. */
const NEST_WARN = 40;
/** The covering barrage on their trench when the whistle goes: this long, this many shells. */
const BARRAGE_TIME = 11;
const BARRAGE_SHELLS = 4;
const TITLE = 'TRENCH JUNGLE';

const CONTROLS =
  '<span><b>Move</b> left stick · W A S D</span><span><b>Aim</b> right stick · mouse</span>' +
  '<span><b>Fire</b> RT · click</span><span><b>Climb onto / off the fire step, use the big gun, the machine gun or a ladder</b> A · G</span>' +
  '<span><b>Sniper scope</b> (on the fire step, with a sniper rifle) B · V</span><span><b>Gas mask on / off</b> X</span>' +
  '<span><b>Throw a grenade</b> LB · F · right click</span><span><b>Creep</b> RB · Left Shift</span><span><b>Camera</b> Y · C</span>';
const CONTROLS_P2 =
  '<span><b>Move</b> arrow keys</span><span><b>Aim</b> mouse in your view · numpad 4/6 and 8/2</span>' +
  '<span><b>Fire</b> numpad 0</span><span><b>Use / climb / leave weapons</b> numpad decimal</span>' +
  '<span><b>Sniper scope</b> numpad divide</span><span><b>Gas mask</b> numpad 7</span>' +
  '<span><b>Grenade</b> numpad 3</span><span><b>Creep</b> Right Shift · <b>Camera</b> numpad 9 · <b>Pause / map</b> numpad enter</span>';

const NO_MAP: MapView = {
  playerX: 0,
  playerZ: 0,
  playerYaw: 0,
  friendlyBases: [],
  enemyBases: [],
  buddies: [],
  markers: [],
  objective: null,
  home: null,
  fortress: { x: 0, z: 0, name: '', title: '', locked: false, destroyed: false, friendly: true },
  stations: [],
  prisons: [],
  wagons: [],
  tanker: null,
  airbase: null,
};

type PickupKind = 'ammo' | 'grenades' | 'sniperAmmo' | 'lewis' | 'mask' | 'sniper';
interface Pickup {
  kind: PickupKind;
  pos: THREE.Vector3;
  mesh: THREE.Object3D;
}

interface Shell {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  dur: number;
  ours: boolean;
  whistled: boolean;
}

const PICKUP_TEXT: Record<PickupKind, string> = {
  ammo: '+15 RIFLE ROUNDS',
  grenades: '+2 GRENADES',
  sniperAmmo: '+5 SNIPER ROUNDS',
  lewis: 'A LEWIS GUN! (+47 ROUNDS)',
  mask: 'GAS MASK: PRESS X TO PUT IT ON',
  sniper: 'SNIPER RIFLE! ON THE FIRE STEP, PRESS B (V) FOR THE SCOPE',
};
const PICKUP_COLOR: Record<PickupKind, number> = { ammo: 0xc9a24a, grenades: 0x4d5a2e, sniperAmmo: 0x8fd3ff, lewis: 0xff9a5a, mask: 0x9be27a, sniper: 0x8fd3ff };

/** One player's view of the world through something: the scope, the gas mask's eyepieces, the gas, and being hit. */
interface Overlays {
  root: HTMLDivElement;
  scope: HTMLDivElement;
  mask: HTMLDivElement;
  gas: HTMLDivElement;
  hurt: HTMLDivElement;
}

/**
 * The trench level. Our trenches in the jungle face theirs across no man's land. Start at the big
 * gun at the back for a few shells into their trench, go down the communication trench to the
 * front line and shoot from the fire step (rifle, a sniper rifle with a scope, the machine gun),
 * put a gas mask on when they gas us, stock up at the ammo dump, then blow the whistle at a
 * ladder: fifty of ours go over the top with you, from shell hole to shell hole through the mist,
 * past machine-gun nests, snipers and raiders with bayonets, and storm in through the breaches.
 * Take out their five officers (red-banded caps) to win. Harder than the other levels: no healing,
 * and when you're hit too often you wake at the aid post by the gun (or, once you've gone over the
 * top, with the medic in the front line) and have to make your way back.
 *
 * Where everything is comes from Plan.ts.
 */
export class TrenchGame {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private readonly camera2: THREE.PerspectiveCamera;
  private readonly input: InputManager;
  private hud: HUD;
  private primaryHud!: HUD;
  private readonly hud2: HUD;
  private readonly sound = new Sound(MISSION);
  private readonly sun: THREE.DirectionalLight;
  /** The sky, reflections and tone mapping. */
  private readonly atmosphere: Atmosphere;
  private readonly hemi: THREE.HemisphereLight;
  private readonly fog: THREE.Fog;
  private readonly clock = new THREE.Clock();
  private readonly loadingLabel: HTMLDivElement;
  private readonly overlays: [Overlays, Overlays];
  private settings: Settings = loadSettings();
  private ready = false;
  private pausedRendered = false;
  private world!: RAPIER.World;
  private impacts!: ImpactEffects;
  private explosives!: Explosives;
  private forest!: Forest;
  private gas!: Gas;
  private mist!: Mist;
  /** Machine guns he's been warned of, and those that have been knocked out. */
  private readonly warnedOf = new Set<number>();
  private readonly silenced = new Set<number>();
  private player!: PlayerSoldier;
  private player2: PlayerSoldier | null = null;
  private cam!: ShoulderCam;
  private cam2!: ShoulderCam;
  private gunModel!: THREE.Group;
  private gunBarrel!: THREE.Object3D;
  /** The barrel's slide back on firing (1 just fired, easing back to 0). */
  private gunRecoil!: THREE.Object3D;
  private gunKick = 0;
  private readonly troops = new Troops();
  private readonly byHandle = new Map<number, Man>();
  private readonly medics: Medic[] = [];
  /** Those in the front line, who bring in our wounded (the others are at the aid post). */
  private readonly bearers: Medic[] = [];
  /** How many of our men they've put back on their feet. */
  private patched = 0;
  private readonly pickups: Pickup[] = [];
  private readonly shells: Shell[] = [];
  private readonly tracers: { line: THREE.Line; age: number }[] = [];
  private readonly friendTracer = new THREE.LineBasicMaterial({ color: 0xffe7a0, transparent: true });
  private readonly enemyTracer = new THREE.LineBasicMaterial({ color: 0xff9a5a, transparent: true });
  private readonly shellMesh = new THREE.SphereGeometry(0.18, 8, 6);
  private readonly shellMat = new THREE.MeshBasicMaterial({ color: 0x2a2a2a });
  private aimMarker!: THREE.Mesh;
  /** Where the sniper's rifle is racked, on the fire step. */
  private readonly rack = onto(RACK_STEP.step, RACK_STEP.t, -0.12);
  private front!: Front;

  private phase: Phase = 'artillery';
  private time = 0;
  private phaseTime = 0;
  /** What he's using: nothing (on foot), the big gun or the machine gun. */
  private manning: 'gun' | 'mg' | null = null;
  private manning2: 'gun' | 'mg' | null = null;
  private gunOwner: PlayerSoldier | null = null;
  private mgOwner: PlayerSoldier | null = null;
  private scoped = false;
  private scoped2 = false;
  private gunShells = SHELLS;
  private gunYaw = 0;
  private gunRange = 165;
  private mgBelt = MG_BELT;
  private rifle = RIFLE_START;
  private sniper = 0;
  private hasSniper = false;
  private lewis = 0;
  private grenades = 2;
  private hasMask = false;
  private maskOn = false;
  private maskOn2 = false;
  private resupplied = false;
  private reachedFront = false;
  private cooldown = 0;
  private cooldown2 = 0;
  private officersDown = 0;
  private enemiesDown = 0;
  private wakeUps = 0;
  private nextGas = Infinity;
  private gasWarned = false;
  private nextEnemyShell = 35;
  private barrageLeft = 0;
  private nextDistantShell = 3;
  private nextBarrage = 0;
  private hurtFlashLevel = 0;
  private hurtFlashLevel2 = 0;
  private cough = 0;
  private gasWasOn = false;
  private victoryAt: number | null = null;
  /** Dev only: pins the camera for screenshots. */
  debugCam: { pos: [number, number, number]; look: [number, number, number] } | null = null;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    const graphics = GRAPHICS_QUALITY[this.settings.graphicsQuality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, graphics.pixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = graphics.shadowSize > 0;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.overlays = [this.makeOverlays(container), this.makeOverlays(container)];

    this.camera = new THREE.PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 0.1, 700);
    this.camera2 = new THREE.PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 0.1, 700);
    this.input = new InputManager(this.renderer.domElement);
    // A is for climbing and using things here; the right trigger fires.
    this.input.padAFires = false;
    this.hud = new HUD(container);
    this.primaryHud = this.hud;
    this.hud2 = new HUD(container, true);
    this.hud.setMirror(this.hud2);
    this.hud2.setActive(false);
    this.hud.setSoundHook((kind) => this.sound.play(kind === 'move' ? 'uiMove' : kind === 'change' ? 'uiChange' : kind === 'back' ? 'uiBack' : kind === 'open' ? 'uiOpen' : 'uiConfirm', { volume: 0.5, minGap: 0 }));

    this.loadingLabel = document.createElement('div');
    this.loadingLabel.style.cssText =
      'position:absolute; inset:0; display:flex; align-items:center; justify-content:center;' +
      "font-size:22px; background:#0a0e14; color:#e8eef5; font-family:'Segoe UI',system-ui,sans-serif; z-index:10;";
    this.loadingLabel.textContent = 'Loading the trenches…';
    container.appendChild(this.loadingLabel);

    // An overcast day: grey light and a long, murky view across no man's land (see Mist for what lies in it).
    this.fog = new THREE.Fog(0xa9ada0, 50, 320);
    this.scene.fog = this.fog;
    this.mist = new Mist(this.scene);
    this.hemi = new THREE.HemisphereLight(0xdfe6d6, 0x3a3524, 1.55);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xf2ead8, 1.0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(graphics.shadowSize || 1024, graphics.shadowSize || 1024);
    const sh = this.sun.shadow.camera;
    sh.left = sh.bottom = -SHADOW_HALF;
    sh.right = sh.top = SHADOW_HALF;
    sh.far = 170;
    this.sun.shadow.bias = -0.0008;
    this.scene.add(this.sun, this.sun.target);
    this.atmosphere = new Atmosphere(this.renderer, this.scene, this.sun, { zenith: 0x74808a, clouds: 0.95 });

    window.addEventListener('resize', () => this.onResize());
    void this.init();
  }

  /** What goes over one player's view, under the HUD. */
  private makeOverlays(container: HTMLElement): Overlays {
    const root = document.createElement('div');
    root.style.cssText = 'position:absolute; pointer-events:none; overflow:hidden; container-type:size;';
    container.appendChild(root);
    const overlay = (css: string, html = '') => {
      const d = document.createElement('div');
      d.style.cssText = `position:absolute; inset:0; display:none; ${css}`;
      d.innerHTML = html;
      root.appendChild(d);
      return d;
    };
    return {
      root,
      gas: overlay('background:rgba(176,196,64,0.3);'),
      hurt: overlay('background:radial-gradient(ellipse at center, rgba(160,0,0,0) 45%, rgba(170,0,0,0.75) 100%);'),
      scope: overlay(
        'background:radial-gradient(circle at center, rgba(0,0,0,0) 0, rgba(0,0,0,0) 33cqmin, #000 33.6cqmin);',
        '<div style="position:absolute; left:50%; top:calc(50% - 33cqmin); width:2px; height:66cqmin; margin-left:-1px; background:rgba(0,0,0,0.85)"></div>' +
          '<div style="position:absolute; top:50%; left:calc(50% - 33cqmin); height:2px; width:66cqmin; margin-top:-1px; background:rgba(0,0,0,0.85)"></div>' +
          '<div style="position:absolute; left:50%; top:50%; width:6px; height:6px; margin:-3px 0 0 -3px; border-radius:50%; background:#d8261c"></div>',
      ),
      mask: overlay(
        '',
        '<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="width:100%; height:100%">' +
          '<path fill="rgba(22,26,16,0.94)" fill-rule="evenodd" d="M0 0H100V100H0Z M18 48 a15 22 0 1 0 30 0 a15 22 0 1 0 -30 0Z M52 48 a15 22 0 1 0 30 0 a15 22 0 1 0 -30 0Z"/>' +
          '<ellipse cx="33" cy="48" rx="15" ry="22" fill="rgba(140,160,110,0.12)" stroke="#4b4636" stroke-width="1.2"/>' +
          '<ellipse cx="67" cy="48" rx="15" ry="22" fill="rgba(140,160,110,0.12)" stroke="#4b4636" stroke-width="1.2"/>' +
          '</svg>',
      ),
    };
  }

  private async init(): Promise<void> {
    await initPhysics();
    this.world = createWorld();
    this.impacts = new ImpactEffects(this.scene);
    this.explosives = new Explosives(this.scene, this.world, heightAt);
    const assets = new AssetLibrary();
    await assets.load((n, total) => (this.loadingLabel.textContent = `Loading the trenches… ${n}/${total}`), ['jungleTree', 'undergrowth']);
    const solids = new Solids(this.world);
    const built = buildBattlefield(this.scene, this.world, solids, ARMY_GREEN, ARMY_TAN);
    this.gunModel = built.gun;
    this.gunBarrel = built.barrel;
    this.gunRecoil = built.recoil;
    this.forest = new Forest(this.world, this.scene, assets, SCENERY_HALF + 10, [cleared], 19141918, heightAt);
    Trooper.route = route;
    Trooper.ground = heightAt;
    this.gas = new Gas(this.scene);

    // Where the gun's aimed: a red ring on the ground with a beam standing up out of it.
    const red = new THREE.MeshBasicMaterial({ color: 0xff4a2a, transparent: true, opacity: 0.85, depthTest: false, fog: false });
    this.aimMarker = new THREE.Mesh(new THREE.RingGeometry(SHELL_RADIUS - 0.8, SHELL_RADIUS, 32).rotateX(-Math.PI / 2), red);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 14, 8).translate(0, 7, 0), new THREE.MeshBasicMaterial({ color: 0xff4a2a, transparent: true, opacity: 0.35, depthWrite: false, fog: false }));
    this.aimMarker.add(beam);
    this.aimMarker.renderOrder = 10;
    this.aimMarker.visible = false;
    this.scene.add(this.aimMarker);

    // The player starts by the big gun.
    this.player = new PlayerSoldier(this.world, RESPAWN.x, RESPAWN.z, RESPAWN.yaw);
    this.player.regenerates = false;
    this.player.teleport(RESPAWN.x, RESPAWN.z, RESPAWN.yaw, heightAt(RESPAWN.x, RESPAWN.z));
    this.scene.add(this.player.root);
    this.cam = new ShoulderCam(this.camera, this.world, CAMERA_GAP);
    this.player2 = this.settings.player2Controller === -2 ? null : new PlayerSoldier(this.world, RESPAWN.x + 1.8, RESPAWN.z, RESPAWN.yaw);
    if (this.player2) {
      this.player2.regenerates = false;
      this.player2.teleport(RESPAWN.x + 1.8, RESPAWN.z, RESPAWN.yaw, heightAt(RESPAWN.x + 1.8, RESPAWN.z));
      this.scene.add(this.player2.root);
      this.cam2 = new ShoulderCam(this.camera2, this.world, CAMERA_GAP);
    }

    // Their three lines, their officers (three in the trenches, one in each dugout).
    for (const [line, count] of ENEMY_LINES_MEN.entries()) for (const post of posts(false, line, count)) this.addMan('enemy', 'line', { mode: 'duck', post }, ENEMY_HP);
    for (const o of OFFICER_POSTS) {
      const free = posts(false, o.line, 60).filter((p) => this.troops.enemies().every((m) => Math.hypot(m.post.x - p.x, m.post.z - p.z) > 0.8));
      this.addOfficer({ mode: 'duck', post: free.reduce((a, b) => (Math.abs(b.x - o.x) < Math.abs(a.x - o.x) ? b : a)) });
    }
    for (const d of DUGOUTS) this.addOfficer({ mode: 'dugout', at: grounded({ x: d.at.x + (Math.random() - 0.5), z: d.at.z + 0.6 }), line: d.line });
    // Out in no man's land: a crew on each machine gun, pairs of riflemen in shell holes, and the raiders.
    NESTS.forEach((n, nest) => {
      for (let i = 0; i < GUN_CREW; i++) this.addMan('enemy', 'gunner', { mode: 'nest', at: grounded({ x: n.x + i * 1.1, z: n.z + 0.5 - i * 0.4 }), line: -1, nest }, ENEMY_HP);
    });
    for (const h of PITS) {
      for (const dx of [-0.8, 0.8]) {
        const post = { x: h.x + dx, z: h.z + 1.5, duck: { x: h.x + dx, z: h.z }, yaw: Math.PI, line: -1 };
        this.addMan('enemy', 'sniper', { mode: 'duck', post }, ENEMY_HP);
      }
    }
    RAIDERS.forEach((h, raid) => {
      for (let i = 0; i < RAIDING_PARTY; i++) this.addMan('enemy', 'raider', { mode: 'lurk', at: grounded({ x: h.x + (i - 1.5) * 1.2, z: h.z + (i % 2) * 1.1 - 0.5 }), line: -1, raid }, RAIDER_HP);
    });
    // Ours: the garrison along the front line, with the squad (by name) in the middle of it.
    const names = this.settings.buddyNames;
    const line = posts(true, 0, 60)
      .filter((p) => Math.hypot(p.x - MG_STAND.x, p.z - MG_STAND.z) > 1.6 && Math.hypot(p.x - this.rack.x, p.z - this.rack.z) > 1.4)
      .sort((a, b) => Math.abs(a.x) - Math.abs(b.x));
    const middle = line.slice(0, 8).filter((_, i) => i % 2 === 0);
    middle.forEach((post, i) => this.addMan('friend', 'line', { mode: 'duck', post }, OUR_HP, names[i] ?? `Buddy ${i + 1}`));
    const rest = line.slice(8).sort((a, b) => a.x - b.x);
    for (let i = 0; i < OUR_LINE - middle.length; i++) this.addMan('friend', 'line', { mode: 'duck', post: rest[Math.floor(((i + 0.5) * rest.length) / (OUR_LINE - middle.length))] }, OUR_HP);
    // The reserve, waiting along both sides of the support trench and the ways up from it.
    const spots: Spot[] = [];
    for (const r of runs) {
      if (r.zone !== 0 || r.deep[0] !== r.deep[1] || Math.min(r.a.z, r.b.z) > 72) continue;
      const len = Math.hypot(r.b.x - r.a.x, r.b.z - r.a.z);
      const nx = -(r.b.z - r.a.z) / len;
      const nz = (r.b.x - r.a.x) / len;
      for (let s = 1.6; s < len - 1.2; s += 2.1) {
        const side = spots.length % 2 ? 0.75 : -0.75;
        spots.push({ x: r.a.x + ((r.b.x - r.a.x) * s) / len + nx * side, z: r.a.z + ((r.b.z - r.a.z) * s) / len + nz * side });
      }
    }
    for (let i = 0; i < OUR_RESERVE; i++) this.addMan('friend', 'line', { mode: 'reserve', at: grounded(spots[Math.floor(((i + 0.5) * spots.length) / OUR_RESERVE)]) }, OUR_HP);
    for (const x of MEDIC_POSTS) this.bearers.push(this.addMedic(stroll(1, x, TRENCH_HEAD.z, 9), 12));
    for (const dx of [-2.2, 2.2]) this.addMedic({ x: AID_POST.x + dx, z: AID_POST.z - 3 }, 3);

    // A fallen man where the way up from the support trench comes into the front line, with his gas mask and ammunition.
    this.scene.add(fallenFigure(ARMY_GREEN, TRENCH_HEAD.x + 2, TRENCH_HEAD.z + 0.2, 1.4));
    this.addPickup('mask', { x: TRENCH_HEAD.x + 1, z: TRENCH_HEAD.z - 0.5 });
    this.addPickup('ammo', { x: TRENCH_HEAD.x + 2.4, z: TRENCH_HEAD.z - 0.6 });
    this.addPickup('sniper', this.rack);
    // A spare grenade box at the gun.
    this.addPickup('grenades', { x: GUN.x - 3.5, z: GUN.z + 3 });

    this.front = this.makeFront();
    this.hud.setOnFoot(CONTROLS, undefined, CONTROLS_P2);
    this.hud2.setOnFoot(CONTROLS_P2);
    this.hud.setCoopLayout(!!this.player2);
    this.hud2.setActive(!!this.player2);
    this.hud.setSettings(this.settings, (s) => {
      this.settings = s;
      saveSettings(s);
      this.applySettings();
    });
    this.applySettings();
    this.hud.setMissionStart((m) => startMission(m));
    void this.sound.load();
    this.world.step();

    this.loadingLabel.remove();
    this.ready = true;
    this.sound.music.start();
    this.clock.start();
    this.hud.showBanner('TRENCH JUNGLE', 'Start at the big gun: walk up and press A / G / numpad decimal to fire a few shells into their trench');
    if (import.meta.env.DEV) (window as unknown as { trench: TrenchGame }).trench = this;
    requestAnimationFrame(this.animate);
  }

  private applySettings(): void {
    const graphics = GRAPHICS_QUALITY[this.settings.graphicsQuality];
    const ratio = Math.min(window.devicePixelRatio, graphics.pixelRatio);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    this.renderer.shadowMap.enabled = graphics.shadowSize > 0;
    this.renderer.shadowMap.autoUpdate = false;
    const size = graphics.shadowSize || 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.sun.shadow.mapSize.set(size, size);
    }
    this.atmosphere.setQuality(this.settings.graphicsQuality);
    this.input.setAimScale(AIM_SPEED_SCALE[this.settings.aimSpeed]);
    this.sound.setVolumes(this.settings.sfxVolume, this.settings.musicVolume);
    this.syncPlayer2();
    this.pausedRendered = false;
  }

  private syncPlayer2(): void {
    if (!this.player || !this.world) return;
    const enabled = this.settings.player2Controller !== -2;
    if (enabled && !this.player2) {
      this.player2 = new PlayerSoldier(this.world, this.player.position.x, this.player.position.z, this.player.yaw);
      this.player2.regenerates = false;
      // Right where the first player is (there may be no room beside him in a trench): they walk through each other.
      this.player2.teleport(this.player.position.x, this.player.position.z, this.player.yaw, this.player.position.y);
      this.scene.add(this.player2.root);
      this.cam2 = new ShoulderCam(this.camera2, this.world, CAMERA_GAP);
    } else if (!enabled && this.player2) {
      this.scene.remove(this.player2.root);
      this.player2.dispose();
      this.player2 = null;
    }
    this.hud.setCoopLayout(!!this.player2);
    this.hud2.setActive(!!this.player2);
  }

  private withPlayer2<T>(run: () => T): T {
    if (!this.player2) return run();
    const player = this.player, camera = this.camera, cam = this.cam;
    const manning = this.manning, scoped = this.scoped, maskOn = this.maskOn, hud = this.hud;
    const cooldown = this.cooldown, hurtFlash = this.hurtFlashLevel;
    const phaseBefore = this.phase;
    this.player = this.player2; this.camera = this.camera2; this.cam = this.cam2;
    this.manning = this.manning2; this.scoped = this.scoped2; this.maskOn = this.maskOn2; this.hud = this.hud2;
    this.cooldown = this.cooldown2; this.hurtFlashLevel = this.hurtFlashLevel2;
    try { return run(); }
    finally {
      this.manning2 = this.manning; this.scoped2 = this.scoped; this.maskOn2 = this.maskOn;
      this.cooldown2 = this.cooldown; this.hurtFlashLevel2 = this.hurtFlashLevel;
      this.player = player; this.camera = camera; this.cam = cam;
      this.manning = manning; this.scoped = scoped; this.maskOn = maskOn; this.hud = hud;
      this.cooldown = cooldown; this.hurtFlashLevel = hurtFlash;
      if (phaseBefore !== 'assault' && this.phase === 'assault') {
        this.manning = this.manning2 = null;
        this.scoped = this.scoped2 = false;
        this.gunOwner = this.mgOwner = null;
      }
    }
  }

  private onResize(): void {
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.hud.setViewport({ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight });
    this.pausedRendered = false;
  }

  // ---------- people ----------

  private addMan(side: 'friend' | 'enemy', role: Role, place: Place, hp: number, name = ''): Man {
    const at = place.at ?? (place.post as Spot);
    const t = new Trooper(this.world, at.x, at.z, side, side === 'friend' ? ARMY_GREEN : ARMY_TAN, hp, name);
    this.scene.add(t.root);
    const m = this.troops.add(t, role, place);
    this.byHandle.set(t.collider.handle, m);
    return m;
  }

  private addOfficer(place: Place): void {
    const m = this.addMan('enemy', 'officer', place, OFFICER_HP);
    m.t.extras.add(officerCap(ARMY_TAN));
    m.t.setPoses('officer', 'officerKneel', 'officer');
  }

  private addMedic(at: Spot, span: number): Medic {
    const m = new Medic(ARMY_GREEN, at.x, at.z, grounded(at), span);
    this.scene.add(m.root);
    this.medics.push(m);
    return m;
  }

  /** Whoever's playing (one of them, or two). */
  private get everyone(): PlayerSoldier[] {
    return this.player2 && this.player2 !== this.player ? [this.player, this.player2] : [this.player];
  }

  /** Runs something as whichever player it is: `this.player`, the camera and the HUD are his while it does. */
  private as<T>(player: PlayerSoldier, run: () => T): T {
    return player === this.player2 && player !== this.player ? this.withPlayer2(run) : run();
  }

  private makeFront(): Front {
    const game = this;
    const target = (soldier: PlayerSoldier): Target => ({ pos: soldier.position, chest: soldier.position.clone().setY(soldier.position.y + 1.15), down: soldier.isDown });
    return {
      get phase() {
        return game.phase;
      },
      get barrage() {
        return game.phase === 'assault' && game.phaseTime < BARRAGE_TIME;
      },
      get sight() {
        return game.mist.sight;
      },
      get players() {
        return game.everyone.map(target);
      },
      sees: (a, b) => this.sees(a, b),
      fireAt: (shooter, aim, spread, heavy) => this.troopFire(shooter, aim, spread, heavy),
      throwGrenade: (from, at) => this.lob(from, at),
      stab: (_by, victim) => {
        const at = typeof victim === 'number' ? this.everyone[victim]?.position : victim.t.pos;
        if (!at) return;
        this.sound.play('clang', { at, volume: 0.35, rate: 1.9, minGap: 0.1 });
        if (typeof victim !== 'number') this.hurtMan(victim, 2);
        else this.as(this.everyone[victim], () => this.hitPlayer(BAYONET_DAMAGE));
      },
      raid: (from) => {
        this.whistle(2300, 2500, 0.9, 0.28, true);
        for (const p of this.everyone) {
          if (zoneOf(p.position.x, p.position.z) === 2 && p.position.distanceTo(from) < 60) this.as(p, () => this.hud.showCallout("BAYONETS! THEY'RE COMING OUT OF THE MIST", '#ff8a7a'));
        }
      },
    };
  }

  /** Something has knocked a soldier down: drops what he carried, and counts officers. */
  private hurtMan(m: Man, n: number): void {
    if (!m.t.hurt(n)) return;
    if (m.t.side === 'enemy') {
      this.enemiesDown++;
      if (m.role === 'officer') this.onOfficerDown();
      if (m.nest >= 0 && !this.silenced.has(m.nest) && !this.troops.manned(m.nest)) {
        this.silenced.add(m.nest);
        const left = NESTS.length - this.silenced.size;
        this.announceCallout(left ? `MACHINE GUN KNOCKED OUT! ${left} TO GO` : 'THE LAST OF THEIR MACHINE GUNS IS OUT!', '#9be27a');
      }
    }
    this.dropFrom(m.t.pos);
  }

  private onOfficerDown(): void {
    this.officersDown++;
    const left = 5 - this.officersDown;
    this.sound.music.stinger();
    if (left > 0) {
      this.announceCallout(`OFFICER DOWN! ${left} TO GO`, '#ffd24a');
      return;
    }
    this.phase = 'won';
    this.victoryAt = this.time;
    this.announceVictory("Their trench is ours! All five of their officers are down.", NEXT ? '' : 'Pick another level from the pause menu (Start / M)');
    this.sound.music.fanfare();
    this.scoped = false;
    this.releaseMountedWeapon();
    this.manning = null;
  }

  // ---------- shooting ----------

  /** A clear line (walls, sandbags and trunks block it; people don't). */
  private sees(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const dir = b.clone().sub(a);
    const d = dir.length();
    if (d < 0.01) return true;
    return !this.world.castRay(new RAPIER.Ray(a, dir.divideScalar(d)), Math.max(0, d - 0.4), true, undefined, WALLS_ONLY);
  }

  private aimPoint(): THREE.Vector3 {
    const camPos = this.camera.getWorldPosition(new THREE.Vector3());
    const aim = this.cam.aimDirection();
    const sight = this.world.castRay(new RAPIER.Ray(camPos, aim), SHOT_RANGE, true, undefined, FRIEND_SHOTS);
    return camPos.addScaledVector(aim, sight ? sight.timeOfImpact : SHOT_RANGE);
  }

  /** One round from `from` along `dir`: what it hits, tracer and all. */
  private resolveRound(from: THREE.Vector3, dir: THREE.Vector3, side: 'friend' | 'enemy', damage: number, byPlayer = false, toPlayer = ENEMY_DAMAGE): void {
    const hit = this.world.castRay(new RAPIER.Ray(from, dir), SHOT_RANGE, true, undefined, side === 'friend' ? FRIEND_SHOTS : ENEMY_SHOTS);
    const end = from.clone().addScaledVector(dir, hit ? hit.timeOfImpact : 80);
    this.addTracer(from, end, side === 'friend' ? this.friendTracer : this.enemyTracer);
    if (!hit) return;
    this.impacts.dustPuff(end);
    const handle = hit.collider.handle;
    if (side === 'enemy' && (handle === this.player.collider.handle || handle === this.player2?.collider.handle)) {
      const target = handle === this.player.collider.handle ? this.player : this.player2!;
      this.as(target, () => this.hitPlayer(toPlayer));
      return;
    }
    const m = this.byHandle.get(handle);
    // Their officers are tough: our men's rounds do them an eighth of the harm the player's do.
    if (!m || m.t.side === side || m.t.down) return;
    this.hurtMan(m, m.role === 'officer' && !byPlayer ? damage * OFFICER_VS_TROOPS : damage);
    if (side === 'friend' && m.t.down) this.sound.play('thud', { at: end, volume: 0.5, rate: 1.2, minGap: 0.05 });
  }

  private hitPlayer(amount: number): void {
    if (this.player.isDown || this.phase === 'won') return;
    this.player.takeDamage(amount);
    this.cam.addShake(0.22);
    this.hurtFlashLevel = Math.min(1, this.hurtFlashLevel + 0.45);
    this.sound.play('thud', { volume: 0.45, rate: 1.6, minGap: 0.1 });
    if (this.player.isDown) {
      this.releaseMountedWeapon();
      this.scoped = false;
      this.manning = null;
      this.hud.showCallout("YOU'RE HIT! THE STRETCHER BEARERS ARE CARRYING YOU BACK…", '#ff8a7a');
    }
  }

  private releaseMountedWeapon(): void {
    if (this.gunOwner === this.player) this.gunOwner = null;
    if (this.mgOwner === this.player) this.mgOwner = null;
  }

  private announceCallout(text: string, color: string): void {
    this.primaryHud.showCallout(text, color);
    if (this.hud !== this.primaryHud) this.hud.showCallout(text, color);
  }

  private announceBanner(title: string, subtitle: string): void {
    this.primaryHud.showBanner(title, subtitle);
    if (this.hud !== this.primaryHud) this.hud.showBanner(title, subtitle);
  }

  private announceVictory(message: string, footer: string): void {
    this.primaryHud.showVictory(message, footer);
    if (this.hud !== this.primaryHud) this.hud.showVictory(message, footer);
  }

  /** A soldier fires at `aim`, with scatter. */
  private troopFire(shooter: Trooper, aim: THREE.Vector3, spread: number, heavy = false): void {
    shooter.fired();
    const fwd = new THREE.Vector3(-Math.sin(shooter.yaw), 0, -Math.cos(shooter.yaw));
    const from = shooter.pos.clone().setY(shooter.pos.y + 1.45).addScaledVector(fwd, 0.7);
    const dir = aim.clone().sub(from).normalize();
    dir.x += (Math.random() - 0.5) * spread * 2;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread * 2;
    dir.normalize();
    this.impacts.muzzleFlash(from, dir, 0.25);
    this.sound.play('crack', heavy ? { at: from, volume: 0.32, rate: 2.7, minGap: 0.03 } : { at: from, volume: 0.2, rate: shooter.side === 'friend' ? 2.1 : 1.8, minGap: 0.04 });
    this.resolveRound(from, dir, shooter.side, 1, false, heavy ? MG_DAMAGE : ENEMY_DAMAGE);
  }

  /** The player's weapon (whichever he's on) when the trigger's held. */
  private updateFiring(input: InputState, dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (!input.firing || this.cooldown > 0 || this.player.isDown || this.phase === 'won') return;
    if (this.manning === 'gun') {
      this.fireGun();
      return;
    }
    let damage = 1;
    let spread = 0;
    let from = this.player.muzzle();
    if (this.manning === 'mg') {
      if (this.mgBelt <= 0) return this.empty('THE MACHINE GUN BELT IS EMPTY');
      this.mgBelt--;
      this.cooldown = MG_EVERY;
      spread = 0.012;
      from = MG_AT.clone().add(new THREE.Vector3(0, 0.66, -1.15));
      this.sound.play('crack', { volume: 0.3, rate: 2.6, minGap: 0.03 });
      this.cam.addShake(0.05);
    } else if (this.scoped) {
      if (this.sniper <= 0) return this.empty('OUT OF SNIPER ROUNDS');
      this.sniper--;
      this.cooldown = SNIPER_EVERY;
      damage = 5;
      from = this.camera.getWorldPosition(new THREE.Vector3());
      this.sound.play('crack', { volume: 0.4, rate: 1.4, minGap: 0.05 });
      this.cam.addShake(0.12);
    } else if (this.lewis > 0) {
      this.lewis--;
      this.cooldown = LEWIS_EVERY;
      spread = 0.014;
      this.sound.play('crack', { volume: 0.28, rate: 2.5, minGap: 0.03 });
      this.cam.addShake(0.05);
      if (this.lewis === 0) this.hud.showCallout('THE LEWIS GUN IS EMPTY: BACK TO THE RIFLE', '#ffd24a');
    } else {
      if (this.rifle <= 0) return this.empty('OUT OF RIFLE ROUNDS: TAKE SOME FROM THE FALLEN, OR THE AMMO DUMP');
      this.rifle--;
      this.cooldown = RIFLE_EVERY;
      this.sound.play('crack', { volume: 0.28, rate: 2.3, minGap: 0.05 });
      this.cam.addShake(0.07);
    }
    const dir = this.aimPoint().sub(from).normalize();
    dir.x += (Math.random() - 0.5) * spread * 2;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread * 2;
    dir.normalize();
    if (!this.scoped) this.impacts.muzzleFlash(from, dir, 0.3);
    this.resolveRound(from, dir, 'friend', damage, true);
  }

  private empty(text: string): void {
    this.cooldown = 0.5;
    this.hud.showCallout(text, '#ff8a7a');
    this.sound.play('clang', { volume: 0.25, rate: 2.2, minGap: 0.3 });
  }

  private addTracer(from: THREE.Vector3, to: THREE.Vector3, material: THREE.LineBasicMaterial): void {
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]), material);
    this.scene.add(line);
    this.tracers.push({ line, age: 0 });
  }

  private updateTracers(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.age += dt;
      if (t.age < TRACER_TIME) continue;
      this.scene.remove(t.line);
      t.line.geometry.dispose();
      this.tracers.splice(i, 1);
    }
  }

  // ---------- grenades and shells ----------

  private throwGrenade(): void {
    if (this.player.isDown || this.manning || this.phase === 'won') return;
    if (this.grenades <= 0) {
      this.hud.showCallout('NO GRENADES: TAKE SOME FROM THE FALLEN, OR THE AMMO DUMP', '#ff8a7a');
      return;
    }
    this.grenades--;
    const from = this.player.position.clone().setY(this.player.position.y + 1.8).addScaledVector(this.player.forward(), 0.4);
    const dir = this.aimPoint().sub(from).normalize();
    dir.y += 0.35;
    this.explosives.launch(from, dir.normalize(), 17);
    this.player.threw();
    this.sound.play('thud', { volume: 0.3, rate: 1.8, minGap: 0.2 });
  }

  /** One of ours lobs a grenade from `from` to land at `at` (about a second in the air). */
  private lob(from: THREE.Vector3, at: THREE.Vector3): void {
    const T = 1.15;
    const v = at.clone().sub(from).divideScalar(T);
    v.y += 0.5 * 15 * T;
    const speed = v.length();
    this.explosives.launch(from, v.divideScalar(speed), speed, false);
  }

  /** Who's in the open to a blast at `at` (behind a parapet you're safe). */
  private blastReaches(at: THREE.Vector3, rise: number, target: THREE.Vector3): boolean {
    return this.sees(new THREE.Vector3(at.x, at.y + rise, at.z), target);
  }

  /**
   * A grenade has gone off (all grenades are ours: they don't hurt our men, but they'll hurt you).
   * Only the player's own grenades can get an officer.
   */
  private onBlast(b: Blast): void {
    this.impacts.explode(b.at, 2);
    this.sound.play('cannon', { at: b.at, volume: 0.7, rate: 1.2 });
    for (const m of this.troops.enemies()) {
      if (m.t.down || (m.role === 'officer' && !b.byPlayer)) continue;
      const d = Math.hypot(m.t.pos.x - b.at.x, m.t.pos.z - b.at.z);
      if (d < b.radius && this.blastReaches(b.at, 1, m.t.chest())) this.hurtMan(m, d < b.radius * 0.45 ? 3 : 1);
    }
    this.blastPlayers(b.at, 1, b.radius, 45, (d) => 0.35 * Math.min(1, 10 / Math.max(1, d)));
  }

  /** What a bang at `at` does to whoever's playing: shakes them, and hurts them if they're in the open to it. */
  private blastPlayers(at: THREE.Vector3, rise: number, radius: number, damage: number, shake: (d: number) => number): void {
    for (const player of this.everyone) {
      const p = player.position;
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      this.as(player, () => {
        this.cam.addShake(shake(d));
        if (damage && d < radius && this.blastReaches(at, rise, p.clone().setY(p.y + 1.15))) this.hitPlayer(damage * (1 - d / radius));
      });
    }
  }

  private fireShell(from: THREE.Vector3, to: THREE.Vector3, ours: boolean, dur: number): void {
    const mesh = new THREE.Mesh(this.shellMesh, this.shellMat);
    mesh.position.copy(from);
    this.scene.add(mesh);
    this.shells.push({ mesh, from: from.clone(), to: to.clone(), t: 0, dur, ours, whistled: ours });
  }

  private updateShells(dt: number): void {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.t += dt;
      const k = Math.min(1, s.t / s.dur);
      const h = s.from.distanceTo(s.to) * 0.22;
      s.mesh.position.lerpVectors(s.from, s.to, k).setY(s.from.y + (s.to.y - s.from.y) * k + 4 * h * k * (1 - k));
      // Theirs: you hear it coming.
      if (!s.whistled && s.dur - s.t < 1.3) {
        s.whistled = true;
        const d = Math.min(...this.everyone.map((p) => s.to.distanceTo(p.position)));
        this.whistle(1400, 420, 1.25, Math.max(0.08, 0.5 - d / 120));
      }
      if (k < 1) continue;
      this.scene.remove(s.mesh);
      this.shells.splice(i, 1);
      this.shellLands(s);
    }
  }

  /** A shell bursts. It doesn't touch the trees: it's the trenches they're aimed at. */
  private shellLands(s: Shell): void {
    const at = s.to;
    this.impacts.explode(at.clone().setY(at.y + 0.6), 3.4);
    this.impacts.addSmokeSource(at.clone().setY(at.y + 0.4), 1.2, 6);
    this.sound.play('boom', { at, volume: 0.75, rate: 0.85 });
    this.blastPlayers(at, 2.5, ENEMY_SHELL_RADIUS, s.ours ? 0 : ENEMY_SHELL_DAMAGE, (d) => Math.min(0.5, 8 / Math.max(2, d)));
    if (s.ours) {
      // Their officers are sheltering deep in the dugouts while the shells come over.
      for (const m of this.troops.enemies()) {
        if (m.t.down || m.role === 'officer') continue;
        const d = Math.hypot(m.t.pos.x - at.x, m.t.pos.z - at.z);
        if (d < SHELL_RADIUS && this.blastReaches(at, 2.5, m.t.chest())) this.hurtMan(m, 99);
      }
      return;
    }
    for (const m of this.troops.friends()) {
      if (m.t.down) continue;
      const d = Math.hypot(m.t.pos.x - at.x, m.t.pos.z - at.z);
      if (d < ENEMY_SHELL_RADIUS * 0.6 && this.blastReaches(at, 2.5, m.t.chest())) this.hurtMan(m, 2);
    }
  }

  /** A falling tone (a shell coming over) or, with `trill`, an officer's whistle. */
  private whistle(f0: number, f1: number, seconds: number, volume: number, trill = false): void {
    const out = this.sound.synthOut();
    if (!out) return;
    const ctx = this.sound.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f1, now + seconds);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.06);
    gain.gain.setValueAtTime(volume, now + seconds - 0.1);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    if (trill) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 28;
      const depth = ctx.createGain();
      depth.gain.value = 180;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(now);
      lfo.stop(now + seconds);
    }
    osc.connect(gain).connect(out);
    osc.start(now);
    osc.stop(now + seconds);
  }

  // ---------- the big gun ----------

  private gunTarget(): THREE.Vector3 {
    return grounded({ x: GUN.x - Math.sin(this.gunYaw) * this.gunRange, z: GUN.z - Math.cos(this.gunYaw) * this.gunRange });
  }

  private fireGun(): void {
    if (this.gunShells <= 0) return;
    this.gunShells--;
    this.cooldown = 1.6;
    const muzzle = new THREE.Vector3(0, 0, -GUN_MUZZLE).applyEuler(new THREE.Euler(this.gunBarrel.rotation.x, this.gunYaw, 0, 'YXZ')).add(GUN).setY(GUN.y + GUN_PIVOT_Y + GUN_MUZZLE * Math.sin(this.gunBarrel.rotation.x));
    this.gunKick = 1;
    const aim = this.gunTarget();
    const to = grounded({ x: aim.x + (Math.random() - 0.5) * 4, z: aim.z + (Math.random() - 0.5) * 4 });
    this.fireShell(muzzle, to, true, 1.4 + this.gunRange / 80);
    this.impacts.muzzleFlash(muzzle, new THREE.Vector3(-Math.sin(this.gunYaw), 0.3, -Math.cos(this.gunYaw)), 2);
    this.impacts.addSmokeSource(muzzle, 0.6, 2);
    this.sound.play('cannon', { volume: 1, rate: 0.7 });
    this.cam.addShake(0.5);
    if (this.gunShells === 0) {
      this.releaseMountedWeapon();
      this.manning = null;
      this.announceBanner('OUT OF SHELLS', 'Go down into the communication trench (by the sign) and along to the front line');
    } else this.hud.showCallout(`${this.gunShells} SHELL${this.gunShells === 1 ? '' : 'S'} LEFT`, '#ffd24a');
  }

  private aimGun(input: InputState): void {
    this.gunYaw = THREE.MathUtils.clamp(this.gunYaw - input.aimYawDelta * 0.4, -GUN_YAW, GUN_YAW);
    this.gunRange = THREE.MathUtils.clamp(this.gunRange - input.aimPitchDelta * 45 + input.moveY * 0.9, GUN_MIN, GUN_MAX);
    this.gunYaw = THREE.MathUtils.clamp(this.gunYaw - input.moveX * 0.012, -GUN_YAW, GUN_YAW);
    this.gunModel.rotation.y = this.gunYaw;
    this.gunBarrel.rotation.x = 0.12 + ((this.gunRange - GUN_MIN) / (GUN_MAX - GUN_MIN)) * 0.5;
    const at = this.gunTarget();
    this.aimMarker.position.set(at.x, at.y + 0.3, at.z);
  }

  // ---------- pickups ----------

  private addPickup(kind: PickupKind, at: Spot): void {
    const pos = grounded(at);
    const g = new THREE.Group();
    if (kind === 'sniper') {
      // A long rifle with a scope, racked.
      const steel = plastic(0x2e3134);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.5), plastic(0x6b4528));
      stock.position.z = 0.45;
      const barrel = new THREE.Mesh(tubeZ(0.022, 0.022, 1.1), steel);
      const scope = new THREE.Mesh(tubeZ(0.04, 0.04, 0.4), steel);
      scope.position.set(0, 0.08, 0.15);
      g.add(stock, barrel, scope);
      g.rotation.y = Math.PI / 2;
      g.position.set(pos.x, stepTop(RACK_STEP.step) + 1.02, pos.z);
    } else {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.36), plastic(kind === 'mask' ? 0x5a6b3a : 0x7a5530));
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 0.38), new THREE.MeshBasicMaterial({ color: PICKUP_COLOR[kind] }));
      lid.position.y = 0.17;
      g.add(box, lid);
      g.position.set(pos.x, pos.y + 0.2, pos.z);
    }
    this.scene.add(g);
    this.pickups.push({ kind, pos, mesh: g });
  }

  /** A fallen soldier may leave something worth taking. */
  private dropFrom(at: THREE.Vector3): void {
    if (this.pickups.length > 40) return;
    const r = Math.random();
    let kind: PickupKind | null = null;
    if (!this.hasMask && !this.pickups.some((p) => p.kind === 'mask')) kind = 'mask';
    else if (r < 0.42) kind = 'ammo';
    else if (r < 0.58) kind = 'grenades';
    else if (r < 0.66) kind = this.hasSniper ? 'sniperAmmo' : 'sniper';
    else if (r < 0.74) kind = 'lewis';
    if (!kind) return;
    // On the ground beside him; if he was up on a fire step, down in front of it.
    const step = Math.abs(at.y - heightAt(at.x, at.z)) > 0.5 ? 1.1 * Math.sign(at.z) : 0;
    this.addPickup(kind === 'sniper' ? 'sniperAmmo' : kind, { x: at.x + (Math.random() - 0.5) * 1.2, z: at.z + step + (Math.random() - 0.5) * 0.6 });
  }

  private updatePickups(dt: number): void {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const it = this.pickups[i];
      if (it.kind !== 'sniper') it.mesh.rotation.y += dt * 1.5;
      const reach = it.kind === 'sniper' ? 1.9 : 1.3;
      const collector = [this.player, this.player2].find((player) => {
        if (!player || player.isDown) return false;
        const p = player.position;
        return Math.hypot(p.x - it.pos.x, p.z - it.pos.z) <= reach && Math.abs(p.y - it.pos.y) < 1.6;
      });
      if (!collector) continue;
      switch (it.kind) {
        case 'ammo':
          this.rifle += 15;
          break;
        case 'grenades':
          this.grenades = Math.min(GRENADE_MAX, this.grenades + 2);
          break;
        case 'sniperAmmo':
          if (!this.hasSniper) this.hasSniper = true;
          this.sniper += 5;
          break;
        case 'lewis':
          this.lewis += 47;
          break;
        case 'mask':
          if (this.hasMask) continue;
          this.hasMask = true;
          break;
        case 'sniper':
          this.hasSniper = true;
          this.sniper += 10;
          break;
      }
      this.scene.remove(it.mesh);
      this.pickups.splice(i, 1);
      this.hud.showCallout(PICKUP_TEXT[it.kind], '#ffd24a');
      this.sound.play('uiConfirm', { volume: 0.6 });
    }
    // The ammo dump: walk in for a full load.
    if (!this.resupplied && [this.player, this.player2].some((player) => !!player && !player.isDown && Math.hypot(player.position.x - AMMO_DUMP.x, player.position.z - AMMO_DUMP.z) < 3.4 && player.position.y < AMMO_DUMP.y + 1.2)) {
      this.resupplied = true;
      this.rifle = Math.max(this.rifle, 120);
      this.grenades = GRENADE_MAX;
      this.lewis = Math.max(this.lewis, 97);
      if (this.hasSniper) this.sniper = Math.max(this.sniper, 10);
      if (!this.hasMask) this.hasMask = true;
      this.hud.showBanner('STOCKED UP!', 'Rifle rounds, a Lewis gun and a full bag of grenades. Now go to a ladder and press A / G / numpad decimal to blow the whistle');
      this.sound.play('uiConfirm', { volume: 0.8 });
    }
  }

  // ---------- the frame ----------

  /** Moves him without healing him (teleporting puts a soldier back at full health). */
  private hop(x: number, z: number, yaw: number, y = heightAt(x, z)): void {
    const health = this.player.health;
    this.player.teleport(x, z, yaw, y);
    this.player.health = health;
  }

  /** Woken up at the aid post (or, in the assault, back in our front line), patched up by the medics. */
  private wakeAtAidPost(): void {
    this.wakeUps++;
    // Once we've gone over the top, only as far as the medic in the front line: it's a long way across as it is.
    const forward = this.phase === 'assault';
    const at = forward ? TRENCH_HEAD : RESPAWN;
    // On his feet facing the way he has to go.
    this.player.teleport(at.x, at.z, RESPAWN.yaw, heightAt(at.x, at.z));
    if (forward) {
      const ladder = this.nearestLadder();
      const next = route(at.x, at.z, ladder.x, ladder.z + 0.6);
      this.player.yaw = Math.atan2(at.x - next.x, at.z - next.z);
    }
    this.maskOn = false;
    this.scoped = false;
    this.releaseMountedWeapon();
    this.manning = null;
    // In the front line, whichever medic can best be spared (if he's got a man with him, he puts him down for now).
    const busy = (m: Medic) => (m.rescue ? 1000 : 0) + m.pos.distanceTo(this.player.position);
    const medics = forward ? [this.bearers.reduce((a, b) => (busy(b) < busy(a) ? b : a))] : this.medics.filter((m) => !this.bearers.includes(m));
    for (const [i, m] of medics.entries()) {
      if (m.rescue?.stage === 'carry') m.layDown();
      m.rescue = null;
      m.place({ x: at.x + (i ? 1.1 : -1.1), z: at.z + (forward ? 0 : 0.8) });
      m.kneeling = 3;
    }
    if (forward) this.hud.showBanner('PATCHED UP IN THE FRONT LINE', 'The trench medic has you on your feet again. Over the top from a ladder (A / G)');
    else this.hud.showBanner('PATCHED UP AT THE AID POST', 'The medics have you on your feet again. Get back to the front line');
  }

  /** The A button: the gun, the machine gun, a ladder, or up onto (or down off) the fire step. */
  private use(): void {
    if (this.player.isDown || this.phase === 'won') return;
    const p = this.player.position;
    const yaw = this.player.yaw;
    if (this.manning) {
      this.releaseMountedWeapon();
      this.manning = null;
      this.aimMarker.visible = false;
      return;
    }
    const breech = GUN.clone().add(new THREE.Vector3(Math.sin(this.gunYaw) * 1.6, 0, Math.cos(this.gunYaw) * 1.6));
    if (Math.hypot(p.x - breech.x, p.z - breech.z) < 3) {
      if (this.gunOwner && this.gunOwner !== this.player) {
        this.hud.showCallout('THE BIG GUN IS IN USE BY THE OTHER PLAYER', '#ffd24a');
        return;
      }
      if (this.gunShells <= 0) {
        this.hud.showCallout('NO SHELLS LEFT FOR THE BIG GUN', '#ff8a7a');
        return;
      }
      this.manning = 'gun';
      this.gunOwner = this.player;
      this.scoped = false;
      this.hud.showCallout('AIM WITH THE STICK, MOUSE OR NUMPAD · FIRE WITH RT, CLICK OR NUMPAD 0 · A / G / NUMPAD DECIMAL TO LEAVE', '#ffd24a');
      return;
    }
    const zone = zoneOf(p.x, p.z);
    const step = onStep(p.x, p.z, p.y);
    if (step && Math.hypot(p.x - MG_STAND.x, p.z - MG_STAND.z) < USE_REACH) {
      if (this.mgOwner && this.mgOwner !== this.player) {
        this.hud.showCallout('THE MACHINE GUN IS IN USE BY THE OTHER PLAYER', '#ffd24a');
        return;
      }
      if (this.mgBelt <= 0) {
        this.hud.showCallout('THE MACHINE GUN IS OUT OF AMMUNITION', '#ff8a7a');
        return;
      }
      this.manning = 'mg';
      this.mgOwner = this.player;
      this.scoped = false;
      this.hop(MG_STAND.x, MG_STAND.z, 0, p.y);
      return;
    }
    if (zone !== 1) return;
    const ladder = step ? undefined : ladderNear(p.x, p.z);
    if (ladder) {
      if (this.phase === 'assault') {
        this.climbOut(ladder);
        this.hud.showCallout('OVER THE TOP!', '#ffd24a');
      } else if (!this.resupplied) this.hud.showCallout('STOCK UP AT THE AMMO DUMP FIRST: IT IS OFF THE SUPPORT TRENCH, BACK AND TO THE RIGHT', '#ffd24a');
      else this.startAssault(ladder);
      return;
    }
    const near = ourStepNear(p.x, p.z);
    if (near) {
      this.scoped = false;
      const to = onto(near.step, near.t, step ? 1.35 : 0);
      this.hop(to.x, to.z, yaw, step ? undefined : stepTop(near.step));
      return;
    }
    this.hud.showCallout('GO RIGHT UP TO THE FRONT WALL OF THE TRENCH TO CLIMB ONTO THE FIRE STEP', '#c9d3dc');
  }

  /** Up a ladder and out over the sandbags. */
  private climbOut(ladder: Ladder): void {
    this.hop(ladder.top.x, ladder.top.z, 0);
  }

  private toggleScope(): void {
    if (this.player.isDown || this.manning) return;
    if (this.scoped) {
      this.scoped = false;
      return;
    }
    const p = this.player.position;
    if (!this.hasSniper) this.hud.showCallout('NO SNIPER RIFLE YET: THERE IS ONE ON A RACK ALONG THE FIRE STEP, IN THE BAY LEFT OF THE MIDDLE', '#ffd24a');
    else if (!onStep(p.x, p.z, p.y)) this.hud.showCallout('GET UP ON THE FIRE STEP FIRST (A / G / NUMPAD DECIMAL) TO USE THE SCOPE', '#ffd24a');
    else if (this.sniper <= 0) this.hud.showCallout('OUT OF SNIPER ROUNDS', '#ff8a7a');
    else this.scoped = true;
  }

  private toggleMask(): void {
    if (this.player.isDown) return;
    if (!this.hasMask) {
      this.hud.showCallout("YOU HAVEN'T GOT A GAS MASK! TAKE ONE FROM A FALLEN SOLDIER", '#ff8a7a');
      return;
    }
    this.maskOn = !this.maskOn;
    this.sound.play('uiChange', { volume: 0.5 });
  }

  /** The whistle: everyone of ours goes over the top, and so does the player, from `ladder`. */
  private startAssault(ladder: Ladder): void {
    this.phase = 'assault';
    this.phaseTime = 0;
    this.scoped = false;
    this.scoped2 = false;
    this.releaseMountedWeapon();
    this.gunOwner = null;
    this.mgOwner = null;
    this.manning = null;
    this.manning2 = null;
    this.barrageLeft = BARRAGE_SHELLS;
    this.troops.overTheTop();
    this.climbOut(ladder);
    this.whistle(2900, 2700, 1.6, 0.35, true);
    this.sound.music.stinger();
    this.announceBanner('OVER THE TOP!', 'Keep low and go from shell hole to shell hole: there are machine guns out there in the mist. Get in through a breach in their trench, and find their five officers!');
  }

  private updateMedics(dt: number): void {
    for (const m of this.bearers) {
      if (!m.rescue && m.kneeling <= 0) this.findWounded(m);
      if (m.rescue) this.updateRescue(m, dt);
      else if (m.kneeling > 0) m.update(dt);
      else if (!m.goal || m.update(dt, 2)) m.goal = grounded(stroll(1, m.home.x, m.home.z, m.span));
    }
    for (const o of this.medics) {
      if (this.bearers.includes(o)) continue;
      if (o.kneeling > 0) {
        o.update(dt);
        continue;
      }
      if (!o.goal || o.update(dt, 1.6)) {
        o.goal = grounded({ x: o.home.x + (Math.random() - 0.5) * 2 * o.span, z: o.home.z + (Math.random() - 0.5) * 3 });
        if (Math.random() < 0.3) o.kneeling = 2 + Math.random() * 3;
      }
    }
  }

  /** Sends a medic to the nearest of our wounded nobody else has gone to. */
  private findWounded(m: Medic): void {
    let best: Man | null = null;
    let bestD = Infinity;
    for (const f of this.troops.men) {
      if (f.t.side !== 'friend' || !f.t.down || f.t.stateTime < 1.5 || this.bearers.some((o) => o.rescue?.man === f)) continue;
      const d = Math.hypot(f.t.pos.x - m.pos.x, f.t.pos.z - m.pos.z);
      if (d < bestD) [best, bestD] = [f, d];
    }
    if (best) m.rescue = { man: best, stage: 'fetch', since: 0 };
  }

  /** Out to a wounded man (over the top, if that's where he is), back to the medic's post with him, and patch him up. */
  private updateRescue(m: Medic, dt: number): void {
    const r = m.rescue;
    if (!r) return;
    const { man } = r;
    r.since += dt;
    const next = (stage: 'carry' | 'treat') => {
      r.stage = stage;
      r.since = 0;
    };
    if (r.stage === 'treat') {
      m.update(dt);
      if (r.since < PATCH_TIME) return;
      m.rescue = null;
      this.troops.patchedUp(man, m.pos, OUR_HP, this.phase);
      this.patched++;
      if (man.t.name) this.announceCallout(`${man.t.name.toUpperCase()} IS PATCHED UP AND BACK IN THE FIGHT`, '#9be27a');
      return;
    }
    // (A man who fell on the fire step is reached from the floor of the trench.)
    const to = r.stage === 'carry' ? m.home : grounded(man.t.lift > 0 ? man.duck : man.t.pos);
    let there = m.kneeling > 0 ? false : m.travel(to, dt, r.stage === 'carry' ? MEDIC_CARRY : MEDIC_RUN);
    if (m.kneeling > 0) {
      // Getting him up onto his shoulders.
      m.update(dt);
      if (m.kneeling <= 0) next('carry');
      return;
    }
    if (!there && r.since > MEDIC_STUCK) {
      m.place(to);
      there = true;
    }
    if (r.stage === 'fetch') {
      if (there) m.kneeling = LIFT_TIME;
      return;
    }
    m.shoulder();
    if (!there) return;
    m.layDown();
    m.kneeling = PATCH_TIME;
    next('treat');
  }

  private updateGas(dt: number): void {
    if (this.phase === 'front' && this.phaseTime > this.nextGas && !this.gas.active) {
      this.gas.release();
      this.nextGas = this.phaseTime + GAS_EVERY;
      this.gasWarned = false;
      this.hud.showBanner('GAS! GAS! GAS!', this.hasMask ? 'Press X / numpad 7 to put your gas mask on, and keep it on until the gas has gone' : "Find a gas mask! Fallen soldiers have them. Don't breathe it in");
      this.sound.play('clang', { volume: 0.8, rate: 0.8 });
    }
    this.gas.update(dt);
    const thick = this.gas.at(this.player.position.z);
    if (thick > 0.2 && !this.maskOn && !this.player.isDown) {
      this.player.takeDamage(GAS_HURT * thick * dt);
      this.cough -= dt;
      if (this.cough <= 0) {
        this.cough = 0.9;
        this.sound.play('thud', { volume: 0.25, rate: 2.2 });
        if (!this.gasWarned) {
          this.gasWarned = true;
          this.hud.showCallout(this.hasMask ? 'YOU ARE BREATHING GAS! PRESS X FOR YOUR MASK' : 'YOU ARE BREATHING GAS! GET BACK OUT OF IT', '#c9e04a');
        }
      }
      if (this.player.isDown) this.hud.showCallout('GASSED! THE STRETCHER BEARERS ARE CARRYING YOU BACK…', '#ff8a7a');
    }
    if (this.player2) {
      this.withPlayer2(() => {
        const thick2 = this.gas.at(this.player.position.z);
        if (thick2 <= 0.2 || this.maskOn || this.player.isDown) return;
        this.player.takeDamage(GAS_HURT * thick2 * dt);
        if (this.player.isDown) {
          this.releaseMountedWeapon();
          this.scoped = false;
          this.manning = null;
          this.cam.addShake(0.2);
          this.hud.showCallout('GASSED! THE STRETCHER BEARERS ARE CARRYING YOU BACK…', '#ff8a7a');
        }
      });
    }
    if (!this.gas.active && this.maskOn && this.phase !== 'assault' && thick === 0 && this.gasWasOn) this.hud.showCallout('ALL CLEAR: MASKS OFF (X)', '#9be27a');
    this.gasWasOn = this.gas.active;
  }

  /**
   * The battle carries on all along the front beyond the wire: now and then a shell bursts out
   * there in no man's land or on one of the lines (scenery: it doesn't touch anyone).
   */
  private updateDistantBattle(dt: number): void {
    if (this.phase === 'won') return;
    this.nextDistantShell -= dt;
    if (this.nextDistantShell > 0) return;
    this.nextDistantShell = 5 + Math.random() * 7;
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = side * (SIDE_WALL + 12 + Math.random() * (SCENERY_HALF - SIDE_WALL - 20));
    const at = grounded({ x, z: (Math.random() * 2 - 1) * (FRONT + 6) }, 0.6);
    this.impacts.explode(at, 2.6 + Math.random() * 1.6);
    if (Math.random() < 0.4) this.impacts.addSmokeSource(at.clone(), 1.2, 8);
    this.sound.play('boom', { at, volume: 0.4, rate: 0.7 + Math.random() * 0.3, minGap: 0.3 });
  }

  /** Our guns covering the assault: shells all along their trench while our men cross. */
  private updateBarrage(dt: number): void {
    if (this.barrageLeft <= 0) return;
    this.nextBarrage -= dt;
    if (this.nextBarrage > 0) return;
    this.nextBarrage = (BARRAGE_TIME - 3) / BARRAGE_SHELLS;
    this.barrageLeft--;
    const x = -X_HALF + 6 + Math.random() * (X_HALF * 2 - 12);
    this.fireShell(new THREE.Vector3(x * 0.3, 40, 170), grounded({ x, z: -FRONT - 1 + (Math.random() - 0.5) * 7 }), true, 2.4);
  }

  private updateEnemyGuns(dt: number): void {
    if (this.phase !== 'front' && this.phase !== 'assault') return;
    this.nextEnemyShell -= dt;
    if (this.nextEnemyShell > 0) return;
    // At one or other of the players: our trench, or (more often) the men crossing no man's land.
    const p = this.everyone[Math.floor(Math.random() * this.everyone.length)].position;
    const crossing = this.phase === 'assault' && zoneOf(p.x, p.z) === 2;
    const [least, more] = crossing ? SHELL_EVERY_CROSSING : SHELL_EVERY;
    this.nextEnemyShell = least + Math.random() * more;
    const x = THREE.MathUtils.clamp(p.x + (Math.random() - 0.5) * 26, -X_HALF + 2, X_HALF - 2);
    const z = crossing ? THREE.MathUtils.clamp(p.z + (Math.random() - 0.5) * 24 - 3, -FRONT + 12, FRONT - 6) : FRONT - 1 + Math.random() * 6;
    this.fireShell(ENEMY_GUN.clone().setY(30), grounded({ x, z }), false, 3.2);
  }

  /** Points out a machine gun as someone comes up to it. */
  private updateNests(): void {
    if (this.phase !== 'assault') return;
    for (const player of this.everyone) {
      const p = player.position;
      if (player.isDown || zoneOf(p.x, p.z) !== 2) continue;
      NESTS.forEach((n, i) => {
        if (this.warnedOf.has(i) || !this.troops.manned(i) || p.z < n.z || Math.hypot(n.x - p.x, n.z - p.z) > NEST_WARN) return;
        this.warnedOf.add(i);
        this.as(player, () => this.hud.showCallout('MACHINE GUN! GET DOWN IN A SHELL HOLE, WORK ROUND IT AND USE A GRENADE', '#ff8a7a'));
      });
    }
  }

  private step(input: InputState, dt: number, input2: InputState | null = null): void {
    if (input.mapTogglePressed || input2?.mapTogglePressed) this.hud.toggleBigMap();
    this.time += dt;
    this.phaseTime += dt;
    // Won: on to the next level after a while.
    if (this.victoryAt !== null && NEXT) {
      const left = VICTORY_DELAY - (this.time - this.victoryAt);
      this.hud.setVictoryFooter(`Get ready for Level ${levelNumber(NEXT)}: ${MISSIONS[levelNumber(NEXT) - 1].title}! Starting in ${Math.max(1, Math.ceil(left))}…`);
      if (left <= 0) {
        this.victoryAt = null;
        startMission(NEXT);
      }
    }
    if (input.cameraTogglePressed && !this.scoped) this.cam.toggle();
    if (input.usePressed) this.use();
    if (input.scopePressed) this.toggleScope();
    if (input.megaJamPressed) this.toggleMask();
    if (input.rocketPressed) this.throwGrenade();

    const p = this.player.position;
    // Reaching the front line moves the battle on.
    if (!this.reachedFront && (zoneOf(p.x, p.z) === 1 || (this.player2 && zoneOf(this.player2.position.x, this.player2.position.z) === 1))) {
      this.reachedFront = true;
      if (this.phase === 'artillery') {
        this.phase = 'front';
        this.phaseTime = 0;
      }
      this.nextGas = this.phaseTime + GAS_FIRST;
      this.hud.showBanner('THE FRONT LINE', 'Go right up to the front wall and press A / G / numpad decimal to climb the fire step. Take a few shots, then get down before they get you. Look out for their officers: red-banded caps');
    }

    // The player: aiming the gun, behind the machine gun, scoped, or on his feet.
    const wasDown = this.player.isDown;
    let move = { ...input, firing: false, jamFiring: false };
    if (this.manning === 'gun') {
      this.aimGun(input);
      move = { ...move, moveX: 0, moveY: 0, steer: 0, throttle: 0, aimYawDelta: 0, aimPitchDelta: 0 };
    } else if (this.manning === 'mg') {
      move = { ...move, moveX: 0, moveY: 0, steer: 0, throttle: 0 };
    } else if (this.scoped) {
      move = { ...move, moveX: 0, moveY: 0, steer: 0, throttle: 0, aimYawDelta: input.aimYawDelta * 0.22, aimPitchDelta: input.aimPitchDelta * 0.22 };
    }
    this.aimMarker.visible = this.manning === 'gun' || this.manning2 === 'gun';
    this.player.step(move, dt);
    if (wasDown && !this.player.isDown && this.player.health === 0) this.wakeAtAidPost();
    if (this.scoped && !onStep(p.x, p.z, p.y)) this.scoped = false;
    this.updateFiring(input, dt);
    if (this.player2 && input2) this.withPlayer2(() => {
      if (input2.cameraTogglePressed && !this.scoped) this.cam.toggle();
      if (input2.usePressed) this.use();
      if (input2.scopePressed) this.toggleScope();
      if (input2.megaJamPressed) this.toggleMask();
      if (input2.rocketPressed) this.throwGrenade();
      const secondWasDown = this.player.isDown;
      let secondMove = { ...input2, firing: false, jamFiring: false };
      if (this.manning === 'gun') {
        this.aimGun(input2);
        secondMove = { ...secondMove, moveX: 0, moveY: 0, steer: 0, throttle: 0, aimYawDelta: 0, aimPitchDelta: 0 };
      } else if (this.manning === 'mg') {
        secondMove = { ...secondMove, moveX: 0, moveY: 0, steer: 0, throttle: 0 };
      } else if (this.scoped) {
        secondMove = { ...secondMove, moveX: 0, moveY: 0, steer: 0, throttle: 0, aimYawDelta: input2.aimYawDelta * 0.22, aimPitchDelta: input2.aimPitchDelta * 0.22 };
      }
      this.player.step(secondMove, dt);
      const secondPos = this.player.position;
      if (this.scoped && !onStep(secondPos.x, secondPos.z, secondPos.y)) this.scoped = false;
      if (secondWasDown && !this.player.isDown && this.player.health === 0) this.wakeAtAidPost();
      this.updateFiring(input2, dt);
    });
    this.updatePickups(dt);

    this.troops.update(dt, this.front);
    for (let i = this.troops.men.length - 1; i >= 0; i--) {
      const m = this.troops.men[i];
      if (!m.t.gone) continue;
      this.byHandle.delete(m.t.collider.handle);
      m.t.dispose();
      this.troops.men.splice(i, 1);
    }
    this.mist.update(dt, this.phase === 'assault' ? 1 : 0);
    this.updateNests();
    this.updateMedics(dt);
    this.updateGas(dt);
    this.updateEnemyGuns(dt);
    this.updateBarrage(dt);
    this.updateShells(dt);
    this.updateDistantBattle(dt);
    // The barrel slams back when the gun fires, then runs out again.
    this.gunKick = Math.max(0, this.gunKick - dt * 1.4);
    this.gunRecoil.position.z = 0.7 * Math.min(1, this.gunKick * 3) * this.gunKick;
    this.explosives.update(dt, (b) => this.onBlast(b), (pt) => this.impacts.trailPuff(pt));
    this.forest.update(dt);
    this.world.step();

    this.cam.update(this.player, dt);
    if (this.player2) this.cam2.update(this.player2, dt);
    if (this.scoped) {
      // Through the scope: from his eye on the fire step.
      const mode = this.cam.mode;
      this.cam.mode = 'first';
      this.cam.update(this.player, 0);
      this.cam.mode = mode;
    }
    if (this.manning === 'gun') {
      // A spotter's view from high up behind the gun, looking out to where the shell will land.
      const back = new THREE.Vector3(Math.sin(this.gunYaw), 0, Math.cos(this.gunYaw));
      this.camera.position.copy(GUN).addScaledVector(back, 14).setY(GUN.y + 28);
      this.camera.lookAt(this.gunTarget().addScaledVector(back, 25));
    }
    if (this.player2) this.withPlayer2(() => {
      if (this.scoped) {
        const mode = this.cam.mode;
        this.cam.mode = 'first';
        this.cam.update(this.player, 0);
        this.cam.mode = mode;
      }
      if (this.manning === 'gun') {
        const back = new THREE.Vector3(Math.sin(this.gunYaw), 0, Math.cos(this.gunYaw));
        this.camera.position.copy(GUN).addScaledVector(back, 14).setY(GUN.y + 28);
        this.camera.lookAt(this.gunTarget().addScaledVector(back, 25));
      }
    });
    this.impacts.update(dt);
    this.updateTracers(dt);
    const at = this.player.position;
    // Between the players if they're close enough together for the shadows to reach both.
    const other = this.player2?.position ?? at;
    const both = Math.hypot(other.x - at.x, other.z - at.z) < SHADOW_HALF * 1.3 ? 0.5 : 0;
    const [mx, mz] = [at.x + (other.x - at.x) * both, at.z + (other.z - at.z) * both];
    this.sun.position.set(mx - 30, 70, mz + 25);
    this.sun.target.position.set(mx, 0, mz);
    this.sun.target.updateMatrixWorld();
    this.hurtFlashLevel = Math.max(0, this.hurtFlashLevel - dt * 1.6);
    this.hurtFlashLevel2 = Math.max(0, this.hurtFlashLevel2 - dt * 1.6);
    if (import.meta.env.DEV && this.debugCam) {
      this.camera.position.set(...this.debugCam.pos);
      this.camera.lookAt(...this.debugCam.look);
    }
  }

  // ---------- HUD ----------

  private waypointTo(point: THREE.Vector3, label: string): HUDState['waypoint'] {
    const view = point.clone().applyMatrix4(this.camera.matrixWorldInverse);
    let x = view.x;
    let y = view.y;
    let onScreen = false;
    if (view.z < -1) {
      const ndc = point.clone().project(this.camera);
      x = ndc.x;
      y = ndc.y;
      onScreen = Math.abs(x) < 0.92 && Math.abs(y) < 0.8;
    } else {
      y = -Math.abs(y) - 0.2 * Math.abs(x) - 1e-3;
    }
    if (!onScreen) {
      const k = Math.max(Math.abs(x) / 0.9, Math.abs(y) / 0.75);
      x /= k;
      y /= k;
    }
    const split = !!this.player2;
    const localWidth = split && this.settings.splitOrientation === 'vertical' ? Math.floor(window.innerWidth / 2) : window.innerWidth;
    const localHeight = split && this.settings.splitOrientation === 'horizontal' ? Math.floor(window.innerHeight / 2) : window.innerHeight;
    return { x: ((x + 1) / 2) * localWidth, y: ((1 - y) / 2) * localHeight, onScreen, angle: Math.atan2(-y, x), label };
  }

  private nearestLadder(): Ladder {
    const p = this.player.position;
    return ladders.reduce((a, b) => (walkLength(p.x, p.z, b.x, b.z + 0.6) < walkLength(p.x, p.z, a.x, a.z + 0.6) ? b : a));
  }

  /** Points the way to somewhere: at it, or at the next corner on the way there. */
  private guide(to: Spot, label: string, up = 2): HUDState['waypoint'] {
    const p = this.player.position;
    const next = route(p.x, p.z, to.x, to.z);
    const far = walkLength(p.x, p.z, to.x, to.z);
    return this.waypointTo(grounded(next, Math.hypot(next.x - to.x, next.z - to.z) < 0.1 ? up : 1.7), Number.isFinite(far) ? `${label} ${Math.round(far)} m` : label);
  }

  /** Where to go next. */
  private waypoint(): HUDState['waypoint'] {
    if (this.hud.paused || this.phase === 'won' || this.manning || this.scoped || this.player.isDown) return null;
    const p = this.player.position;
    const zone = zoneOf(p.x, p.z);
    if (this.phase === 'artillery' && this.gunShells === SHELLS) return this.waypointTo(GUN.clone().setY(GUN.y + 3), 'THE BIG GUN');
    if (this.phase === 'assault') {
      if (zone <= 1) {
        const l = this.nearestLadder();
        return this.guide({ x: l.x, z: l.z + 0.6 }, 'LADDER: A TO GO OVER');
      }
      const left = this.troops.officers().filter((m) => !m.t.down);
      if (!left.length) return null;
      const o = left.reduce((a, b) => (walkLength(p.x, p.z, b.t.pos.x, b.t.pos.z) < walkLength(p.x, p.z, a.t.pos.x, a.t.pos.z) ? b : a));
      if (zone === 2) {
        const b = breaches.reduce((a, c) => (Math.abs(c.x - o.t.pos.x) + Math.abs(c.x - p.x) < Math.abs(a.x - o.t.pos.x) + Math.abs(a.x - p.x) ? c : a));
        // In the mist you can't see the breach, or the gap in the wire: straight at it till he's nearly there.
        return p.z > -FRONT + 16 ? this.waypointTo(grounded({ x: b.x, z: b.z }, 3), `BREACH ${Math.round(Math.hypot(b.x - p.x, b.z - p.z))} m`) : this.guide({ x: b.x, z: b.z - 1.8 }, 'BREACH');
      }
      // Through their trenches, corner by corner.
      return this.guide(o.t.pos, o.mode === 'dugout' ? 'OFFICER IN A DUGOUT' : 'OFFICER', 2.6);
    }
    if (this.resupplied) {
      const l = this.nearestLadder();
      return this.guide({ x: l.x, z: l.z + 0.6 }, 'LADDER: A TO BLOW THE WHISTLE');
    }
    const stock = this.reachedFront && (this.phaseTime > 50 || this.rifle < 8);
    if (stock || (zone === 0 && this.reachedFront && Math.hypot(p.x - AMMO_DUMP.x, p.z - AMMO_DUMP.z) < 14)) return this.guide(AMMO_DUMP, 'AMMO DUMP');
    if (zone === 0) return this.guide(TRENCH_HEAD, 'FRONT LINE');
    return null;
  }

  private objectives(): { label: string; done: boolean }[] {
    const assault = this.phase === 'assault' || this.phase === 'won';
    return [
      { label: `Shell their trench with the big gun (${this.gunShells} shell${this.gunShells === 1 ? '' : 's'} left)`, done: this.gunShells === 0 || assault },
      { label: 'Get to the front line and shoot from the fire step', done: this.reachedFront },
      { label: 'Stock up at the ammo dump', done: this.resupplied },
      { label: 'Blow the whistle at a ladder and go over the top', done: assault },
      ...(assault ? [{ label: `Silence the machine guns in no man's land (${this.silenced.size} / ${NESTS.length})`, done: this.silenced.size === NESTS.length }] : []),
      { label: `Take out their five officers (${this.officersDown} / 5)`, done: this.officersDown >= 5 },
    ];
  }

  private prompt(input: InputState): string | null {
    const p = this.player.position;
    const keyboardPlayer2 = this.player === this.player2 && this.settings.player2Controller === -1;
    const a = input.keyboardEnabled ? keyboardPlayer2 ? 'Numpad Decimal' : 'G' : 'A';
    const fire = input.keyboardEnabled ? keyboardPlayer2 ? 'Numpad 0' : 'click' : 'RT';
    const scope = input.keyboardEnabled ? keyboardPlayer2 ? 'Numpad Divide' : 'V' : 'B';
    if (this.phase === 'won') return null;
    if (this.player.downFor > 0) return `Hit! The medics will have you up again in ${Math.ceil(this.player.downFor)}…`;
    if (this.manning === 'gun') return `Aim the gun (the red ring is where it lands) · ${fire} to fire · ${a} to leave · ${this.gunShells} shells`;
    if (this.manning === 'mg') return `Machine gun: ${this.mgBelt} rounds · ${a} to leave`;
    if (this.scoped) return `Scope: aim and fire · ${scope} to put it down · ${this.sniper} rounds`;
    if (this.gas.at(p.z) > 0.2 && !this.maskOn) return this.hasMask ? `GAS! Press ${keyboardPlayer2 && input.keyboardEnabled ? 'Numpad 7' : 'X'} for your gas mask!` : 'GAS! You have no mask: get out of it!';
    const zone = zoneOf(p.x, p.z);
    const breech = GUN.clone().add(new THREE.Vector3(Math.sin(this.gunYaw) * 1.6, 0, Math.cos(this.gunYaw) * 1.6));
    if (this.gunShells > 0 && Math.hypot(p.x - breech.x, p.z - breech.z) < 3) return `Press ${a} to fire the big gun`;
    if (zone !== 1) return null;
    const step = onStep(p.x, p.z, p.y);
    if (step && Math.hypot(p.x - MG_STAND.x, p.z - MG_STAND.z) < USE_REACH && this.mgBelt > 0) return `Press ${a} to take the machine gun`;
    if (!step && ladderNear(p.x, p.z)) {
      if (this.phase === 'assault') return `Press ${a} to go over the top`;
      return this.resupplied ? `Press ${a} to blow the whistle: everyone goes over the top!` : 'A ladder: stock up at the ammo dump before you go over';
    }
    if (step) return this.hasSniper ? `On the fire step: ${scope} for the sniper scope, ${a} to get down` : `On the fire step: ${a} to get down`;
    if (ourStepNear(p.x, p.z)) return `Press ${a} to climb onto the fire step`;
    return null;
  }

  private weaponLabel(): string {
    if (this.manning === 'gun') return `BIG GUN · ${this.gunShells}`;
    if (this.manning === 'mg') return `MACHINE GUN · ${this.mgBelt}`;
    if (this.scoped) return `SNIPER · ${this.sniper}`;
    if (this.lewis > 0) return `LEWIS GUN · ${this.lewis}`;
    return `RIFLE · ${this.rifle}`;
  }

  private trenchHUD(input: InputState): PrisonHUD {
    const friends = this.troops.friends().filter((m) => m.t.active).length;
    const foes = this.troops.enemies().filter((m) => m.t.active).length;
    const k = (key: string, what: string) => `<span class="key">${key}</span>${what}`;
    const status = [
      `Rifle ${this.rifle} · Sniper ${this.hasSniper ? this.sniper : '—'} · Lewis gun ${this.lewis || '—'}`,
      `Gas mask: ${this.hasMask ? (this.maskOn ? 'ON' : `off (${input.keyboardEnabled && input.keyboardPlayer === 2 ? 'Numpad 7' : 'X'})`) : 'none'}`,
      `Ours left ${friends} / ${OUR_LINE + OUR_RESERVE} · Theirs left ${foes} / ${ENEMY_MEN}`,
      'No healing here: hit too often and the medics carry you back',
    ];
    if (this.patched) status.push(`Our medics have put ${this.patched} of our men back on their feet`);
    if (this.wakeUps) status.push(`Patched up by the medics ${this.wakeUps} time${this.wakeUps === 1 ? '' : 's'}`);
    return {
      title: TITLE,
      objectives: this.objectives(),
      prompt: this.prompt(input),
      downFor: this.player.downFor,
      jam: 0,
      onRaft: false,
      stealth: null,
      status,
      launcher: { shots: this.grenades, max: GRENADE_MAX, reloadLeft: 0, reloadTime: 1, name: 'GRENADES' },
      vehicle: {
        gun: this.weaponLabel(),
        hull: 'HEALTH',
        ready: this.player.downFor > 0 ? 'HIT' : this.maskOn ? 'MASK ON' : 'NO HEALING',
        mode: this.manning === 'gun' ? 'At the big gun' : this.manning === 'mg' ? 'On the machine gun' : onStep(this.player.position.x, this.player.position.z, this.player.position.y) ? 'On the fire step' : 'On foot',
        keysPad: `${k('LS', 'move')}${k('RS', 'aim')}${k('RT', 'fire')}${k('A', 'step · use')}${k('B', 'scope')}<br>${k('X', 'gas mask')}${k('LB', 'grenade')}${k('Y', 'camera')}${k('Start', 'pause')}`,
      keysKb: input.keyboardEnabled && input.keyboardPlayer === 2
        ? `${k('Arrows', 'move')}${k('Num 4/6/8/2', 'aim')}${k('Num 0', 'fire')}${k('Num .', 'step · use')}<br>${k('Num /', 'scope')}${k('Num 7', 'gas mask')}${k('Num 3', 'grenade')}${k('Right Shift', 'creep')}${k('Num 9', 'camera')}${k('Num ↵', 'pause')}`
        : `${k('WASD', 'move')}${k('Mouse', 'aim')}${k('Click', 'fire')}${k('G', 'step · use')}${k('V', 'scope')}<br>${k('X', 'gas mask')}${k('F', 'grenade')}${k('C', 'camera')}${k('M', 'pause')}`,
      },
    };
  }

  private hudState(input: InputState): HUDState {
    const split = !!this.player2;
    const vertical = this.settings.splitOrientation === 'vertical';
    const localWidth = split && vertical
      ? this.player === this.player2 ? window.innerWidth - Math.floor(window.innerWidth / 2) : Math.floor(window.innerWidth / 2)
      : window.innerWidth;
    const localHeight = split && !vertical
      ? this.player === this.player2 ? Math.floor(window.innerHeight / 2) : window.innerHeight - Math.floor(window.innerHeight / 2)
      : window.innerHeight;
    return {
      zombies: null,
      health: this.player.health,
      maxHealth: MAX_HEALTH,
      reloadFraction: 0,
      damageBoost: 0,
      ride: null,
      cameraMode: this.cam.mode,
      usingGamepad: input.usingGamepad,
      keyboardPlayer: input.keyboardPlayer,
      keyboardEnabled: input.keyboardEnabled,
      insideBase: null,
      map: NO_MAP,
      aimScreen: this.hud.paused || this.scoped || this.manning === 'gun' ? null : { x: localWidth / 2, y: localHeight / 2 },
      aimRange: null,
      aimTarget: 'none',
      rocketCharge: 0,
      rocketDamaged: false,
      rocketLockScreen: null,
      aaLoaded: 0,
      aaMax: 0,
      aaFiring: false,
      aaRearming: false,
      aaLockScreen: null,
      buddyCharge: 0,
      megaJamCharge: 0,
      buddyRoster: [],
      buddyOut: [],
      buddyMax: 0,
      cinematic: false,
      cinematicLabel: '',
      waypoint: this.waypoint(),
      enemyBasesLeft: 0,
      enemyBasesTotal: 0,
      nearbyBase: null,
      airSupport: null,
      tanker: null,
      siege: null,
      prison: this.trenchHUD(input),
      driveStyle: this.settings.driveStyle,
      mouseCaptureHint: input.keyboardEnabled && !input.pointerLocked && input.pointerLockAvailable,
      soundLocked: this.sound.locked && (this.settings.sfxVolume > 0 || this.settings.musicVolume > 0),
    };
  }

  private updateOverlays(): void {
    this.drawOverlays(this.overlays[0]);
    if (this.player2) this.withPlayer2(() => this.drawOverlays(this.overlays[1]));
    this.overlays[1].root.style.display = this.player2 ? 'block' : 'none';
  }

  /** What's over the view of whoever `this.player` is at the moment. */
  private drawOverlays(o: Overlays): void {
    const show = (d: HTMLDivElement, on: boolean) => (d.style.display = on ? 'block' : 'none');
    const paused = this.hud.paused;
    show(o.scope, this.scoped && !paused);
    show(o.mask, this.maskOn && !this.scoped && !paused && !this.player.isDown);
    const thick = this.gas.at(this.camera.position.z);
    show(o.gas, thick > 0.05);
    o.gas.style.opacity = String(Math.min(1, thick * (this.maskOn ? 0.35 : 1)));
    show(o.hurt, this.hurtFlashLevel > 0.01 || this.player.isDown);
    o.hurt.style.opacity = String(this.player.isDown ? 1 : this.hurtFlashLevel);
  }

  /** Where each player's view is on the screen, for what's laid over it. */
  private placeOverlays(...views: { left: number; top: number; width: number; height: number }[]): void {
    views.forEach((v, i) => {
      const style = this.overlays[i].root.style;
      style.left = `${v.left}px`;
      style.top = `${v.top}px`;
      style.width = `${v.width}px`;
      style.height = `${v.height}px`;
    });
  }

  private render(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.shadowMap.needsUpdate = true;
    const split = !!this.player2;
    this.renderer.setScissorTest(split);
    if (!split) {
      this.hud.setViewport({ left: 0, top: 0, width: w, height: h });
      this.placeOverlays({ left: 0, top: 0, width: w, height: h });
      this.camera.aspect = w / h;
      this.camera.fov = this.scoped ? SCOPE_FOV : FOV;
      this.camera.updateProjectionMatrix();
      this.renderer.setViewport(0, 0, w, h);
      this.atmosphere.render(this.scene, this.camera);
      return;
    }
    const vertical = this.settings.splitOrientation === 'vertical';
    const half = Math.floor((vertical ? w : h) / 2);
    const v1 = vertical ? { left: 0, top: 0, width: half, height: h } : { left: 0, top: 0, width: w, height: h - half };
    const v2 = vertical ? { left: half, top: 0, width: w - half, height: h } : { left: 0, top: h - half, width: w, height: half };
    this.hud.setViewport(v1); this.hud2.setViewport(v2);
    this.placeOverlays(v1, v2);
    for (const [camera, v] of [[this.camera, v1], [this.camera2, v2]] as const) {
      camera.aspect = v.width / v.height;
      camera.fov = (camera === this.camera ? this.scoped : this.scoped2) ? SCOPE_FOV : FOV;
      camera.updateProjectionMatrix();
      const bottom = h - v.top - v.height;
      this.renderer.setViewport(v.left, bottom, v.width, v.height);
      this.renderer.setScissor(v.left, bottom, v.width, v.height);
      this.atmosphere.render(this.scene, camera);
    }
    this.renderer.setScissorTest(false);
  }

  private readonly animate = (): void => {
    requestAnimationFrame(this.animate);
    if (!this.ready) return;
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.input.textEntry = this.hud.editingText;
    this.input.beginFrame();
    const pads = Array.from(navigator.getGamepads?.() ?? []);
    const p2Enabled = !!this.player2;
    const p2Index = p2Enabled ? this.settings.player2Controller : -3;
    const p1Index = !p2Enabled ? -2 : this.settings.player1Controller === -2 ? (pads.find((pad) => pad && pad.index !== p2Index)?.index ?? -1) : this.settings.player1Controller;
    const lockedMousePlayer: 1 | 2 = p2Enabled && p2Index === -1 ? 2 : 1;
    const input = this.input.update(dt, p1Index, 1, this.settings.splitOrientation, p2Enabled && p2Index === -1, pads, lockedMousePlayer);
    const input2 = p2Enabled ? this.input.update(dt, p2Index, 2, this.settings.splitOrientation, false, pads, lockedMousePlayer) : null;
    const kbMenu = this.input.keyboardMenu();
    input.mapTogglePressed ||= kbMenu.mapTogglePressed;
    if (this.hud.paused) {
      this.hud.handleMenu({
        up: input.menu.up || kbMenu.menu.up || !!input2?.menu.up,
        down: input.menu.down || kbMenu.menu.down || !!input2?.menu.down,
        left: input.menu.left || kbMenu.menu.left || !!input2?.menu.left,
        right: input.menu.right || kbMenu.menu.right || !!input2?.menu.right,
        confirm: input.menu.confirm || kbMenu.menu.confirm || !!input2?.menu.confirm,
        back: input.menu.back || kbMenu.menu.back || !!input2?.menu.back,
        options: input.menu.options || kbMenu.menu.options || !!input2?.menu.options,
      });
      if ((input.mapTogglePressed || input2?.mapTogglePressed) && this.hud.paused) this.hud.toggleBigMap();
      this.hud.update(this.hudState(input));
      if (input2 && this.player2) this.withPlayer2(() => this.hud2.update(this.hudState(input2)));
      this.updateOverlays();
      if (!this.pausedRendered) {
        this.render();
        this.pausedRendered = true;
      }
      return;
    }
    this.pausedRendered = false;
    this.step(input, dt, input2);
    this.sound.setListener(this.camera);
    this.hud.update(this.hudState(input));
    if (input2 && this.player2) this.withPlayer2(() => this.hud2.update(this.hudState(input2)));
    this.updateOverlays();
    this.render();
    this.hud.recordFrame();
  };

  /** Dev only: runs the game `seconds` ahead with `hold` pressed. */
  debugAdvance(seconds: number, hold: Partial<InputState> = {}): void {
    const base = this.input.update(0);
    for (let t = 0; t < seconds; t += 0.05) this.step({ ...base, ...hold }, 0.05);
  }

  /** Dev only: the pieces a test needs to reach in and look at. */
  get debug() {
    const game = this;
    return {
      player: this.player,
      world: this.world,
      troops: this.troops,
      gas: this.gas,
      medics: this.medics,
      pickups: this.pickups,
      use: () => this.use(),
      scope: () => this.toggleScope(),
      mask: () => this.toggleMask(),
      hop: (x: number, z: number, y?: number) => this.hop(x, z, this.player.yaw, y),
      assault: () => this.startAssault(ladders[3]),
      get player2() {
        return game.player2;
      },
      second: <T>(run: () => T) => this.withPlayer2(run),
      mist: this.mist,
      state: () => ({
        phase: this.phase,
        manning: this.manning,
        scoped: this.scoped,
        shells: this.gunShells,
        rifle: this.rifle,
        sniper: this.sniper,
        lewis: this.lewis,
        grenades: this.grenades,
        hasMask: this.hasMask,
        maskOn: this.maskOn,
        resupplied: this.resupplied,
        officersDown: this.officersDown,
        enemiesDown: this.enemiesDown,
        health: this.player.health,
        wakeUps: this.wakeUps,
        victory: this.phase === 'won',
      }),
    };
  }
}
