import * as THREE from 'three';
import { underfoot } from './footing';
import { layPavements } from './pavements';
import { fieldHedges, type HedgeSpot } from './Fields';
import { HEDGEROW, type Species } from '../look/flora/species';
import RAPIER from '@dimforge/rapier3d-compat';
import type { AssetLibrary } from './AssetLibrary';
import type { Building } from './Building';
import type { HitRegistry } from '../combat/HitRegistry';
import { heightAt, surfaceHeightAt } from './Terrain';
import { TOWNS, ROAD_WIDTH, isInAnyTown } from './TownPlan';
import { EnemyBase } from './EnemyBase';
import { Fortress } from './Fortress';
import { plantBuilding, fitScale } from './placeModel';
import { instanceSpecies, instanceTemplate, placement } from '../utils/instancing';
import { PartBuilder } from '../utils/modelKit';
import { planHighways, buildHighwayMeshes, distanceToPolyline, isOnRoad, setSurfaceRoads, HIGHWAY_WIDTH, roadSurface, type Polyline } from './RoadNetwork';
import { Bunker } from './Bunker';
import { LandmarkSet } from './LandmarkBuilders';
import { SITES, isInLandmark, siteToWorld, siteLocalHalf, enemyArmyAt, type Site } from './Landmarks';
import type { SquadSpawn } from '../entities/TroopManager';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { streetLight } from '../look/lights';
import { ironwork, timber } from '../look/aged';
import { crossingDetail, spunThin } from '../look/shader';
import { mulberry32 } from '../utils/rng';
import { randRange } from '../utils/math';
import { ENEMY_ARMY_COLOR, ARMY_RED, ARMY_TAN, ARMY_BLUE, plastic } from '../utils/plastic';
import { toppleInstances } from './toppleInstances';
export { toppleInstances };
import { WORLD_HALF, WORLD_SEED, BASE_RADIUS, MAX_ENEMIES, FORTRESS_HALF, FORTRESS_CENTER, JUNGLE, KNIGHTS, ZOMBIES, distanceToFriendlyBase } from '../core/config';
import { buildCottage, buildHayCart, COTTAGE_ROOFS, SHUTTER_COLORS } from './Medieval';
import { Tree, TREE_SIZE, LAMP_SIZE } from './Tree';
import { inMoat } from './MoatShape';

export interface EnemySpawnPoint {
  x: number;
  z: number;
  patrolCenter: THREE.Vector3;
  patrolRadius: number;
  facing: number;
  color: number;
  helicopter: boolean;
  /** Keeps respawning only while this holds (guards stop coming once their base is taken). */
  holdWhile: (() => boolean) | null;
}

export interface WorldContent {
  buildings: Building[];
  enemySpawns: EnemySpawnPoint[];
  highways: Polyline[];
  bunkers: Bunker[];
  squads: SquadSpawn[];
  landmarks: LandmarkSet;
  enemyBases: EnemyBase[];
  /** Patrol loops for the red army's tanks, one round each town. */
  redRoutes: THREE.Vector3[][];
  fortress: Fortress;
  forests: Forest[];
  trees: Tree[];
}

/** A patch of dense woodland (drawn on the map too). */
export interface Forest {
  x: number;
  z: number;
  radius: number;
}

const BUNKER_COUNT = 24;
const BUNKER_MIN_SPACING = 190;
const BUNKER_MIN_DIST_FROM_BASE = 350;
const ROAMING_SQUADS = 16;

// Kenney models are authored at ~1 unit per house; scale up to read correctly next to a ~4m tank.
const BUILDING_SCALE_MIN = 9;
const BUILDING_SCALE_MAX = 12;
const MAX_HOUSE_WIDTH = 22; // along the street, keeps neighbours from overlapping
const MAX_HOUSE_DEPTH = 18;
const TREE_SCALE_MIN = 11;
const TREE_SCALE_MAX = 16;

// Jungle mission. Trees are about 1.1-1.7 units tall, with wide crowns.
const JUNGLE_TREE_SCALE_MIN = 11;
const JUNGLE_TREE_SCALE_MAX = 17;
/** Chance a tree grows in each open-country grid cell (the jungle is far thicker). */
const SCATTER_CHANCE = JUNGLE ? 0.55 : 0.36;
/** Forest floor area per tree, in square metres. */
const FOREST_AREA_PER_TREE = JUNGLE ? 75 : 90;

// Kenney road props and cars are authored at different scales than the houses.
const LIGHT_SCALE = 12;
const CAR_SCALE = 1.7;
const PARKED_CAR_CHANCE = 0.22;
const POLE_SPACING = 70;
const POLE_OFFSET = HIGHWAY_WIDTH / 2 + 5;

const BASE_CLEAR_RADIUS = BASE_RADIUS * 2.6;
const BUILDING_MAX_HEALTH = 120;
const DEBRIS_COLOR = 0x8a8478;
const ENEMY_MIN_DIST_FROM_BASE = 350;
const ENEMY_MIN_DIST_APART = 160;

export function generateWorld(
  world: RAPIER.World,
  scene: THREE.Scene,
  hitRegistry: HitRegistry,
  assets: AssetLibrary,
): WorldContent {
  const highways = planHighways();
  placeRoads(scene, highways);
  setSurfaceRoads(highways);
  scene.add(buildHighwayMeshes(highways));
  if (!JUNGLE && !KNIGHTS) placePowerLines(scene, highways);
  const landmarks = new LandmarkSet(world, scene, hitRegistry, assets);
  const town = dressTowns(world, scene, hitRegistry, assets);
  const enemyBases = SITES.filter((s) => s.kind === 'enemyBase').map((s) => new EnemyBase(world, scene, hitRegistry, assets, s));
  const fortress = new Fortress(world, scene, hitRegistry, assets, SITES.find((s) => s.kind === 'fortress') as Site);
  const houses = placeHouses(world, scene, hitRegistry, assets);
  if (!KNIGHTS && !JUNGLE) layPavements(scene, highways, houses);
  const buildings = [
    ...houses,
    ...town.cars,
    ...landmarks.buildings,
    ...enemyBases.flatMap((b) => b.buildings),
    ...fortress.buildings.filter((b) => !fortress.bunkers.some((k) => k.building === b)),
  ];
  // On the zombie mission there are no enemy pillboxes, and the Fortress's own are on our side (the Game has them).
  const bunkers = ZOMBIES ? [] : [...placeBunkers(world, scene, hitRegistry, highways), ...enemyBases.map((b) => b.bunker), ...enemyBases.flatMap((b) => b.archerTowers), ...fortress.bunkers];
  const forests = planForests(highways, bunkers);
  // Everything that topples when a tank drives into it: trees and lamp posts.
  const hedges = JUNGLE ? [] : planHedges(highways, bunkers, forests);
  const trees = [...placeTrees(world, scene, hitRegistry, assets, highways, bunkers, forests, hedges), ...town.lamps, ...landmarks.lampPosts];
  if (JUNGLE) placeUndergrowth(scene, assets, highways, bunkers, forests);
  else placeHedges(scene, hedges, forests, trees);
  const holds = (site: Site) => whileBaseHolds(site, enemyBases, fortress);
  const enemySpawns = placeEnemySpawns(holds);
  const squads = [...(ZOMBIES ? [] : planSquads(bunkers, holds)), ...planRedSquads()];
  return { buildings, enemySpawns, highways, bunkers, squads, landmarks, enemyBases, redRoutes: planRedRoutes(), fortress, forests, trees };
}

/** Anywhere a bunker, tree or spawn shouldn't go: towns, malls, the airfield, lakes. */
function isOccupied(x: number, z: number, padding: number): boolean {
  return isInAnyTown(x, z, padding) || isInLandmark(x, z, padding) || inMoat(x, z, padding + 4);
}

function placeBunkers(world: RAPIER.World, scene: THREE.Scene, hitRegistry: HitRegistry, highways: Polyline[]): Bunker[] {
  const rng = mulberry32(WORLD_SEED + 331);
  const bunkers: Bunker[] = [];
  if (highways.length === 0) return bunkers;
  let attempts = 0;

  while (bunkers.length < BUNKER_COUNT && attempts < 3000) {
    attempts++;
    const road = highways[Math.floor(rng() * highways.length)];
    if (road.length < 3) continue;
    const i = 1 + Math.floor(rng() * (road.length - 2));
    const p = road[i];
    const tangent = road[i + 1].clone().sub(road[i - 1]).normalize();
    const side = rng() < 0.5 ? -1 : 1;
    const offset = randRange(rng, 28, 45) * side;
    const x = p.x - tangent.y * offset;
    const z = p.y + tangent.x * offset;

    if (Math.abs(x) > WORLD_HALF - 40 || Math.abs(z) > WORLD_HALF - 40) continue;
    if (distanceToFriendlyBase(x, z) < BUNKER_MIN_DIST_FROM_BASE) continue;
    if (isOccupied(x, z, 25)) continue;
    if (highways.some((h) => distanceToPolyline(x, z, h) < 18)) continue;
    if (bunkers.some((b) => Math.hypot(b.position.x - x, b.position.z - z) < BUNKER_MIN_SPACING)) continue;

    // Face the road, snapped to a quarter turn so the box collider fits the footprint.
    const yaw = Math.atan2(-(p.x - x), -(p.y - z));
    const facing = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2);
    bunkers.push(new Bunker(world, scene, hitRegistry, x, z, facing, 'enemy', ENEMY_ARMY_COLOR[enemyArmyAt(x, z)]));
  }

  return bunkers;
}

/** While a site's enemy base (or the Fortress) stands; null (always) for other sites. */
function whileBaseHolds(site: Site, enemyBases: EnemyBase[], fortress: Fortress): (() => boolean) | null {
  if (site.kind === 'fortress') return () => !fortress.isDestroyed;
  const base = enemyBases.find((b) => b.site === site);
  return base ? () => !base.isDestroyed : null;
}

type HoldFor = (site: Site) => (() => boolean) | null;

/** Army colour at a spot: the Fortress is split tan (west) and blue (east); elsewhere the nearest base's army. */
function armyColorAt(x: number, z: number): number {
  if (Math.max(Math.abs(x - FORTRESS_CENTER.x), Math.abs(z - FORTRESS_CENTER.z)) < FORTRESS_HALF) return x < FORTRESS_CENTER.x ? ARMY_TAN : ARMY_BLUE;
  return ENEMY_ARMY_COLOR[enemyArmyAt(x, z)];
}

function enemySquad(x: number, z: number, count: number, wanderRadius: number, holdWhile: (() => boolean) | null): SquadSpawn {
  return {
    anchor: new THREE.Vector2(x, z),
    count,
    wanderRadius,
    faction: 'enemy',
    color: armyColorAt(x, z),
    holdWhile,
    antiAir: 1, // one man in every squad has a launcher (a bow for the knights) for your choppers
  };
}

function planSquads(bunkers: Bunker[], holds: HoldFor): SquadSpawn[] {
  const rng = mulberry32(WORLD_SEED + 677);
  const squads: SquadSpawn[] = [];

  for (const bunker of bunkers) {
    const rot = bunker.building.mesh.rotation.y;
    const front = new THREE.Vector2(-Math.sin(rot), -Math.cos(rot));
    squads.push(
      enemySquad(bunker.position.x + front.x * 11, bunker.position.z + front.y * 11, 4 + Math.floor(rng() * 2), 7, () => bunker.alive),
    );
  }

  let attempts = 0;
  let roaming = 0;
  while (roaming < ROAMING_SQUADS && attempts < 500) {
    attempts++;
    const x = randRange(rng, -WORLD_HALF * 0.85, WORLD_HALF * 0.85);
    const z = randRange(rng, -WORLD_HALF * 0.85, WORLD_HALF * 0.85);
    if (distanceToFriendlyBase(x, z) < BUNKER_MIN_DIST_FROM_BASE) continue;
    if (isOccupied(x, z, 15)) continue;
    squads.push(enemySquad(x, z, 5, 22, null));
    roaming++;
  }

  // Garrisons: the airfield and enemy bases are held in force, each mall has a car-park patrol.
  const garrison: Record<Site['kind'], number[][]> = {
    airport: [[-200, 25], [0, 25], [200, 25]],
    mall: [[0, 55]],
    enemyBase: [[-20, 5], [22, 24], [0, 50]],
    fortress: [[-50, -30], [-55, 30], [-30, 75], [-40, -80], [-15, -20], [50, -30], [55, 30], [30, 75], [40, -80], [15, -20]],
  };
  for (const site of SITES) {
    const holdWhile = holds(site);
    for (const [lx, lz] of garrison[site.kind]) {
      const p = siteToWorld(site, lx, lz);
      squads.push(enemySquad(p.x, p.z, site.kind === 'fortress' ? 6 : 5, site.kind === 'mall' || site.kind === 'airport' ? 18 : 12, holdWhile));
    }
  }

  return squads;
}

/** How far out from the middle of a crossroads its surface goes: past the corners, which are rounded off. */
const CROSSING_REACH = ROAD_WIDTH / 2 + 5;

function placeRoads(scene: THREE.Scene, highways: Polyline[]): void {
  // (Where there's a kerb, the tarmac's edge can't crumble.)
  const edge = KNIGHTS || JUNGLE ? undefined : 0.05;
  const material = roadSurface(ROAD_WIDTH, 0.1, edge);
  const crossing = crossingDetail(roadSurface(ROAD_WIDTH, 0.1, edge));
  const crossings: THREE.BufferGeometry[] = [];

  for (const town of TOWNS) {
    for (const road of town.roads) {
      const w = road.alongX ? road.length : ROAD_WIDTH;
      const d = road.alongX ? ROAD_WIDTH : road.length;
      const y = heightAt(road.x, road.z) + 0.06;

      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
      // Metres across it and along it, for the material to paint its lines and wear its edges by.
      const { position, uv } = mesh.geometry.attributes;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, road.alongX ? position.getY(i) : position.getX(i), (road.alongX ? position.getX(i) : position.getY(i)) + road.length / 2);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(road.x, y, road.z);
      mesh.receiveShadow = true;
      scene.add(underfoot(mesh));
    }
    // Where two streets cross, or a highway comes in: one surface over all of them, with its own markings.
    for (const x of town.crossXs) {
      for (const z of town.streetZs) {
        const joined = (side: number) =>
          side * (town.cx - x) > 1 || Math.abs(x - town.cx) < 1 ||
          highways.some((path) => [path[0], path[path.length - 1]].some((end) => Math.abs(end.y - z) < 3 && Math.abs(end.x - (x + side * (ROAD_WIDTH / 2 - 8))) < 3));
        crossings.push(crossingGeometry(x, z, [joined(1), joined(-1), true, true]));
      }
    }
  }
  if (!crossings.length) return;
  const laid = new THREE.Mesh(mergeGeometries(crossings), crossing);
  laid.receiveShadow = true;
  laid.renderOrder = 1; // (over the roads that meet there)
  scene.add(underfoot(laid));
}

/** The surface of a crossroads, just clear of the roads that meet there. `arms`: whether there's one to +x, -x, +z and -z. */
function crossingGeometry(x: number, z: number, arms: boolean[]): THREE.BufferGeometry {
  const cells = 14;
  const geometry = new THREE.PlaneGeometry(CROSSING_REACH * 2, CROSSING_REACH * 2, cells, cells).rotateX(-Math.PI / 2);
  const { position, uv } = geometry.attributes;
  const street = heightAt(x, z);
  const flags = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) {
    const [dx, dz] = [position.getX(i), position.getZ(i)];
    uv.setXY(i, dx, dz);
    position.setXYZ(i, x + dx, Math.max(street, surfaceHeightAt(x + dx, z + dz)) + 0.115, z + dz);
    flags.set(arms.map(Number), i * 4);
  }
  geometry.setAttribute('arms', new THREE.BufferAttribute(flags, 4));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Houses on residential streets; Kenney commercial buildings on each town's high street.
 */
function placeHouses(world: RAPIER.World, scene: THREE.Scene, hitRegistry: HitRegistry, assets: AssetLibrary): Building[] {
  const rng = mulberry32(WORLD_SEED + 7);
  const buildings: Building[] = [];

  for (const town of TOWNS) {
    for (const lot of town.lots) {
      const shop = lot.kind === 'shop';
      if (KNIGHTS) {
        // Villages of thatched cottages; tall town houses and inns on the high street.
        const variant = shop ? 2 + Math.floor(rng() * 2) : Math.floor(rng() * 2);
        const roof = COTTAGE_ROOFS[Math.floor(rng() * COTTAGE_ROOFS.length)];
        const model = buildCottage(variant, roof, SHUTTER_COLORS[Math.floor(rng() * SHUTTER_COLORS.length)]);
        const scale = fitScale(model, lot.facing, 1, MAX_HOUSE_WIDTH, MAX_HOUSE_DEPTH);
        buildings.push(plantBuilding(world, scene, hitRegistry, model, lot.x, lot.z, lot.facing, scale, shop ? 160 : 110, 0x9a8a70));
        continue;
      }
      // A few skyscrapers give each high street a skyline; otherwise regular shop fronts.
      const name = shop
        ? assets.random('commercial', rng, (n) => n.startsWith('building-') && (rng() < 0.15 || !n.includes('skyscraper')))
        : assets.random('house', rng);
      const model = assets.clone(shop ? 'commercial' : 'house', name);
      const yaw = lot.facing + Math.PI; // (the kits' front doors are on their -Z side)
      const scale = fitScale(model, yaw, randRange(rng, BUILDING_SCALE_MIN, BUILDING_SCALE_MAX), MAX_HOUSE_WIDTH, MAX_HOUSE_DEPTH);
      buildings.push(
        plantBuilding(world, scene, hitRegistry, model, lot.x, lot.z, yaw, scale, shop ? 180 : BUILDING_MAX_HEALTH, DEBRIS_COLOR),
      );
    }
  }

  return buildings;
}

/** Street lights along every town street (they topple like trees), and destructible cars parked at the kerb. */
function dressTowns(world: RAPIER.World, scene: THREE.Scene, hitRegistry: HitRegistry, assets: AssetLibrary): { cars: Building[]; lamps: Tree[] } {
  const rng = mulberry32(WORLD_SEED + 19);
  const lights: { x: number; y: number; z: number; yaw: number; scale: number }[] = [];
  const cars: Building[] = [];
  const kerb = ROAD_WIDTH / 2 + 1.5;

  for (const town of TOWNS) {
    // The knights' villages have hay carts by the road instead of cars, and no street lights.
    if (KNIGHTS) {
      for (const lot of town.lots) {
        if (rng() > PARKED_CAR_CHANCE * 0.6) continue;
        const side = lot.z > lot.streetZ ? 1 : -1;
        const x = lot.x + randRange(rng, -6, 6);
        const z = lot.streetZ + side * (ROAD_WIDTH / 2 - 1.6);
        cars.push(plantBuilding(world, scene, hitRegistry, buildHayCart(), x, z, rng() < 0.5 ? Math.PI / 2 : -Math.PI / 2, 1, 26, 0x8a6a3a));
      }
      continue;
    }
    for (const z of town.streetZs) {
      for (let x = town.cx - town.halfLen + 13; x < town.cx + town.halfLen - 6; x += 26) {
        if (town.crossXs.some((cx) => Math.abs(cx - x) < 10)) continue;
        // Lamps alternate sides; the lamp head overhangs the road.
        const side = Math.round((x - town.cx) / 26) % 2 === 0 ? 1 : -1;
        // The Kenney lamp's arm points along its local -Z, so turn it to face across the road.
        lights.push({ x, y: heightAt(x, z + side * kerb), z: z + side * kerb, yaw: side > 0 ? 0 : Math.PI, scale: LIGHT_SCALE });
      }
    }

    for (const lot of town.lots) {
      if (rng() > PARKED_CAR_CHANCE) continue;
      const side = lot.z > lot.streetZ ? 1 : -1;
      const x = lot.x + randRange(rng, -6, 6);
      const z = lot.streetZ + side * (ROAD_WIDTH / 2 - 1.6);
      const heading = rng() < 0.5 ? Math.PI / 2 : -Math.PI / 2; // parallel parked
      const model = assets.clone('car', assets.random('car', rng));
      cars.push(plantBuilding(world, scene, hitRegistry, model, x, z, heading, CAR_SCALE, 26, 0x555555));
    }
  }

  const staticBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const post = assets.clone('prop', 'light-square');
  post.add(streetLight(new THREE.Vector3(0, 0.572, -0.163), 0.95));
  const lamps = byChunk(lights).flatMap((chunk) => toppleInstances(world, scene, hitRegistry, staticBody, post, chunk, LAMP_SIZE));
  return { cars, lamps };
}

/** A tarred wooden power pole, with where on it the wires hang from. It stands at the origin, with its crossarm along X. */
function powerPole(): { pole: THREE.Group; attach: THREE.Vector3[] } {
  const p = new PartBuilder();
  const wood = timber(0x5c4630);
  const iron = ironwork(0x565a5c, 0.7);
  const china = plastic(0x4a2a1c);
  // (It goes on down, as it may stand on a slope.)
  p.add(new THREE.CylinderGeometry(0.12, 0.17, 9.4, 12), wood, 0, 3.9, 0);
  p.add(new THREE.ConeGeometry(0.15, 0.09, 12), iron, 0, 8.64, 0);
  p.add(new THREE.BoxGeometry(2.7, 0.15, 0.12), wood, 0, 8.05, 0.16);
  for (const s of [-1, 1]) p.beam(new THREE.Vector3(s * 0.85, 8.02, 0.2), new THREE.Vector3(0, 7.35, 0.17), 0.045, iron);
  p.add(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 6), iron, 0, 8.05, 0.1, Math.PI / 2);
  const attach = [new THREE.Vector3(-1.2, 8.36, 0.16), new THREE.Vector3(1.2, 8.36, 0.16), new THREE.Vector3(0.42, 8.36, 0.16)];
  for (const at of attach) {
    p.add(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 6), iron, at.x, at.y - 0.18, at.z);
    p.add(new THREE.CylinderGeometry(0.035, 0.065, 0.1, 10), china, at.x, at.y - 0.09, at.z);
    p.add(new THREE.CylinderGeometry(0.045, 0.05, 0.06, 10), china, at.x, at.y - 0.02, at.z);
  }
  // Climbing irons, and the plate with its number on.
  for (let i = 0; i < 9; i++) p.add(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 5), iron, 0, 2.6 + i * 0.5, 0, 0, i % 2 ? 0.5 : -0.5, Math.PI / 2);
  p.add(new THREE.BoxGeometry(0.16, 0.22, 0.02), plastic(0xd9b53a), 0, 1.7, 0.17);
  const pole = new THREE.Group();
  for (const m of p.buildInto(pole)) if (m.material === iron || m.material === china) m.userData.slight = 0.2;
  return { pole, attach };
}

/**
 * Wooden power poles marching along the highways, with sagging wires strung between the ends of
 * their crossarms. Where a pole is left out (a town, a landmark) the line breaks.
 */
function placePowerLines(scene: THREE.Scene, highways: Polyline[]): void {
  const { pole: template, attach } = powerPole();

  const poles: THREE.Matrix4[] = [];
  const wires = new PartBuilder();
  const wireMat = spunThin(new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6 }), 0.022);
  const string = (a: THREE.Matrix4, b: THREE.Matrix4) => {
    for (const p of attach) {
      const from = p.clone().applyMatrix4(a);
      const to = p.clone().applyMatrix4(b);
      const sag = from.distanceTo(to) * 0.035;
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        pts.push(from.clone().lerp(to, t).setY(from.y + (to.y - from.y) * t - sag * 4 * t * (1 - t)));
      }
      wires.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.022, 4), wireMat);
    }
  };

  for (const road of highways) {
    let carried = 0;
    let last: THREE.Matrix4 | null = null;
    for (let i = 1; i < road.length; i++) {
      carried += road[i].distanceTo(road[i - 1]);
      if (carried < POLE_SPACING) continue;
      carried = 0;
      const t = road[Math.min(road.length - 1, i + 1)].clone().sub(road[i - 1]).normalize();
      const x = road[i].x - t.y * POLE_OFFSET;
      const z = road[i].y + t.x * POLE_OFFSET;
      if (isOccupied(x, z, 2) || distanceToFriendlyBase(x, z) < BASE_RADIUS + 10) {
        last = null; // break the line here
        continue;
      }
      const m = placement(x, surfaceHeightAt(x, z), z, Math.atan2(-t.x, -t.y), 1);
      poles.push(m);
      if (last) string(last, m);
      last = m;
    }
  }
  scene.add(instanceTemplate(template, poles));
  wires.buildInto(scene, false, false);
}

/** Trees, drawn as one instanced batch per tree model. */
const FOREST_COUNT = JUNGLE ? 28 : 16;
const FOREST_RADIUS = JUNGLE ? { min: 60, max: 150, gap: 30 } : { min: 55, max: 130, gap: 60 };

/** Patches of woodland in open country, clear of roads, towns, landmarks and bases. */
function planForests(highways: Polyline[], bunkers: Bunker[]): Forest[] {
  const rng = mulberry32(WORLD_SEED + 1447);
  const forests: Forest[] = [];
  for (let attempt = 0; attempt < 3000 && forests.length < FOREST_COUNT; attempt++) {
    const radius = randRange(rng, FOREST_RADIUS.min, FOREST_RADIUS.max);
    const x = randRange(rng, -WORLD_HALF + radius + 40, WORLD_HALF - radius - 40);
    const z = randRange(rng, -WORLD_HALF + radius + 40, WORLD_HALF - radius - 40);
    if (distanceToFriendlyBase(x, z) < BASE_CLEAR_RADIUS + radius) continue;
    if (isOccupied(x, z, radius + 30)) continue;
    if (highways.some((h) => distanceToPolyline(x, z, h) < radius + 12)) continue;
    if (bunkers.some((b) => Math.hypot(b.position.x - x, b.position.z - z) < radius + 20)) continue;
    if (forests.some((f) => Math.hypot(f.x - x, f.z - z) < f.radius + radius + FOREST_RADIUS.gap)) continue;
    forests.push({ x, z, radius });
  }
  return forests;
}

function placeTrees(world: RAPIER.World, scene: THREE.Scene, hitRegistry: HitRegistry, assets: AssetLibrary, highways: Polyline[], bunkers: Bunker[], forests: Forest[], hedges: HedgeSpot[]): Tree[] {
  const rng = mulberry32(WORLD_SEED + 41);
  const group = JUNGLE ? 'jungleTree' : 'tree';
  const names = assets.names(group);
  const [scaleMin, scaleMax] = JUNGLE ? [JUNGLE_TREE_SCALE_MIN, JUNGLE_TREE_SCALE_MAX] : [TREE_SCALE_MIN, TREE_SCALE_MAX];
  const trees: Tree[] = [];
  const placements: { name: string; x: number; y: number; z: number; yaw: number; scale: number }[] = [];

  const gridStep = 55;
  const steps = Math.floor((WORLD_HALF * 2) / gridStep);

  for (let i = 0; i < steps * steps; i++) {
    if (rng() > SCATTER_CHANCE) continue;
    // Most of the trees in farmland are the ones that were left standing in the hedges.
    const kept = hedges.length && rng() < 0.84 ? hedges[Math.floor(rng() * hedges.length)] : null;
    const x = kept ? kept.x : randRange(rng, -WORLD_HALF, WORLD_HALF);
    const z = kept ? kept.z : randRange(rng, -WORLD_HALF, WORLD_HALF);
    if (distanceToFriendlyBase(x, z) < BASE_CLEAR_RADIUS) continue;
    if (isOccupied(x, z, 4)) continue;
    if (highways.some((h) => distanceToPolyline(x, z, h) < HIGHWAY_WIDTH / 2 + 6)) continue;
    if (bunkers.some((b) => Math.hypot(b.position.x - x, b.position.z - z) < 20)) continue;

    // (Nobody plants a conifer in a hedge.)
    const name = names[Math.floor(rng() * (kept ? 3 : names.length))];
    const scale = randRange(rng, scaleMin, scaleMax);
    placements.push({ name, x, y: surfaceHeightAt(x, z), z, yaw: randRange(rng, 0, Math.PI * 2), scale });
  }

  // Forests: trees packed close, thinning out toward a ragged edge.
  for (const f of forests) {
    const count = Math.floor((Math.PI * f.radius * f.radius) / FOREST_AREA_PER_TREE);
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * f.radius;
      const edge = f.radius * (0.82 + 0.18 * Math.sin(a * 5 + f.x));
      if (r > edge) continue;
      const x = f.x + Math.cos(a) * r;
      const z = f.z + Math.sin(a) * r;
      const name = names[Math.floor(rng() * names.length)];
      const scale = randRange(rng, scaleMin, scaleMax) * (1.1 - (0.3 * r) / f.radius);
      placements.push({ name, x, y: surfaceHeightAt(x, z), z, yaw: randRange(rng, 0, Math.PI * 2), scale });
    }
  }

  const staticBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  for (const name of names) {
    trees.push(...toppleInstances(world, scene, hitRegistry, staticBody, assets.template(group, name), placements.filter((p) => p.name === name), TREE_SIZE));
  }

  return trees;
}

/** Metres of hedge to a plant, and how far from the middle of a road one can come. */
const HEDGE_STEP = 2;
const HEDGE_CLEAR = HIGHWAY_WIDTH / 2 + 4.5;

/** Hedges round the fields (see Fields.ts) and along the roads, clear of everywhere that's something else. */
function planHedges(highways: Polyline[], bunkers: Bunker[], forests: Forest[]): HedgeSpot[] {
  const rng = mulberry32(WORLD_SEED + 2311);
  const spots = fieldHedges(HEDGE_STEP);
  for (const road of highways) {
    for (const side of [-1, 1]) {
      const [p1, p2] = [rng() * 6, rng() * 6];
      const tall = 1.1 + rng() * 0.5;
      let d = 0;
      let next = 0;
      for (let i = 1; i < road.length; i++) {
        const [a, b] = [road[i - 1], road[i]];
        const long = a.distanceTo(b);
        const [ux, uz] = [(b.x - a.x) / long, (b.y - a.y) / long];
        for (; next < d + long; next += HEDGE_STEP) {
          if (Math.sin(next * 0.013 + p1) + Math.sin(next * 0.031 + p2) * 0.8 < 0.25 || Math.sin(next * 0.09 + p2) > 0.94) continue;
          const off = side * (HEDGE_CLEAR + 1.4 + 0.5 * Math.sin(next * 0.08 + p1));
          const t = next - d;
          spots.push({ x: a.x + ux * t - uz * off, z: a.y + uz * t + ux * off, yaw: Math.atan2(-uz, ux) + (rng() - 0.5) * 0.25, tall: tall * (0.82 + rng() * 0.36) });
        }
        d += long;
      }
    }
  }
  const edge = WORLD_HALF - 14;
  return spots.filter(
    (s) =>
      Math.abs(s.x) < edge && Math.abs(s.z) < edge &&
      distanceToFriendlyBase(s.x, s.z) > BASE_CLEAR_RADIUS &&
      !isOccupied(s.x, s.z, 9) &&
      !forests.some((f) => Math.hypot(f.x - s.x, f.z - s.z) < f.radius * 0.9) &&
      !bunkers.some((b) => Math.hypot(b.position.x - s.x, b.position.z - s.z) < 55) && // (they need to see the road)
      !highways.some((h) => distanceToPolyline(s.x, s.z, h) < HEDGE_CLEAR),
  );
}

/** Grows the hedges, and the scrub at the edges of the woods and round the feet of the trees. Tanks drive straight through it all. */
function placeHedges(scene: THREE.Scene, hedges: HedgeSpot[], forests: Forest[], trees: Tree[]): void {
  const rng = mulberry32(WORLD_SEED + 2411);
  const [hedge, bush] = ['hedgerow', 'hawthorn'].map((n) => HEDGEROW.find((s) => s.name === n) as Species);
  const put = (spots: { x: number; z: number; m: THREE.Matrix4 }[], species: Species) => {
    for (const chunk of byChunk(spots)) scene.add(instanceSpecies(species, chunk.map((s) => s.m)));
  };
  put(hedges.map((s) => ({ x: s.x, z: s.z, m: placement(s.x, surfaceHeightAt(s.x, s.z) - 0.08, s.z, s.yaw, s.tall) })), hedge);

  const scrub: { x: number; z: number; m: THREE.Matrix4 }[] = [];
  const grow = (x: number, z: number, tall: number) => {
    if (isOccupied(x, z, 3) || isOnRoad(x, z)) return;
    scrub.push({ x, z, m: placement(x, surfaceHeightAt(x, z) - 0.08, z, rng() * Math.PI * 2, tall) });
  };
  for (const f of forests) {
    // (The same ragged edge as the trees have: see placeTrees.)
    for (let i = 0; i < f.radius * 3.4; i++) {
      const a = rng() * Math.PI * 2;
      const r = f.radius * (0.82 + 0.18 * Math.sin(a * 5 + f.x)) * (1.04 - rng() ** 2 * 0.4);
      grow(f.x + Math.cos(a) * r, f.z + Math.sin(a) * r, 1.1 + rng() * 1.9);
    }
  }
  for (const t of trees) {
    if (!t.grows) continue;
    for (let i = Math.floor(rng() * 4); i > 0 && rng() < 0.8; i--) {
      const a = rng() * Math.PI * 2;
      const r = 0.8 + rng() * 2.6;
      grow(t.at.x + Math.cos(a) * r, t.at.z + Math.sin(a) * r, 0.7 + rng() * 1.1);
    }
  }
  put(scrub, bush);
}

const UNDERGROWTH_SCALE_MIN = 9;
const UNDERGROWTH_SCALE_MAX = 16;
/** Forest floor area per bush or bamboo clump, in square metres. */
const UNDERGROWTH_AREA = 80;
const UNDERGROWTH_SCATTER = 3500;

/**
 * Jungle floor: bushes, ferns and bamboo under the trees and dotted over open ground. Purely for
 * looks (tanks drive straight through), drawn as one instanced batch per plant.
 */
function placeUndergrowth(scene: THREE.Scene, assets: AssetLibrary, highways: Polyline[], bunkers: Bunker[], forests: Forest[]): void {
  const rng = mulberry32(WORLD_SEED + 1553);
  const names = assets.names('undergrowth');
  const spots = new Map<string, { x: number; z: number; m: THREE.Matrix4 }[]>(names.map((n) => [n, []]));
  const plant = (x: number, z: number) => {
    if (distanceToFriendlyBase(x, z) < BASE_CLEAR_RADIUS) return;
    if (isOccupied(x, z, 2)) return;
    if (highways.some((h) => distanceToPolyline(x, z, h) < HIGHWAY_WIDTH / 2 + 2)) return;
    if (bunkers.some((b) => Math.hypot(b.position.x - x, b.position.z - z) < 14)) return;
    const name = names[Math.floor(rng() * names.length)];
    const scale = randRange(rng, UNDERGROWTH_SCALE_MIN, UNDERGROWTH_SCALE_MAX);
    spots.get(name)?.push({ x, z, m: placement(x, surfaceHeightAt(x, z), z, rng() * Math.PI * 2, scale) });
  };

  for (const f of forests) {
    const count = Math.floor((Math.PI * f.radius * f.radius) / UNDERGROWTH_AREA);
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * f.radius * 1.1;
      plant(f.x + Math.cos(a) * r, f.z + Math.sin(a) * r);
    }
  }
  for (let i = 0; i < UNDERGROWTH_SCATTER; i++) {
    plant(randRange(rng, -WORLD_HALF, WORLD_HALF), randRange(rng, -WORLD_HALF, WORLD_HALF));
  }

  for (const [name, placements] of spots) scene.add(instanceTemplate(assets.template('undergrowth', name), placements.map((p) => p.m)));
}

/** Side of the square map chunks that instanced scenery is split into. */
const CHUNK_SIZE = 400;

/**
 * Splits placements into map chunks, one instanced batch each, so the renderer can skip the
 * batches that are behind the camera or out past the fog (a batch is culled as a whole).
 */
function byChunk<T extends { x: number; z: number }>(items: T[]): T[][] {
  const chunks = new Map<string, T[]>();
  for (const item of items) {
    const key = `${Math.floor(item.x / CHUNK_SIZE)},${Math.floor(item.z / CHUNK_SIZE)}`;
    const chunk = chunks.get(key);
    if (chunk) chunk.push(item);
    else chunks.set(key, [item]);
  }
  return [...chunks.values()];
}


function placeEnemySpawns(holds: HoldFor): EnemySpawnPoint[] {
  const rng = mulberry32(WORLD_SEED + 97);
  const spawns: EnemySpawnPoint[] = [];
  if (ZOMBIES) return spawns; // the zombies are the only enemy
  let attempts = 0;

  while (spawns.length < MAX_ENEMIES && attempts < 500) {
    attempts++;
    const x = randRange(rng, -WORLD_HALF * 0.85, WORLD_HALF * 0.85);
    const z = randRange(rng, -WORLD_HALF * 0.85, WORLD_HALF * 0.85);
    if (distanceToFriendlyBase(x, z) < ENEMY_MIN_DIST_FROM_BASE) continue;
    if (isOccupied(x, z, 10)) continue;
    if (spawns.some((s) => Math.hypot(x - s.x, z - s.z) < ENEMY_MIN_DIST_APART)) continue;

    spawns.push({
      x,
      z,
      patrolCenter: new THREE.Vector3(x, 0, z),
      patrolRadius: randRange(rng, 60, 120),
      facing: randRange(rng, 0, Math.PI * 2),
      color: armyColorAt(x, z),
      // Keep aircraft in the open roaming patrols rather than placing them inside landmark guards.
      helicopter: spawns.length % 4 === 3,
      holdWhile: null,
    });
  }

  // Extra tanks guarding the landmarks (on top of the roaming ones).
  for (const site of SITES) {
    const half = siteLocalHalf(site);
    const spots: Record<Site['kind'], number[][]> = {
      airport: [[-120, 20], [120, 20]],
      mall: [[0, half.z + 30]],
      enemyBase: [[0, half.z + 28], [half.x + 25, 0]],
      fortress: [[-45, 10], [-50, -45], [-20, 55], [45, 10], [50, -45], [20, 55]],
    };
    const radius: Record<Site['kind'], number> = { airport: 120, mall: 50, enemyBase: 60, fortress: 30 };
    const holdWhile = holds(site);
    for (const [lx, lz] of spots[site.kind]) {
      const p = siteToWorld(site, lx, lz);
      spawns.push({
        x: p.x,
        z: p.z,
        patrolCenter: new THREE.Vector3(p.x, 0, p.z),
        patrolRadius: radius[site.kind],
        facing: rng() * Math.PI * 2,
        color: armyColorAt(p.x, p.z),
        helicopter: false,
        holdWhile,
      });
    }
  }

  return spawns;
}

// ---------- the red army (on the player's side) ----------

/** How far outside each town's footprint the red army patrols and camps. */
const RED_PERIMETER = 22;

/** The corners of a loop just outside a town, in driving order. */
function townLoop(town: (typeof TOWNS)[number]): THREE.Vector3[] {
  const x0 = town.minX - RED_PERIMETER;
  const x1 = town.maxX + RED_PERIMETER;
  const z0 = town.minZ - RED_PERIMETER;
  const z1 = town.maxZ + RED_PERIMETER;
  return [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ].map(([x, z]) => new THREE.Vector3(x, heightAt(x, z), z));
}

/** One red tank circles each town. */
function planRedRoutes(): THREE.Vector3[][] {
  return TOWNS.map(townLoop);
}

/** A red squad camps at one corner of every town. */
function planRedSquads(): SquadSpawn[] {
  const rng = mulberry32(WORLD_SEED + 1201);
  return TOWNS.map((town) => {
    const corner = townLoop(town)[Math.floor(rng() * 4)];
    return {
      anchor: new THREE.Vector2(corner.x, corner.z),
      count: 5,
      wanderRadius: 14,
      faction: 'player' as const,
      color: ARMY_RED,
      holdWhile: null,
    };
  });
}
