import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { fieldMap, fieldTint } from './Fields';
import { createNoise2D } from 'simplex-noise';
import { mulberry32 } from '../utils/rng';
import { PRISON } from '../core/config';
import { TOWNS, distanceToTown } from './TownPlan';
import { SITES, LAKES, lakeReach, distanceToSite } from './Landmarks';
import { inMoat, moatDig, moatLevelling, MOAT_DEPTH, MOAT_WATER_DROP } from './MoatShape';
import {
  WORLD_SIZE,
  TERRAIN_SEGMENTS,
  TERRAIN_HEIGHT,
  WORLD_SEED,
  FRIENDLY_BASES,
  BASE_RADIUS,
  JUNGLE,
  KNIGHTS,
  ZOMBIES,
} from '../core/config';
import { CHRISTMAS } from '../core/season';
import type { Spot } from '../look/Meadow';
import { groundDetail } from '../look/shader';

const noise2D = createNoise2D(mulberry32(WORLD_SEED));

function fbm(x: number, z: number): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let max = 0;
  for (let i = 0; i < 4; i++) {
    sum += noise2D(x * freq, z * freq) * amp;
    max += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / max;
}

function rawHeight(x: number, z: number): number {
  const scale = 1 / 650;
  return fbm(x * scale, z * scale) * TERRAIN_HEIGHT;
}

const TOWN_BLEND = 70;
const SITE_BLEND = 90;
const LAKE_DEPTH = 6;
const SHORE_BLEND = 40;
const BASE_FLAT_RADIUS = BASE_RADIUS + 35;
const BASE_BLEND = 70;
const townHeights = TOWNS.map((t) => rawHeight(t.cx, t.cz));
const baseHeights = FRIENDLY_BASES.map((b) => rawHeight(b.x, b.z));
const siteHeights = SITES.map((s) => rawHeight(s.cx, s.cz));
const fortressHeight = siteHeights[SITES.findIndex((s) => s.kind === 'fortress')] ?? 0;
/** The moat's water surface: a little below the Fortress's ground. */
export const MOAT_LEVEL = fortressHeight - MOAT_WATER_DROP;

/** Lake surface heights: a little below the lowest ground around each lake so water never spills. */
export const LAKE_LEVELS = LAKES.map((l) => {
  let lowest = rawHeight(l.cx, l.cz);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    lowest = Math.min(lowest, rawHeight(l.cx + Math.cos(a) * (l.radius + 25), l.cz + Math.sin(a) * (l.radius + 25)));
  }
  return lowest - 0.8;
});

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

interface JumpHill {
  x: number;
  z: number;
  height: number;
  spread: number;
}

/** How far a hill's slope reaches past its middle, in multiples of its spread (beyond that it adds under 4% of its height). */
const HILL_REACH = 2.6;

/**
 * Broad, steep-sided natural mounds seeded per mission, placed clear of bases, towns, sites and
 * lakes. The clearance is measured from the edge of each town and site (not its middle, which
 * let hills rise through the airport's runways) and allows for the hill's own slopes.
 */
const JUMP_HILLS: JumpHill[] = (() => {
  const rng = mulberry32(WORLD_SEED ^ 0x4a554d50);
  const hills: JumpHill[] = [];
  for (let tries = 0; tries < 3000 && hills.length < 28; tries++) {
    const x = (rng() * 2 - 1) * (WORLD_SIZE / 2 - 220);
    const z = (rng() * 2 - 1) * (WORLD_SIZE / 2 - 220);
    const height = 11 + rng() * 7;
    const spread = 32 + rng() * 15;
    const reach = spread * HILL_REACH + 15;
    if (FRIENDLY_BASES.some((b) => Math.hypot(x - b.x, z - b.z) < 240)) continue;
    if (TOWNS.some((t) => distanceToTown(t, x, z) < reach)) continue;
    if (SITES.some((s) => distanceToSite(s, x, z) < reach)) continue;
    if (LAKES.some((l) => Math.hypot(x - l.cx, z - l.cz) < l.radius + 110)) continue;
    if (hills.some((h) => Math.hypot(x - h.x, z - h.z) < 150)) continue;
    hills.push({ x, z, height, spread });
  }
  return hills;
})();

/** World-space terrain height (meters) at (x, z): flattened under towns/sites/base, carved for lakes. */
export function heightAt(x: number, z: number): number {
  if (PRISON) return 0; // the bonus prison level is flat (its own ground; see src/prison)
  let h = rawHeight(x, z);

  for (let i = 0; i < TOWNS.length; i++) {
    const d = distanceToTown(TOWNS[i], x, z);
    if (d < TOWN_BLEND) {
      const s = smoothstep(d / TOWN_BLEND);
      h = townHeights[i] * (1 - s) + h * s;
    }
  }

  for (let i = 0; i < SITES.length; i++) {
    const d = distanceToSite(SITES[i], x, z);
    if (d < SITE_BLEND) {
      const s = smoothstep(d / SITE_BLEND);
      h = siteHeights[i] * (1 - s) + h * s;
    }
  }

  // The moat round the Fortress: the ground levelled to the Fortress's, with the channel dug out.
  const level = moatLevelling(x, z);
  if (level > 0) h = fortressHeight * level + h * (1 - level);
  const dig = moatDig(x, z);
  if (dig > 0) h -= MOAT_DEPTH * dig;

  for (let i = 0; i < LAKES.length; i++) {
    const lake = LAKES[i];
    const level = LAKE_LEVELS[i];
    const d = Math.hypot(x - lake.cx, z - lake.cz);
    if (d > lake.radius + SHORE_BLEND) continue;
    const beach = level + 0.3;
    const reach = lakeReach(lake, Math.atan2(z - lake.cz, x - lake.cx));
    if (d < reach) {
      const t = d / reach;
      h = beach - (LAKE_DEPTH + 0.3) * (1 - t * t);
    } else if (d < reach + SHORE_BLEND) {
      const s = smoothstep((d - reach) / SHORE_BLEND);
      h = beach * (1 - s) + Math.max(h, beach) * s;
    }
  }

  // Family bases sit on a dead-level plateau (pad, wall, towers and keepsake), then blend out.
  for (let i = 0; i < FRIENDLY_BASES.length; i++) {
    const base = FRIENDLY_BASES[i];
    const d = Math.hypot(x - base.x, z - base.z);
    if (d < BASE_FLAT_RADIUS + BASE_BLEND) {
      const s = smoothstep(Math.max(0, d - BASE_FLAT_RADIUS) / BASE_BLEND);
      h = baseHeights[i] * (1 - s) + h * s;
    }
  }

  // Rounded but pronounced terrain shoulders give fast vehicles natural launch slopes (flattened
  // out near the moat, where they'd hide it).
  const hillScale = 1 - level;
  for (const hill of JUMP_HILLS) {
    if (hillScale <= 0) break;
    const d = Math.hypot(x - hill.x, z - hill.z);
    h += hill.height * hillScale * Math.exp(-(d * d) / (2 * hill.spread * hill.spread));
  }

  return h;
}

/** How deep the water is at (x, z) (0 when dry). */
export function waterDepthAt(x: number, z: number): number {
  if (PRISON) return 0;
  if (inMoat(x, z)) return Math.max(0, MOAT_LEVEL - heightAt(x, z));
  for (let i = 0; i < LAKES.length; i++) {
    const lake = LAKES[i];
    if (Math.hypot(x - lake.cx, z - lake.cz) < lake.radius + 2) {
      return Math.max(0, LAKE_LEVELS[i] - heightAt(x, z));
    }
  }
  return 0;
}

/** True when a world point is below a lake's surface (e.g. a shell landing in the shallows). */
export function isUnderwater(x: number, y: number, z: number): boolean {
  if (inMoat(x, z) && y < MOAT_LEVEL + 0.05) return true;
  for (let i = 0; i < LAKES.length; i++) {
    const lake = LAKES[i];
    if (Math.hypot(x - lake.cx, z - lake.cz) < lake.radius + 2 && y < LAKE_LEVELS[i] + 0.05) return true;
  }
  return false;
}

/** 0 = dry land, 1 = sandy shore, 2 = lake bed. Used to tint the terrain. */
function shoreKind(x: number, z: number): number {
  if (inMoat(x, z)) return 2;
  if (inMoat(x, z, 5)) return 1; // a sandy bank round the moat
  for (const lake of LAKES) {
    const d = Math.hypot(x - lake.cx, z - lake.cz);
    if (d < lake.radius && d < lakeReach(lake, Math.atan2(z - lake.cz, x - lake.cx)) - 1) return 2; // (its banks are built separately: see lakeside.ts)
  }
  return 0;
}

let gridHeights: Float32Array | null = null;
const CELL = WORLD_SIZE / TERRAIN_SEGMENTS;

function gridHeight(ix: number, iz: number): number {
  if (!gridHeights) {
    const n = TERRAIN_SEGMENTS + 1;
    gridHeights = new Float32Array(n * n);
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) gridHeights[x + z * n] = heightAt(-WORLD_SIZE / 2 + x * CELL, -WORLD_SIZE / 2 + z * CELL);
    }
  }
  return gridHeights[ix + iz * (TERRAIN_SEGMENTS + 1)];
}

/**
 * Height of the rendered terrain mesh at (x, z): heightAt sampled on the mesh grid and
 * interpolated across the same two triangles per cell that THREE.PlaneGeometry uses.
 */
export function surfaceHeightAt(x: number, z: number): number {
  if (PRISON) return 0;
  const fx = Math.min(Math.max((x + WORLD_SIZE / 2) / CELL, 0), TERRAIN_SEGMENTS - 1e-6);
  const fz = Math.min(Math.max((z + WORLD_SIZE / 2) / CELL, 0), TERRAIN_SEGMENTS - 1e-6);
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const u = fx - ix;
  const v = fz - iz;
  const ha = gridHeight(ix, iz);
  const hb = gridHeight(ix, iz + 1);
  const hc = gridHeight(ix + 1, iz + 1);
  const hd = gridHeight(ix + 1, iz);
  if (u + v <= 1) return ha + (hd - ha) * u + (hb - ha) * v;
  return hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
}

export interface TerrainBuild {
  mesh: THREE.Mesh;
  colliderDesc: RAPIER.ColliderDesc;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

// At Christmas it's all under snow, with the lie of the land in the blues of the hollows.
const pick = (day: string, jungle: string, knights: string, zombies: string, snow: string) => new THREE.Color(CHRISTMAS ? snow : JUNGLE ? jungle : KNIGHTS ? knights : ZOMBIES ? zombies : day);
// Olive, as grass is, and lighter than the army-green plastic. The jungle's is deeper and muddier,
// the knights' meadows are lush, and on the zombie mission it's gone dull and dry.
const grass = pick('#76894d', '#62793a', '#728c4a', '#737e52', '#dbe5ee');
const grassHigh = pick('#858f56', '#79863f', '#83924f', '#7e855a', '#eaf0f5');
const grassLow = pick('#677d45', '#546f35', '#658042', '#66724c', '#c3d2e2');
// (Still greener than it's red, or the ground takes it for bare earth: see `grassy` in shader.ts.)
const high = pick('#889457', '#7d6440', '#889353', '#7d8758', '#f2f5f8');
const sand = pick('#c8b88b', '#ab966a', '#c4b588', '#ada07e', '#c9d2d8');
const lakeBed = pick('#5c5a3f', '#48452a', '#5a5b3e', '#4f4b3f', '#7f9098');
/** The colour of open ground by its height: about half of it is below 0 m, so the hollows get their own shade. */
const STOPS: [number, THREE.Color][] = [
  [-TERRAIN_HEIGHT * 0.65, grassLow],
  [0, grass],
  [TERRAIN_HEIGHT * 0.45, grassHigh],
  [TERRAIN_HEIGHT * 0.9, high],
];

function groundColor(h: number, shore: number, out: THREE.Color): THREE.Color {
  if (shore) return out.copy(shore === 1 ? sand : lakeBed);
  let k = 1;
  while (k < STOPS.length - 1 && h > STOPS[k][0]) k++;
  const [h0, c0] = STOPS[k - 1];
  const [h1, c1] = STOPS[k];
  return out.copy(c0).lerp(c1, clamp01((h - h0) / (h1 - h0)));
}

/** What grass there is at a spot in open country (see Meadow): none on the beaches. The rest is up to what's been built there. */
export function layTurf(x: number, z: number, out: Spot): void {
  out.y = surfaceHeightAt(x, z);
  const shore = shoreKind(x, z);
  out.grow = shore || LAKES.some((l) => Math.hypot(x - l.cx, z - l.cz) < lakeReach(l, Math.atan2(z - l.cz, x - l.cx)) + 1.2) ? 0 : 1;
  groundColor(out.y, shore, out.color);
  if (!JUNGLE) fieldTint(x, z, out.color);
}

export function buildTerrain(): TerrainBuild {
  const segments = TERRAIN_SEGMENTS;
  const geometry = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const tmp = new THREE.Color();

  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const h = heightAt(x, z);
    position.setY(i, h);

    groundColor(h, shoreKind(x, z), tmp);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 0,
  });
  if (!JUNGLE && !CHRISTMAS) {
    material.map = fieldMap();
    material.color.setScalar(255 / 127);
  }
  groundDetail(material, CHRISTMAS ? 'snow' : 'grass');

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  mesh.renderOrder = -1; // (roads and banks fade into it at their edges)

  // Rapier heightfield: centered on the origin, column-major, rows run along Z and columns along X.
  const rows = segments;
  const cols = segments;
  const heights = new Float32Array((rows + 1) * (cols + 1));
  for (let col = 0; col <= cols; col++) {
    for (let row = 0; row <= rows; row++) {
      const x = (col / cols - 0.5) * WORLD_SIZE;
      const z = (row / rows - 0.5) * WORLD_SIZE;
      heights[row + col * (rows + 1)] = heightAt(x, z);
    }
  }

  const colliderDesc = RAPIER.ColliderDesc.heightfield(rows, cols, heights, {
    x: WORLD_SIZE,
    y: 1,
    z: WORLD_SIZE,
  });

  return { mesh, colliderDesc };
}
