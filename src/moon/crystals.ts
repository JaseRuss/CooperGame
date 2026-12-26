import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../utils/rng';

/** One crystal of quartz: six uneven sides, coming to a point that's off centre. Its foot is at the origin, and it's `tall`. */
function shard(tall: number, r: number, rng: () => number): THREE.BufferGeometry {
  const around = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2 + (rng() - 0.5) * 0.3;
    const out = r * (0.82 + rng() * 0.3);
    return [Math.cos(a) * out, Math.sin(a) * out];
  });
  const tip = [(rng() - 0.5) * r * 0.7, tall, (rng() - 0.5) * r * 0.7];
  const shoulder = around.map(() => tall * (0.66 + rng() * 0.16));
  const pos: number[] = [];
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    const low = (k: number) => [around[k][0] * 0.86, -0.25, around[k][1] * 0.86];
    const high = (k: number) => [around[k][0], shoulder[k], around[k][1]];
    pos.push(...low(i), ...high(j), ...low(j), ...low(i), ...high(i), ...high(j), ...high(i), ...tip, ...high(j));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** A clump of crystals growing out of the ground at y -0.55: a big one, with smaller ones leaning out from its foot. About 2.6 m tall. */
export function crystalCluster(): THREE.BufferGeometry {
  const rng = mulberry32(90210);
  const all = [shard(2.6, 0.42, rng)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rng() * 0.6;
    const lean = 0.35 + rng() * 0.45;
    const tall = 0.8 + rng() * 0.95;
    all.push(shard(tall, 0.15 + tall * 0.09, rng).rotateZ(-lean).rotateY(a).translate(Math.cos(a) * 0.3, 0, -Math.sin(a) * 0.3));
  }
  return (mergeGeometries(all) as THREE.BufferGeometry).translate(0, -0.85, 0);
}

/** Coloured quartz: glassy on its faces, with light caught inside it, more of it toward the tips and where you look along a face. */
export function crystalMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({ roughness: 0.09, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, emissive: 0xffffff, emissiveIntensity: 1 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUp = clamp((position.y + 0.85) / 2.6, 0.0, 1.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vUp;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float along = 1.0 - abs(dot(normal, normalize(vViewPosition)));
        // Cloudy at the root, clear further up.
        diffuseColor.rgb = mix(vec3(0.75), diffuseColor.rgb, 0.35 + 0.65 * smoothstep(0.0, 0.35, vUp)) * (0.55 + 0.45 * vUp);
        totalEmissiveRadiance = diffuseColor.rgb * diffuseColor.rgb * (0.05 + 0.3 * vUp * vUp + 0.34 * along * along);`,
      );
  };
  mat.customProgramCacheKey = () => 'crystal';
  return mat;
}
