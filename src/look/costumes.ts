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

export type Head = 'helmet' | 'greatHelm' | 'kettleHat' | 'bubble';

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
  // His hat goes wherever his head is; a man in a space suit stands up straight.
  const at = head === 'bubble' ? undefined : headOf(figure);
  const parts = at ? hatFor(side, head).map((g) => g.applyMatrix4(at)) : hat(side, hips, head);
  const geo = mergeGeometries([figure, ...parts]) as THREE.BufferGeometry;
  geo.userData = { ...figure.userData };
  return (looks[side] = geo);
}

/** A hat to go over whatever's on his head already, measured from the middle of the head. */
function hatFor(side: 'santa' | 'reindeer', head: Head): Parts {
  if (head === 'greatHelm') return side === 'santa' ? put(santaHat(0.15), 0, 0.115, 0.004, 0.4) : [...put(antlers(0.18), 0, 0.05, 0.01), ...put(redNose(0.042), 0, -0.05, -0.17)];
  if (head === 'kettleHat') return side === 'santa' ? put(santaHat(0.175), 0, 0.1, 0.008, 0.4) : [...put(antlers(0.18), 0, 0.08, 0.02), ...put(redNose(0.036), 0, -0.046, -0.155)];
  if (side === 'santa') return put(santaHat(0.206), 0, 0.078, 0.016, 0.4);
  return [...put(antlers(0.185), 0, 0.045, 0.02), ...put(redNose(0.042), 0, -0.036, -0.145)];
}

/** And for a man in a space suit, or one with no note of where his head is: from how high his hips are. */
function hat(side: 'santa' | 'reindeer', y: number, head: Head): Parts {
  if (side === 'santa') return head === 'bubble' ? put(santaHat(0.2), -0.02, y + 0.93, 0.02, 0.5) : put(santaHat(0.205), 0, y + 0.79, 0.01, 0.4);
  if (head === 'bubble') return [...put(antlers(0.22), 0, y + 0.8, 0), ...put(redNose(0.06), 0, y + 0.74, -0.27)];
  return [...put(antlers(0.2), 0, y + 0.72, 0.02), ...put(redNose(0.045), 0, y + 0.665, -0.165)];
}
