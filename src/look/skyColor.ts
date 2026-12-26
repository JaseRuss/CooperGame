import { CHRISTMAS } from '../core/season';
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
  plain: { value: new THREE.Vector4(0, 0, 0, -1e5) },
  airTo: { value: new THREE.Vector3(1e6, 2e6, 1) },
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

uniform vec4 plain; // the country beyond the edge of the level: its colour, and how high it lies (below -10000: there isn't any; below -150000: it's all sea)
uniform vec3 airTo; // where the haze starts and is thickest, and how much it hides there

float hillHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hillNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hillHash(i), hillHash(i + vec2(1.0, 0.0)), f.x), mix(hillHash(i + vec2(0.0, 1.0)), hillHash(i + 1.0), f.x), f.y);
}
float ridge(vec2 p) {
  // (Each size of lump is turned against the last, or they'd line up into scallops.)
  const mat2 turned = mat2(0.8, 0.6, -0.6, 0.8);
  vec2 q = turned * p;
  float rough = hillNoise(q * 6.7 + 7.0) * 0.12 + hillNoise(turned * q * 14.3) * 0.05 + hillNoise(q * 33.0 + 2.0) * 0.022 + hillNoise(turned * q * 71.0) * 0.01;
  return hillNoise(p) * 0.62 + hillNoise(q * 2.6 + 3.1) * 0.26 + rough * hills.y;
}
/** The hills a long way off: ridge behind ridge, each paler than the one in front. Colour, and how much they cover. */
vec4 hillsAlong(vec3 ray) {
  float rise = ray.y / max(length(ray.xz), 0.0001);
  vec2 way = ray.xz / max(length(ray.xz), 0.0001);
  float soft = clamp(fwidth(rise), 0.0002, 0.004);
  vec4 seen = vec4(0.0);
  if (hills.x <= 0.0 || rise > hills.x * 1.5 || (rise < 0.0 && (hillHaze > 0.99 || plain.w < -150000.0))) return seen;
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
    // Below the skyline, spurs and gullies run down from it and fan out. (Shaded by the skyline alone, they'd hang like curtains.)
    float below = clamp((top - rise) / (hills.x * 0.62), 0.0, 1.0);
    float round = atan(way.y, way.x) * (13.0 + n * 6.0) + n * 31.0;
    vec2 q = vec2(round + (hillNoise(vec2(round * 0.55, n * 3.0)) - 0.5) * below * 4.5, below * 2.6 + shape * 2.0);
    float relief = hillNoise(q) * 0.62 + hillNoise(q * 2.3 + 4.0) * 0.38;
    float beside = hillNoise(q + vec2(0.16, 0.05)) * 0.62 + hillNoise((q + vec2(0.16, 0.05)) * 2.3 + 4.0) * 0.38;
    slope = mix(slope, (beside - relief) * 4.2, smoothstep(0.0, 0.16, below));
    float lit = clamp(0.62 - slope * dot(across, sunDirection.xz), 0.15, 1.15);
    vec2 on = mat2(0.86, 0.5, -0.5, 0.86) * vec2(atan(way.y, way.x) * 40.0 + shape * 9.0, rise * 130.0 / (0.6 + n * 0.5));
    if (rise < 0.0) on = way * (0.55 / (0.012 - rise)) + 40.0; // the plain below them, running away from you
    float patches = hillNoise(on * vec2(0.5, 0.35) + n * 7.0) * 0.6 + hillNoise(on * vec2(1.7, 1.0)) * 0.4;
    vec3 c = hillColor * mix(0.6, 1.35, patches) * (horizon * 0.75 + sunColor * sunUp * lit * 0.8);
    // Air between here and there: more of it the further the ridge, and the lower down you look.
    float haze = (0.5 + 0.17 * n) * mix(0.62, 1.0, hillHaze) + 0.42 * hillHaze * smoothstep(top * 0.75, 0.0, rise);
    if (plain.w > -10000.0) haze = mix(0.8, 0.36 + 0.17 * n, smoothstep(0.0, hills.x * 0.55, rise)); // rising out of the haze over the plain
    seen.rgb += mix(c, horizon, min(haze, 1.0)) * cover;
    seen.a += cover;
  }
  return seen;
}

/** How much haze there is this many metres off. The levels' own fog stops thickening at airTo.y; the far country goes on fading. */
float hazeAt(float d) {
  return airTo.z * smoothstep(airTo.x, airTo.y, d) + (0.9 - airTo.z) * (1.0 - exp(-max(d - airTo.y, 0.0) / 6500.0));
}
/**
 * The country between the edge of the level and the feet of the hills: rolling land in four rises, one
 * behind another, with fields and hedges on the slopes and trees along the tops. Colour, and how much it covers.
 */
vec4 countryAlong(vec3 ray) {
  float level2 = length(ray.xz);
  float rise = ray.y / max(level2, 0.0001);
  if (rise > 0.03) return vec4(0.0);
  vec2 way = ray.xz / max(level2, 0.0001);
  float round = atan(way.y, way.x);
  float soft = clamp(fwidth(rise), 0.0002, 0.004) * 0.7;
  float sunUp = clamp(sunDirection.y * 1.6, 0.0, 1.0);
  vec3 light = horizon * 0.75 + sunColor * sunUp * 0.72;
  vec4 seen = vec4(0.0);
  float d = 2100.0;
  for (int i = 0; i < 4; i++) {
    float n = float(i);
    float crest = hillNoise(way * (2.7 + n * 1.3) + n * 11.3) * 0.7 + hillNoise(way * (8.0 + n * 3.0) + n * 5.1) * 0.3;
    float land = (plain.w + mix(-6.0, 34.0 + n * 34.0, crest * crest) - cameraPosition.y) / d;
    // Trees along the top, here and there.
    float across = round * d;
    float copse = smoothstep(0.5, 0.56, hillNoise(vec2(across / 330.0, n * 7.0)) * 0.75 + hillNoise(vec2(across / 70.0, n * 7.0 + 3.0)) * 0.25);
    float leafy = hillNoise(vec2(across / 19.0, n)) * 0.6 + hillNoise(vec2(across / 7.0, n + 4.0)) * 0.4;
    float top = land + (copse * (5.0 + 9.0 * leafy) + 2.2 * leafy) / d;
    float cover = smoothstep(soft, -soft, rise - top) * (1.0 - seen.a);
    if (cover > 0.0) {
      // Down the slope from the top, as if it fell one in nine.
      vec2 on = vec2(across, (land - rise) * d * 9.0);
      float pixel = soft * d * 13.0;
      vec2 at = on + (vec2(hillNoise(on * 0.004 + n), hillNoise(on * 0.004 + n + 31.0)) - 0.5) * vec2(150.0, 110.0);
      float row = floor(at.y / 170.0);
      float along = at.x / 260.0 + hillHash(vec2(row, n)) * 3.0;
      vec2 field = vec2(floor(along), row + n * 13.0);
      float crop = hillHash(field);
      vec3 c = plain.rgb * ${CHRISTMAS ? 'mix(0.9, 1.04, hillHash(field + 9.0))' : 'mix(0.82, 1.16, hillHash(field + 9.0))'};
      ${CHRISTMAS ? '' : `c = mix(c, plain.rgb * vec3(1.7, 1.4, 1.15), step(0.72, crop) * 0.75);
      c = mix(c, plain.rgb * vec3(1.0, 0.68, 0.7), step(0.9, crop));`}
      float hedge = min(min(fract(along), 1.0 - fract(along)) * 260.0, min(fract(at.y / 170.0), 1.0 - fract(at.y / 170.0)) * 170.0);
      c *= 1.0 - 0.62 * smoothstep(9.0 + pixel, 3.0, hedge) / (1.0 + pixel * 0.03);
      float wood = max(smoothstep(0.6, 0.65, hillNoise(on * 0.0043 + n * 9.0) * 0.7 + hillNoise(on * 0.02) * 0.3), smoothstep(land - soft, land + soft, rise));
      c = mix(c, ${CHRISTMAS ? 'vec3(0.2, 0.215, 0.2)' : 'plain.rgb * vec3(0.4, 0.5, 0.42)'} * (0.7 + 0.6 * hillNoise(on * vec2(0.09, 0.05))), wood);
      seen.rgb += mix(c * light, horizon, hazeAt(d)) * cover;
      seen.a += cover;
    }
    d *= 1.6;
  }
  return seen;
}

vec3 skyAlong(vec3 ray, float disc) {
  float up = max(ray.y, 0.0);
  float day = smoothstep(0.02, 0.45, dot(horizon, vec3(0.2126, 0.7152, 0.0722)));
  // The horizon is exactly the fog's colour, so the far hills melt into it.
  vec3 top = mix(horizon * vec3(0.26, 0.28, 0.32), mix(horizon * zenith * 1.5, zenith, 0.55), day);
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
  if (plain.w > -10000.0) {
    vec4 near = countryAlong(ray);
    land = near + land * (1.0 - near.a);
  }
  return color * (1.0 - land.a) + land.rgb;
}
`;
