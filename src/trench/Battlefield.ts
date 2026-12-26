import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PartBuilder, grainOf, sack, tubeX, tubeZ } from '../utils/modelKit';
import { plastic, shade } from '../utils/plastic';
import { WATER_GROUPS } from '../prison/groups';
import type { Solids } from '../jungle/Props';
import { mulberry32 } from '../utils/rng';
import { createFigureMesh, plainFigure } from '../entities/Soldier';
import { CHRISTMAS } from '../core/season';
import { christmasTree, festiveMesh, lightString, presents, put, snowman, v3, type Parts } from '../look/festive';
import { frost, SLUSH, SNOW } from '../look/ground';
import type { Spot as Turf } from '../look/Meadow';
import { agedDetail, dusted, groundDetail } from '../look/shader';
import { addShelter } from '../look/Snowfall';
import { waterMaterial, waterMesh } from '../look/water';
import { fieldGun, gunPit, machineGun } from './Guns';
import { ironwork, timber } from '../look/aged';
import { ridgeTent, stretcher } from '../world/tent';
import {
  AID_POST, AMMO_DUMP, BANK, CELL, DEPTH, DUGOUTS, ENEMY_GUN, ENTRANCES, FRONT, GUN, HOLES, MG_STEP, NESTS, NX, NZ, RACK_STEP, SCENERY_HALF, SIDE_WALL, STEP_H, STEP_HALF,
  STUMPS, WRECK, Z0, Z_HALF, breaches, grounded, heightAt, heights, ladders, levelAt, onto, outline, rooms, runs, stepTop, steps, wallAt, wallGone, wires, zoneOf, type Spot, type Step,
} from './Plan';

/*
 * Builds the trench level from the plan (Plan.ts): the ground as a mesh and the same shape to walk
 * on, then everything that's nailed, stacked and strung up on it. All of it goes into a few
 * dozen meshes, a patch of the map each, with the colours in the vertices, so what's behind you
 * isn't drawn and what is takes one draw call a patch.
 */

const lerp = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;
const clamp = THREE.MathUtils.clamp;
const color = (hex: number) => new THREE.Color(hex);

const WOOD = 0x86694c;
const WOOD_DARK = 0x574534;
const OLD_WOOD = 0x7a6a58;
const SANDBAG = 0xa89a7c;
const IRON = 0x80827e;
const RUST = 0x79543c;
const WIRE = 0x4a423c;

// ---------- the ground ----------

/** The ground's drawn in blocks of this many grid cells: smooth ones as a few big triangles, the rest cell by cell. */
const BLOCK = 4;
/** Patches of the map, in blocks. */
const PATCH_X = 25;
const PATCH_Z = 19;

const hash = (x: number, z: number): number => {
  const n = Math.sin(x * 41.3 + z * 289.1) * 23758.5453;
  return n - Math.floor(n);
};

const MUD = color(CHRISTMAS ? 0x5d5247 : 0x4d4234);
const DRY = color(CHRISTMAS ? 0x7d7365 : 0x6b5f4e);
const WET = color(CHRISTMAS ? 0x3f3933 : 0x2f2820);
const CLAY = color(0x584b3b);
const FLOOR = color(CHRISTMAS ? 0x6d675f : 0x3f3627);
const GRASS = color(CHRISTMAS ? SNOW : 0x5b6b3c);
const TUFTS = color(CHRISTMAS ? SLUSH : 0x646442);
const SNOWY = color(SNOW);

function groundColor(x: number, z: number, y: number, up: number, out: THREE.Color): THREE.Color {
  const d = wallAt(x, z);
  const flat = levelAt(x, z);
  const below = y - flat;
  const n = hash(Math.round(x * 2), Math.round(z * 2)) - 0.5;
  // Grass behind the lines, thinning out into churned mud toward them.
  const open = 1 - smooth(Math.abs(z), FRONT + 4, FRONT + 15);
  const muddy = clamp(Math.max(open, 1 - smooth(d, 1.2, 3.8)) + n * 0.25, 0, 1);
  out.copy(GRASS).lerp(TUFTS, clamp(muddy * 0.8 + n * 0.5, 0, 1)).lerp(MUD, smooth(muddy, 0.35, 0.8));
  if (d < 0.6) {
    out.lerp(CLAY, smooth(d, 0, 0.35)).lerp(FLOOR, 1 - smooth(d, -0.3, 0.1));
  } else {
    out.lerp(DRY, smooth(below, 0.06, 0.32) * 0.75).lerp(WET, smooth(-below, 0.25, 1.5) * 0.8);
  }
  // Snow that's settled out in the open, blown thin and shelled through.
  if (CHRISTMAS && d > 0.35 && muddy > 0.2) out.lerp(SNOWY, clamp(smooth(up, 0.86, 0.97) * (0.86 - smooth(-below, 0.5, 1.7) * 0.5 + n * 0.5), 0, 0.92));
  // Less light gets down to the bottom of anything.
  return out.multiplyScalar((1 + n * 0.1) * lerp(1, 0.58, smooth(-below, 0.15, 1.9)));
}

/** Where there's grass: behind the lines, and in dying tufts on what's left of no man's land (see Meadow). */
export function layTrenchTurf(x: number, z: number, out: Turf): void {
  out.y = heightAt(x, z);
  const n = hash(Math.round(x * 2), Math.round(z * 2));
  const open = 1 - smooth(Math.abs(z), FRONT + 4, FRONT + 15);
  const muddy = clamp(Math.max(open, 1 - smooth(wallAt(x, z), 1.2, 3.8)) + (n - 0.5) * 0.25, 0, 1);
  const patch = Math.sin(x * 0.31 + Math.sin(z * 0.23) * 2) * Math.sin(z * 0.27 + Math.sin(x * 0.19) * 2);
  const hollow = out.y - levelAt(x, z) < -0.2;
  out.grow = wallAt(x, z) < 1 || hollow ? 0 : Math.max(1 - muddy * 1.3, patch > 0.5 ? 0.3 : 0);
  out.color.copy(GRASS).lerp(TUFTS, muddy);
}

/** Water stands in the bottoms of the deepest shell holes, each up to its own level. */
const POOLS = HOLES.filter((h, i) => h.r > 4 && i % 5 < 3 && zoneOf(h.x, h.z) === 2).map((h) => ({ x: h.x, z: h.z, r: h.r * 0.8, top: heightAt(h.x, h.z) + h.deep * 0.24 }));

function buildGround(scene: THREE.Scene, world: RAPIER.World): void {
  const h = (i: number, j: number) => heights[clamp(j, 0, NZ - 1) * NX + clamp(i, 0, NX - 1)];
  const bx = Math.floor((NX - 1) / BLOCK);
  const bz = Math.floor((NZ - 1) / BLOCK);
  // Which blocks aren't near enough flat to do with big triangles.
  const fine = new Uint8Array(bx * bz);
  for (let b = 0; b < bz; b++) {
    for (let a = 0; a < bx; a++) {
      const i = a * BLOCK;
      const j = b * BLOCK;
      const x = i * CELL - SCENERY_HALF;
      const slack = Math.abs(x) > SIDE_WALL + 6 ? 0.14 : 0.035;
      let off = 0;
      for (let v = 0; v <= BLOCK; v++) {
        for (let u = 0; u <= BLOCK; u++) {
          const flat = lerp(lerp(h(i, j), h(i + BLOCK, j), u / BLOCK), lerp(h(i, j + BLOCK), h(i + BLOCK, j + BLOCK), u / BLOCK), v / BLOCK);
          off = Math.max(off, Math.abs(h(i + u, j + v) - flat));
        }
      }
      fine[b * bx + a] = off > slack ? 1 : 0;
    }
  }
  const isFine = (a: number, b: number) => a >= 0 && b >= 0 && a < bx && b < bz && fine[b * bx + a] === 1;
  const material = groundDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 }), 'mud', 0.7);
  if (CHRISTMAS) dusted(material, true);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const tint = new THREE.Color();
  for (let pz = 0; pz < bz; pz += PATCH_Z) {
    for (let px = 0; px < bx; px += PATCH_X) {
      const positions: number[] = [];
      const normals: number[] = [];
      const colors: number[] = [];
      const index: number[] = [];
      const known = new Map<number, number>();
      const vertex = (i: number, j: number): number => {
        const key = j * NX + i;
        let v = known.get(key);
        if (v !== undefined) return v;
        v = positions.length / 3;
        known.set(key, v);
        const x = i * CELL - SCENERY_HALF;
        const z = j * CELL + Z0;
        const nx = (h(i - 1, j) - h(i + 1, j)) / (CELL * 2);
        const nz = (h(i, j - 1) - h(i, j + 1)) / (CELL * 2);
        const l = Math.hypot(nx, 1, nz);
        positions.push(x, h(i, j), z);
        normals.push(nx / l, 1 / l, nz / l);
        groundColor(x, z, h(i, j), 1 / l, tint);
        // The mud's darker for a hand or two above the water in a hole, and under it.
        for (const p of POOLS) if (Math.hypot(x - p.x, z - p.z) < p.r) tint.multiplyScalar(lerp(0.42, 1, smooth(h(i, j) - p.top, 0.04, 0.34)));
        colors.push(tint.r, tint.g, tint.b);
        return v;
      };
      for (let b = pz; b < Math.min(bz, pz + PATCH_Z); b++) {
        for (let a = px; a < Math.min(bx, px + PATCH_X); a++) {
          const i = a * BLOCK;
          const j = b * BLOCK;
          if (fine[b * bx + a]) {
            for (let v = 0; v < BLOCK; v++) {
              for (let u = 0; u < BLOCK; u++) {
                const [p, q, r, s] = [vertex(i + u, j + v), vertex(i + u + 1, j + v), vertex(i + u, j + v + 1), vertex(i + u + 1, j + v + 1)];
                // Split each cell along whichever diagonal follows the ground better.
                if (Math.abs(positions[p * 3 + 1] - positions[s * 3 + 1]) < Math.abs(positions[q * 3 + 1] - positions[r * 3 + 1])) index.push(p, r, s, p, s, q);
                else index.push(p, r, q, q, r, s);
              }
            }
            continue;
          }
          // A fan round the middle, with an extra corner wherever a finer neighbour has one, so there are no cracks.
          const rim: number[] = [];
          const edge = (i0: number, j0: number, di: number, dj: number, detailed: boolean) => {
            for (let k = 0; k < BLOCK; k += detailed ? 1 : BLOCK) rim.push(vertex(i0 + di * k, j0 + dj * k));
          };
          edge(i, j, 0, 1, isFine(a - 1, b));
          edge(i, j + BLOCK, 1, 0, isFine(a, b + 1));
          edge(i + BLOCK, j + BLOCK, 0, -1, isFine(a + 1, b));
          edge(i + BLOCK, j, -1, 0, isFine(a, b - 1));
          const mid = vertex(i + BLOCK / 2, j + BLOCK / 2);
          rim.forEach((v, k) => index.push(mid, v, rim[(k + 1) % rim.length]));
        }
      }
      const geo = new THREE.BufferGeometry();
      const at = new Float32Array(positions);
      const order = new Uint32Array(index);
      geo.setAttribute('position', new THREE.BufferAttribute(at, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setIndex(new THREE.BufferAttribute(order, 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      scene.add(mesh);
      const x0 = px * BLOCK * CELL - SCENERY_HALF;
      if (x0 < SIDE_WALL + 2 && x0 + PATCH_X * BLOCK * CELL > -SIDE_WALL - 2) world.createCollider(RAPIER.ColliderDesc.trimesh(at, order), body);
    }
  }
  // Beyond the edges it just carries on, out into the haze.
  const beyond: number[] = [];
  const quad = (x0: number, z0: number, x1: number, z1: number) => {
    const y = (x: number, z: number) => heightAt(clamp(x, -SCENERY_HALF, SCENERY_HALF), clamp(z, Z0, -Z0));
    const p = [[x0, z0], [x0, z1], [x1, z0], [x1, z0], [x0, z1], [x1, z1]];
    for (const [x, z] of p) beyond.push(x, y(x, z), z);
  };
  const OUT = 340;
  for (let z = Z0; z < -Z0; z += 4) for (const s of [-1, 1]) quad(Math.min(s * SCENERY_HALF, s * OUT), z, Math.max(s * SCENERY_HALF, s * OUT), z + 4);
  for (let x = -SCENERY_HALF; x < SCENERY_HALF; x += 4) for (const s of [-1, 1]) quad(x, Math.min(-s * Z0, s * OUT), x + 4, Math.max(-s * Z0, s * OUT));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) quad(Math.min(sx * SCENERY_HALF, sx * OUT), Math.min(-sz * Z0, sz * OUT), Math.max(sx * SCENERY_HALF, sx * OUT), Math.max(-sz * Z0, sz * OUT));
  const far = new THREE.BufferGeometry();
  far.setAttribute('position', new THREE.Float32BufferAttribute(beyond, 3));
  far.computeVertexNormals();
  scene.add(new THREE.Mesh(far, new THREE.MeshStandardMaterial({ color: GRASS.clone(), roughness: 1 })));
}

// ---------- putting things on it ----------

const pose = new THREE.Object3D();
/** A matrix for something at (x, y, z), turned and stretched. */
function place(x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  pose.position.set(x, y, z);
  pose.rotation.set(rx, ry, rz, 'YXZ');
  pose.scale.set(sx, sy, sz);
  pose.updateMatrix();
  return pose.matrix;
}

interface Pile {
  position: number[];
  normal: number[];
  color: number[];
  uv: number[];
}

/** What a part's made of, which is what it's drawn as. */
type Fabric = 'wood' | 'bark' | 'sack' | 'iron' | 'plain';
const FABRICS: Record<Fabric, () => THREE.MeshStandardMaterial> = {
  wood: () => agedDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { timber: true }),
  bark: () => agedDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { bark: true }),
  sack: () => agedDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), { cloth: 90 }),
  iron: () => agedDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }), { metal: 1 }),
  plain: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }),
};

/** Collects thousands of small coloured parts into a mesh for each patch of the map and each fabric. */
class Dressing {
  private readonly piles = new Map<string, Pile>();
  /** The same patches of sandbags, but with plainer bags in, to draw from further off (see `viewers.ts`). */
  private readonly plainer = new Map<string, Pile>();
  private readonly flat = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  private count = 0;
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Matrix3();
  private readonly tint = new THREE.Color();

  /**
   * Adds a shape. `ground` is the level of the ground there: what's below it is in the shade.
   * Anything with texture coordinates of its own (in metres) keeps them; wood gets its grain.
   */
  add(geo: THREE.BufferGeometry, hex: number, m: THREE.Matrix4, ground?: number, fabric: Fabric = FABRIC_OF.get(geo) ?? 'wood'): void {
    this.heap(this.piles, geo, hex, m, ground, fabric);
    if (fabric === 'sack') this.heap(this.plainer, geo === BAG ? PLAIN_BAG : geo, hex, m, ground, fabric);
  }

  private heap(piles: Map<string, Pile>, geo: THREE.BufferGeometry, hex: number, m: THREE.Matrix4, ground: number | undefined, fabric: Fabric): void {
    let raw = this.flat.get(geo);
    if (!raw) this.flat.set(geo, (raw = geo.index ? geo.toNonIndexed() : geo));
    const p = raw.attributes.position.array;
    const n = raw.attributes.normal.array;
    const e = m.elements;
    const key = `${fabric},${Math.floor((e[12] + SCENERY_HALF) / 50)},${Math.floor((e[14] - Z0) / 38)}`;
    let pile = piles.get(key);
    if (!pile) piles.set(key, (pile = { position: [], normal: [], color: [], uv: [] }));
    this.turn.getNormalMatrix(m);
    const { r, g, b } = this.tint.set(hex);
    for (let i = 0; i < p.length; i += 3) {
      const v = this.at.set(p[i], p[i + 1], p[i + 2]).applyMatrix4(m);
      pile.position.push(v.x, v.y, v.z);
      const dim = ground === undefined ? 1 : lerp(0.5, 1, clamp((v.y - ground + DEPTH) / DEPTH, 0, 1));
      v.set(n[i], n[i + 1], n[i + 2]).applyMatrix3(this.turn).normalize();
      pile.normal.push(v.x, v.y, v.z);
      pile.color.push(r * dim, g * dim, b * dim);
    }
    if (fabric === 'wood') for (const t of grainOf(raw, m, this.count++)) pile.uv.push(t);
    else if (fabric === 'bark') for (const t of raw.attributes.uv.array) pile.uv.push(t);
  }

  build(scene: THREE.Scene): void {
    const made = new Map<string, THREE.Material>();
    for (const [key, pile] of this.piles) {
      const fabric = key.split(',')[0] as Fabric;
      let material = made.get(fabric);
      if (!material) made.set(fabric, (material = FABRICS[fabric]()));
      const geo = this.made(pile);
      const plainer = this.plainer.get(key);
      if (plainer) geo.userData.coarse = this.made(plainer);
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(frost(mesh));
    }
    this.piles.clear();
    this.plainer.clear();
  }

  private made(pile: Pile): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color'] as const) geo.setAttribute(name, new THREE.Float32BufferAttribute(pile[name], 3));
    if (pile.uv.length) geo.setAttribute('uv', new THREE.Float32BufferAttribute(pile.uv, 2));
    geo.computeBoundingSphere();
    return geo;
  }
}

/** A box with only the sides you'll see: f(ront, +Z) b(ack) t(op) d(own) l(eft, -X) r(ight). */
function board(w: number, h: number, d: number, faces: string): THREE.BufferGeometry {
  const [x, y, z] = [w / 2, h / 2, d / 2];
  const side: Record<string, [number[], number[][]]> = {
    f: [[0, 0, 1], [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]]],
    b: [[0, 0, -1], [[x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]]],
    t: [[0, 1, 0], [[-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]]],
    d: [[0, -1, 0], [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]]],
    l: [[-1, 0, 0], [[-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]]],
    r: [[1, 0, 0], [[x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]]],
  };
  const positions: number[] = [];
  const normals: number[] = [];
  for (const f of faces) {
    const [n, c] = side[f];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      positions.push(...c[k]);
      normals.push(...n);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

/** A sandbag about 0.88 m long, with no more to it than it needs (there are thousands). */
const BAG = sack(0.9, 0.33, 0.45, 8, [0.45, 0.82, 1]);
/** And one with less still, for the other side of no man's land. */
const PLAIN_BAG = sack(0.9, 0.33, 0.45, 5, [0.7, 1]);
/** The same as a plain block, for out beyond the wire. */
const FAR_BAG = board(0.86, 0.27, 0.36, 'fbt');

/** A sheet of corrugated iron, 1 m square, facing +Z. */
const SHEET = (() => {
  const g = new THREE.PlaneGeometry(1, 1, 20, 1);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) * Math.PI * 10;
    p.setZ(i, Math.sin(a) * 0.028);
    const s = -Math.cos(a) * 0.88;
    const l = Math.hypot(s, 1);
    n.setXYZ(i, s / l, 0, 1 / l);
  }
  return g;
})();

const PLANK = board(1, 1, 1, 'ftd');
const POST = board(1, 1, 1, 'ftlr');
const SLAT = board(1, 1, 1, 'tlr');
const BOX = board(1, 1, 1, 'fbtdlr');

/** What's not made of wood. */
const FABRIC_OF = new Map<THREE.BufferGeometry, Fabric>([[BAG, 'sack'], [FAR_BAG, 'sack'], [SHEET, 'iron']]);

/** A colour, a little lighter or darker each time. */
const varied = (hex: number, rng: () => number, by = 0.22): number => shade(hex, 1 + (rng() - 0.5) * by);

type Wall = { x: number; z: number; dx: number; dz: number; len: number };

/** The trenches' walls, cut into pieces about `size` long with the trench on +Z of each (dx, dz is along the wall). */
function wallPieces(size: number): Wall[] {
  const out: Wall[] = [];
  for (const line of outline()) {
    let total = 0;
    for (let i = 1; i < line.length; i++) total += Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z);
    const n = Math.max(1, Math.round(total / size));
    // Walk along it, dropping a point every so often.
    const pts: Spot[] = [line[0]];
    let next = total / n;
    let gone = 0;
    for (let i = 1; i < line.length && pts.length < n; i++) {
      const a = line[i - 1];
      const b = line[i];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      while (gone + d >= next && pts.length < n) {
        const t = (next - gone) / d;
        pts.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) });
        next += total / n;
      }
      gone += d;
    }
    pts.push(line[line.length - 1]);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.05) continue;
      let dx = (b.x - a.x) / len;
      let dz = (b.z - a.z) / len;
      const x = (a.x + b.x) / 2;
      const z = (a.z + b.z) / 2;
      if (wallAt(x - dz * 0.35, z + dx * 0.35) > wallAt(x + dz * 0.35, z - dx * 0.35)) [dx, dz] = [-dx, -dz];
      out.push({ x, z, dx, dz, len });
    }
  }
  return out;
}

/** Turns a wall piece's own axes to the world's: X along it, Z into the trench. */
const wallYaw = (w: Wall) => Math.atan2(-w.dz, w.dx);

function buildWalls(d: Dressing, solids: Solids, rng: () => number): void {
  for (const w of wallPieces(1.15)) {
    if (wallGone(w.x, w.z)) continue;
    const inX = -w.dz;
    const inZ = w.dx;
    const floor = heightAt(w.x + inX * 0.45, w.z + inZ * 0.45);
    const flat = levelAt(w.x, w.z);
    const deep = flat - floor;
    const top = flat + BANK * Math.min(1, deep / DEPTH);
    const yaw = wallYaw(w);
    const h = top - floor;
    solids.box(w.x - inX * 0.16, floor + h / 2 - 0.1, w.z - inZ * 0.16, w.len / 2 + 0.06, h / 2 + 0.1, 0.14, yaw);
    // What's holding it up: boards, corrugated iron, a wall of sandbags or woven branches, a stretch of each at a time.
    const ours = w.z > 0;
    const patch = hash(Math.floor(w.x / 5.5), Math.floor(w.z / 5.5) + (ours ? 0 : 31));
    const at = (across: number, y: number, out: number, hex: number, geo: THREE.BufferGeometry, sx: number, sy: number, sz: number, tilt = 0) =>
      d.add(geo, hex, place(w.x + w.dx * across + inX * out, y, w.z + w.dz * across + inZ * out, yaw, 0, tilt, sx, sy, sz), flat);
    const long = w.len + 0.05;
    const boards = h - 0.12;
    if (patch < (ours ? 0.4 : 0.55)) {
      const rows = Math.max(2, Math.round(boards / 0.3));
      for (let r = 0; r < rows; r++) {
        if (rng() < 0.03) continue;
        at(0, floor + ((r + 0.5) / rows) * boards, 0.03 + rng() * 0.02, varied(OLD_WOOD, rng, 0.34), PLANK, long, boards / rows - 0.018, 0.05, (rng() - 0.5) * 0.02);
      }
    } else if (patch < (ours ? 0.7 : 0.62)) {
      at(0, floor + boards / 2, 0.04, varied(rng() < 0.2 ? RUST : IRON, rng, 0.2), SHEET, long, boards, 1);
    } else if (patch < 0.84) {
      const rows = Math.round(h / 0.27);
      for (let r = 0; r < rows; r++) at((r % 2 ? 0.2 : -0.2) + (rng() - 0.5) * 0.1, floor + 0.14 + r * 0.27, -0.06 + rng() * 0.05, varied(SANDBAG, rng, 0.3), BAG, 1.2, 0.95, 1, (rng() - 0.5) * 0.08);
    } else {
      const rows = Math.max(3, Math.round(boards / 0.17));
      for (let r = 0; r < rows; r++) at(0, floor + ((r + 0.5) / rows) * boards, (r % 2 ? 0.055 : 0.02) + rng() * 0.012, varied(WOOD_DARK, rng, 0.4), PLANK, long, boards / rows - 0.03, 0.06, (rng() - 0.5) * 0.05);
    }
    if (patch < 0.7 || patch >= 0.84) at(-w.len / 2, floor + (h - 0.05) / 2, 0.09, varied(WOOD_DARK, rng), POST, 0.11, h - 0.05 + rng() * 0.12, 0.1, (rng() - 0.5) * 0.04);
    if (rng() < 0.02) at(0, floor + h * 0.55, 0.16, WOOD, PLANK, long * 1.8, 0.05, 0.22); // a shelf
  }
  // Sandbags along the top: two deep in front of a fire step, one everywhere else.
  for (const w of wallPieces(0.84)) {
    if (wallGone(w.x, w.z)) continue;
    const zone = zoneOf(w.x - w.dz * 0.4, w.z + w.dx * 0.4);
    const fire = zone === 1 || zone === 3 || zone === 5 || zone === 7;
    const front = fire && w.dx * (w.z > 0 ? 1 : -1) > 0.55; // the wall you shoot over: the trench is behind it
    if (!fire && rng() < 0.3) continue;
    if (MG_GAP(w)) continue;
    const flat = levelAt(w.x, w.z);
    const inX = -w.dz;
    const inZ = w.dx;
    for (let row = 0; row < (front ? 2 : 1); row++) {
      if (rng() < 0.04) continue;
      const out = -0.2 - row * 0.42;
      d.add(BAG, varied(SANDBAG, rng, 0.3), place(w.x + inX * out + (rng() - 0.5) * 0.06, flat + BANK - 0.15 - row * 0.04 + rng() * 0.02, w.z + inZ * out, wallYaw(w) + (rng() - 0.5) * 0.24, 0, (rng() - 0.5) * 0.1), flat);
    }
  }
}

const gunSpot = onto(MG_STEP.step, MG_STEP.t, -0.95);
/** Where the machine gun pokes through the sandbags. */
const MG_GAP = (w: Wall) => Math.hypot(w.x - gunSpot.x, w.z - gunSpot.z) < 0.75;
/** The machine gun, on its tripod on the parapet. */
export const MG_AT = new THREE.Vector3(gunSpot.x, levelAt(gunSpot.x, gunSpot.z) + 0.12, gunSpot.z + 0.1);
/** Where the man behind it stands. */
export const MG_STAND = onto(MG_STEP.step, MG_STEP.t, 0.12);

function buildFloors(d: Dressing, solids: Solids, rng: () => number): void {
  // Duckboards, wherever they haven't sunk into the mud.
  for (const r of runs) {
    const len = Math.hypot(r.b.x - r.a.x, r.b.z - r.a.z);
    const yaw = Math.atan2(-(r.b.z - r.a.z), r.b.x - r.a.x);
    const n = Math.max(1, Math.round(len / 1.5));
    if (Math.abs(r.a.x) > 100 || Math.abs(r.b.x) > 100 || len < 0.9) continue;
    for (let i = 0; i < n; i++) {
      if (rng() < 0.14) continue;
      const t = (i + 0.5) / n;
      const x = lerp(r.a.x, r.b.x, t) + r.path.x;
      const z = lerp(r.a.z, r.b.z, t) + r.path.z;
      const y = heightAt(x, z);
      const slope = Math.atan2(heightAt(lerp(r.a.x, r.b.x, t + 0.5 / n), lerp(r.a.z, r.b.z, t + 0.5 / n)) - heightAt(lerp(r.a.x, r.b.x, t - 0.5 / n), lerp(r.a.z, r.b.z, t - 0.5 / n)), len / n);
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const w = r.half > 1.6 ? 0.86 : 1.05;
      const base = varied(OLD_WOOD, rng, 0.2);
      for (let k = 0; k < 7; k++) {
        if (rng() < 0.03) continue;
        const a = ((k + 0.5) / 7 - 0.5) * (len / n) * 0.95;
        d.add(SLAT, varied(base, rng, 0.25), place(x + c * a, y + 0.05 + Math.tan(slope) * a, z - s * a, yaw + (rng() - 0.5) * 0.06, 0, slope, 0.15, 0.045, w), levelAt(x, z));
      }
      for (const side of [-0.32, 0.32]) d.add(PLANK, WOOD_DARK, place(x + s * side * w, y + 0.025, z + c * side * w, yaw, 0, slope, len / n, 0.05, 0.08), levelAt(x, z));
    }
  }
  // The fire steps: a bench of planks, with a face of boards.
  for (const s of steps) {
    const top = stepTop(s);
    const flat = levelAt(s.x, s.z);
    const yaw = s.yaw;
    solids.box(s.x, top - STEP_H / 2, s.z, s.half, STEP_H / 2, STEP_HALF, yaw);
    if (Math.abs(s.x) > SIDE_WALL + 4) continue;
    const n = Math.round((s.half * 2) / 1.7);
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n - 0.5) * s.half * 2;
      const long = (s.half * 2) / n;
      for (let k = 0; k < 3; k++) {
        const p = onto(s, t, ((k + 0.5) / 3 - 0.5) * STEP_HALF * 2);
        d.add(PLANK, varied(WOOD, rng, 0.3), place(p.x, top - 0.03, p.z, yaw, 0, 0, long - 0.02, 0.06, (STEP_HALF * 2) / 3 - 0.02), flat);
      }
      for (let k = 0; k < 4; k++) {
        const p = onto(s, t, STEP_HALF - 0.05);
        d.add(PLANK, varied(OLD_WOOD, rng, 0.3), place(p.x, top - 0.18 - k * 0.24, p.z, yaw, 0, (rng() - 0.5) * 0.02, long - 0.01, 0.22, 0.05), flat);
      }
      const p = onto(s, t - long / 2 + 0.06, STEP_HALF);
      d.add(POST, WOOD_DARK, place(p.x, top - STEP_H / 2 - 0.03, p.z, yaw, 0, 0, 0.1, STEP_H, 0.09), flat);
    }
    for (const e of [-1, 1]) {
      const p = onto(s, e * s.half, 0);
      d.add(BOX, OLD_WOOD, place(p.x, top - STEP_H / 2, p.z, yaw, 0, 0, 0.05, STEP_H - 0.08, STEP_HALF * 2 - 0.05), flat);
    }
  }
  // The ladders.
  for (const l of ladders) {
    const y = heightAt(l.x, l.z + 0.4);
    const flat = levelAt(l.x, l.z);
    const rise = flat - y + 0.75;
    const lean = 0.62;
    const tilt = -Math.atan2(lean, rise);
    const long = Math.hypot(rise, lean);
    for (const dx of [-0.3, 0.3]) d.add(BOX, WOOD, place(l.x + dx, y + rise / 2, l.z - lean / 2 + 0.05, 0, tilt, 0, 0.09, long, 0.07), flat);
    for (let k = 1; k < 9; k++) d.add(BOX, varied(WOOD, rng), place(l.x, y + (rise * k) / 9, l.z + 0.05 - (lean * k) / 9, 0, tilt, 0, 0.6, 0.05, 0.05), flat);
  }
}

/** A roof of logs and sandbags over a dugout, and what's inside. */
function buildDugouts(d: Dressing, solids: Solids, rng: () => number): void {
  for (const r of rooms) {
    const s = Math.sign(r.z);
    const flat = levelAt(r.x, r.z);
    const under = flat + 0.46;
    // Over the room, and the passage in from the trench.
    const door = r.x === AMMO_DUMP.x ? 2 : 1;
    const deep = r.hz + 0.4;
    solids.box(r.x, under + 0.2, r.z, r.hx + 0.5, 0.2, deep);
    for (let x = -r.hx - 0.4; x <= r.hx + 0.4; x += 0.3) d.add(BOX, varied(WOOD_DARK, rng, 0.35), place(r.x + x, under + 0.1, r.z, 0, 0, (rng() - 0.5) * 0.02, 0.27, 0.2, deep * 2));
    for (let row = 0; row < 7; row++) {
      for (let x = -r.hx - 0.1; x <= r.hx + 0.1; x += 0.84) {
        if (rng() < 0.05) continue;
        d.add(BAG, varied(SANDBAG, rng, 0.3), place(r.x + x + (row % 2) * 0.4 - 0.2, under + 0.31, r.z + ((row + 0.5) / 7 - 0.5) * deep * 1.9, (rng() - 0.5) * 0.2, 0, (rng() - 0.5) * 0.1));
      }
    }
    // Sandbags fill the gap between the ground and the roof, all round but the door.
    for (let x = -r.hx; x <= r.hx; x += 0.84) {
      for (const [z, open] of [[-s * (r.hz + 0.12), true], [s * (r.hz + 0.12), false]] as const) {
        if (open && Math.abs(x) < door + 0.35) continue;
        d.add(BAG, varied(SANDBAG, rng, 0.3), place(r.x + x, flat + 0.36, r.z + z, (rng() - 0.5) * 0.15, 0, 0));
      }
    }
    for (let z = -r.hz; z <= r.hz; z += 0.84) for (const x of [-1, 1]) d.add(BAG, varied(SANDBAG, rng, 0.3), place(r.x + x * (r.hx + 0.12), flat + 0.36, r.z + z, Math.PI / 2, 0, 0));
    // The door frame and a lintel, and props inside.
    const y = heightAt(r.x, r.z);
    const mouth = r.z - s * (r.hz + 0.1);
    for (const x of [-door + 0.05, door - 0.05]) d.add(BOX, WOOD, place(r.x + x, (y + under) / 2, mouth, 0, 0, 0, 0.18, under - y, 0.2), flat);
    d.add(BOX, WOOD, place(r.x, under - 0.1, mouth, 0, 0, 0, door * 2 + 0.5, 0.22, 0.24));
    for (const x of [-r.hx + 0.2, r.hx - 0.2]) d.add(BOX, WOOD, place(r.x + x, (y + under) / 2, r.z + s * 1.2, 0, 0, 0, 0.16, under - y, 0.16), flat);
    addShelter(r.x, r.z, r.hx + 0.5, deep, under + 0.3);
    if (s > 0) {
      // Our ammunition: boxes of rounds, green boxes of grenades.
      for (let i = 0; i < 12; i++) {
        const x = r.x - 2.7 + (i % 6) * 1.08;
        const z = r.z + 1.1 + Math.floor(i / 6) * 0.85;
        const green = i % 3 === 0;
        d.add(BOX, varied(green ? 0x4d5a2e : WOOD, rng), place(x, y + 0.28, z, (rng() - 0.5) * 0.2, 0, 0, 0.95, 0.52, 0.66), flat);
        if (i % 2 === 0) d.add(BOX, varied(i % 4 === 0 ? 0x4d5a2e : WOOD, rng), place(x + 0.1, y + 0.76, z, (rng() - 0.5) * 0.3, 0, 0, 0.85, 0.42, 0.56), flat);
      }
      solids.box(r.x, y + 0.5, r.z + 1.6, 3, 0.5, 0.75);
    } else {
      // Their officers' table, with the map on it, and a bunk along the back.
      d.add(BOX, WOOD, place(r.x + 1.1, y + 0.8, r.z - 0.6, 0, 0, 0, 1.9, 0.08, 1), flat);
      for (const [dx, dz] of [[-0.8, -0.4], [0.8, -0.4], [-0.8, 0.4], [0.8, 0.4]]) d.add(BOX, WOOD_DARK, place(r.x + 1.1 + dx, y + 0.4, r.z - 0.6 + dz, 0, 0, 0, 0.08, 0.8, 0.08), flat);
      d.add(BOX, 0xd8ceb0, place(r.x + 1.1, y + 0.85, r.z - 0.6, 0.1, 0, 0, 1.2, 0.01, 0.7), flat, 'plain');
      d.add(BOX, WOOD, place(r.x - 2, y + 0.45, r.z - 1.9, 0, 0, 0, 1.9, 0.08, 0.8), flat);
      d.add(BOX, 0x8d8a6d, place(r.x - 2, y + 0.55, r.z - 1.9, 0, 0, 0, 1.7, 0.1, 0.7), flat, 'sack');
      solids.box(r.x + 1.1, y + 0.42, r.z - 0.6, 0.95, 0.42, 0.5);
    }
  }
}

// ---------- no man's land ----------

/** How far apart the turns of a coil of wire are. */
const TURN = 0.62;
/** One turn of it, slumped a little, with its barbs. The end of each meets the start of the next. */
const COIL = (() => {
  const at = (t: number) => {
    const a = t * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * 0.46, Math.sin(a) * 0.42 + (Math.sin(a) > 0 ? -0.03 : 0), (t - 0.5) * TURN);
  };
  const turn: THREE.BufferGeometry[] = [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => at(i / 12))), 14, 0.011, 3)];
  for (let i = 0; i < 9; i++) turn.push(new THREE.ConeGeometry(0.009, 0.13, 3).rotateZ(i * 2.1).rotateY(i * 1.3).translate(...at((i + 0.5) / 9).toArray()));
  return mergeGeometries(turn.map((g) => (g.index ? g.toNonIndexed() : g)));
})();

/**
 * A screw picket: an iron rod a metre and a quarter long with loops twisted into it for the wire. They could be
 * wound into the ground at night without a sound, where a mallet would have brought a machine gun down on you.
 */
const SCREW = (() => {
  const rod = (from: number, to: number) => new THREE.CylinderGeometry(0.016, 0.016, to - from, 5, 1).translate(0, (from + to) / 2, 0);
  const parts: THREE.BufferGeometry[] = [];
  let y = -0.25;
  for (const [i, h] of [0.34, 0.72, 1.12].entries()) {
    parts.push(rod(y, h));
    parts.push(new THREE.TorusGeometry(0.055, 0.015, 4, 8).rotateY(i * 1.9).translate(0, h + 0.05, 0));
    y = h + 0.1;
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
})();

function buildWire(d: Dressing, world: RAPIER.World, rng: () => number): void {
  const strand = (a: THREE.Vector3, b: THREE.Vector3, thick: number, hex: number) => {
    const len = a.distanceTo(b);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), b.clone().sub(a).divideScalar(len));
    d.add(STRAND, hex, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(len, thick, thick)), undefined, 'plain');
  };
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  /** A belt of wire from a to b: pickets with strands between them, and (close enough to see) coils of it. */
  const belt = (a: Spot, b: Spot, coils: boolean, solid: boolean) => {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const dx = (b.x - a.x) / len;
    const dz = (b.z - a.z) / len;
    const n = Math.max(1, Math.round(len / 3));
    let last: THREE.Vector3[] | null = null;
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * len;
      const tops: THREE.Vector3[] = [];
      for (const side of [-0.55, 0.55]) {
        const x = a.x + dx * s - dz * side + (rng() - 0.5) * 0.4;
        const z = a.z + dz * s + dx * side + (rng() - 0.5) * 0.4;
        const y = heightAt(x, z);
        const h = 1.05 + rng() * 0.25;
        const picket = rng() < 0.5;
        const lean = [rng() * 3, (rng() - 0.5) * 0.3, (rng() - 0.5) * 0.3] as const;
        if (picket) d.add(BOX, varied(WOOD_DARK, rng), place(x, y + h / 2 - 0.1, z, ...lean, 0.08, h + 0.2, 0.08), undefined, 'wood');
        else d.add(SCREW, varied(RUST, rng), place(x, y, z, ...lean, 1, h / 1.12, 1), undefined, 'plain');
        tops.push(new THREE.Vector3(x, y + h - 0.1, z));
      }
      if (last) {
        const low = (v: THREE.Vector3, by: number) => v.clone().setY(v.y - by);
        for (let k = 0; k < 2; k++) {
          for (const h of [0, 0.42, 0.78]) strand(low(last[k], h), low(tops[k], h + (rng() - 0.5) * 0.15), 0.022, WIRE);
          strand(low(last[k], 0.8), tops[k], 0.02, WIRE);
        }
        strand(last[0], tops[1], 0.02, WIRE);
        strand(low(last[1], 0.5), low(tops[0], 0.2), 0.02, WIRE);
        // Where it's thick, more was thrown over it every night, any old how.
        if (coils) for (let k = 0; k < 7; k++) {
          const from = last[k % 2].clone().lerp(tops[k % 2], rng() * 0.5);
          const to = last[(k + 1) % 2].clone().lerp(tops[(k + 1) % 2], 0.5 + rng() * 0.5);
          strand(low(from, rng() * 0.95), low(to, rng() * 0.95), 0.016, varied(WIRE, rng, 0.5));
        }
      }
      last = tops;
    }
    if (coils) {
      const yaw = Math.atan2(dx, dz);
      // Two coils side by side and a third pulled out along the top of them, sagging between the pickets.
      for (const [side, up, big] of [[-0.34, 0.36, 0.92], [0.34, 0.38, 0.95], [0, 0.86, 0.8]]) {
        const start = rng() * TURN;
        for (let s = TURN / 2 + start; s < len; s += TURN) {
          const x = a.x + dx * s - dz * side;
          const z = a.z + dz * s + dx * side;
          const sag = up > 0.5 ? Math.abs(Math.sin((s / 3) * Math.PI)) * 0.16 : 0;
          d.add(COIL, varied(WIRE, rng, 0.4), place(x, heightAt(x, z) + up - sag, z, yaw + (rng() - 0.5) * 0.16, (rng() - 0.5) * 0.16, 0, big + (rng() - 0.5) * 0.14, big + (rng() - 0.5) * 0.14, 1.06), undefined, 'plain');
        }
      }
    }
    if (!solid) return;
    // You can see and shoot through it, but not walk through it.
    for (let s = 0; s < len; s += 4) {
      const piece = Math.min(4, len - s);
      const x = a.x + dx * (s + piece / 2);
      const z = a.z + dz * (s + piece / 2);
      const yaw = Math.atan2(-dz, dx);
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(piece / 2, 1.4, 0.55).setTranslation(x, heightAt(x, z) + 0.6, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setCollisionGroups(WATER_GROUPS),
        body,
      );
    }
  };
  for (const w of wires) {
    // In front of each line, the part inside the fighting is thick with it, and the rest just posts and strands.
    const x0 = Math.max(w.a.x, -SIDE_WALL);
    const x1 = Math.min(w.b.x, SIDE_WALL);
    const z = (x: number) => lerp(w.a.z, w.b.z, (x - w.a.x) / (w.b.x - w.a.x));
    if (x1 > x0) belt({ x: x0, z: z(x0) }, { x: x1, z: z(x1) }, true, true);
    if (w.a.x < -SIDE_WALL) belt(w.a, { x: -SIDE_WALL, z: z(-SIDE_WALL) }, false, false);
    if (w.b.x > SIDE_WALL) belt({ x: SIDE_WALL, z: z(SIDE_WALL) }, w.b, false, false);
  }
  // And round the edges of the fighting: thick across the trenches and no man's land, a fence back in the trees.
  for (const sx of [-SIDE_WALL, SIDE_WALL]) {
    belt({ x: sx, z: -FRONT + 8 }, { x: sx, z: FRONT - 9 }, true, false);
    belt({ x: sx, z: FRONT + 4 }, { x: sx, z: Z_HALF }, false, false);
    belt({ x: sx, z: -Z_HALF }, { x: sx, z: -FRONT - 4 }, false, false);
  }
  for (const sz of [-Z_HALF, Z_HALF]) belt({ x: -SIDE_WALL, z: sz }, { x: SIDE_WALL, z: sz }, false, false);
}
const STRAND = board(1, 1, 1, 'fbtd');

/** A wall of sandbags round the front of a machine-gun nest: a solid arc, chest high. */
function buildNests(d: Dressing, solids: Solids, scene: THREE.Scene, rng: () => number): void {
  for (const n of NESTS) {
    const y = heightAt(n.x, n.z);
    const R = 1.95;
    for (let a = -1.75; a <= 1.75; a += 0.41) {
      const x = n.x + Math.sin(a) * R;
      const z = n.z + Math.cos(a) * R;
      const gun = Math.abs(a) < 0.2;
      for (let row = 0; row < (gun ? 3 : 4); row++) d.add(BAG, varied(0x9d9684, rng, 0.3), place(x + (row % 2) * 0.12 * Math.cos(a), y + 0.17 + row * 0.27, z - (row % 2) * 0.12 * Math.sin(a), a + (rng() - 0.5) * 0.12, 0, (rng() - 0.5) * 0.08));
      solids.box(x, y + 0.5, z, 0.44, gun ? 0.42 : 0.6, 0.22, a);
    }
    for (let i = 0; i < 4; i++) d.add(BOX, varied(0x5d5b48, rng), place(n.x - 1.1 + (i % 2) * 0.55, y + 0.17 + Math.floor(i / 2) * 0.3, n.z - 0.5, rng() * 0.3, 0, 0, 0.5, 0.28, 0.3));
    const gun = machineGun(0x6d6a58);
    gun.position.set(n.x, y + 0.42, n.z + R - 0.35);
    gun.rotation.y = Math.PI;
    scene.add(gun);
  }
}

/** One of the first tanks, all tracks: knocked out in the last push, nose down in a hole, rusting. */
function wreck(): THREE.Group {
  const g = new THREE.Group();
  const p = new PartBuilder();
  const hull = ironwork(0x5c6048, 1);
  const rust = ironwork(0x51443a, 1);
  const dark = plastic(0x35332c);
  // The famous shape from the side, as (z, y): up over the nose, along the top, down to the tail.
  const outlineOf = [[-3.9, 1.55], [-3.3, 2.25], [-1.6, 2.5], [1.4, 2.35], [3.7, 1.15], [3.75, 0.75], [3.1, 0.15], [1.2, 0], [-1.8, 0], [-3.2, 0.55]].map(([z, y]) => new THREE.Vector2(-z, y));
  const side = new THREE.ExtrudeGeometry(new THREE.Shape(outlineOf), { depth: 0.56, bevelEnabled: false }).rotateY(Math.PI / 2);
  for (const x of [-1.86, 1.3]) p.add(side, hull, x, 0, 0);
  // Track plates all the way round both sides.
  for (const x of [-1.58, 1.58]) {
    for (let i = 0; i < outlineOf.length; i++) {
      const a = outlineOf[i];
      const b = outlineOf[(i + 1) % outlineOf.length];
      const len = a.distanceTo(b);
      const n = Math.max(1, Math.round(len / 0.34));
      const tilt = Math.atan2(b.y - a.y, -(b.x - a.x));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const [y, z] = [lerp(a.y, b.y, t), -lerp(a.x, b.x, t)];
        p.add(new THREE.BoxGeometry(0.66, 0.05, (len / n) * 0.9), rust, x, y, z, -tilt, 0, 0);
        // The lip each plate has along one edge, to grip with.
        p.add(new THREE.BoxGeometry(0.66, 0.07, 0.035), rust, x, y + Math.cos(tilt) * 0.045, z - Math.sin(tilt) * 0.045, -tilt, 0, 0);
      }
    }
  }
  p.add(new THREE.BoxGeometry(2.7, 1.5, 5.4), hull, 0, 1.25, -0.2);
  p.add(new THREE.BoxGeometry(1.9, 0.6, 1.2), hull, 0, 2.25, -2.1);
  p.add(new THREE.BoxGeometry(1.5, 0.16, 0.05), dark, 0, 2.3, -2.72);
  // A gun in a box on each side, one drooping, and rivets.
  for (const s of [-1, 1]) {
    p.add(new THREE.BoxGeometry(0.75, 1, 1.9), hull, s * 2.1, 1.2, -0.3);
    p.add(tubeZ(0.09, 0.11, 1.5, 10), dark, s * 2.2, s > 0 ? 1.25 : 1.05, -1.7, s > 0 ? 0.05 : -0.3, -s * 0.12, 0);
    p.add(new THREE.CylinderGeometry(0.34, 0.34, 0.8, 12), hull, s * 2.2, 1.2, -1.2);
    // Plates riveted together, with a strap over each join.
    const rivet = new THREE.SphereGeometry(0.026, 5, 3);
    for (const [y, from, to] of [[2.08, -2.6, 1.9], [0.42, -2.4, 2.4]]) for (let z = from; z <= to; z += 0.21) p.add(rivet, hull, s * 1.865, y, z);
    for (const z of [-1.55, 0.95, 2.1]) {
      p.add(new THREE.BoxGeometry(0.03, 1.5, 0.16), hull, s * 1.865, 1.22, z);
      for (let k = 0; k < 7; k++) for (const e of [-0.05, 0.05]) p.add(rivet, hull, s * 1.88, 0.58 + k * 0.21, z + e);
    }
    for (let k = 0; k < 8; k++) for (const y of [0.76, 1.64]) p.add(rivet, hull, s * 2.48, y, -1.15 + k * 0.24);
  }
  for (let x = -1.2; x <= 1.2; x += 0.2) for (const z of [-2.75, -1.3, 0.6, 2.4]) p.add(new THREE.SphereGeometry(0.026, 5, 3), hull, x, 2.0, z);
  // Blown open at the back.
  p.add(new THREE.BoxGeometry(1.2, 0.9, 0.06), dark, 0.2, 1.3, 2.53);
  p.add(new THREE.BoxGeometry(1.1, 0.8, 0.07), rust, 1.1, 0.7, 3.2, 0.9, 0.4, 0.3);
  p.add(tubeX(0.12, 0.7, 10), rust, 0, 2.15, 1.2);
  p.buildInto(g);
  return g;
}

/**
 * A trunk `h` tall that's been snapped off: the bark, and the pale torn wood it's full of, which
 * stands up in long splinters where it broke. Its foot is 0.3 below where it meets the ground.
 */
function snapped(r: number, h: number, sides: number, rng: () => number): { bark: THREE.BufferGeometry; wood: THREE.BufferGeometry } {
  const high = h + 0.3;
  // How tall it is all the way round: broken off slantwise, in jags.
  const slant = rng() * 6.28;
  const rim = Array.from({ length: sides }, (_, i) => high - Math.min(0.6, h * 0.24) * (0.5 + 0.5 * Math.cos((i / sides) * 6.283 - slant)) - rng() * rng() * Math.min(0.9, h * 0.35));
  const lump = Array.from({ length: sides }, () => 0.9 + rng() * 0.2);
  const point = (i: number, t: number, k = 1): number[] => {
    const a = ((i % sides) / sides) * Math.PI * 2;
    const y = t * rim[i % sides];
    // Spreading into the roots.
    const wide = r * k * lump[i % sides] * (0.74 + 0.3 * (1 - y / high) + 0.55 * Math.pow(Math.max(0, 1 - y / 0.9), 2) * (0.7 + 0.5 * Math.sin(i * 2.4)));
    return [Math.cos(a) * wide, y, Math.sin(a) * wide];
  };
  const LEVELS = [0, 0.12, 0.3, 0.65, 1];
  const outside: number[] = [];
  const grain: number[] = [];
  const index: number[] = [];
  const around = 2 * Math.PI * r;
  LEVELS.forEach((t, l) => {
    for (let i = 0; i <= sides; i++) {
      const p = point(i, t);
      outside.push(...p);
      grain.push((i / sides) * around, p[1]);
      if (l && i) {
        const a = l * (sides + 1) + i;
        index.push(a - 1, a, a - sides - 1, a - 1, a - sides - 1, a - sides - 2);
      }
    }
  });
  const bark = new THREE.BufferGeometry();
  bark.setAttribute('position', new THREE.Float32BufferAttribute(outside, 3));
  bark.setAttribute('uv', new THREE.Float32BufferAttribute(grain, 2));
  bark.setIndex(index);
  bark.computeVertexNormals();
  // Inside: down from the rim to a ragged middle, with splinters standing in it.
  const torn: number[] = [];
  const along: number[] = [];
  const tri = (...p: number[][]) => {
    for (const q of p) {
      torn.push(...q);
      along.push(Math.atan2(q[2], q[0]) * r * 0.8, q[1]);
    }
  };
  const heart = [0, Math.min(...rim) - 0.1, 0];
  const inner = Array.from({ length: sides }, (_, i) => {
    const p = point(i, 1, 0.62);
    p[1] = lerp(p[1], heart[1], 0.45) + rng() * 0.18;
    return p;
  });
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    tri(point(i, 1), inner[i], point(j, 1));
    tri(point(j, 1), inner[i], inner[j]);
    tri(inner[i], heart, inner[j]);
  }
  for (let k = 0; k < sides; k++) {
    const a = rng() * 6.283;
    const out = r * (0.15 + 0.5 * rng());
    const w = r * (0.07 + 0.1 * rng());
    const tall = high - rng() * 0.35 + (rng() < 0.25 ? 0.35 : 0.05);
    const c = [Math.cos(a) * out, 0, Math.sin(a) * out];
    const side = [-Math.sin(a) * w, Math.cos(a) * w];
    const tip = [c[0] * 1.12, tall, c[2] * 1.12];
    const foot = (s: number, d2: number) => [c[0] * d2 + side[0] * s, heart[1] - 0.1, c[2] * d2 + side[1] * s];
    tri(foot(1, 1.18), tip, foot(-1, 1.18));
    tri(foot(-1, 0.82), tip, foot(1, 0.82));
    tri(foot(1, 0.82), tip, foot(1, 1.18));
    tri(foot(-1, 1.18), tip, foot(-1, 0.82));
  }
  const wood = new THREE.BufferGeometry();
  wood.setAttribute('position', new THREE.Float32BufferAttribute(torn, 3));
  wood.setAttribute('uv', new THREE.Float32BufferAttribute(along, 2));
  wood.computeVertexNormals();
  return { bark, wood };
}

function buildNoMansLand(scene: THREE.Scene, d: Dressing, solids: Solids, rng: () => number): void {
  // Shattered trees, and a few with a bough left.
  for (const s of STUMPS) {
    const y = heightAt(s.x, s.z);
    const [tx, tz] = [(rng() - 0.5) * 0.24, (rng() - 0.5) * 0.24];
    const bark = varied(0x5a493a, rng, 0.3);
    const wood = varied(0x9a7c56, rng, 0.2);
    const turn = rng() * 3;
    const trunk = snapped(s.r, s.h, 13, rng);
    d.add(trunk.bark, bark, place(s.x, y - 0.3, s.z, turn, tx, tz), undefined, 'bark');
    d.add(trunk.wood, wood, place(s.x, y - 0.3, s.z, turn, tx, tz), undefined, 'bark');
    if (s.h > 2.4) {
      const bough = snapped(s.r * 0.34, 1.5, 7, rng);
      const at = place(s.x, y + s.h * 0.66, s.z, rng() * 6, 0, -0.9).clone();
      d.add(bough.bark, bark, at, undefined, 'bark');
      d.add(bough.wood, wood, at, undefined, 'bark');
    }
    if (Math.abs(s.x) < SIDE_WALL) solids.cylinder(s.x, s.z, s.r, s.h, y - 0.3);
  }
  // Water in the bottoms of the deepest holes (skinned with ice, at Christmas).
  const disc = new THREE.CircleGeometry(1, 26).rotateX(-Math.PI / 2);
  const pools = POOLS.map((p) => disc.clone().scale(p.r, 1, p.r).translate(p.x, p.top, p.z));
  scene.add(waterMesh(mergeGeometries(pools), waterMaterial({ deep: 0x3d3322, clear: 0.13, chop: 0.2 })));
  // The wreck.
  const tank = wreck();
  const at = grounded(WRECK, -0.35);
  tank.position.copy(at);
  tank.rotation.set(0.1, WRECK.yaw, 0.12, 'YXZ');
  scene.add(frost(tank));
  solids.box(at.x, at.y + 1.25, at.z, 2.1, 1.3, 3.4, WRECK.yaw);
  // Litter: broken boards, posts and boxes, and a lane of duckboards some way out toward the middle.
  for (let i = 0; i < 90; i++) {
    const x = (rng() * 2 - 1) * 70;
    const z = (rng() * 2 - 1) * 38;
    const plank = rng() < 0.7;
    d.add(BOX, varied(plank ? OLD_WOOD : RUST, rng, 0.4), place(x, heightAt(x, z) + 0.04, z, rng() * 6, (rng() - 0.5) * 0.5, (rng() - 0.5) * 0.4, 0.5 + rng() * 1.3, 0.05, 0.14 + rng() * 0.12), undefined, plank ? 'wood' : 'iron');
  }
  // The earth and burst sandbags in their breaches.
  for (const b of breaches) {
    for (let i = 0; i < 16; i++) {
      const x = b.x + (rng() - 0.5) * 6.4;
      const z = b.z + rng() * 4.5 - 1;
      d.add(BAG, varied(0x8c8064, rng, 0.4), place(x, heightAt(x, z) + 0.08, z, rng() * 3, (rng() - 0.5) * 0.7, (rng() - 0.5) * 0.7));
    }
    for (let i = 0; i < 5; i++) {
      const x = b.x + (rng() - 0.5) * 6;
      const z = b.z + rng() * 3 - 0.8;
      d.add(BOX, varied(OLD_WOOD, rng, 0.4), place(x, heightAt(x, z) + 0.2, z, rng() * 3, rng() - 0.5, rng() * 1.2 - 0.2, 1.3, 0.05, 0.2));
    }
  }
}

/** Both lines carry on beyond the wire at the sides, as scenery, with a few of our men in ours. */
function buildBeyond(scene: THREE.Scene, d: Dressing, rng: () => number, ourColor: number): void {
  for (const r of runs) {
    if (Math.abs(r.a.x) < 150 && Math.abs(r.b.x) < 150) continue;
    const s = Math.sign(r.a.z);
    const x0 = Math.max(Math.min(r.a.x, r.b.x), -SCENERY_HALF);
    const x1 = Math.min(Math.max(r.a.x, r.b.x), SCENERY_HALF);
    const end = x0 < 0 ? -SIDE_WALL - 1 : SIDE_WALL + 1;
    const [from, to] = x0 < 0 ? [x0, end] : [end, x1];
    for (let x = from; x < to; x += 0.86) {
      for (const [z, rows] of [[r.a.z - s * (r.half + 0.25), 2], [r.a.z + s * (r.half + 0.25), 1]]) {
        for (let k = 0; k < rows; k++) d.add(FAR_BAG, varied(SANDBAG, rng, 0.35), place(x, levelAt(x, z) + BANK - 0.13 - k * 0.04, z - s * k * 0.4, (rng() - 0.5) * 0.16));
      }
    }
    for (let x = from; x < to; x += 4) for (const z of [-1, 1]) d.add(BOX, varied(OLD_WOOD, rng, 0.3), place(x + 2, levelAt(x, r.a.z) - 0.75, r.a.z + z * (r.half - 0.02), 0, 0, 0, 4, 1.9, 0.06), levelAt(x, r.a.z));
  }
  const kneelers: THREE.Matrix4[] = [];
  const standers: THREE.Matrix4[] = [];
  for (const r of runs) {
    if (r.a.z < 0 || (Math.abs(r.a.x) < 150 && Math.abs(r.b.x) < 150)) continue;
    const sx = r.a.x < -150 ? -1 : 1;
    for (let x = SIDE_WALL + 3; x < SCENERY_HALF - 4; x += 5 + rng() * 5) {
      const up = rng() < 0.45;
      const z = r.a.z + (up ? -r.half + STEP_HALF : 0.3);
      (up ? standers : kneelers).push(new THREE.Matrix4().copy(place(sx * x, heightAt(sx * x, r.a.z) + (up ? STEP_H : 0), z, (rng() - 0.5) * 0.5)));
    }
  }
  for (const [kind, list] of [[1, kneelers], [0, standers]] as const) {
    const fig = createFigureMesh(kind, ourColor);
    const mesh = new THREE.InstancedMesh(plainFigure(fig.geometry), fig.material as THREE.Material, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    scene.add(mesh);
  }
}

/** A board on two posts with something painted on it: the trenches had names, like streets. */
function signpost(text: string, x: number, z: number, yaw: number, up = 1.35): THREE.Group {
  const g = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#8a6a45';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = 'rgba(60,38,20,0.5)';
  for (const y of [21, 43]) ctx.strokeRect(-2, y, 260, 1);
  ctx.fillStyle = '#f2ead2';
  ctx.font = 'bold 30px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34, 240);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.33), new THREE.MeshStandardMaterial({ map, roughness: 0.8 }));
  face.position.set(0, up, 0.031);
  const p = new PartBuilder();
  p.add(new THREE.BoxGeometry(1.36, 0.37, 0.05), timber(WOOD_DARK), 0, up, 0);
  for (const dx of [-0.5, 0.5]) p.add(new THREE.BoxGeometry(0.08, up + 0.4, 0.08), timber(WOOD_DARK), dx, (up - 0.1) / 2, -0.05);
  p.buildInto(g);
  g.add(face);
  g.position.copy(grounded({ x, z }));
  g.rotation.y = yaw;
  return g;
}

/**
 * Builds everything in the level that stays put. Returns the big gun's moving parts, for aiming it.
 */
export function buildBattlefield(scene: THREE.Scene, world: RAPIER.World, solids: Solids, ourColor: number, theirColor: number): { gun: THREE.Group; barrel: THREE.Object3D; recoil: THREE.Object3D } {
  const rng = mulberry32(1914);
  buildGround(scene, world);
  // The edges, where the wire is: about as tall as it, so shots fly on over.
  for (let z = -Z_HALF; z < Z_HALF; z += 8) for (const sx of [-SIDE_WALL, SIDE_WALL]) solids.box(sx, levelAt(sx, z + 4) - 0.9, z + 4, 0.6, 2.2, 4);
  for (let x = -SIDE_WALL; x < SIDE_WALL; x += 8) for (const sz of [-Z_HALF, Z_HALF]) solids.box(x + 4, levelAt(x + 4, sz) + 0.2, sz, 4, 1.2, 0.6);
  const d = new Dressing();
  buildWalls(d, solids, rng);
  buildFloors(d, solids, rng);
  buildDugouts(d, solids, rng);
  buildWire(d, world, rng);
  buildNests(d, solids, scene, rng);
  buildNoMansLand(scene, d, solids, rng);
  buildBeyond(scene, d, rng, ourColor);

  // The aid post: a white tent with a red cross, and stretchers.
  const p = new PartBuilder();
  const box = (w: number, h: number, l: number) => new THREE.BoxGeometry(w, h, l);
  const tent = AID_POST;
  ridgeTent(p, tent, { long: 5, wide: 4.4, ridge: 2.45, eave: 1.1, color: 0xd9d3c2, cross: 1.25 });
  for (let i = 0; i < 3; i++) stretcher(p, tent.x - 5 + i * 1.3, tent.y, tent.z + 3.7);
  solids.box(tent.x, tent.y + 1, tent.z, 2.4, 1, 1.6);
  // The sniper's rack, on the step.
  const rack = onto(RACK_STEP.step, RACK_STEP.t, -0.3);
  const top = stepTop(RACK_STEP.step);
  for (const dx of [-0.5, 0.5]) p.add(box(0.08, 1.1, 0.08), timber(WOOD_DARK), rack.x + dx, top + 0.55, rack.z);
  p.add(box(1.2, 0.08, 0.12), timber(WOOD), rack.x, top + 0.95, rack.z);
  for (const mesh of p.buildInto(scene, true, true)) frost(mesh);
  // Sandbag pits round both big guns (open at the back).
  for (const [g, face] of [[GUN, -1], [ENEMY_GUN, 1]] as const) {
    for (let a = -1.9; a <= 1.9; a += 0.155) {
      for (let row = 0; row < 3; row++) d.add(BAG, varied(SANDBAG, rng, 0.3), place(g.x + Math.sin(a) * 5.2, g.y + 0.15 + row * 0.27, g.z + face * Math.cos(a) * 5.2, a * face + (row % 2) * 0.05));
    }
  }
  d.build(scene);
  scene.add(signpost('FRONT LINE ↓', ENTRANCES[0].x + 2.1, ENTRANCES[0].z + 0.6, 0.15), signpost('BACK LANE ↓', ENTRANCES[1].x + 2.1, ENTRANCES[1].z + 0.6, 0.15));
  if (CHRISTMAS) dressTrench(scene);

  // Our field gun (aimed by the player), and theirs (scenery), each with its limber, shells and crew.
  const gun = fieldGun(ourColor);
  gun.position.copy(GUN);
  scene.add(gun);
  solids.box(GUN.x, GUN.y + 0.9, GUN.z + 1.3, 1.3, 0.9, 2.3);
  gunPit(scene, solids, GUN, -1, ourColor);
  const theirs = fieldGun(theirColor);
  theirs.position.copy(ENEMY_GUN);
  theirs.rotation.y = Math.PI;
  scene.add(theirs);
  gunPit(scene, solids, ENEMY_GUN, 1, theirColor);
  const mg = machineGun();
  mg.position.copy(MG_AT).setY(MG_AT.y - 0.42); // on the parapet, its legs dug in
  scene.add(mg);
  return { gun, barrel: gun.getObjectByName('barrel') as THREE.Object3D, recoil: gun.getObjectByName('recoil') as THREE.Object3D };
}

/** The truce hasn't broken out yet, but there are trees up behind the lines, and lights along the trenches. None of it is solid. */
function dressTrench(scene: THREE.Scene): void {
  const on = (parts: Parts, x: number, z: number, turn = 0) => put(parts, x, heightAt(x, z), z, turn);
  const parts: Parts = [
    ...on(christmasTree(6.5, 6), AID_POST.x + 6.5, AID_POST.z + 1),
    ...on(snowman('santa'), AID_POST.x + 3.6, AID_POST.z + 3.6),
    ...on(presents(5, 1, 0.8, 7), ENTRANCES[0].x - 3.4, ENTRANCES[0].z + 1),
    ...on(christmasTree(4.2, 9), ENTRANCES[0].x - 4.2, ENTRANCES[0].z + 2.6),
    // One each on the parados behind the middle of the front lines.
    ...on(christmasTree(3, 3, false), 7.7, FRONT + 8),
    ...on(christmasTree(3, 4, false), -7.7, -FRONT - 9),
  ];
  // Fairy lights over the dugouts' doors, and along the back walls of the middle bays.
  for (const [c, face] of [[AMMO_DUMP, -1], ...DUGOUTS.map((d) => [d.at, 1])] as [THREE.Vector3, number][]) {
    const z = c.z + face * 3.05;
    const y = levelAt(c.x, c.z) + 0.6;
    for (let k = 0; k < 3; k++) parts.push(...lightString(v3(c.x - 3 + k * 2, y, z), v3(c.x - 1 + k * 2, y, z), 0.35, 0.16, 0.06));
  }
  for (const s of steps as Step[]) {
    if (s.line > 0 || Math.abs(s.x) > 40) continue;
    const y = levelAt(s.x, s.z) + 0.12;
    for (let k = 0; k < 3; k++) {
      const a = onto(s, lerp(-4, 4, k / 3), 2.72);
      const b = onto(s, lerp(-4, 4, (k + 1) / 3), 2.72);
      parts.push(...lightString(v3(a.x, y, a.z), v3(b.x, y, b.z), 0.42, 0.24, 0.05));
    }
  }
  scene.add(festiveMesh(parts));
}
