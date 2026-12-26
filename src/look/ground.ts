import * as THREE from 'three';
import { CHRISTMAS } from '../core/season';
import { plastic, snowPlastic } from '../utils/plastic';
import { type Roof, dusted, groundDetail, lineDetail, pavedDetail, roadDetail, shoreDetail, snowy } from './shader';

/** What fresh snow and trodden, muddy snow are painted. */
export const SNOW = 0xd3dee9;
export const SLUSH = 0xa9a7a0;

/**
 * A big, flat piece of ground in one colour, with some texture to it: `grass`, `mud`, `grit` (dry
 * earth, sand, a track) or `litter` (a jungle's floor). At Christmas grass and litter are deep
 * snow, grit has it trodden in patches, and mud's a slush that the colour shows through.
 */
export function groundMaterial(kind: 'grass' | 'mud' | 'grit' | 'litter', params: THREE.MeshStandardMaterialParameters, wet?: number): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, ...params });
  if (!CHRISTMAS) return groundDetail(mat, kind, wet);
  if (kind === 'grit') return dusted(groundDetail(mat, kind, wet));
  if (kind === 'grass' || kind === 'litter') mat.color.set(SNOW);
  else mat.color.lerp(new THREE.Color(SLUSH), 0.45);
  return groundDetail(mat, kind === 'grass' || kind === 'litter' ? 'snow' : 'mud', wet);
}

/**
 * Concrete or paving, in slabs `slab` metres across. With `under`, the material's colour is worn
 * paint on concrete of that colour. There's no snow under a `roof`.
 */
export function pavedMaterial(slab: number, params: THREE.MeshStandardMaterialParameters, under?: number, roof?: Roof): THREE.MeshStandardMaterial {
  return pavedDetail(groundDetail(new THREE.MeshStandardMaterial({ roughness: 0.9, ...params }), 'grit', 0.1), slab, under, CHRISTMAS, roof);
}

/** Paint on the ground: lines, numbers and arrows, a hair above whatever they're on. */
export function linePaint(color: number, params: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return lineDetail(groundDetail(new THREE.MeshStandardMaterial({ color, polygonOffset: true, polygonOffsetFactor: -0.6, polygonOffsetUnits: -4, ...params }), 'grit', 0));
}

/** A road or a track `width` metres wide: see `roadDetail` for how its geometry's `uv` should run. */
export function roadMaterial(width: number, look: { tarmac?: number; dirt?: number; weeds?: number; line?: number; edges?: boolean; ragged?: number }, params: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, color: look.dirt ?? 0x4a4d50, ...params });
  if (CHRISTMAS) mat.color.lerp(new THREE.Color(SLUSH), 0.45);
  groundDetail(mat, look.tarmac === undefined ? 'mud' : 'grit', look.tarmac === undefined ? 0.6 : 0.1);
  return roadDetail(mat, width / 2, { ...look, ...(CHRISTMAS ? { snow: true, ...(look.tarmac === undefined ? {} : { tarmac: 0x6d7276 }) } : {}) });
}

/** The bank of a river or a pond, about `reach` metres wide: see `shoreDetail` for how its geometry's `uv` should run. */
export function shoreMaterial(reach: number, params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  return shoreDetail(groundMaterial('mud', params, 0.35), reach, CHRISTMAS);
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
