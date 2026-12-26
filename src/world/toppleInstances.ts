import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { HitRegistry } from '../combat/HitRegistry';
import { Tree, type ToppleSize } from './Tree';
import { groveIn, speciesOf } from '../look/flora/Grove';
import { fromAfar } from '../look/viewers';
import { sizeOf } from '../utils/instancing';

/**
 * Instanced copies of `template` that each fall over when a tank drives into them (trees, lamp
 * posts): one InstancedMesh per part, with each Tree rewriting its own instance as it topples.
 */
export function toppleInstances(
  world: RAPIER.World,
  scene: THREE.Object3D,
  hitRegistry: HitRegistry,
  staticBody: RAPIER.RigidBody,
  source: THREE.Object3D,
  placements: { x: number; y: number; z: number; yaw: number; scale: number }[],
  size: ToppleSize,
  shadows = true,
): Tree[] {
  if (placements.length === 0) return [];
  const species = speciesOf(source);
  if (species) {
    // Something that grows: its grove draws it, near or far, and is told when one goes over.
    const grove = groveIn(scene, species, undefined, source.userData.trimmings);
    return placements.map((p) => {
      let index = -1;
      const write = (transform: THREE.Matrix4) => {
        if (index < 0) index = grove.plant(transform);
        else grove.move(index, transform);
      };
      return new Tree(world, hitRegistry, staticBody, scene, null, p.x, p.y, p.z, p.yaw, p.scale, write, size);
    });
  }
  const template = source.clone(true);
  template.position.set(0, 0, 0);
  template.rotation.set(0, 0, 0);
  template.scale.set(1, 1, 1);
  template.updateMatrixWorld(true);
  const meshes: { instanced: THREE.InstancedMesh; local: THREE.Matrix4; size: number }[] = [];
  template.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const instanced = new THREE.InstancedMesh(child.geometry, child.material, placements.length);
    instanced.renderOrder = child.renderOrder;
    instanced.castShadow = shadows && !child.userData.noShadow;
    instanced.receiveShadow = shadows;
    scene.add(instanced);
    meshes.push({ instanced, local: child.matrixWorld.clone(), size: sizeOf(child, new THREE.Matrix4().makeScale(placements[0].scale, placements[0].scale, placements[0].scale)) });
  });

  const out = placements.map((p, index) => {
    const writeTransform = (transform: THREE.Matrix4) => {
      const combined = new THREE.Matrix4();
      for (const { instanced, local } of meshes) {
        instanced.setMatrixAt(index, combined.multiplyMatrices(transform, local));
        instanced.instanceMatrix.needsUpdate = true;
      }
    };
    return new Tree(world, hitRegistry, staticBody, scene, null, p.x, p.y, p.z, p.yaw, p.scale, writeTransform, size);
  });
  // Bounds must cover every instance even once they've toppled, so pad them out.
  for (const { instanced, size: big } of meshes) {
    fromAfar(instanced, big);
    instanced.computeBoundingSphere();
    if (instanced.boundingSphere) instanced.boundingSphere.radius += 20;
  }
  return out;
}
