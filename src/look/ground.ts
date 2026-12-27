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
 * An `edge` (how many metres inside the paving `p` is, in GLSL) is broken, with earth over it, so
 * what's underneath has to be drawn first.
 */
export function pavedMaterial(slab: number, params: THREE.MeshStandardMaterialParameters, under?: number, roof?: Roof, edge?: string): THREE.MeshStandardMaterial {
  return pavedDetail(groundDetail(new THREE.MeshStandardMaterial({ roughness: 0.9, ...params }), 'grit', 0.1), slab, under, CHRISTMAS, roof, edge);
}

/** For whatever's drawn with `linePaint`: it has to be drawn after what it's painted on, so that it can wear thin. */
export function painted<T extends THREE.Object3D>(mesh: T): T {
  mesh.renderOrder = 0.5;
  return mesh;
}

/** Paint on the ground: lines, numbers and arrows, a hair above whatever they're on. Put its meshes through `painted`. */
export function linePaint(color: number, params: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const mat = lineDetail(groundDetail(new THREE.MeshStandardMaterial({ color, polygonOffset: true, polygonOffsetFactor: -0.6, polygonOffsetUnits: -4, ...params }), 'grit', 0));
  if (CHRISTMAS && !params.emissive) {
    // The snow's over the paint, not under it: whichever's brighter is what's seen, and the paint's the duller.
    mat.color.multiplyScalar(0.5);
    mat.blendEquation = THREE.MaxEquation;
    mat.premultipliedAlpha = true;
  }
  return mat;
}

/** A road or a track `width` metres wide: see `roadDetail` for how its geometry's `uv` should run. */
export function roadMaterial(width: number, look: { tarmac?: number; dirt?: number; weeds?: number; line?: number; edges?: boolean; ragged?: number; trodden?: boolean; yard?: boolean; wooded?: boolean }, params: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, color: look.dirt ?? 0x4a4d50, ...params });
  if (CHRISTMAS) mat.color.lerp(new THREE.Color(SLUSH), 0.45);
  const soft = look.tarmac === undefined && !look.yard;
  groundDetail(mat, soft ? 'mud' : 'grit', soft ? 0.6 : 0.1);
  return roadDetail(mat, width / 2, { ...look, ...(CHRISTMAS ? { snow: true, ...(look.tarmac === undefined ? {} : { tarmac: 0x6d7276 }) } : {}) });
}

/** Somewhere people stand about, or (with `to`) a path they take: how far out from there the grass is gone. */
export interface Worn {
  x: number;
  z: number;
  r: number;
  to?: { x: number; z: number };
}

/** How far outside all of `places` a spot is, in metres: below 0 is on bare ground. */
export function wornAt(places: Worn[], x: number, z: number): number {
  let best = Infinity;
  for (const w of places) {
    let [px, pz] = [w.x, w.z];
    if (w.to) {
      const [dx, dz] = [w.to.x - w.x, w.to.z - w.z];
      const t = THREE.MathUtils.clamp(((x - w.x) * dx + (z - w.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      px += dx * t;
      pz += dz * t;
    }
    best = Math.min(best, Math.hypot(x - px, z - pz) - w.r);
  }
  return best;
}

/**
 * A yard of bare earth, `w` by `d` metres and lying flat, that the grass is coming in over the edges
 * of. If there's something `laid` on it whose own edges are broken, it has to be drawn before that:
 * give it a `renderOrder` between the grass's and that's.
 */
export function yardGround(w: number, d: number, dirt: number, offset = -2, laid = false): THREE.Mesh {
  const HALF = 6;
  const g = new THREE.PlaneGeometry(w, d, Math.ceil(w / 3), Math.ceil(d / 3)).rotateX(-Math.PI / 2);
  const at = g.attributes.position;
  for (let i = 0; i < at.count; i++) g.attributes.uv.setXY(i, Math.max(0, HALF - Math.min(w / 2 - Math.abs(at.getX(i)), d / 2 - Math.abs(at.getZ(i)))), 0);
  const mesh = new THREE.Mesh(g, roadMaterial(HALF * 2, { dirt, ragged: 1.1, trodden: true, yard: true }, { ...(laid ? {} : { transparent: true, depthWrite: false }), polygonOffset: true, polygonOffsetFactor: offset * 0.15, polygonOffsetUnits: offset }));
  mesh.receiveShadow = true;
  return mesh;
}

/** The bare earth of a camp or a farmyard, on flat ground at `y`: one patch that takes in all of `places`. */
export function wornGround(places: Worn[], y: number, dirt: number): THREE.Mesh {
  const HALF = 6;
  const reach = new THREE.Box2();
  for (const w of places) for (const q of [w, w.to ?? w]) reach.expandByPoint(new THREE.Vector2(q.x - w.r - 3, q.z - w.r - 3)).expandByPoint(new THREE.Vector2(q.x + w.r + 3, q.z + w.r + 3));
  const size = reach.getSize(new THREE.Vector2());
  const mid = reach.getCenter(new THREE.Vector2());
  const g = new THREE.PlaneGeometry(size.x, size.y, Math.ceil(size.x), Math.ceil(size.y)).rotateX(-Math.PI / 2).translate(mid.x, y, mid.y);
  const at = g.attributes.position;
  // (Laid out like half a road: 0 up its middle, HALF at its edge.)
  for (let i = 0; i < at.count; i++) g.attributes.uv.setXY(i, Math.max(0, HALF + wornAt(places, at.getX(i), at.getZ(i))), 0);
  const mesh = new THREE.Mesh(g, roadMaterial(HALF * 2, { dirt, ragged: 1.1, trodden: true }, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -0.3, polygonOffsetUnits: -2 }));
  mesh.receiveShadow = true;
  return mesh;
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
