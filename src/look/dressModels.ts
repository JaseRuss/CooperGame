import * as THREE from 'three';
import { bauble, bulbs, festiveMesh, put, star, v3, type Parts } from './festive';
import { snowy, type PaintColor } from './shader';
import { mulberry32 } from '../utils/rng';

/** Every mesh under `root` with its place in the model's own space. */
function meshesOf(root: THREE.Object3D): { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[] {
  root.updateWorldMatrix(false, true);
  const inverse = root.matrixWorld.clone().invert();
  const out: { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) out.push({ mesh: o, matrix: inverse.clone().multiply(o.matrixWorld) });
  });
  return out;
}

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

/** Baubles over the outside of a tree model (spread out over its branches), and a star on top. */
export function trimTree(root: THREE.Object3D, count = 16, withStar = true, seed = 4): void {
  const rng = mulberry32(seed);
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(v3(0, 0, 0));
  const middle = bounds.getCenter(v3(0, 0, 0));
  const spots: THREE.Vector3[] = [];
  const normal = v3(0, 0, 0);
  for (const { mesh, matrix } of meshesOf(root)) {
    const pos = mesh.geometry.attributes.position;
    const nor = mesh.geometry.attributes.normal;
    const turn = new THREE.Matrix3().getNormalMatrix(matrix);
    for (let i = 0; i < pos.count; i++) {
      const p = v3(0, 0, 0).fromBufferAttribute(pos, i).applyMatrix4(matrix);
      normal.fromBufferAttribute(nor, i).applyMatrix3(turn).normalize();
      const out = v3(p.x - middle.x, 0, p.z - middle.z);
      // Out on the branches: above the trunk, facing outwards, and not on top where the snow is.
      if (p.y < bounds.min.y + size.y * 0.24 || normal.y > 0.75 || out.length() < size.x * 0.1) continue;
      if (normal.dot(out.normalize()) > 0.2) spots.push(p);
    }
  }
  if (!spots.length) return;
  // Each new bauble goes on the spot furthest from the rest.
  const chosen = [spots[Math.floor(rng() * spots.length)]];
  const apart = spots.map((s) => s.distanceTo(chosen[0]));
  while (chosen.length < count) {
    let best = 0;
    for (let i = 1; i < spots.length; i++) if (apart[i] > apart[best]) best = i;
    if (apart[best] < size.y * 0.05) break;
    chosen.push(spots[best]);
    for (let i = 0; i < spots.length; i++) apart[i] = Math.min(apart[i], spots[i].distanceTo(spots[best]));
  }
  const r = size.y * 0.026;
  const colors: PaintColor[] = ['red', 'gold', 'blue', 'silver', 'pink'];
  const parts: Parts = chosen.map((p, i) =>
    i % 3 === 2
      ? bulbs([p], r * 0.8, [colors[i % colors.length]])[0]
      : bauble(r, p, colors[i % colors.length]),
  );
  if (withStar) parts.push(...put(star(size.y * 0.075), middle.x, bounds.max.y + size.y * 0.05, middle.z, seed));
  attach(root, parts, bounds);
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
  attach(root, bulbs(points, wide * 0.0125), bounds);
}
