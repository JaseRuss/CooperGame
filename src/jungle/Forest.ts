import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { AssetLibrary } from '../world/AssetLibrary';
import { HitRegistry } from '../combat/HitRegistry';
import { toppleInstances } from '../world/toppleInstances';
import { TreeManager } from '../world/TreeManager';
import type { Tree, ToppleSize } from '../world/Tree';
import { instanceTemplate, placement } from '../utils/instancing';
import { mulberry32 } from '../utils/rng';

/** A trunk: thin, so you can squeeze between them, and it goes over about a second after a jam hit. */
const TRUNK: ToppleSize = { colliderRadius: 0.5, colliderHalfHeight: 2.4, triggerRadius: 1, fallDuration: 1.15 };
/** Spacing of the planting grid, the share of grid cells that get a tree, and how far each is jostled. */
const CELL = 5.6;
const DENSITY = 0.86;
const JITTER = 0.42;
/** How tall the trees stand, in metres: most of them nearer the first, with a few that come up out above the rest. */
const TREE_HEIGHT: [number, number] = [6.8, 15.5];
/** How many plants there are under the trees, how many grow together, and how the kinds share it out. (Most are knee-high: you've to be able to see who's shooting at you.) */
const BUSH_COUNT = 58000;
const PATCH = 9;
const SHARE: Record<string, number> = { fern: 0.4, seedling: 0.34, palmetto: 0.075, bush: 0.06, sapling: 0.06, banana: 0.045, bamboo: 0.02 };
/** They're drawn a square of the forest at a time, this many metres across. */
const SQUARE = 80;
/** How far the trees go on past the edge of the map, only to be looked at. */
const BEYOND = 42;

export type Clearing = { x: number; z: number; r: number } | { x0: number; x1: number; z0: number; z1: number } | ((x: number, z: number, margin: number) => boolean);

export const inside = (c: Clearing, x: number, z: number, margin: number): boolean =>
  typeof c === 'function' ? c(x, z, margin) : 'r' in c ? Math.hypot(x - c.x, z - c.z) < c.r + margin : x > c.x0 - margin && x < c.x1 + margin && z > c.z0 - margin && z < c.z1 + margin;

/**
 * The jungle: thousands of trees close together (every one a trunk you can bump into, and every
 * one a thing a jam glob can knock flat), plus undergrowth you can walk through. Clearings are
 * left for the camp, the airbase, the outposts and the lookout towers.
 */
export class Forest {
  readonly hits = new HitRegistry();
  readonly trees: Tree[] = [];
  private readonly manager: TreeManager;
  private readonly grid = new Map<number, Tree[]>();
  fallen = 0;

  constructor(world: RAPIER.World, scene: THREE.Scene, assets: AssetLibrary, half: number, clearings: Clearing[], seed: number, groundAt: (x: number, z: number) => number = () => 0) {
    const rng = mulberry32(seed);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const names = assets.names('jungleTree');
    // One scale per model, so every kind comes out about the same height.
    const baseHeight = new Map<string, number>();
    for (const name of names) baseHeight.set(name, new THREE.Box3().setFromObject(assets.template('jungleTree', name)).getSize(new THREE.Vector3()).y || 1);
    const byModel = new Map<string, { x: number; y: number; z: number; yaw: number; scale: number }[]>();
    for (let gx = -half + CELL; gx < half - CELL; gx += CELL) {
      for (let gz = -half + CELL; gz < half - CELL; gz += CELL) {
        if (rng() > DENSITY) continue;
        const x = gx + (rng() - 0.5) * CELL * 2 * JITTER;
        const z = gz + (rng() - 0.5) * CELL * 2 * JITTER;
        if (clearings.some((c) => inside(c, x, z, 1.2))) continue;
        const name = names[Math.floor(rng() * names.length)];
        const height = TREE_HEIGHT[0] + Math.pow(rng(), 1.9) * (TREE_HEIGHT[1] - TREE_HEIGHT[0]);
        let list = byModel.get(name);
        if (!list) byModel.set(name, (list = []));
        list.push({ x, y: groundAt(x, z), z, yaw: rng() * Math.PI * 2, scale: height / (baseHeight.get(name) as number) });
      }
    }
    for (const [name, placements] of byModel) {
      this.trees.push(...toppleInstances(world, scene, this.hits, body, assets.template('jungleTree', name), placements, TRUNK, false));
    }
    // Past the edge there's only more of the same, for as far as you can make out.
    const edge = new Map<string, { name: string; list: THREE.Matrix4[] }>();
    const far = half + BEYOND;
    const more = mulberry32(seed + 1);
    for (let gx = -far; gx < far; gx += CELL) {
      for (let gz = -far; gz < far; gz += CELL) {
        if (Math.max(Math.abs(gx), Math.abs(gz)) < half - CELL * 0.4 || more() > DENSITY) continue;
        const x = gx + (more() - 0.5) * CELL * 2 * JITTER;
        const z = gz + (more() - 0.5) * CELL * 2 * JITTER;
        if (clearings.some((c) => inside(c, x, z, 1.2))) continue;
        const name = names[Math.floor(more() * names.length)];
        const height = TREE_HEIGHT[0] + Math.pow(more(), 1.9) * (TREE_HEIGHT[1] - TREE_HEIGHT[0]);
        const square = `${name} ${Math.floor(x / SQUARE)} ${Math.floor(z / SQUARE)}`;
        let there = edge.get(square);
        if (!there) edge.set(square, (there = { name, list: [] }));
        there.list.push(placement(x, groundAt(x, z), z, more() * Math.PI * 2, height / (baseHeight.get(name) as number)));
      }
    }
    for (const { name, list } of edge.values()) scene.add(instanceTemplate(assets.template('jungleTree', name), list));
    this.manager = new TreeManager(this.trees);
    for (const t of this.trees) {
      const k = this.key(t.position.x, t.position.z);
      let cell = this.grid.get(k);
      if (!cell) this.grid.set(k, (cell = []));
      cell.push(t);
      const was = t.onFall;
      t.onFall = () => {
        was?.();
        this.fallen++;
      };
    }

    // Undergrowth: ferns, bushes and the like with no collision. Each kind grows in patches.
    const kinds = assets.names('undergrowth');
    const total = kinds.reduce((sum, k) => sum + (SHARE[k] ?? 0.1), 0);
    const per = new Map<string, { name: string; list: THREE.Matrix4[] }>();
    for (let i = 0; i < BUSH_COUNT; i += PATCH) {
      const cx = (rng() * 2 - 1) * (half + BEYOND * 0.6);
      const cz = (rng() * 2 - 1) * (half + BEYOND * 0.6);
      let pick = rng() * total;
      const name = kinds.find((k) => (pick -= SHARE[k] ?? 0.1) <= 0) ?? kinds[0];
      const small = name === 'fern' || name === 'seedling';
      for (let k = 0; k < PATCH; k++) {
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * (name === 'bamboo' ? 2.6 : small ? 3.4 : 6);
        const x = cx + Math.cos(a) * r;
        const z = cz + Math.sin(a) * r;
        const size = small ? 1.7 + rng() * rng() * 3.4 : 2.2 + rng() * 2;
        // (The small ones come out a little way from under the trees.)
        if (clearings.some((c) => inside(c, x, z, small ? -1.4 * rng() : 0))) continue;
        const square = `${name} ${Math.floor(x / SQUARE)} ${Math.floor(z / SQUARE)}`;
        let there = per.get(square);
        if (!there) per.set(square, (there = { name, list: [] }));
        there.list.push(placement(x, groundAt(x, z), z, rng() * Math.PI * 2, size));
      }
    }
    for (const { name, list } of per.values()) {
      // (Each square's a group to itself, or they'd all be gathered into one again: see `groveIn`.)
      scene.add(instanceTemplate(assets.template('undergrowth', name), list));
    }
  }

  private key(x: number, z: number): number {
    return Math.floor(x / 12) * 4096 + Math.floor(z / 12);
  }

  /** Trees within `r` of (x, z) that are still standing. */
  near(x: number, z: number, r: number): Tree[] {
    const out: Tree[] = [];
    for (let cx = Math.floor((x - r) / 12); cx <= Math.floor((x + r) / 12); cx++) {
      for (let cz = Math.floor((z - r) / 12); cz <= Math.floor((z + r) / 12); cz++) {
        const cell = this.grid.get(cx * 4096 + cz);
        if (!cell) continue;
        for (const t of cell) if (!t.fallen && Math.hypot(t.position.x - x, t.position.z - z) <= r) out.push(t);
      }
    }
    return out;
  }

  /** Knocks flat every standing tree within `radius` of `point`, falling away along `dir`. Returns how many. */
  fell(point: THREE.Vector3, dir: THREE.Vector3, radius: number): number {
    let n = 0;
    for (const t of this.near(point.x, point.z, radius)) {
      // Each falls away from the middle of the blast (or the way the jam was flying, for a hit right on it).
      const away = new THREE.Vector3(t.position.x - point.x, 0, t.position.z - point.z);
      if (away.lengthSq() < 0.25) away.set(dir.x, 0, dir.z);
      t.knockDown(away.normalize());
      n++;
    }
    return n;
  }

  update(dt: number): void {
    this.manager.update(dt, []);
  }
}
