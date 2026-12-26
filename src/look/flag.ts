import * as THREE from 'three';
import { lookTime } from './shader';

/**
 * Makes a flag's cloth stream out from its pole: ripples run along it, deeper the further out they
 * get, and its free end droops a little. For a geometry that lies in the XY plane with its pole at
 * x 0 and at least a dozen columns `across`. `long` is how far it reaches.
 */
export function streaming<T extends THREE.MeshStandardMaterial>(material: T, long: number): T {
  material.side = THREE.DoubleSide;
  const wave = /* glsl */ `
    float flagOut = clamp(position.x / ${long.toFixed(2)}, 0.0, 1.0);
    float flagAt = position.x * ${(7.4 / long).toFixed(3)} + position.y * 0.5 + modelMatrix[3].x * 0.7 + modelMatrix[3].z * 0.4;
    float flagDeep = ${(0.075 * long).toFixed(3)} * flagOut * (0.45 + 0.55 * flagOut);
    float flagT = flagTime * 6.2;`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.flagTime = lookTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float flagTime;')
      .replace(
        '#include <beginnormal_vertex>',
        `${wave}
    float flagSlope = (cos(flagAt - flagT) + 0.5 * 1.9 * cos(flagAt * 1.9 - flagT * 1.35 + 1.0)) * flagDeep * ${(7.4 / long).toFixed(3)};
    vec3 objectNormal = normalize(vec3(-flagSlope, 0.0, 1.0));`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = position;
    transformed.z += (sin(flagAt - flagT) + 0.5 * sin(flagAt * 1.9 - flagT * 1.35 + 1.0)) * flagDeep;
    transformed.x -= flagOut * flagOut * ${(0.06 * long).toFixed(3)};
    transformed.y -= flagOut * flagOut * ${(0.05 * long).toFixed(3)} + sin(flagAt * 0.6 - flagT * 0.5) * 0.02 * flagOut;`,
      );
  };
  material.customProgramCacheKey = () => `streaming ${long.toFixed(2)}`;
  return material;
}

/** A flag flying from a pole at its x 0, along +X: `long` by `tall`, hung about its middle. */
export function flyingFlag(long: number, tall: number, params: THREE.MeshStandardMaterialParameters): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial> {
  const flag = new THREE.Mesh(flagCloth(long, tall), streaming(new THREE.MeshStandardMaterial({ roughness: 0.85, ...params }), long));
  flag.castShadow = true;
  return flag;
}

/** The cloth itself: `long` by `tall`, hanging from a pole at its x 0. */
export function flagCloth(long: number, tall: number): THREE.PlaneGeometry {
  return new THREE.PlaneGeometry(long, tall, 22, 6).translate(long / 2, 0, 0) as THREE.PlaneGeometry;
}
