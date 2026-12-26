import RAPIER from '@dimforge/rapier3d-compat';

const FIXED = RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;

/**
 * Tells whether something that never moves (a house, a wall, a crate) stands over a spot on the
 * ground, so that no grass comes up through its floor. It asks the physics, so it needs no list.
 */
export function builtOver(world: RAPIER.World): (x: number, y: number, z: number) => boolean {
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const UP = 30;
  return (x, y, z) => {
    ray.origin.x = x;
    ray.origin.y = y + UP;
    ray.origin.z = z;
    return world.castRay(ray, UP - 0.2, true, FIXED) !== null;
  };
}
