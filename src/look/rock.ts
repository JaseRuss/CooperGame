import * as THREE from 'three';
import { mulberry32 } from '../utils/rng';
import { stoneDetail } from './shader';

const cache = new Map<string, THREE.BufferGeometry>();

/**
 * A boulder about 1 m in radius: a ball that's had pieces split off it along a few flat planes,
 * then been worn. There are a handful of `kind`s; turn and stretch them and no two look the same.
 * `fine` is for big ones you can walk up to.
 */
export function rockGeometry(kind: number, fine: boolean | 'pebble' = true): THREE.BufferGeometry {
  const key = `${kind % 6}${fine}`;
  let g = cache.get(key);
  if (g) return g;
  const rng = mulberry32(977 + (kind % 6) * 131);
  g = new THREE.IcosahedronGeometry(1, fine === 'pebble' ? 1 : fine ? 7 : 3);
  const planes = Array.from({ length: 11 }, () => {
    const y = rng() * 1.7 - 0.7;
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    return { n: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize(), d: 0.62 + rng() * 0.3 };
  });
  const at = g.attributes.position;
  const p = new THREE.Vector3();
  const lump = (v: THREE.Vector3) => Math.sin(v.x * 3.1 + kind) * Math.sin(v.y * 2.7 + kind * 2) * Math.sin(v.z * 3.3 + 1);
  const rough = (v: THREE.Vector3) => Math.sin(v.x * 9 + v.y * 5 + kind) * Math.sin(v.y * 11 - v.z * 4) * Math.sin(v.z * 10 + v.x * 3);
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i).normalize();
    const dir = p.clone();
    let far = 1.02 + lump(dir) * 0.1;
    // Softly the nearest of the planes: the edges are worn round, not sharp.
    for (const { n, d } of planes) {
      const facing = dir.dot(n);
      if (facing < 0.05) continue;
      const cut = d / facing;
      const h = Math.max(0, 0.07 - Math.abs(far - cut)) / 0.07;
      far = Math.min(far, cut) - h * h * 0.0175;
    }
    p.copy(dir).multiplyScalar(far + rough(dir) * 0.018);
    at.setXYZ(i, p.x, p.y, p.z);
  }
  // An icosahedron's triangles don't share corners, so work the normals out from the shape itself.
  const byPlace = new Map<string, THREE.Vector3>();
  g.computeVertexNormals();
  const nor = g.attributes.normal;
  const placeOf = (i: number) => `${at.getX(i).toFixed(4)},${at.getY(i).toFixed(4)},${at.getZ(i).toFixed(4)}`;
  for (let i = 0; i < at.count; i++) {
    const k = placeOf(i);
    const sum = byPlace.get(k) ?? new THREE.Vector3();
    sum.x += nor.getX(i); sum.y += nor.getY(i); sum.z += nor.getZ(i);
    byPlace.set(k, sum);
  }
  for (let i = 0; i < at.count; i++) {
    p.copy(byPlace.get(placeOf(i)) as THREE.Vector3).normalize();
    nor.setXYZ(i, p.x, p.y, p.z);
  }
  cache.set(key, g);
  return g;
}

const stones = new Map<string, THREE.MeshStandardMaterial>();

/** Weathered stone, with cracks, lichen and (0 to 1) moss on top. Shared: don't dispose of it. */
export function stoneMaterial(color: number, moss = 0.5): THREE.MeshStandardMaterial {
  const key = `${color}/${moss}`;
  let mat = stones.get(key);
  if (!mat) stones.set(key, (mat = stoneDetail(new THREE.MeshStandardMaterial({ color, roughness: 0.92 }), moss)));
  return mat;
}
