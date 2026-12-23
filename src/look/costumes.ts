import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MOON, ZOMBIES } from '../core/config';
import { CHRISTMAS } from '../core/season';
import { ARMY_BLUE, ARMY_TAN } from '../utils/plastic';
import { headOf } from '../entities/armyMen';
import { antlers, put, redNose, santaHat, type Parts } from './festive';

/**
 * Which side of Christmas an army's on: the enemy's men and machines are reindeer, with antlers
 * and red noses, and everyone else wears Santa hats and fairy lights. On the zombie and Moon
 * missions all four armies are friends. (The heavies are darker shades of their army's plastic.)
 */
export function isReindeer(color: number): boolean {
  if (ZOMBIES || MOON) return false;
  const tint = new THREE.Vector3(...new THREE.Color(color).toArray()).normalize();
  return [ARMY_TAN, ARMY_BLUE].some((army) => tint.distanceTo(new THREE.Vector3(...new THREE.Color(army).toArray()).normalize()) < 0.01);
}

export type Head = 'helmet' | 'greatHelm' | 'bubble';

const dressed = new WeakMap<THREE.BufferGeometry, Partial<Record<'santa' | 'reindeer', THREE.BufferGeometry>>>();

/**
 * A soldier's figure in his Christmas hat: the same single mesh and material, with the hat moulded
 * in and painted. `hips` is how high his hips are, which is where the figures are measured from.
 */
export function costume(figure: THREE.BufferGeometry, color: number, hips: number, head: Head = 'helmet'): THREE.BufferGeometry {
  if (!CHRISTMAS) return figure;
  const side = isReindeer(color) ? 'reindeer' : 'santa';
  let looks = dressed.get(figure);
  if (!looks) dressed.set(figure, (looks = {}));
  if (looks[side]) return looks[side];
  // An army man's hat goes wherever his head is; the others stand up straight.
  const at = head === 'helmet' ? headOf(figure) : undefined;
  const parts = at ? helmetHat(side).map((g) => g.applyMatrix4(at)) : hat(side, hips, head);
  const geo = mergeGeometries([figure, ...parts]) as THREE.BufferGeometry;
  geo.userData = { ...figure.userData };
  return (looks[side] = geo);
}

/** A hat to go over a helmet, measured from the middle of the head. */
function helmetHat(side: 'santa' | 'reindeer'): Parts {
  if (side === 'santa') return put(santaHat(0.206), 0, 0.078, 0.016, 0.4);
  return [...put(antlers(0.185), 0, 0.045, 0.02), ...put(redNose(0.042), 0, -0.036, -0.145)];
}

function hat(side: 'santa' | 'reindeer', y: number, head: Head): Parts {
  if (side === 'santa') {
    if (head === 'bubble') return put(santaHat(0.2), -0.02, y + 0.93, 0.02, 0.5);
    return head === 'greatHelm' ? put(santaHat(0.165), 0, y + 0.86, 0.01, 0.4) : put(santaHat(0.205), 0, y + 0.79, 0.01, 0.4);
  }
  if (head === 'bubble') return [...put(antlers(0.22), 0, y + 0.8, 0), ...put(redNose(0.06), 0, y + 0.74, -0.27)];
  if (head === 'greatHelm') return [...put(antlers(0.19), 0, y + 0.74, 0), ...put(redNose(0.05), 0, y + 0.69, -0.2)];
  return [...put(antlers(0.2), 0, y + 0.72, 0.02), ...put(redNose(0.045), 0, y + 0.665, -0.165)];
}
