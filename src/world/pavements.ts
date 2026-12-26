import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { frost, pavedMaterial, roadMaterial } from '../look/ground';
import type { Building } from './Building';
import { underfoot } from './footing';
import type { Polyline } from './RoadNetwork';
import { heightAt } from './Terrain';
import { ROAD_WIDTH, TOWNS } from './TownPlan';

/**
 * What a town has between its roads and its front doors: a pavement with a kerb down both sides of every
 * street, a paved forecourt round each shop, and a path and a drive for each house. It's all only
 * drawn (`underfoot`, so that tanks and soldiers stand on it): there's nothing to bump into.
 */

/** Where the kerb starts, from the middle of the road, and how wide kerb and pavement are together. */
const KERB = ROAD_WIDTH / 2 - 0.15;
const STONE = 0.24;
export const PAVEMENT = 2.6;
/** The straight part stops this far from the middle of a crossroads, whose corners are rounded (see TOY_CROSSING in shader.ts). */
const ROUND = 4;
const CORNER = ROAD_WIDTH / 2 + ROUND;
/** How high the pavement and the forecourts are over the town's ground. */
const STEP = 0.17;
const YARD = 0.12;
/** Half the distance from one lot to the next. */
const HALF_LOT = 13;

interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

const paved: Rect[] = [];

/** Whether that's paved (so no grass grows there). */
export function isPaved(x: number, z: number): boolean {
  return paved.some((r) => x > r.x0 - 0.1 && x < r.x1 + 0.1 && z > r.z0 - 0.1 && z < r.z1 + 0.1);
}

/** A slab from one corner to the other whose top is `y` high, with sides going down into the ground. */
function slab(r: Rect, y: number): THREE.BufferGeometry {
  const deep = 0.6;
  const g = new THREE.BoxGeometry(r.x1 - r.x0, deep, r.z1 - r.z0);
  g.translate((r.x0 + r.x1) / 2, y - deep / 2, (r.z0 + r.z1) / 2);
  return g.deleteAttribute('uv');
}

/** Part of a ring from `inner` to `outer` round (x, z), a quarter of the way round from `turn`, lying flat with its top `y` high. */
function bend(x: number, z: number, turn: number, inner: number, outer: number, y: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outer, turn, turn + Math.PI / 2, false);
  shape.absarc(0, 0, inner, turn + Math.PI / 2, turn, true);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: false, curveSegments: 7 });
  // (Its shape is drawn x across and z down, and goes 0.6 m into the ground.)
  g.rotateX(Math.PI / 2).translate(x, y, z);
  return mergeVertices(g.deleteAttribute('uv'));
}

/** Lays them all, round the buildings that `lots` has (what was built on each of the towns' lots, in order). */
export function layPavements(scene: THREE.Scene, highways: Polyline[], lots: Building[]): void {
  paved.length = 0;
  const flags: THREE.BufferGeometry[] = [];
  const stones: THREE.BufferGeometry[] = [];
  const courts: THREE.BufferGeometry[] = [];
  const drives: THREE.BufferGeometry[] = [];
  let next = 0;
  for (const town of TOWNS) {
    const ground = heightAt(town.cx, town.cz);
    const lay = (into: THREE.BufferGeometry[], r: Rect, y: number) => {
      if (r.x1 - r.x0 < 0.3 || r.z1 - r.z0 < 0.3) return;
      into.push(slab(r, ground + y));
      paved.push(r);
    };
    /** A pavement from `a` to `b` along a street through `line`, on the side `side`. */
    const walk = (alongX: boolean, line: number, side: number, a: number, b: number) => {
      const [kerb, back, edge] = [line + side * KERB, line + side * (KERB + PAVEMENT), line + side * (KERB + STONE)];
      const rect = (p: number, q: number): Rect =>
        alongX ? { x0: a, x1: b, z0: Math.min(p, q), z1: Math.max(p, q) } : { x0: Math.min(p, q), x1: Math.max(p, q), z0: a, z1: b };
      lay(flags, rect(edge, back), STEP - 0.015);
      stones.push(slab(rect(kerb, edge), ground + STEP));
    };
    const xs = [...town.crossXs].sort((a, b) => a - b);
    const zs = [...town.streetZs].sort((a, b) => a - b);
    for (const z of zs) for (const side of [-1, 1]) for (let i = 1; i < xs.length; i++) walk(true, z, side, xs[i - 1] + CORNER, xs[i] - CORNER);
    const reach = town.roads.find((r) => !r.alongX);
    const [north, south] = reach ? [reach.z - reach.length / 2, reach.z + reach.length / 2] : [zs[0], zs[zs.length - 1]];
    for (const x of xs) {
      for (const side of [-1, 1]) {
        // On the outside of the town there's a way out only where a highway comes in.
        const open = zs.filter((z) => side * (town.cx - x) > 1 || Math.abs(x - town.cx) < 1 ||
          highways.some((path) => [path[0], path[path.length - 1]].some((end) => Math.abs(end.y - z) < 3 && Math.abs(end.x - (x + side * (ROAD_WIDTH / 2 - 8))) < 3)));
        // Round the corners, from one street into the next.
        for (const z of open) {
          for (const down of [-1, 1]) {
            const [cx, cz] = [x + side * CORNER, z + down * CORNER];
            const turn = side > 0 ? (down > 0 ? Math.PI : Math.PI / 2) : down > 0 ? -Math.PI / 2 : 0;
            const far = ROUND + ROAD_WIDTH / 2 - KERB;
            flags.push(bend(cx, cz, turn, far - PAVEMENT, far - STONE, ground + STEP - 0.015));
            stones.push(bend(cx, cz, turn, far - STONE, far, ground + STEP));
            paved.push({ x0: Math.min(cx, cx - side * far), x1: Math.max(cx, cx - side * far), z0: Math.min(cz, cz - down * far), z1: Math.max(cz, cz - down * far) });
          }
        }
        let from = north + 1;
        for (const z of [...open, Infinity]) {
          const to = Math.min(z - CORNER, south - 1);
          if (to > from + 1) walk(false, x, side, from, to);
          from = z + CORNER;
        }
      }
    }

    for (const lot of town.lots) {
      const house = lots[next++];
      if (!house) continue;
      const side = lot.z > lot.streetZ ? 1 : -1;
      const back = lot.streetZ + side * (KERB + PAVEMENT);
      const { center: c, halfExtents: h } = house;
      const strip = (x0: number, x1: number, p: number, q: number): Rect => ({ x0, x1, z0: Math.min(p, q), z1: Math.max(p, q) });
      const front = c.z - side * h.z;
      const rear = c.z + side * h.z;
      if (lot.kind === 'shop') {
        lay(courts, strip(lot.x - HALF_LOT + 0.05, lot.x + HALF_LOT - 0.05, back, rear + side * 2.2), YARD);
        continue;
      }
      lay(courts, strip(c.x - h.x - 0.7, c.x + h.x + 0.7, front - side * 0.7, rear + side * 0.7), YARD - 0.03);
      lay(courts, strip(c.x - 0.8, c.x + 0.8, back, front - side * 0.7), YARD - 0.03);
      // The drive, down whichever side has room for it.
      const room = [c.x - h.x - 1 - (lot.x - HALF_LOT), lot.x + HALF_LOT - (c.x + h.x + 1)];
      const way = room[1] >= room[0] ? 1 : -1;
      const wide = Math.min(3.4, Math.max(...room) - 0.3);
      if (wide < 2) continue;
      const near = c.x + way * (h.x + 0.9);
      lay(drives, strip(Math.min(near, near + way * wide), Math.max(near, near + way * wide), back, c.z + side * 1.5), YARD - 0.04);
    }
  }
  const under = { polygonOffset: true, polygonOffsetFactor: -0.4, polygonOffsetUnits: -2 };
  const lots2: [THREE.BufferGeometry[], THREE.Material][] = [
    [flags, pavedMaterial(0.9, { color: 0x8f8c84, ...under })],
    [stones, pavedMaterial(1.1, { color: 0xa5a299, ...under })],
    [courts, pavedMaterial(1.6, { color: 0x85827a, ...under })],
    [drives, roadMaterial(40, { tarmac: 0x4d4d4c, line: 0, edges: false, ragged: 0 }, under)],
  ];
  for (const [parts, material] of lots2) {
    if (!parts.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.receiveShadow = true;
    mesh.name = 'pavements';
    scene.add(frost(underfoot(mesh)));
  }
}
