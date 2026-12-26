import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PartBuilder } from '../utils/modelKit';
import { plastic } from '../utils/plastic';
import { mulberry32 } from '../utils/rng';
import { WATER_GROUPS } from '../prison/groups';
import type { Clearing } from './Forest';
import { frost, shoreMaterial, wornGround } from '../look/ground';
import { groveIn } from '../look/flora/Grove';
import { HEDGEROW } from '../look/flora/species';
import { rockGeometry, stoneMaterial } from '../look/rock';
import { placement } from '../utils/instancing';
import { waterMaterial, waterMesh } from '../look/water';
import { timber } from '../look/aged';

/** The river runs west to east across the jungle, wandering a little. It's level at x = 0 and x = ±173, where the bridges go. */
export const riverZ = (x: number): number => 96 + 14 * Math.cos(x / 55);
/** How wide it is at `x`, in metres. */
export const riverWidth = (x: number): number => 11 + 2 * Math.sin(x / 23 + 1);

const STEP = 1.5;
const BRIDGE_HALF_WIDTH = 2.1;
/** How much longer a bridge is than the river's wide. */
const DECK_BEYOND = 7;
/** The bare earth along the water's edge, and about how far it goes. */
const BANK = 0x5f5138;
const BANK_REACH = 1.7;

export interface Zone {
  x: number;
  z: number;
  r: number;
}

export interface Bridge {
  x: number;
  z: number;
  /** Which way the river runs here (a unit vector). */
  dir: THREE.Vector2;
  /** The two ends, on the south and north banks. */
  south: THREE.Vector2;
  north: THREE.Vector2;
}

const PONDS: Zone[] = [
  { x: -178, z: 128, r: 16 },
  { x: 74, z: -52, r: 15 },
  { x: -46, z: -84, r: 11 },
];

/**
 * The lie of the land: a river with bridges (the only way across), ponds, and rock outcrops that
 * make cover. The ground itself is flat; water is a wall to soldiers (a collider only walking
 * notices: shots and sight go over it).
 */
export class Terrain {
  readonly bridges: Bridge[] = [];
  readonly ponds = PONDS;
  readonly rocks: Zone[] = [];
  /** Ground the forest leaves bare. */
  readonly clearings: Clearing[] = [];
  private readonly body: RAPIER.RigidBody;

  constructor(
    private readonly world: RAPIER.World,
    private readonly scene: THREE.Scene,
    private readonly half: number,
    bridgeXs: number[],
    /** Places that already have something on them, which rocks keep clear of. */
    avoid: Zone[],
    seed: number,
    /** Whether there's a road at a place, so a bridge there needs no track of its own. */
    private readonly isRoad: (x: number, z: number) => boolean,
  ) {
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (const bx of bridgeXs) this.bridges.push(this.makeBridge(bx));
    this.river();
    for (const b of this.bridges) this.buildBridge(b);
    for (const p of PONDS) this.pond(p);
    this.outcrops(avoid, seed);
  }

  /** Whether (x, z) is on a bridge's deck, or within `margin` of it. */
  onBridge(x: number, z: number, margin = 0): boolean {
    return this.bridges.some((b) => {
      const [dx, dz] = [x - b.x, z - b.z];
      const along = Math.abs(dz * b.dir.x - dx * b.dir.y);
      return along < (riverWidth(b.x) + DECK_BEYOND) / 2 + margin && Math.abs(dx * b.dir.x + dz * b.dir.y) < BRIDGE_HALF_WIDTH + margin;
    });
  }

  /** Whether (x, z) is under water. */
  isWater(x: number, z: number): boolean {
    if (Math.abs(z - riverZ(x)) < riverWidth(x) / 2 && !this.bridges.some((b) => Math.abs(x - b.x) < BRIDGE_HALF_WIDTH)) return true;
    return PONDS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r);
  }

  /** -1 north of the river, 1 south of it, 0 in it (on a bridge). */
  private side(x: number, z: number): number {
    const d = z - riverZ(x);
    const w = riverWidth(x) / 2 + 0.3;
    return d < -w ? -1 : d > w ? 1 : 0;
  }

  /**
   * Where a soldier at (fx, fz) should head to get to (tx, tz): straight there, unless the river
   * is in between, in which case it's the end of the nearest bridge (and across it).
   */
  route(fx: number, fz: number, tx: number, tz: number): { x: number; z: number } {
    const sa = this.side(fx, fz);
    const sb = this.side(tx, tz);
    if (sa === sb || this.bridges.length === 0) return { x: tx, z: tz };
    if (sa === 0) {
      // On a bridge: carry on to the far end, then off.
      const b = this.bridges.reduce((a, c) => (Math.abs(a.x - fx) < Math.abs(c.x - fx) ? a : c));
      const end = sb > 0 || (sb === 0 && tz > fz) ? b.south : b.north;
      return { x: end.x, z: end.y };
    }
    if (sb === 0) return { x: tx, z: tz };
    let best: Bridge | null = null;
    let bestCost = Infinity;
    for (const b of this.bridges) {
      const near = sa > 0 ? b.south : b.north;
      const far = sa > 0 ? b.north : b.south;
      const cost = Math.hypot(fx - near.x, fz - near.y) + near.distanceTo(far) + Math.hypot(tx - far.x, tz - far.y);
      if (cost < bestCost) {
        bestCost = cost;
        best = b;
      }
    }
    const b = best as Bridge;
    const near = sa > 0 ? b.south : b.north;
    const far = sa > 0 ? b.north : b.south;
    // On the line of the bridge and at (or past) its near end: straight across. Otherwise line up with that end first.
    const ax = (far.x - near.x) / near.distanceTo(far);
    const az = (far.y - near.y) / near.distanceTo(far);
    const along = (fx - near.x) * ax + (fz - near.y) * az;
    const across = Math.abs((fx - near.x) * az - (fz - near.y) * ax);
    return across < 2.4 && along > -1 ? { x: far.x, z: far.y } : { x: near.x, z: near.y };
  }

  private box(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw: number, water: boolean): void {
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    if (water) desc.setCollisionGroups(WATER_GROUPS);
    this.world.createCollider(desc, this.body);
  }

  private makeBridge(x: number): Bridge {
    const z = riverZ(x);
    const dz = (riverZ(x + 0.5) - riverZ(x - 0.5)) / 1;
    const dir = new THREE.Vector2(1, dz).normalize();
    const n = new THREE.Vector2(-dir.y, dir.x); // points south
    const reach = riverWidth(x) / 2 + 2.8;
    return {
      x,
      z,
      dir,
      south: new THREE.Vector2(x, z).addScaledVector(n, reach),
      north: new THREE.Vector2(x, z).addScaledVector(n, -reach),
    };
  }

  // ---------- the river ----------

  private river(): void {
    const xs: number[] = [];
    for (let x = -this.half - 8; x <= this.half + 8; x += STEP) xs.push(x);
    const frame = (x: number) => {
      const dir = new THREE.Vector2(1, riverZ(x + 0.5) - riverZ(x - 0.5)).normalize();
      return { dir, n: new THREE.Vector2(-dir.y, dir.x) };
    };
    // Its two banks: strips from just under the water to as far out as the bare earth ever gets.
    const out = BANK_REACH + 2;
    const pos0: number[] = [];
    const uv0: number[] = [];
    const idx0: number[] = [];
    for (const side of [-1, 1]) {
      const first = pos0.length / 3;
      xs.forEach((x, i) => {
        const { n } = frame(x);
        const w = riverWidth(x) / 2;
        for (const d of [-0.8, out]) {
          pos0.push(x + n.x * (w + d) * side, 0.03, riverZ(x) + n.y * (w + d) * side);
          uv0.push(d, i * STEP);
        }
        if (i === 0) return;
        const a = first + (i - 1) * 2;
        if (side > 0) idx0.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
        else idx0.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      });
    }
    const banks = new THREE.BufferGeometry();
    banks.setAttribute('position', new THREE.Float32BufferAttribute(pos0, 3));
    banks.setAttribute('uv', new THREE.Float32BufferAttribute(uv0, 2));
    banks.setIndex(idx0);
    banks.computeVertexNormals();
    const bank = new THREE.Mesh(banks, shoreMaterial(BANK_REACH, { color: BANK, polygonOffset: true, polygonOffsetFactor: -0.3, polygonOffsetUnits: -2 }));
    bank.receiveShadow = true;
    this.scene.add(bank);
    // What's under the water: a dark bed, so that the turf of the jungle's floor doesn't show through.
    // The water, with a bed that shelves away from either side.
    const across = [-1, -0.8, -0.45, 0, 0.45, 0.8, 1];
    const pos: number[] = [];
    const bed: number[] = [];
    const idx: number[] = [];
    xs.forEach((x, i) => {
      const { n } = frame(x);
      const w = riverWidth(x) / 2 + 0.5;
      for (const a of across) {
        pos.push(x + n.x * w * a, 0.06, riverZ(x) + n.y * w * a);
        bed.push(1.5 * (1 - a * a));
      }
      if (i === 0) return;
      const row = (i - 1) * across.length;
      for (let k = 0; k < across.length - 1; k++) idx.push(row + k, row + k + 1, row + k + across.length, row + k + 1, row + k + 1 + across.length, row + k + across.length);
    });
    const water = new THREE.BufferGeometry();
    water.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    water.setAttribute('bed', new THREE.Float32BufferAttribute(bed, 1));
    water.setIndex(idx);
    this.scene.add(waterMesh(water, waterMaterial({ deep: 0x33401f, clear: 0.75, chop: 0.55, flow: new THREE.Vector2(0.7, 0), bed: true, offset: -4 })));

    // Reeds in beds along both edges, and none by the bridges.
    const rng = mulberry32(4071);
    for (const x of xs) {
      if (this.bridges.some((b) => Math.abs(x - b.x) < 7)) continue;
      const { n } = frame(x);
      for (const side of [-1, 1]) {
        if (Math.sin(x * 0.11 + side * 2) + Math.sin(x * 0.043 + side) < 0.35) continue;
        for (let k = 0; k < 2; k++) {
          const d = riverWidth(x) / 2 + 0.2 - rng() * rng() * 1.3;
          this.reed(x + (rng() - 0.5) * STEP + n.x * d * side, riverZ(x) + n.y * d * side, rng);
        }
      }
    }

    // The wall in the water: boxes along the river, with a gap at each bridge.
    for (const x of xs) {
      if (this.bridges.some((b) => Math.abs(x - b.x) < BRIDGE_HALF_WIDTH + 1)) continue;
      const { dir } = frame(x);
      this.box(x, 2, riverZ(x), STEP * 0.6, 2, riverWidth(x) / 2 + 0.6, -Math.atan2(dir.y, dir.x), true);
    }

    // Keep the forest off the water and the banks, and cut a track through it to each bridge.
    for (let i = 0; i < xs.length; i += 5) {
      const x = xs[i];
      this.clearings.push({ x, z: riverZ(x), r: riverWidth(x) / 2 + 3.5 });
    }
    for (const b of this.bridges) this.clearings.push({ x0: b.x - 3.6, x1: b.x + 3.6, z0: b.z - 34, z1: b.z + 34 });
  }

  private buildBridge(b: Bridge): void {
    const L = riverWidth(b.x) + DECK_BEYOND;
    const plank = timber(0x9a6b3e);
    const plankDark = timber(0x7b5230);
    const post = timber(0x5a3b24);
    const p = new PartBuilder();
    // Planks across the deck (length runs along local x, from bank to bank).
    for (let i = 0, x = -L / 2 + 0.25; x < L / 2; i++, x += 0.52) p.add(new THREE.BoxGeometry(0.46, 0.08, BRIDGE_HALF_WIDTH * 2), i % 2 ? plankDark : plank, x, 0.07, 0);
    for (const s of [-1, 1]) {
      p.add(new THREE.BoxGeometry(L, 0.22, 0.3), post, 0, 0.0, s * (BRIDGE_HALF_WIDTH - 0.3));
      p.add(new THREE.BoxGeometry(L, 0.12, 0.14), post, 0, 1.0, s * (BRIDGE_HALF_WIDTH + 0.05));
      p.add(new THREE.BoxGeometry(L, 0.1, 0.1), post, 0, 0.55, s * (BRIDGE_HALF_WIDTH + 0.05));
      for (let x = -L / 2 + 0.3; x <= L / 2 - 0.2; x += 2.2) p.add(new THREE.BoxGeometry(0.2, 1.15, 0.2), post, x, 0.55, s * (BRIDGE_HALF_WIDTH + 0.05));
    }
    // Piles standing in the water.
    for (let x = -L / 2 + 2.5; x < L / 2 - 1; x += 3.4) for (const s of [-1, 1]) p.add(new THREE.CylinderGeometry(0.22, 0.22, 1.2, 6), post, x, -0.2, s * (BRIDGE_HALF_WIDTH - 0.2));
    const group = new THREE.Group();
    // The deck's length is across the river: the river's direction turned a quarter.
    const yaw = -Math.atan2(b.dir.y, b.dir.x) + Math.PI / 2;
    group.position.set(b.x, 0, b.z);
    group.rotation.y = yaw;
    p.buildInto(group, true, true);
    frost(group);
    this.scene.add(group);
    // Rails on both sides, so nobody steps off into the water.
    for (const s of [-1, 1]) {
      const off = new THREE.Vector2(b.dir.x, b.dir.y).multiplyScalar(s * (BRIDGE_HALF_WIDTH + 0.1));
      this.box(b.x + off.x, 1, b.z + off.y, L / 2, 1, 0.12, yaw, true);
    }
    // A trodden path up to it from either side, if there's no road over it.
    if (this.isRoad(b.x, b.z)) return;
    const paths = [-1, 1].map((s) => ({ x: b.x, z: b.z + s * (riverWidth(b.x) / 2 + 2), r: 1.5, to: { x: b.x, z: b.z + s * 32 } }));
    this.scene.add(wornGround(paths, 0.02, 0x7a6a48));
  }

  // ---------- ponds ----------

  private pond(p: Zone): void {
    const out = BANK_REACH + 2;
    const ring = new THREE.RingGeometry(p.r - 0.8, p.r + out, 56, 1).rotateX(-Math.PI / 2);
    const on = ring.attributes.position;
    const across = ring.attributes.uv;
    for (let i = 0; i < on.count; i++) across.setXY(i, Math.hypot(on.getX(i), on.getZ(i)) - p.r, 0);
    const shore = new THREE.Mesh(ring, shoreMaterial(BANK_REACH, { color: BANK, polygonOffset: true, polygonOffsetFactor: -0.3, polygonOffsetUnits: -2 }));
    shore.position.set(p.x, 0.03, p.z);
    const surface = new THREE.RingGeometry(0, p.r + 0.3, 64, 6).rotateX(-Math.PI / 2);
    const at = surface.attributes.position;
    surface.setAttribute('bed', new THREE.Float32BufferAttribute(Array.from({ length: at.count }, (_, i) => Math.min(1.6, (p.r + 0.3 - Math.hypot(at.getX(i), at.getZ(i))) * 0.45)), 1));
    const water = waterMesh(surface, waterMaterial({ deep: 0x2c3a1c, clear: 0.7, chop: 0.35, bed: true, offset: -4 }));
    water.position.set(p.x, 0.06, p.z);
    shore.receiveShadow = true;
    this.scene.add(shore, water);
    this.world.createCollider(RAPIER.ColliderDesc.cylinder(2, p.r).setTranslation(p.x, 2, p.z).setCollisionGroups(WATER_GROUPS), this.body);
    // Beds of reeds round the edge, and rafts of lily pads.
    const rng = mulberry32(Math.floor(p.x * 31 + p.z * 17));
    const phase = rng() * 6.3;
    for (let i = 0; i < p.r * 7; i++) {
      const a = rng() * Math.PI * 2;
      if (Math.sin(a * 2 + phase) + Math.sin(a * 5 + phase * 2) * 0.7 < 0.1) continue;
      const r = p.r + 0.3 - rng() * rng() * 2.4;
      this.reed(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, rng);
    }
    const b = new PartBuilder();
    const pads = [0x47682c, 0x55762f, 0x3b5c2a].map((c) => plastic(c));
    for (let raft = 0; raft < 4; raft++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * (p.r - 4.5);
      for (let i = 0; i < 9; i++) {
        const b2 = rng() * Math.PI * 2;
        const r2 = Math.sqrt(rng()) * 2.6;
        const wide = 0.24 + rng() * 0.26;
        // A leaf with a slit in it, its rim turned up a touch.
        const leaf = new THREE.RingGeometry(0.001, wide, 16, 2, rng() * 6.3, 6).rotateX(-Math.PI / 2);
        const at = leaf.attributes.position;
        for (let v = 0; v < at.count; v++) if (Math.hypot(at.getX(v), at.getZ(v)) > wide * 0.9) at.setY(v, 0.022);
        leaf.computeVertexNormals();
        b.add(leaf, pads[i % 3], p.x + Math.cos(a) * r + Math.cos(b2) * r2, 0.085 + i * 0.002, p.z + Math.sin(a) * r + Math.sin(b2) * r2);
      }
    }
    b.buildInto(this.scene as unknown as THREE.Object3D, false, true);
    this.clearings.push({ x: p.x, z: p.z, r: p.r + 3 });
  }

  /** One clump of reeds, standing in the water's edge. */
  private reed(x: number, z: number, rng: () => number): void {
    const reeds = HEDGEROW.find((s) => s.name === 'reeds');
    if (reeds) groveIn(this.scene, reeds).plant(placement(x, -0.05, z, rng() * Math.PI * 2, 1.3 + rng() * 0.9));
  }

  // ---------- rocks ----------

  private outcrops(avoid: Zone[], seed: number): void {
    const rng = mulberry32(seed);
    const grey = [stoneMaterial(0x85827a, 0.55), stoneMaterial(0x716f69, 0.7), stoneMaterial(0x8f897c, 0.45)];
    const b = new PartBuilder();
    let tries = 0;
    while (this.rocks.length < 14 && tries++ < 600) {
      const x = (rng() * 2 - 1) * (this.half - 18);
      const z = (rng() * 2 - 1) * (this.half - 18);
      const r = 5 + rng() * 3;
      if (Math.abs(z - riverZ(x)) < riverWidth(x) / 2 + r + 6) continue;
      if (avoid.some((a) => Math.hypot(x - a.x, z - a.z) < a.r + r + 4)) continue;
      if (PONDS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + r + 5)) continue;
      if (this.rocks.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + r + 10)) continue;
      if (this.bridges.some((br) => Math.abs(x - br.x) < 8 && Math.abs(z - br.z) < 40)) continue;
      this.rocks.push({ x, z, r });
      const n = 4 + Math.floor(rng() * 4);
      for (let i = 0; i < n; i++) {
        const a = rng() * Math.PI * 2;
        const d = i === 0 ? 0 : rng() * (r - 1.6);
        const size = i === 0 ? 2.1 + rng() * 1.2 : 0.9 + rng() * 1.5;
        const bx = x + Math.cos(a) * d;
        const bz = z + Math.sin(a) * d;
        const sy = 0.75 + rng() * 0.45;
        b.add(rockGeometry(i + this.rocks.length, size > 1.5), grey[Math.floor(rng() * grey.length)], bx, size * sy * 0.6, bz, rng() * 0.5, rng() * 6.3, rng() * 0.5, size, size * sy, size * (0.8 + rng() * 0.4));
        this.world.createCollider(RAPIER.ColliderDesc.cylinder(size * sy * 0.6, size * 0.85).setTranslation(bx, size * sy * 0.6, bz), this.body);
      }
      this.clearings.push({ x, z, r: r + 1.5 });
    }
    for (const mesh of b.buildInto(this.scene as unknown as THREE.Object3D, true, true)) frost(mesh);
  }
}
