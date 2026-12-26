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
  hills: { value: new THREE.Vector4() },
  hillColor: { value: new THREE.Color(0) },
  hillHaze: { value: 1 },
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
uniform vec4 hills; // how tall they look (as a slope), how jagged, and which way they're highest
uniform vec3 hillColor;
uniform float hillHaze; // how much air there is between: 1 where the level's own fog hides everything first

float hillHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hillNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hillHash(i), hillHash(i + vec2(1.0, 0.0)), f.x), mix(hillHash(i + vec2(0.0, 1.0)), hillHash(i + 1.0), f.x), f.y);
}
float ridge(vec2 p) {
  return hillNoise(p) * 0.62 + hillNoise(p * 2.6 + 3.1) * 0.26 + (hillNoise(p * 6.7 + 7.0) * 0.12 + hillNoise(p * 16.0) * 0.045) * hills.y;
}
/** The hills a long way off: ridge behind ridge, each paler than the one in front. Colour, and how much they cover. */
vec4 hillsAlong(vec3 ray) {
  float rise = ray.y / max(length(ray.xz), 0.0001);
  vec2 way = ray.xz / max(length(ray.xz), 0.0001);
  float soft = clamp(fwidth(rise), 0.0002, 0.004);
  vec4 seen = vec4(0.0);
  if (hills.x <= 0.0 || rise > hills.x * 1.5 || (rise < -0.004 && hillHaze > 0.99)) return seen;
  float higher = max(1.0 + dot(way, hills.zw), 0.15);
  vec2 across = vec2(-way.y, way.x);
  float sunUp = clamp(sunDirection.y * 1.6, 0.0, 1.0);
  for (int i = 0; i < 3; i++) {
    float n = float(i);
    vec2 p = way * (2.9 + n * 1.5) + n * 19.7;
    float shape = ridge(p);
    float top = hills.x * higher * (0.34 + 0.33 * n) * smoothstep(0.12, 0.92, shape);
    float cover = smoothstep(soft, -soft, rise - top) * (1.0 - seen.a);
    if (cover <= 0.0) continue;
    // Slopes that face the sun are lighter; woods and fields make patches on them.
    float slope = (ridge(p + across * 0.09) - shape) * 9.0;
    float lit = clamp(0.62 - slope * dot(across, sunDirection.xz), 0.15, 1.15);
    vec2 on = vec2(atan(way.y, way.x) * 40.0, rise * 900.0 / (0.6 + n));
    if (rise < 0.0) on = way * (0.55 / (0.012 - rise)) + 40.0; // the plain below them, running away from you
    float patches = hillNoise(on * vec2(0.5, 0.35) + n * 7.0) * 0.6 + hillNoise(on * vec2(1.7, 1.0)) * 0.4;
    vec3 c = hillColor * mix(0.6, 1.35, patches) * (horizon * 0.75 + sunColor * sunUp * lit * 0.8);
    // Air between here and there: more of it the further the ridge, and the lower down you look.
    float haze = (0.5 + 0.17 * n) * mix(0.62, 1.0, hillHaze) + 0.42 * hillHaze * smoothstep(top * 0.75, 0.0, rise);
    seen.rgb += mix(c, horizon, min(haze, 1.0)) * cover;
    seen.a += cover;
  }
  return seen;
}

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
  color += sun;
  vec4 land = hillsAlong(ray);
  return color * (1.0 - land.a) + land.rgb;
}
`;
