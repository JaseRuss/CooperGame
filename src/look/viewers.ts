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

/** Where the picture that's being drawn is seen from, and how wide (as a share of its distance) a thing has to be to show in it. */
const eye = { at: new THREE.Vector3(), least: 0, zoom: 1 };
const middle = new THREE.Vector3();
const showing = THREE.Frustum.prototype.intersectsObject;

/**
 * three leaves out what's off the edge of the picture; this leaves out what's too far away to be
 * more than a speck in it as well (and its shadow), which on the big maps is most of what there is:
 * the far towns' windows, the wheels of tanks a mile off. It's asked of each mesh for each camera, so
 * nothing's `visible` is touched. Things drawn in many places at once say how big each is with
 * `fromAfar`, or else they're always drawn, like anything with `frustumCulled` off.
 */
THREE.Frustum.prototype.intersectsObject = function (this: THREE.Frustum, object: THREE.Object3D): boolean {
  if (!showing.call(this, object)) return false;
  if (eye.least === 0 || !(object instanceof THREE.Mesh)) return true;
  const look = looks.get(object) ?? coarseOf(object);
  const many = object instanceof THREE.InstancedMesh;
  if (many && !look) return true;
  const ball = many ? object.boundingSphere : (object.geometry as THREE.BufferGeometry).boundingSphere;
  if (!ball) return true;
  const reach = ball.radius * object.matrixWorld.getMaxScaleOnAxis();
  const far = middle.copy(ball.center).applyMatrix4(object.matrixWorld).distanceTo(eye.at);
  if (look?.coarse && (object.geometry === look.fine || object.geometry === look.coarse)) object.geometry = Math.max(0, far - reach) * eye.zoom > look.beyond ? look.coarse : look.fine;
  // (A bullet or a shell on its way is small, but you'd miss it. One that glows is always drawn.)
  return look ? look.size > Math.max(0, far - reach) * eye.least : object.material instanceof THREE.MeshBasicMaterial || reach > far * eye.least * 0.5;
};

/** What `fromAfar` was told. */
interface Look {
  size: number;
  beyond: number;
  fine: THREE.BufferGeometry;
  coarse?: THREE.BufferGeometry;
}
const looks = new WeakMap<THREE.Mesh, Look>();
/** How far off a geometry that has brought a coarser one with it (see `sandbagGeometry`) gives way to that. */
export const COARSE_FROM = 60;

function coarseOf(mesh: THREE.Mesh): Look | undefined {
  const { coarse } = (mesh.geometry as THREE.BufferGeometry).userData as { coarse?: THREE.BufferGeometry };
  if (!coarse || mesh instanceof THREE.InstancedMesh) return undefined;
  fromAfar(mesh, (mesh.geometry.boundingSphere?.radius ?? 1) * mesh.matrixWorld.getMaxScaleOnAxis(), COARSE_FROM, coarse);
  return looks.get(mesh);
}

/**
 * How something looks from far away. `size` is the radius (in metres) of what there is to see of
 * it: of each, if it's drawn in many places at once, or of a wire and not the whole run of it.
 * Once that's too small to see it's left out. From `beyond` this many metres it's drawn with the
 * `coarse` geometry (which has to have the same attributes) instead of its own.
 */
export function fromAfar(mesh: THREE.Mesh, size: number, beyond = Infinity, coarse?: THREE.BufferGeometry): void {
  looks.set(mesh, { size, beyond, fine: mesh.geometry, coarse });
}

/** What's drawn from now on is for this camera, on a picture this many pixels tall; anything under `specks` pixels across is left out. */
export function drawingFor(camera: THREE.PerspectiveCamera, tall: number, specks: number): void {
  camera.getWorldPosition(eye.at);
  eye.zoom = Math.min(1, Math.tan((camera.fov * Math.PI) / 360) / NORMAL);
  eye.least = (specks * Math.tan((camera.fov * Math.PI) / 360)) / Math.min(tall, 1080);
}

/** That camera's picture is done: whatever's drawn next (a tree's portrait, the sky's reflections) isn't seen from there. */
export function drawingDone(): void {
  eye.least = 0;
}
