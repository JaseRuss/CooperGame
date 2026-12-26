import * as THREE from 'three';

/** Cameras the game's been drawn from in the last moment (two of them on a split screen), and when. */
const drawn = new Map<THREE.Camera, number>();
/** A camera that hasn't been used for this long before the latest drawing (in ms) is out of use. */
const FORGET = 500;
let latest = 0;
/** Half the angle an ordinary camera sees: a sniper scope's narrower one brings everything closer. */
const NORMAL = Math.tan((35 * Math.PI) / 180);

/** The sky calls this each time it's drawn (see Atmosphere). */
export function drawnFrom(camera: THREE.Camera): void {
  // Against the latest drawing, not the clock: on a slow machine one frame can take longer than that.
  latest = performance.now();
  drawn.set(camera, latest);
}

/** How far off something looks to whoever's nearest to it, in metres (0 if nobody's looking yet). */
export function viewDistance(at: THREE.Vector3): number {
  let nearest = Infinity;
  for (const [camera, when] of drawn) {
    if (latest - when > FORGET) {
      drawn.delete(camera);
      continue;
    }
    const zoom = camera instanceof THREE.PerspectiveCamera ? Math.min(1, Math.tan((camera.fov * Math.PI) / 360) / NORMAL) : 1;
    nearest = Math.min(nearest, Math.hypot(camera.position.x - at.x, camera.position.y - at.y, camera.position.z - at.z) * zoom);
  }
  return nearest === Infinity ? 0 : nearest;
}

/** Where the game's being looked at from (the first player's camera, on a split screen), or null if it hasn't been drawn yet. */
export function viewer(): THREE.Vector3 | null {
  for (const [camera, when] of drawn) if (latest - when <= FORGET) return camera.position;
  return null;
}
