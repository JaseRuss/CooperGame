import * as THREE from 'three';
import { CHRISTMAS } from '../core/season';
import { plastic, snowPlastic } from '../utils/plastic';
import { groundDetail, snowy } from './shader';

/** What fresh snow and trodden, muddy snow are painted. */
export const SNOW = 0xd3dee9;
export const SLUSH = 0xa9a7a0;

/**
 * A big, flat piece of ground in one colour, with some texture to it: `grass` or `mud` (earth,
 * sand, a track). At Christmas grass is deep snow, and mud is slush that the colour shows through.
 */
export function groundMaterial(kind: 'grass' | 'mud', params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, ...params });
  if (!CHRISTMAS) return groundDetail(mat, kind);
  if (kind === 'grass') mat.color.set(SNOW);
  else mat.color.lerp(new THREE.Color(SLUSH), 0.45);
  return groundDetail(mat, kind === 'grass' ? 'snow' : 'mud');
}

/** Snow-covered twins, by the height the snow starts at (0 for everywhere). */
const twins = new Map<number, WeakMap<THREE.Material, THREE.Material>>();

/** A material's snow-covered twin (made once and shared), or itself where snow would look wrong. */
function snowTwin(mat: THREE.Material, above: number): THREE.Material {
  let known = twins.get(above);
  if (!known) twins.set(above, (known = new WeakMap()));
  let twin = known.get(mat);
  if (twin) return twin;
  twin = mat;
  const lit = mat instanceof THREE.MeshStandardMaterial;
  const glows = lit && mat.emissive.getHex() !== 0 && mat.emissiveIntensity > 0;
  if (lit && !glows && !mat.transparent && !mat.userData.noSnow && !mat.defines?.TOY_SNOW) {
    const color = mat.userData.plastic as number | undefined;
    twin = !above && color !== undefined && plastic(color) === mat ? snowPlastic(color) : snowy(mat.clone(), 1, 0.55, above || undefined);
  }
  known.set(mat, twin);
  known.set(twin, twin);
  return twin;
}

/**
 * At Christmas, lays snow on everything in `root` that faces up; the rest of the year it does
 * nothing. It's for scenery that stays where it is (the snow is laid by the way things face in
 * the world). Leave something out (and everything in it) with
 * `userData.noSnow`; `above` keeps the snow to what's higher than that, for a building with rooms in.
 */
export function frost<T extends THREE.Object3D>(root: T, above = 0): T {
  if (!CHRISTMAS) return root;
  if (root.userData.noSnow) return root;
  if (root instanceof THREE.Mesh) root.material = Array.isArray(root.material) ? root.material.map((m) => snowTwin(m, above)) : snowTwin(root.material, above);
  for (const child of root.children) frost(child, above);
  return root;
}
