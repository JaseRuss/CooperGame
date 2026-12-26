import * as THREE from 'three';
import { SIEGE } from '../core/config';
import { CHRISTMAS } from '../core/season';
import { paintable, snowy } from '../look/shader';

const cache = new Map<number, THREE.MeshPhysicalMaterial>();
const snowCache = new Map<number, THREE.MeshPhysicalMaterial>();

/** Glossy moulded-plastic material, shared per colour, for the toy-soldier look. */
export function plastic(color: number): THREE.MeshPhysicalMaterial {
  return moulded(cache, color, false);
}

const mattCache = new Map<number, THREE.MeshStandardMaterial>();
/**
 * Something with no shine on it at all: cloth, concrete, painted tarmac. Broad flat things in
 * `plastic` turn into a sheet of white when you look across them toward the sun. Shared.
 */
export function matt(color: number): THREE.MeshStandardMaterial {
  let m = mattCache.get(color);
  if (!m) mattCache.set(color, (m = new THREE.MeshStandardMaterial({ color, roughness: 0.96 })));
  return m;
}

/** The same plastic left out in the snow: for scenery that stays put (at Christmas; see `frost`). */
export function snowPlastic(color: number): THREE.MeshPhysicalMaterial {
  return moulded(snowCache, color, true);
}

function moulded(from: Map<number, THREE.MeshPhysicalMaterial>, color: number, snow: boolean): THREE.MeshPhysicalMaterial {
  let mat = from.get(color);
  if (!mat) {
    mat = new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.42,
      metalness: 0,
      clearcoat: 0.55,
      clearcoatRoughness: 0.3,
      sheen: 0.3,
      sheenColor: new THREE.Color(color).multiplyScalar(1.3),
    });
    mat.userData.plastic = color;
    if (CHRISTMAS) paintable(mat);
    if (snow) snowy(mat);
    from.set(color, mat);
  }
  return mat;
}

export function shade(color: number, factor: number): number {
  return new THREE.Color(color).multiplyScalar(factor).getHex();
}

/** Classic toy army colours. */
export const ARMY_GREEN = 0x4b7a2e;
export const ARMY_TAN = 0xc4a468;
export const ARMY_BLUE = 0x3d6fc4;
/** The red army fights on the player's side. */
export const ARMY_RED = 0xb8392e;

/** The two enemy armies; each enemy base belongs to one. */
export type EnemyArmy = 'tan' | 'blue';
export const ENEMY_ARMY_COLOR: Record<EnemyArmy, number> = { tan: ARMY_TAN, blue: ARMY_BLUE };
/** The siege level's armies have countries: the tan army is Wales and the blue is the Germans. */
export const ENEMY_ARMY_NAME: Record<EnemyArmy, string> = SIEGE ? { tan: 'Welsh', blue: 'German' } : { tan: 'Tan Army', blue: 'Blue Army' };
