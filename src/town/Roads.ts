import * as THREE from 'three';
import type { TownData, Pt } from './TownData';
import { pavedMaterial, roadMaterial } from '../look/ground';

const FOOT = new Set(['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'track']);
/** Metres of road each repeat of a texture covers, along the road. */
const PAVE_TILE = 1.7;
/** Pavement width each side of a street. */
const PAVEMENT = 1.7;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d') as CanvasRenderingContext2D];
}

function rnd(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function texture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Concrete paving slabs, with a kerbstone and the gutter along the road edge (u = 0). */
function pavement(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const r = rnd(77);
  g.fillStyle = '#b5b2aa';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(90,88,82,0.18)' : 'rgba(235,233,225,0.2)';
    g.fillRect(r() * 256, r() * 256, 1, 1);
  }
  // Slabs: 0.6 m squares, a slightly different shade each.
  const slab = 256 / (PAVE_TILE / 0.6);
  for (let y = 0; y < 256; y += slab) for (let x = 30; x < 256; x += slab) {
    g.fillStyle = `rgba(${r() < 0.5 ? '255,255,250' : '60,58,54'},${r() * 0.06})`;
    g.fillRect(x, y, slab, slab);
  }
  g.strokeStyle = 'rgba(80,78,72,0.55)';
  g.lineWidth = 1.5;
  for (let y = 0; y <= 256; y += slab) {
    g.beginPath(); g.moveTo(30, y); g.lineTo(256, y); g.stroke();
  }
  for (let x = 30; x <= 256; x += slab) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke();
  }
  // The kerb: pale stones with joints, and a dark gutter line against the road.
  g.fillStyle = '#d2cfc6';
  g.fillRect(0, 0, 30, 256);
  g.fillStyle = 'rgba(60,60,58,0.5)';
  for (let y = 0; y < 256; y += 128) g.fillRect(0, y, 30, 2);
  g.fillStyle = '#4a4b4d';
  g.fillRect(0, 0, 4, 256);
  g.fillStyle = 'rgba(70,70,66,0.6)';
  g.fillRect(28, 0, 2, 256);
  return texture(c);
}

/**
 * Strips laid on the ground: `left` and `right` are offsets across the line (metres), `lift` how
 * far above the ground. Without a `tile` its texture coordinates are plain metres.
 */
class Strips {
  readonly pos: number[] = [];
  readonly uv: number[] = [];
  readonly index: number[] = [];

  constructor(private readonly town: TownData) {}

  add(line: Pt[], left: number, right: number, cols: number, lift: number, tile = 0): void {
    // Even steps of 2 m or less, so the strip follows the lie of the land.
    const pts: Pt[] = [];
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
    }
    if (pts.length < 2) return;
    const base = this.pos.length / 3;
    let dist = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i) dist += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
      for (let c = 0; c <= cols; c++) {
        const off = left + ((right - left) * c) / cols;
        const x = p.x + nx * off, z = p.z + nz * off;
        this.pos.push(x, this.town.heightAt(x, z) + lift, z);
        this.uv.push(...(tile ? [c / cols, dist / tile] : [off, dist]));
      }
    }
    const row = cols + 1;
    for (let i = 0; i < pts.length - 1; i++) {
      for (let c = 0; c < cols; c++) {
        const a = base + i * row + c, b = a + 1, d = a + row, e = d + 1;
        // Wound to face up whichever side of the line `left` is.
        if (right > left) this.index.push(a, b, d, b, e, d);
        else this.index.push(a, d, b, b, d, e);
      }
    }
  }

  mesh(material: THREE.Material): THREE.Mesh | null {
    if (!this.index.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.index);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = true;
    return m;
  }
}

function surface(map: THREE.Texture, offset: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: offset * 0.15, polygonOffsetUnits: offset * 2 });
}

/**
 * The town's roads and paths as real strips laid over the ground (the ground's own painted map is
 * too coarse up close): asphalt streets with a dashed white line down the main roads, paving-slab
 * pavements with kerbstones either side, tarmac footpaths and gravel tracks. Each layer sits a
 * little higher than the one under it (pavement, then road, then lines), and the streets are
 * staggered by a few millimetres so where two meet they don't flicker.
 */
export class TownRoads {
  readonly group = new THREE.Group();

  constructor(town: TownData, scene: THREE.Scene) {
    const paves = new Strips(town);
    // Each width of each kind has a material of its own, which knows where its edges are.
    const kinds = new Map<string, { strips: Strips; material: THREE.Material }>();
    const layer = (kind: 'road' | 'main' | 'path' | 'track', width: number): Strips => {
      const w = Math.round(width * 2) / 2;
      const key = `${kind}${w}`;
      let there = kinds.get(key);
      if (!there) {
        const lift = kind === 'road' || kind === 'main' ? -3 : -1;
        const params = { polygonOffset: true, polygonOffsetFactor: lift * 0.15, polygonOffsetUnits: lift * 2 };
        const look = kind === 'track' ? { dirt: 0x8a7a5c, ragged: 0.5 } : kind === 'path' ? { tarmac: 0x5e5d59, line: 0, edges: false, ragged: 0.22 } : { tarmac: 0x46484b, line: kind === 'main' ? 0.05 : 0, edges: false, ragged: 0 };
        kinds.set(key, (there = { strips: new Strips(town), material: roadMaterial(w, look, params) }));
      }
      return there.strips;
    };
    town.roads.forEach((r, i) => {
      const h = Math.round(r.width * 2) / 4;
      const stagger = (i % 9) * 0.004;
      if (FOOT.has(r.kind)) {
        // (Their edges are ragged, and run out a little past the width.)
        layer(r.kind === 'track' ? 'track' : 'path', r.width).add(r.pts, -h - 0.4, h + 0.4, 4, 0.05 + stagger);
        return;
      }
      layer(r.width >= 6.5 ? 'main' : 'road', r.width).add(r.pts, -h, h, 4, 0.1 + stagger);
      if (r.kind !== 'service') {
        // Each pavement runs from the kerb (u = 0) outward.
        paves.add(r.pts, h, h + PAVEMENT, 2, 0.07 + stagger, PAVE_TILE);
        paves.add(r.pts, -h, -h - PAVEMENT, 2, 0.07 + stagger, PAVE_TILE);
      }
    });
    // Driveways: brick paving, or tarmac.
    const under = { polygonOffset: true, polygonOffsetFactor: -0.1, polygonOffsetUnits: -1 };
    const bricks = new Strips(town);
    const tarred = new Strips(town);
    town.driveways.forEach((d, i) => {
      const half = d.paved ? 1.6 : 1.7;
      (d.paved ? bricks : tarred).add([d.a, d.b], -half, half, 3, 0.036 + (i % 5) * 0.003);
    });
    for (const [s, mat] of [[bricks, pavedMaterial(0.24, { color: 0x7a5a4d, ...under })], [tarred, roadMaterial(3.2, { tarmac: 0x5a5956, line: 0, edges: false, ragged: 0.12 }, under)], [paves, surface(pavement(), -2)], ...[...kinds.values()].map((k) => [k.strips, k.material] as const)] as [Strips, THREE.Material][]) {
      const m = s.mesh(mat);
      if (m) this.group.add(m);
    }
    scene.add(this.group);
  }
}
