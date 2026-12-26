import * as THREE from 'three';
import { bauble, bulbs, festiveMesh, festivePlastic, glassBall, put, star, v3, type Parts } from './festive';
import { snowy, type PaintColor } from './shader';
import { mulberry32 } from '../utils/rng';

/**
 * Adds decorations to a loaded model. They're left out of its bounds, which the game measures
 * for colliders, footprints and scale, so a decorated model is exactly the size it always was.
 */
function attach(root: THREE.Object3D, parts: Parts, bounds: THREE.Box3): void {
  if (!parts.length) return;
  const mesh = festiveMesh(parts, false);
  mesh.geometry.boundingBox = new THREE.Box3().setFromCenterAndSize(bounds.getCenter(v3(0, 0, 0)), v3(0, 0, 0));
  mesh.name = 'decorations';
  mesh.userData.noShadow = true;
  // The model's own node may be turned or scaled.
  mesh.applyMatrix4(root.matrix.clone().invert());
  root.add(mesh);
}

/** Snow on a loaded model's own materials. Each file has its own, so they can be changed in place. */
export function snowModel(root: THREE.Object3D, from?: number): void {
  const seen = new Set<THREE.Material>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const mat of (Array.isArray(o.material) ? o.material : [o.material]) as THREE.Material[]) {
      if (seen.has(mat) || mat.transparent || !(mat instanceof THREE.MeshStandardMaterial)) continue;
      seen.add(mat);
      snowy(mat, 1, from);
    }
  });
}

/** What a kind of plant is hung with at Christmas, seen close to and from further off. */
export interface Trimmings {
  near: THREE.BufferGeometry;
  mid: THREE.BufferGeometry;
  material: THREE.Material;
}

/**
 * Glass baubles hung among the outer leaves of a kind of plant, spread out over it, and a star on
 * top, or in a bunch round the heart of a palm. They go where a leaf is, a little way in, and not at the corners of the cards the leaves are
 * drawn on, which can be some way out in the empty air.
 */
export function trimmings(leaves: THREE.BufferGeometry, height: number, count: number, how: 'star' | 'baubles' | 'bunch', seed: number): Trimmings | null {
  const rng = mulberry32(seed);
  leaves.computeBoundingBox();
  const bounds = leaves.boundingBox as THREE.Box3;
  const size = bounds.getSize(v3(0, 0, 0));
  const { position: pos, plant } = leaves.attributes;
  const index = leaves.index as THREE.BufferAttribute;
  const spots: THREE.Vector3[] = [];
  for (let i = 0; i < index.count; i += 6) {
    if (plant.getW(index.getX(i)) > 0.5) continue; // wood
    const p = v3(0, 0, 0);
    for (let k = 0; k < 6; k++) p.add(v3(0, 0, 0).fromBufferAttribute(pos, index.getX(i + k)));
    p.divideScalar(6);
    const out = Math.hypot(p.x, p.z);
    if (p.y < height * 0.24 || p.y > height * 0.93 || out < size.x * 0.1) continue;
    spots.push(p.setX(p.x * 0.95).setZ(p.z * 0.95));
  }
  if (!spots.length) return null;
  // Each new one goes on the spot furthest from the rest, of those that are well out from the trunk.
  const reach = Math.max(...spots.map((s) => Math.hypot(s.x, s.z)));
  const outer = spots.filter((s) => {
    const out = Math.hypot(s.x, s.z) / reach;
    return how === 'bunch' ? out < 0.38 : out > 0.8 - 0.62 * (s.y / height);
  });
  const from = outer.length > count ? outer : spots;
  const chosen = [from[Math.floor(rng() * from.length)]];
  const apart = from.map((s) => s.distanceTo(chosen[0]));
  while (chosen.length < count) {
    let best = 0;
    for (let i = 1; i < from.length; i++) if (apart[i] > apart[best]) best = i;
    if (apart[best] < height * 0.05) break;
    chosen.push(from[best]);
    for (let i = 0; i < from.length; i++) apart[i] = Math.min(apart[i], from[i].distanceTo(from[best]));
  }
  const colors: PaintColor[] = ['red', 'gold', 'blue', 'silver', 'pink'];
  const r = height * 0.0165;
  const make = (close: boolean): THREE.BufferGeometry => {
    const parts: Parts = [];
    chosen.forEach((p, i) => {
      const big = r * (0.8 + 0.4 * ((i * 0.618) % 1));
      if (close) parts.push(glassBall(big, p, colors[i % colors.length]));
      else parts.push(bauble(big * 1.08, p, colors[i % colors.length], 0.06));
    });
    if (how === 'star') parts.push(...put(star(height * 0.06), 0, height * 1.02, 0, seed));
    return festiveMesh(parts, false).geometry;
  };
  return { near: make(true), mid: make(false), material: festivePlastic() };
}

/**
 * Strings fairy lights round a building model at its eaves: rays from outside find the walls (and
 * the height where the most sticks out is taken for the edge of the roof). Tall ones get a few rings.
 */
export function stringLights(root: THREE.Object3D, tall = false): void {
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(v3(0, 0, 0));
  const caster = new THREE.Raycaster();
  const wide = Math.max(size.x, size.z);
  const ring = (y: number, perSide: number): THREE.Vector3[] => {
    const hits: THREE.Vector3[] = [];
    for (const [ax, az] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const span = ax ? size.z : size.x;
      const n = Math.max(3, Math.round((perSide * span) / wide));
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.5) / n - 0.5) * span * 0.98;
        const from = v3((bounds.min.x + bounds.max.x) / 2 + ax * size.x - az * t, y, (bounds.min.z + bounds.max.z) / 2 + az * size.z + ax * t);
        caster.set(from, v3(-ax, 0, -az));
        const hit = caster.intersectObject(root, true)[0];
        // A wall on this side, not something right across the building.
        if (hit && hit.distance < (ax ? size.x : size.z) * 0.95) hits.push(hit.point.addScaledVector(v3(ax, 0, az), wide * 0.004));
      }
    }
    return hits;
  };
  const reach = (points: THREE.Vector3[]): number =>
    points.reduce((s, p) => s + Math.max(Math.abs(p.x - (bounds.min.x + bounds.max.x) / 2) / size.x, Math.abs(p.z - (bounds.min.z + bounds.max.z) / 2) / size.z), 0) / Math.max(1, points.length) + Math.min(1, points.length / 16) * 0.5;
  let eaves = bounds.min.y + size.y * 0.5;
  let best = -1;
  const lowest = tall ? 0.6 : 0.34;
  for (let i = 0; i <= 14; i++) {
    const y = bounds.min.y + size.y * (lowest + (i / 14) * (0.94 - lowest));
    const score = reach(ring(y, 5));
    if (score > best + 0.004) {
      best = score;
      eaves = y;
    }
  }
  const points = ring(eaves, 12);
  if (tall) for (const f of [0.3, 0.52]) points.push(...ring(bounds.min.y + (eaves - bounds.min.y) * f, 9));
  attach(root, bulbs(points, wide * 0.0095), bounds);
}
