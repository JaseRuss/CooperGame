import * as THREE from 'three';
import { fromAfar } from '../look/viewers';
import { Grove, speciesOf } from '../look/flora/Grove';
import type { Species } from '../look/flora/species';

/** How big each copy of one of a model's parts looks (see `fromAfar`): `userData.slight` says so for wires and the like, which don't fill the space they're in. */
export function sizeOf(part: THREE.Mesh, placed: THREE.Matrix4): number {
  if (part.userData.slight) return part.userData.slight as number;
  const g = part.geometry as THREE.BufferGeometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  return (g.boundingSphere?.radius ?? 1) * part.matrixWorld.getMaxScaleOnAxis() * placed.getMaxScaleOnAxis();
}

/** How big the squares of the map are that things drawn together stand in, so that the ones behind you, or far off, needn't be. */
const SQUARE = 320;

/**
 * Draws many copies of a (static, non-destructible) model with one InstancedMesh per sub-mesh,
 * so hundreds of street lights or poles cost a handful of draw calls.
 */
export function instanceTemplate(template: THREE.Object3D, placements: THREE.Matrix4[]): THREE.Group {
  const group = new THREE.Group();
  if (placements.length === 0) return group;
  const species = speciesOf(template);
  if (species) {
    const grove = new Grove(species, undefined, template.userData.decoration);
    for (const m of placements) grove.plant(m);
    group.add(grove);
    return group;
  }

  const squares = new Map<string, THREE.Matrix4[]>();
  for (const m of placements) {
    const key = `${Math.floor(m.elements[12] / SQUARE)},${Math.floor(m.elements[14] / SQUARE)}`;
    squares.set(key, [...(squares.get(key) ?? []), m]);
  }
  for (const some of squares.values()) instanceTogether(template, some, group);
  return group;
}

function instanceTogether(template: THREE.Object3D, placements: THREE.Matrix4[], group: THREE.Group): void {
  const root = template.clone(true);
  root.position.set(0, 0, 0);
  root.rotation.set(0, 0, 0);
  root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);

  const combined = new THREE.Matrix4();
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const inst = new THREE.InstancedMesh(child.geometry, child.material, placements.length);
    placements.forEach((m, i) => inst.setMatrixAt(i, combined.multiplyMatrices(m, child.matrixWorld)));
    inst.castShadow = !child.userData.noShadow; // (the Christmas decorations are too small to be worth it)
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    fromAfar(inst, sizeOf(child, placements[0]));
    group.add(inst);
  });
}

/** The same for a kind of plant. */
export function instanceSpecies(species: Species, placements: THREE.Matrix4[]): Grove {
  const grove = new Grove(species);
  for (const m of placements) grove.plant(m);
  return grove;
}

/** Placement matrix: stand on (x, y, z), turned `yaw` about Y, uniformly scaled. */
export function placement(x: number, y: number, z: number, yaw: number, scale: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    new THREE.Vector3(scale, scale, scale),
  );
}
