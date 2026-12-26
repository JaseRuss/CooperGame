import * as THREE from 'three';
import { PANORAMA_GLSL } from './clouds';

/** The level's sky, for whatever needs its colour. The Atmosphere fills it in; until then it's a plain dark one. */
let sky: Record<string, THREE.IUniform> = {
  horizon: { value: new THREE.Color(0) },
  zenith: { value: new THREE.Color(0) },
  sunColor: { value: new THREE.Color(0) },
  sunDirection: { value: new THREE.Vector3(0, 1, 0) },
  cloudMap: { value: null },
  cloudy: { value: 0 },
};
export function shareSky(uniforms: Record<string, THREE.IUniform>): void {
  sky = uniforms;
}
export const sharedSky = (): Record<string, THREE.IUniform> => ({ ...sky });

/** The colour of the sky along a ray. Water uses it too, for what it reflects. */
export const SKY_GLSL = /* glsl */ `
${PANORAMA_GLSL}
uniform vec3 horizon;
uniform vec3 zenith;
uniform vec3 sunColor;
uniform vec3 sunDirection;
uniform sampler2D cloudMap;
uniform float cloudy;
vec3 skyAlong(vec3 ray, float disc) {
  float up = max(ray.y, 0.0);
  float day = smoothstep(0.02, 0.45, dot(horizon, vec3(0.2126, 0.7152, 0.0722)));
  // The horizon is exactly the fog's colour, so the far hills melt into it.
  vec3 top = mix(horizon * 0.45, mix(horizon * zenith * 1.5, zenith, 0.55), day);
  vec3 color = mix(horizon, top, 1.0 - pow(1.0 - up, 3.4));
  float toSun = max(dot(ray, sunDirection), 0.0);
  vec3 sunlight = sunColor * day;
  vec3 aureole = sunlight * (pow(toSun, 900.0) * 0.8 + pow(toSun, 60.0) * 0.09 + pow(toSun, 9.0) * 0.045);
  vec3 sun = aureole + sunlight * smoothstep(0.99988, 0.99996, toSun) * 9.0 * disc;
  if (cloudy > 0.0 && ray.y > 0.0) {
    vec4 c = textureLod(cloudMap, panoramaAt(ray), 0.0);
    vec3 lit = sunColor * mix(0.35, 1.0, day) * c.r * 1.6 + mix(horizon, top, 0.3) * c.g * mix(0.9, 0.6, day);
    // Far clouds are seen through a lot of air.
    float hazy = (1.0 - exp(-c.b / max(c.a, 0.001) * 2.6)) * c.a;
    lit = mix(lit, horizon * c.a, hazy);
    float low = smoothstep(0.012, 0.075, ray.y) * cloudy;
    color = color * (1.0 - c.a * low) + lit * low;
    sun *= 1.0 - c.a * low * 0.94;
  }
  return color + sun;
}
`;
