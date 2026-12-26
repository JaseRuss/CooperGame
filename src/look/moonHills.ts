import * as THREE from 'three';
import { mulberry32 } from '../utils/rng';
import { regolith } from './shader';

const N = 64;
const grid = new Float32Array(N * N).map(((rng) => () => rng())(mulberry32(1969)));

function lumps(x: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const u = x - i;
  const v = z - j;
  const a = u * u * u * (u * (u * 6 - 15) + 10);
  const b = v * v * v * (v * (v * 6 - 15) + 10);
  const at = (p: number, q: number) => grid[(((q % N) + N) % N) * N + (((p % N) + N) % N)];
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
}

/**
 * How tall the Moon's mountains stand at a place, in metres: broad, worn-down domes like the ones
 * round Apollo 15 and 17, not peaks. (Nothing but time and small stones has ever cut into them.)
 */
export function moonMountains(x: number, z: number): number {
  const big = lumps(x / 330 + 3.1, z / 330 + 7.7);
  const mid = lumps((x * 0.8 + z * 0.6) / 140 + 11, (z * 0.8 - x * 0.6) / 140);
  const small = lumps((x * 0.6 - z * 0.8) / 52, (z * 0.6 + x * 0.8) / 52 + 5);
  return 26 + 118 * big ** 1.5 + 44 * mid * (0.4 + big) + 11 * small * (0.4 + big);
}

/**
 * The mountains beyond the edge of a level, out to the horizon: everything from `from` (a box of
 * [west, north, east, south]) for another couple of kilometres, coarsely.
 */
export function farMoonHills(from: [number, number, number, number], color: number, height: (x: number, z: number) => number): THREE.Mesh {
  const [x0, z0, x1, z1] = from;
  const REACH = 2100;
  const STEP = 30;
  const nx = Math.ceil((x1 - x0 + REACH * 2) / STEP);
  const nz = Math.ceil((z1 - z0 + REACH * 2) / STEP);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 - REACH + i * STEP;
    const z = z0 - REACH + j * STEP;
    pos.push(x, height(x, z), z);
    if (i < nx && j < nz && Math.min(x - x0, x1 - x - STEP, z - z0, z1 - z - STEP) < STEP) {
      const a = j * (nx + 1) + i;
      idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Tuck it under the level's own ground where they meet. (After working out how the light falls on it, or there'd be a dark crease all along the join.)
  const at = g.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const inside = Math.min(at.getX(i) - x0, x1 - at.getX(i), at.getZ(i) - z0, z1 - at.getZ(i));
    if (inside > 0) at.setY(i, at.getY(i) - 6 - inside);
  }
  const mesh = new THREE.Mesh(g, regolith(new THREE.MeshStandardMaterial({ color, roughness: 1 })));
  mesh.receiveShadow = true;
  return mesh;
}
