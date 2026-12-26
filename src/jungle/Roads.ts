import * as THREE from 'three';
import type { Clearing } from './Forest';
import { roadMaterial } from '../look/ground';

const WIDTH = 5.2;
const ROAD_Y = 0.025;

/** A dirt road (or track) through the jungle, smoothed through its way points. */
export class Roads {
  /** Each road as points about three metres apart. */
  readonly paths: THREE.Vector2[][] = [];
  /** Bare ground the forest keeps off. */
  readonly clearings: Clearing[] = [];
  private readonly material = roadMaterial(WIDTH, { dirt: 0x6a5236, weeds: 0x4f6630, ragged: 1.1, wooded: true }, { polygonOffset: true, polygonOffsetFactor: -0.45, polygonOffsetUnits: -3 });

  constructor(private readonly scene: THREE.Scene, roads: [number, number][][]) {
    for (const way of roads) this.add(way);
  }

  private add(way: [number, number][]): void {
    const curve = new THREE.CatmullRomCurve3(way.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'catmullrom', 0.5);
    const n = Math.max(2, Math.round(curve.getLength() / 3));
    const pts = curve.getSpacedPoints(n).map((v) => new THREE.Vector2(v.x, v.z));
    this.paths.push(pts);
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const half = WIDTH / 2 + 0.8; // the verge is ragged, and this is as far as it gets
    let along = 0;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const dir = new THREE.Vector2(b.x - a.x, b.y - a.y).normalize();
      const nx = -dir.y * half;
      const nz = dir.x * half;
      if (i > 0) along += p.distanceTo(pts[i - 1]);
      uv.push(half, along, -half, along);
      pos.push(p.x + nx, ROAD_Y, p.y + nz, p.x - nx, ROAD_Y, p.y - nz);
      if (i > 0) {
        const k = (i - 1) * 2;
        idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
      if (i % 2 === 0) this.clearings.push({ x: p.x, z: p.y, r: WIDTH / 2 + 1.8 });
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.material);
    m.receiveShadow = true;
    this.scene.add(m);
  }

  /** Whether (x, z) is on a road, give or take. */
  has(x: number, z: number): boolean {
    return this.paths.some((path) => path.some((p) => (p.x - x) ** 2 + (p.y - z) ** 2 < 2.6 ** 2));
  }

  /** The point of any road nearest (x, z). */
  nearest(x: number, z: number): THREE.Vector2 {
    let best = this.paths[0][0];
    let bestD = Infinity;
    for (const path of this.paths) {
      for (const p of path) {
        const d = (p.x - x) ** 2 + (p.y - z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
    }
    return best;
  }
}
