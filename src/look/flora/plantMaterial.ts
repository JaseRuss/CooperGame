import * as THREE from 'three';
import { CHRISTMAS } from '../../core/season';
import { lookTime, snowy } from '../shader';
import { barkTextures, GRAIN_LAYER } from './bark';
import { leafSheet } from './leaves';

/** The same for every plant: how far the view's zoomed in (a sniper's scope brings everything closer) and the wind. */
export const plantView = { zoom: { value: 1 }, wind: { value: new THREE.Vector3(0.8, 0, 0.6) } };

export interface PlantUniforms {
  /** Metres at which this version of the plant has faded in and out: (starts, is in; begins to go, has gone). */
  fade: { value: THREE.Vector4 };
  /** Its height in its own units, and how far it leans. */
  stand: { value: THREE.Vector2 };
}

/** Wind: a slow lean with gusts that travel over the ground, and leaves that shiver. In the plant's own space. */
export const SWAY_GLSL = /* glsl */ `
uniform float toyWindTime;
uniform vec3 plantWind;
uniform vec2 plantStand; // height, lean
vec3 swayed(vec3 p, vec4 how, mat4 place) {
  vec3 root = place[3].xyz;
  float along = dot(root.xz, plantWind.xz);
  float gust = 0.55 + 0.45 * sin(along * 0.045 - toyWindTime * 0.9) * sin(along * 0.017 + root.x * 0.011 - toyWindTime * 0.37);
  float t = toyWindTime * 1.7 + along * 0.12 + dot(root.xz, vec2(0.37, 0.21));
  float up = clamp(p.y / plantStand.x, 0.0, 1.2);
  // The wind, turned into the plant's own space.
  vec3 blow = transpose(mat3(place)) * plantWind;
  blow /= max(length(blow), 1e-4);
  float lean = plantStand.y * plantStand.x * up * up * gust * (0.65 + 0.35 * sin(t));
  float shiver = how.x * plantStand.y * plantStand.x * 0.42 * gust;
  float beat = toyWindTime * (4.2 + how.y * 2.6) + how.y * 40.0;
  return p + blow * lean + vec3(sin(beat), cos(beat * 0.83) * 0.8, sin(beat * 1.13 + 1.7)) * shiver;
}
`;

const FADE_VERTEX = /* glsl */ `
{
  float plantFar = distance((modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xz, cameraPosition.xz) * plantZoom;
  vPlantFade = vec2(smoothstep(plantFade.x, plantFade.y, plantFar), smoothstep(plantFade.z, plantFade.w, plantFar));
  if (plant.z < 0.5) {
    // Leaves come and go one spray at a time, each shrinking away, which against the sky is much less to see than dots.
    vPlantFade.x = smoothstep(0.0, 0.25, vPlantFade.x * 1.25 - plant.y) * (1.0 - smoothstep(0.0, 0.25, vPlantFade.y * 1.25 - plant.y));
    if (vPlantFade.x < 0.4) transformed = vec3(0.0);
  }
}`;

/** Wood gives way to the next version of itself by dots, each showing just where the other doesn't. */
const FADE_FRAGMENT = /* glsl */ `
{
  float dots = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (dots >= vPlantFade.x || dots < vPlantFade.y) discard;
}`;

/** The mip level a texture would be read at: small leaves need their edges firming up, or a far tree goes bald. */
const FIRM = /* glsl */ `
float firmed(float a, vec2 uv, vec2 size) {
  vec2 px = uv * size;
  float level = max(0.0, 0.5 * log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px)))));
  return clamp(a * (1.0 + level * 0.2), 0.0, 1.0);
}`;

/** Light that comes through leaves from behind: yellower than what bounces off them, and strongest looking into the sun. */
export const THROUGH_LEAVES = (leafy: string): string => /* glsl */ `
struct LeafNight { float dark; };
uniform LeafNight toyNight;
void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  float leaf = ${leafy};
  if (leaf > 0.0) {
    float facing = dot(geometryNormal, directLight.direction);
    float wrap = saturate(0.42 - facing * 0.58);
    float into = pow(saturate(dot(geometryViewDir, -directLight.direction)), 5.0);
    reflectedLight.directDiffuse += directLight.color * BRDF_Lambert(material.diffuseColor) * mix(vec3(1.05, 1.18, 0.42), vec3(0.5, 0.58, 0.46), toyNight.dark) * (wrap * 0.42 + into * 1.1) * leaf;
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_Leaf
`;

/** By moonlight there's hardly any colour to be seen in leaves, as there isn't in the grass. */
export const LEAVES_BY_NIGHT = (leafy: string): string => /* glsl */ `
if (${leafy}) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))) * vec3(0.86, 1.0, 0.94), 0.5 * toyNight.dark);`;

/** The leaves and wood of plants seen close to: one material for both. */
export function plantMaterial(uniforms: PlantUniforms, snow = 0.9): THREE.MeshStandardMaterial {
  const leaves = leafSheet();
  const bark = barkTextures();
  const mat = new THREE.MeshStandardMaterial({
    map: leaves.map,
    normalMap: leaves.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    vertexColors: true,
    roughness: 0.72,
    side: THREE.DoubleSide,
    alphaTest: 0.42,
    alphaToCoverage: true,
  });
  const own = {
    toyWindTime: lookTime,
    plantWind: plantView.wind,
    plantZoom: plantView.zoom,
    plantFade: uniforms.fade,
    plantStand: uniforms.stand,
    barkMap: { value: bark.map },
    barkNormal: { value: bark.normal },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 plant;
uniform float plantZoom;
uniform vec4 plantFade;
varying float vBark;
varying vec2 vPlantFade;
${SWAY_GLSL}`)
      .replace('#include <begin_vertex>', `vec3 transformed = swayed(position, plant, instanceMatrix);
vBark = plant.z;
${FADE_VERTEX}`)
      // The outside of a crown catches the sun: light gets a little way in before the leaves stop it.
      .replace('#include <shadowmap_vertex>', `#ifdef USE_SHADOWMAP
        if (plant.z < 0.5) worldPosition.xyz += normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal) * plantStand.x * length(instanceMatrix[1].xyz) * 0.05;
      #endif
#include <shadowmap_vertex>`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2DArray barkMap;
uniform sampler2DArray barkNormal;
varying float vBark;
varying vec2 vPlantFade;
${FIRM}`)
      .replace('#include <map_fragment>', `bool isBark = vBark > 0.5;
vec4 barkGrain = vec4(0.5, 0.5, 1.0, 0.5);
if (isBark) {
  ${FADE_FRAGMENT}
  diffuseColor.rgb *= texture(barkMap, vec3(vMapUv, floor(vBark - 0.5))).rgb;
  // Close to, there's more to see: the grain, which its smaller versions even out to nothing further off.
  barkGrain = texture(barkNormal, vec3(vMapUv * vec2(4.0, 4.0) + 0.37, ${GRAIN_LAYER}.0));
  diffuseColor.rgb *= 0.4 + 1.2 * barkGrain.a;
} else {
  vec4 leaf = texture2D(map, vMapUv);
  diffuseColor.rgb *= leaf.rgb;
  // A spray seen edge on is a torn ribbon, not leaves: it goes just before that.
  vec3 flatOn = cross(dFdx(vViewPosition), dFdy(vViewPosition));
  float edgeOn = abs(dot(flatOn, normalize(vViewPosition))) / max(length(flatOn), 1e-9);
  diffuseColor.a = firmed(leaf.a, vMapUv, vec2(2048.0, 1536.0)) * vPlantFade.x * smoothstep(0.03, 0.24, edgeOn);
}`)
      // A leaf's lit by the crown it's in, whichever side of its card you see.
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'))
      .replace('#include <normal_fragment_maps>', `vec3 mapN = (isBark ? texture(barkNormal, vec3(vNormalMapUv, floor(vBark - 0.5))).xyz : texture2D(normalMap, vNormalMapUv).xyz) * 2.0 - 1.0;
mapN.xy = mapN.xy * normalScale + (isBark ? barkGrain.xy * 2.0 - 1.0 : vec2(0.0));
normal = normalize(tbn * mapN);
if (!isBark && dot(normal, normalize(vViewPosition)) < -0.3) normal = normalize(normal + normalize(vViewPosition) * 0.35);`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
${THROUGH_LEAVES('(vBark < 0.5 ? 1.0 : 0.0)')}`)
      .replace('#include <lights_physical_fragment>', `${LEAVES_BY_NIGHT('!isBark')}
#include <lights_physical_fragment>
if (!isBark) material.specularF90 = 0.12; // a crowd of little leaves has no sheen at its edge, as one smooth ball would`);
  };
  mat.customProgramCacheKey = () => 'plant';
  // Leaves slope more than roofs do, so they hold snow at a steeper angle.
  return CHRISTMAS ? snowy(mat, snow, 0.34, undefined, true) : mat;
}

/** What draws those plants into a shadow map, so that the light comes through the gaps between the leaves. */
export function plantDepthMaterial(uniforms: PlantUniforms): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({ map: leafSheet().map, alphaTest: 0.4, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { toyWindTime: lookTime, plantWind: plantView.wind, plantStand: uniforms.stand });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 plant;
varying float vBark;
${SWAY_GLSL}`)
      .replace('#include <begin_vertex>', `vec3 transformed = swayed(position, plant, instanceMatrix);
vBark = plant.z;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vBark;
${FIRM}`)
      .replace('#include <map_fragment>', 'diffuseColor.a = vBark > 0.5 ? 1.0 : firmed(texture2D(map, vMapUv).a, vMapUv, vec2(2048.0, 1536.0));');
  };
  mat.customProgramCacheKey = () => 'plant-shadow';
  return mat;
}
