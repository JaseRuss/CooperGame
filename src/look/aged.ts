import * as THREE from 'three';
import { CHRISTMAS } from '../core/season';
import { SLUSH } from './ground';
import { agedDetail, type Stuff } from './shader';

/**
 * What the scenery's made of. The soldiers and their machines are plastic (see `plastic`), but
 * the world they're in is real: these are wood, stone, thatch, cloth and iron that have been out
 * in the weather. Each is shared per colour, like `plastic`, so don't dispose of them.
 */
const cache = new Map<string, THREE.MeshStandardMaterial>();

function made(color: number, stuff: Stuff, params: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const key = `${color}${JSON.stringify(stuff)}`;
  let mat = cache.get(key);
  if (!mat) {
    mat = agedDetail(new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...params }), stuff);
    // Tells PartBuilder to lay the grain along each part.
    if ('timber' in stuff) mat.userData.grain = true;
    cache.set(key, mat);
  }
  return mat;
}

/** Sawn wood. Built with PartBuilder, the grain runs along each part, and wide parts are made of boards. */
export const timber = (color: number): THREE.MeshStandardMaterial => made(color, { timber: true });

/** Dressed stone in courses `course` metres high, or concrete if that's 0. `foot`: the height of the ground it stands on, if that's level. */
export const masonry = (color: number, course = 0, foot?: number): THREE.MeshStandardMaterial => made(color, { masonry: course, foot });

/** A thatched roof. */
export const thatch = (color: number): THREE.MeshStandardMaterial => made(color, { thatch: true });

/** Hay and straw, baled or strewn. */
export const straw = (color: number): THREE.MeshStandardMaterial => made(color, { thatch: false });

/** Roof tiles or slates in rows `row` metres apart. */
export const tiles = (color: number, row = 0.32): THREE.MeshStandardMaterial => made(color, { tiles: row });

/** The same for a roof whose geometry says where each tile goes (`uv`: metres round it, and up it). */
export const laidTiles = (color: number, row: number): THREE.MeshStandardMaterial => made(color, { tiles: row, laid: true });

/**
 * A beach: `edge` is the z of the water's edge, and `land` which way (1 or -1 along z) it goes up. About `turf`
 * metres from the water it gives out, raggedly, among whatever's drawn beneath it (which has to go on 8 m under it,
 * and it as far over that).
 */
export const beachSand = (color: number, edge: number, land: 1 | -1, turf = 1e4): THREE.MeshStandardMaterial => made(CHRISTMAS ? SLUSH : color, { sand: [edge, land, turf] }, turf < 1e4 ? { polygonOffset: true, polygonOffsetFactor: -0.3, polygonOffsetUnits: -2 } : {});

/** The inside of a hedge, under its leaves (see HEDGE_PIECE), and all there is of it from a long way off. */
export const hedgeMass = (color = CHRISTMAS ? 0x8d9a94 : 0x617a38): THREE.MeshStandardMaterial => made(color, { hedge: true });

/** Mats of split bamboo, for the walls of huts. */
export const matting = (color: number): THREE.MeshStandardMaterial => made(color, { matting: true });

/** Sacking, for sandbags. */
export const sacking = (color: number): THREE.MeshStandardMaterial => made(color, { cloth: 90 });

/** Canvas, for tents and covers. */
export const canvasCloth = (color: number): THREE.MeshStandardMaterial => made(color, { cloth: 260 }, { side: THREE.DoubleSide });

/** Iron and steel; `rust` from 0 to 1. */
export const ironwork = (color: number, rust = 0.6): THREE.MeshStandardMaterial => made(color, { metal: rust }, { metalness: 0.45, roughness: 0.5 });

const panes = new Map<number, THREE.MeshStandardMaterial>();
/** A window seen from outside: dark, and as shiny as a mirror at a low angle. */
export function windowGlass(color = 0x1a242c): THREE.MeshStandardMaterial {
  let mat = panes.get(color);
  if (!mat) panes.set(color, (mat = new THREE.MeshStandardMaterial({ color, roughness: 0.06, metalness: 0, envMapIntensity: 1.6 })));
  return mat;
}

/** Painted steel sheeting for the walls of sheds and shops, with upright ribs `rib` metres apart. (They're drawn on, so any box will do.) */
export const sheeting = (color: number, rib = 0.4): THREE.MeshStandardMaterial => made(color, { metal: 0, ribs: rib }, { metalness: 0.15, roughness: 0.5 });
