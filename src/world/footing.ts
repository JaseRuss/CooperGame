import * as THREE from 'three';
import { surfaceHeightAt } from './Terrain';

/**
 * What's laid on top of the ground to be driven and walked on (roads, paving, banks) is only
 * drawn: there's nothing solid there but the ground beneath it. So whatever stands on the ground
 * asks here how high the surface is that you can see, or its feet and tracks would be sunk in it.
 */

/** Triangles facing up, by the square of the map they're in: x, y and z of each corner. */
const squares = new Map<number, number[]>();
const SQUARE = 6;
const key = (ix: number, iz: number) => (ix + 4096) * 8192 + (iz + 4096);

/** Marks a mesh as something laid on the ground to be stood on. */
export function underfoot<T extends THREE.Object3D>(mesh: T): T {
  mesh.userData.underfoot = true;
  return mesh;
}

/** The bare ground. */
let ground: (x: number, z: number) => number = surfaceHeightAt;
let walked = false;

/**
 * For a level on foot, where soldiers walk on the ground itself (`height`) and what's laid on it is only
 * drawn: from then on `stepUp` says how much higher to draw them.
 */
export function walkOn(root: THREE.Object3D, height: (x: number, z: number) => number): void {
  ground = height;
  walked = true;
  layFooting(root);
}

/** How much higher than `at` to draw somebody whose feet are there, to stand on the road and not in it. */
export function stepUp(at: THREE.Vector3): number {
  if (!walked) return 0;
  const g = ground(at.x, at.z);
  return Math.abs(at.y - g) < 0.35 ? Math.max(0, footingAt(at.x, at.z) - Math.max(g, at.y)) : 0;
}

/** Takes in everything under `root` that's marked with `underfoot`. Call it once the world's built. */
export function layFooting(root: THREE.Object3D): void {
  squares.clear();
  root.updateMatrixWorld(true);
  const at = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const normal = new THREE.Vector3();
  const side = new THREE.Vector3();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.userData.underfoot) return;
    const g = o.geometry as THREE.BufferGeometry;
    const pos = g.attributes.position;
    const count = g.index ? g.index.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      for (let k = 0; k < 3; k++) at[k].fromBufferAttribute(pos, g.index ? g.index.getX(i + k) : i + k).applyMatrix4(o.matrixWorld);
      normal.subVectors(at[1], at[0]).cross(side.subVectors(at[2], at[0])).normalize();
      if (!(normal.y > 0.7)) continue;
      const span = (k: 'x' | 'z') => [Math.floor(Math.min(at[0][k], at[1][k], at[2][k]) / SQUARE), Math.floor(Math.max(at[0][k], at[1][k], at[2][k]) / SQUARE)];
      const [x0, x1] = span('x');
      const [z0, z1] = span('z');
      for (let ix = x0; ix <= x1; ix++) {
        for (let iz = z0; iz <= z1; iz++) {
          const id = key(ix, iz);
          let list = squares.get(id);
          if (!list) squares.set(id, (list = []));
          list.push(at[0].x, at[0].y, at[0].z, at[1].x, at[1].y, at[1].z, at[2].x, at[2].y, at[2].z);
        }
      }
    }
  });
}

/** How high the surface you can see is at (x, z): the ground, or whatever's been laid on it. */
export function footingAt(x: number, z: number): number {
  let top = ground(x, z);
  const t = squares.get(key(Math.floor(x / SQUARE), Math.floor(z / SQUARE)));
  if (!t) return top;
  for (let i = 0; i < t.length; i += 9) {
    const [ax, az, bx, bz, cx, cz] = [t[i], t[i + 2], t[i + 3], t[i + 5], t[i + 6], t[i + 8]];
    const whole = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / whole;
    const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / whole;
    if (u < 0 || v < 0 || u + v > 1) continue;
    top = Math.max(top, u * t[i + 1] + v * t[i + 4] + (1 - u - v) * t[i + 7]);
  }
  return top;
}
