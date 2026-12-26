import * as THREE from 'three';
import { CHRISTMAS } from '../core/season';
import { glare } from './film';
import type { Lens } from './Lens';
import { lookTime, TOY_NOISE } from './shader';
import { sharedSky, SKY_GLSL } from './skyColor';

export interface WaterLook {
  /** What it looks like where it's too deep to see the bottom. */
  deep?: number;
  /** How far down you can see, in metres. */
  clear?: number;
  /** How choppy it is: 0 for a puddle, 1 for a breezy lake, 2 for the open sea. */
  chop?: number;
  /** Which way it runs, and how fast (metres a second). */
  flow?: THREE.Vector2;
  /** How much foam it leaves where it meets the land. */
  foam?: number;
  /**
   * For water laid on flat ground with no bed under it: how deep to make out it is, which the
   * geometry gives for each corner as `bed` (metres).
   */
  bed?: boolean;
  /** How far to pull it toward the camera, where it lies on the ground (as `polygonOffset`). */
  offset?: number;
}

/** What all the water on a level shares: the picture behind it. Set by the Atmosphere. */
const shared: { lens: Lens | null; uniforms: Record<string, THREE.IUniform> } = { lens: null, uniforms: {} };
export function fillWater(lens: Lens): void {
  shared.lens = lens;
  shared.uniforms = {
    seen: lens.grabbed.color,
    seenDepth: lens.grabbed.depth,
    seenSize: lens.grabbed.size,
    seenEye: lens.grabbed.eye,
    seeing: lens.grabbed.on,
    waterTime: lookTime,
    glare,
  };
}

const VERTEX = /* glsl */ `
#include <fog_pars_vertex>
varying vec3 vWaterAt;
varying vec3 vWaterView;
#ifdef WATER_BED
  attribute float bed;
  varying float vBed;
#endif
void main() {
  vec4 at = modelMatrix * vec4(position, 1.0);
  vWaterAt = at.xyz;
  vec4 mvPosition = viewMatrix * at;
  vWaterView = mvPosition.xyz;
  #ifdef WATER_BED
    vBed = bed;
  #endif
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
${TOY_NOISE}
${SKY_GLSL}
uniform sampler2D seen;
uniform sampler2D seenDepth;
uniform vec2 seenSize;
uniform vec4 seenEye;
uniform float seeing;
uniform float waterTime;
uniform float glare;
uniform vec3 deep;
uniform float clearness;
uniform float chop;
uniform float foam;
uniform vec2 flow;
varying vec3 vWaterAt;
varying vec3 vWaterView;
#ifdef WATER_BED
  varying float vBed;
#endif

float zOf(float depth) { return seenEye.z * seenEye.w / ((seenEye.w - seenEye.z) * depth - seenEye.w); }
vec2 onPicture(vec3 p) { return p.xy / (seenEye.xy * -p.z) * 0.5 + 0.5; }

/** Ripples: the slope of the surface (xy), and how much of it is too fine to draw at this distance (z). */
vec3 ripples(vec2 at, float pixel) {
  vec2 slope = vec2(0.0);
  float lost = 0.0;
  // (A pond hasn't the room for waves: only a shiver of small ripples, where the sea has a swell under its own.)
  float open = smoothstep(0.55, 1.5, chop);
  float size = mix(1.55, 0.42, open);
  float tall = mix(0.06, 0.085, open);
  mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
  mat2 back = mat2(1.0);
  vec2 p = at - flow * waterTime;
  // Patches of flat calm between the cat's-paws.
  float gust = toyNoise(at * 0.021 + waterTime * 0.013).x * 0.65 + toyNoise(at * 0.067 - waterTime * 0.02).x * 0.35;
  gust = mix(0.35, 1.35, smoothstep(0.25, 0.7, gust));
  for (int i = 0; i < 6; i++) {
    float drawn = 1.0 - smoothstep(0.18, 0.7, size * pixel);
    vec2 drift = vec2(0.31, 0.19) * waterTime * sqrt(size) * (i % 2 == 0 ? 1.0 : -0.75);
    vec2 s = toyNoise(p * size * vec2(1.0, 0.72) + drift).yz;
    slope += s * back * tall * drawn;
    lost += tall * tall * (1.0 - drawn);
    p = turn * p;
    back = turn * back;
    size *= 1.93;
    tall *= 0.86;
  }
  return vec3(slope * chop * gust, sqrt(lost) * chop * gust);
}

/** What's along a reflected ray: the scene, where it's in the picture, or else the sky. */
vec3 mirrored(vec3 from, vec3 ray, vec3 worldRay, float jitter, float smear) {
  vec3 sky = skyAlong(worldRay, 0.0);
  if (seeing < 0.5) return sky;
  vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  float t = 0.0;
  float stride = 0.25 - from.z * 0.012;
  for (int i = 0; i < 26; i++) {
    float before = t;
    t += stride * (i == 0 ? jitter + 0.3 : 1.0);
    stride *= 1.2;
    vec3 q = from + ray * t;
    if (q.z > -seenEye.z) break;
    vec2 uv = onPicture(q);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
    float behind = zOf(texture2D(seenDepth, uv).r) - q.z;
    if (behind > 0.0 && behind < stride * 1.6 + 1.0) {
      // Somewhere in that last step: halve it a few times to find just where.
      float a = before;
      float b = t;
      for (int k = 0; k < 5; k++) {
        float m = (a + b) * 0.5;
        vec3 r = from + ray * m;
        if (zOf(texture2D(seenDepth, onPicture(r)).r) > r.z) b = m; else a = m;
      }
      uv = onPicture(from + ray * b);
      // The bank it's lying against, or its own bed, isn't a reflection: only what stands above it.
      float z = zOf(texture2D(seenDepth, uv).r);
      vec3 hit = vec3((uv * 2.0 - 1.0) * seenEye.xy * -z, z);
      if (dot(hit - from, up) < 0.06 - z * seenEye.y / seenSize.y * 7.0) continue;
      vec2 rim = smoothstep(vec2(0.0), vec2(0.09), uv) * smoothstep(vec2(0.0), vec2(0.09), 1.0 - uv);
      // Ripples pull a reflection out upright: the further what's mirrored stands from the water, the more.
      vec3 image = vec3(0.0);
      float pull = smear * min(1.0, b / (3.0 - from.z)) * 0.055;
      for (int k = 0; k < 5; k++) {
        vec2 near = uv + vec2((jitter - 0.5) * 0.12, (float(k) + jitter) / 5.0 - 0.5) * pull;
        image += min(texture2D(seen, clamp(near, 0.002, 0.998)).rgb, vec3(8.0));
      }
      return mix(sky, image * 0.2, rim.x * rim.y);
    }
  }
  return sky;
}

void main() {
  vec3 toWater = normalize(vWaterAt - cameraPosition);
  float far = length(vWaterView);
  vec2 at = vWaterAt.xz;
  vec2 wide = fwidth(at);
  vec3 rip = ripples(at, max(wide.x, wide.y) * 0.75 + far * 0.0004);
  vec3 normal = normalize(vec3(-rip.x, 1.0, -rip.y));

  // How much water you're looking through.
  vec2 here = gl_FragCoord.xy / seenSize;
  float glance = max(-toWater.y, 0.03);
  #ifdef WATER_BED
    float down = max(0.0, vBed + (toyNoise(at * 0.6).x - 0.5) * 0.34 * smoothstep(0.6, 0.1, vBed) + (toyNoise(at * 3.1).x - 0.5) * 0.1);
    if (down <= 0.0) discard;
    float through = down / max(glance, 0.35);
  #else
    float through = seeing > 0.5 ? max(0.0, (vWaterView.z - zOf(texture2D(seenDepth, here).r)) * far / -vWaterView.z) : 6.0;
    // (A shore wanders in and out, where the ground's own triangles would have it straight.)
    float down = through * glance - toyNoise(at * 1.7).x * 0.035 * min(1.0, 0.4 / chop);
    // The sea runs up the sand and drains back again, a stretch of the beach at a time.
    float lap = sin(waterTime * 0.62 + toyNoise(at * 0.07).x * 11.0) * 0.5 + 0.5;
    if (foam > 0.0) down -= lap * lap * 0.075 + toyNoise(at * 0.55 + 3.0).x * 0.05;
    if (seeing > 0.5 && down <= 0.0) discard;
  #endif

  // What's on the bottom, bent by the ripples, and drowned in the water's own colour as it gets deeper.
  float sunUp = max(sunDirection.y, 0.0);
  vec3 glow = horizon * 0.62 + sunColor * (0.25 + 0.75 * sunUp) * 0.55;
  vec3 body = deep * glow;
  vec3 under = body;
  float alpha = 1.0;
  if (seeing > 0.5) {
    vec2 bend = rip.xy * min(down, 1.4) * 0.5 / (seenEye.xy * far) * vec2(1.0, 0.6);
    vec2 uv = clamp(here + bend, 0.0, 1.0);
    // Not something that's standing in front of the water.
    if (zOf(texture2D(seenDepth, uv).r) > vWaterView.z) uv = here;
    vec3 dim = exp(-(through + down) * vec3(1.35, 0.8, 1.0) / clearness);
    vec3 bottom = texture2D(seen, uv).rgb * mix(vec3(1.0), vec3(0.62, 0.66, 0.6), smoothstep(0.0, 0.12, down)); // wet things are darker
    // Light gathered into a net on the bottom of the shallows.
    float net = 1.0 - abs(toyNoise(at * 1.9 + rip.xy * 3.0 + waterTime * 0.22).x + toyNoise(at * 2.7 - waterTime * 0.19).x - 1.0);
    bottom *= 1.0 + pow(net, 9.0) * 0.55 * smoothstep(0.05, 0.4, down) * min(chop, 1.0) * sunUp;
    under = mix(body, bottom, dim);
  } else {
    alpha = mix(0.9, 0.97, clamp(1.0 - glance, 0.0, 1.0));
  }

  // The ripples too fine to see still scatter the light: far water's reflections are smeared upright.
  vec3 ray = reflect(toWater, normal);
  ray.y = abs(ray.y) + rip.z * 0.35;
  ray = normalize(ray);
  float facing = max(dot(-toWater, normal), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0) / (1.0 + rip.z * 9.0);
  fresnel *= smoothstep(0.0, 0.05, down);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 mirror = mirrored(vWaterView, normalize((viewMatrix * vec4(ray, 0.0)).xyz), ray, jitter, 0.25 + min(1.0, rip.z * 14.0) + min(chop, 1.0) * 0.6);
  vec3 color = mix(under, mirror, clamp(fresnel, 0.0, 1.0));

  // Sun glitter, spread wider the more there is that's too fine to draw.
  vec3 half1 = normalize(sunDirection - toWater);
  float rough = 0.0009 + rip.z * rip.z * 0.9 + 0.0006 * chop;
  float nh = max(dot(normal, half1), 0.0);
  float spread = nh * nh * (rough - 1.0) + 1.0;
  float glint = rough / (3.14159 * spread * spread);
  vec3 sparkle = sunColor * min(glint * 0.25, 60.0) * (0.02 + 0.98 * pow(1.0 - max(dot(-toWater, half1), 0.0), 5.0)) * step(0.0, sunDirection.y);
  // Waves too far off to draw still catch it one at a time: broken into dashes, winking on and off.
  float across = far * 0.0018;
  float dash = log2(max(across * 4.0, across * 1.3 / max(glance, 0.02)));
  float finer = exp2(-floor(dash));
  vec2 wink = vec2(0.7, 0.5) * waterTime;
  float near1 = toyNoise(at * finer + wink).x + toyNoise(at.yx * finer * 1.3 - wink).x;
  float near2 = toyNoise(at * finer * 0.5 + wink).x + toyNoise(at.yx * finer * 0.65 - wink).x;
  float lit = smoothstep(0.98, 1.4, mix(near1, near2, fract(dash)));
  sparkle *= mix(1.0, 0.25 + lit * 3.6, smoothstep(0.015, 0.07, rip.z));
  // (The moon's far brighter, next to the night round it, than the light it gives would have you think.)
  color += sparkle * smoothstep(0.0, 0.1, down) / pow(glare, mix(1.1, 1.9, smoothstep(6.0, 60.0, far)));

  #ifndef WATER_BED
  if (foam > 0.0 && down < 1.1) {
    // Small waves come in one behind another, each breaking along its front and trailing a net of
    // foam that opens out and thins away, until the last of it's left along the edge of the sand.
    float wander = toyNoise(at * 0.075 + 20.0).x * 1.5 + toyNoise(at * 0.31).x * 0.5 + toyNoise(at * 1.3).x * 0.12;
    float set = down * 2.6 + wander * 1.15 + waterTime * 0.13;
    float since = fract(set);
    float each = fract(sin(floor(set) * 12.9898) * 43758.5453);
    float strength = smoothstep(0.95, 0.4, down + (toyNoise(at * 0.09 + floor(set) * 7.0).x - 0.5) * 0.9) * (0.55 + 0.45 * each);
    float age = mix(since * 1.75, 0.18 + down * 7.0, smoothstep(0.07, 0.0, down));
    // The net: bubbles crowded along the edges of cells, finer ones inside those.
    vec2 on = at + rip.xy * 0.35 + vec2(waterTime * 0.03, 0.0);
    vec2 pull = (toyNoise(on * 1.1).yz) * 0.22;
    float cell = 1.0 - abs(toyNoise(on * 2.1 + pull).x + toyNoise(on.yx * 2.9 - pull).x - 1.0) * 2.2;
    float small = 1.0 - abs(toyNoise(on * 6.3 - pull).x + toyNoise(on.yx * 8.1 + pull).x - 1.0) * 2.2;
    float fineness = smoothstep(0.35, 0.08, max(wide.x, wide.y) * 6.0);
    float lace = clamp(cell * 0.62 + mix(0.45, small, fineness) * 0.38, 0.0, 1.0);
    float soft = 0.07 + (1.0 - fineness) * 0.25;
    float cut = mix(0.12, 0.97, clamp(age, 0.0, 1.0));
    float froth = smoothstep(cut - soft, cut + soft, lace) * smoothstep(0.0, 0.025, since) * smoothstep(1.0, 0.75, age) * strength;
    float hem = smoothstep(0.03, 0.006, down) * smoothstep(0.25, 0.6, lace + 0.15) * 0.8;
    // Bubbles are bright at the breaking edge, and a thin skin of them lets the water show.
    vec3 white = (horizon * 0.75 + sunColor * sunUp * 0.9) * (0.5 + 0.18 * small * fineness);
    color = mix(color, white, clamp(max(froth, hem), 0.0, 1.0) * foam);
  }
  #endif
  ${CHRISTMAS ? `
  // Skinned over with ice near the shore, and cracked further out.
  float frozen = smoothstep(1.5, 0.25, down + (toyNoise(at * 0.35).x - 0.5) * 1.6);
  float grain = toyNoise(at * 1.7).x * 0.5 + toyNoise(at * 5.3).x * 0.3 + toyNoise(at * 14.0).x * 0.2;
  // (Cracks run between plates: the line where the nearest two of a jittered grid's points are as near as each other.)
  float split = 0.0;
  {
    vec2 g = at * 0.42 + (toyNoise(at * 0.9).yz + toyNoise(at * 3.7).yz * 0.3) * 0.16;
    vec2 home = floor(g);
    float first = 9.0;
    float second = 9.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 cell = home + vec2(float(i), float(j));
      vec2 to = cell + vec2(toyHash(cell), toyHash(cell + 37.0)) - g;
      float d = length(to);
      if (d < first) { second = first; first = d; } else second = min(second, d);
    }
    split = smoothstep(0.035, 0.0, second - first) * smoothstep(0.35, 0.65, toyNoise(at * 0.31 + 60.0).x);
  }
  vec3 ice = (vec3(0.5, 0.6, 0.68) * (0.72 + grain * 0.4) + split * 0.18) * (horizon * 0.65 + sunColor * sunUp * 0.8);
  color = mix(color, mix(ice, mirror, 0.05 + 0.5 * pow(1.0 - glance, 5.0)), frozen * 0.88);
  // And at the edge the bank's snow lies out over it, in drifts.
  float drift = smoothstep(0.5, 0.05, down + (toyNoise(at * 0.8 + 7.0).x - 0.5) * 0.55 + (grain - 0.5) * 0.3);
  vec3 bank = seeing > 0.5 ? texture2D(seen, here).rgb : vec3(0.8, 0.85, 0.92) * (horizon * 0.62 + sunColor * sunUp * 0.8);
  color = mix(color, bank * mix(1.0, 0.96 + grain * 0.08, smoothstep(0.0, 0.1, down)), drift);` : ''}
  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  // (What's seen through the shallows has its share of the haze already.)
  if (seeing > 0.5) gl_FragColor.rgb = mix(texture2D(seen, here).rgb, gl_FragColor.rgb, smoothstep(0.0, 0.07, down));
}`;

/**
 * Water: it mirrors the sky and whatever's standing by it, you can see down into it, and it
 * breaks the sun up into glitter. On Low it only has the sky. Use `waterMesh`, which looks after
 * the copy of the picture that it needs.
 */
export function waterMaterial(look: WaterLook = {}): THREE.ShaderMaterial {
  const mist = (THREE.ShaderLib.standard.uniforms as Record<string, THREE.IUniform>).mist;
  const mat = new THREE.ShaderMaterial({
    name: 'water',
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    defines: look.bed ? { WATER_BED: '' } : {},
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...(mist ? { mist } : {}),
      ...sharedSky(),
      ...shared.uniforms,
      deep: { value: new THREE.Color(look.deep ?? 0x3f4726) },
      clearness: { value: look.clear ?? 1.6 },
      chop: { value: look.chop ?? 1 },
      foam: { value: CHRISTMAS ? 0 : (look.foam ?? 0) },
      flow: { value: look.flow ?? new THREE.Vector2() },
    },
    transparent: true,
    fog: true,
    ...(look.offset ? { polygonOffset: true, polygonOffsetFactor: look.offset * 0.15, polygonOffsetUnits: look.offset } : {}),
  });
  return mat;
}

/** A sheet of water. It's drawn once everything solid is, so that there's something to see in it. */
export function waterMesh(geometry: THREE.BufferGeometry, material: THREE.ShaderMaterial): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -1000;
  mesh.userData.noSnow = true;
  mesh.onBeforeRender = () => shared.lens?.grab();
  return mesh;
}
