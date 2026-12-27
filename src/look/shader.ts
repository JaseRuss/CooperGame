import * as THREE from 'three';
import { nightfall } from './film';
import { soil, SOILS } from './soil';

/**
 * Extra looks for the standard three.js materials, switched on per material with a define (see
 * `paint`, `snowy` and `groundDetail`). They're added to three's own shader chunks, so they work
 * with every material that already has its own `onBeforeCompile`, and cost nothing where the
 * define isn't set.
 *
 * - TOY_PAINT: vertices whose `uv.x` is 100 or more are painted a colour from PALETTE, whatever
 *   the material's own colour is, and glow if `uv.y` says so. A soldier can wear a red hat with a
 *   white bobble and still be one mesh, one material and one draw call.
 * - TOY_SNOW: snow lies on whatever faces up.
 * - TOY_GROUND_EARTH (turf, and which soil shows where the colour isn't green) and TOY_GROUND_SNOW:
 *   close-up detail for big areas of flat colour.
 * - TOY_WINDOWS: the glass in a building's windows (see `glaze` in windows.ts) has rooms behind it,
 *   which light up one by one as it gets dark.
 */
export const PALETTE = {
  red: 0xd8201f,
  white: 0xf7f7f2,
  green: 0x1f7a34,
  gold: 0xffc53a,
  blue: 0x2f7fe8,
  orange: 0xff7a1f,
  brown: 0x6b4426,
  black: 0x1e1e20,
  pink: 0xff5fa8,
  pine: 0x1c5a30,
  silver: 0xcfd8e2,
  tan: 0xb98a56,
} as const;
export type PaintColor = keyof typeof PALETTE;
const NAMES = Object.keys(PALETTE) as PaintColor[];
/** uv.x at and above this is a paint number rather than a texture coordinate. */
const PAINT_BASE = 100;
const TWINKLE = 8;
/** `glow` for a fairy light that twinkles; `phase` (0 to 1) keeps neighbours out of step. */
export const twinkle = (phase: number): number => TWINKLE + (((phase % 1) + 1) % 1) * 0.999;

/** Seconds, shared by every material that twinkles. The sky sets it once a frame (see Atmosphere). */
export const lookTime = { value: 0 };

const glsl = (hex: number): string => {
  const c = new THREE.Color(hex); // linear, as the shader wants it
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
};

/** Where blades of grass stand (see Meadow), so the ground among them can be in their shade: metres it's full to, metres it ends at, and how dark. */
export const meadowShade = { value: new THREE.Vector3(1, 2, 0) };

/** Noise, and the way turf's colour drifts over a landscape. Shared by the ground and the blades that stand on it. */
export const TOY_NOISE = /* glsl */ `
float toyHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
/** Smooth noise with its slope: (value, d/dx, d/dy). */
vec3 toyNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 du = 6.0 * f * (1.0 - f);
  float a = toyHash(i);
  float b = toyHash(i + vec2(1.0, 0.0));
  float c = toyHash(i + vec2(0.0, 1.0));
  float d = toyHash(i + vec2(1.0, 1.0));
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b - a, c - a) + k * u.yx));
}
/** How lush the grass is at a place: 0 for dry and thin, 1 for deep green. Octaves turned against each other, so no grid shows. */
float toyLush(vec2 at) {
  float v = toyNoise(at * 0.021 + 7.0).x * 0.4;
  at = mat2(0.8, 0.6, -0.6, 0.8) * at;
  v += toyNoise(at * 0.071).x * 0.27;
  at = mat2(0.6, 0.8, -0.8, 0.6) * at;
  v += toyNoise(at * 0.23 + 3.0).x * 0.19;
  at = mat2(0.8, 0.6, -0.6, 0.8) * at;
  return v + toyNoise(at * 0.83).x * 0.14;
}
/** The colour of the grass there, from the level's own colour for it. */
vec3 toyTurf(vec3 base, float lush) {
  vec3 dry = mix(base, vec3(dot(base, vec3(0.45, 0.5, 0.05))), 0.42) * vec3(1.3, 1.12, 0.84);
  return mix(dry, base * vec3(0.93, 0.93, 0.88), smoothstep(0.32, 0.62, lush));
}
`;

let installed = false;

/**
 * Low quality has no reflections, and glass with nothing in it is a black hole: so there, this adds a
 * plain sky over dark ground, as strong as `clear`. (For after `normal` is worked out.)
 */
export const plainSkyInGlass = (clear: string): string => `
    #if !defined(USE_ENVMAP) && defined(USE_FOG)
    {
      vec3 glassLook = normalize((vec4(vViewPosition, 0.0) * viewMatrix).xyz);
      vec3 glassUp = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
      float facing = clamp(dot(glassLook, glassUp), 0.0, 1.0);
      float rising = -glassLook.y + 2.0 * facing * glassUp.y;
      vec3 above = fogColor * mix(vec3(1.05), vec3(0.5, 0.68, 0.95), smoothstep(0.0, 0.6, rising));
      totalEmissiveRadiance += mix(fogColor * vec3(0.3, 0.32, 0.28), above, smoothstep(-0.05, 0.03, rising)) * ${clear} * (0.13 + 0.8 * pow(1.0 - facing, 4.0));
    }
    #endif`;

/** Adds the looks to three's shader chunks. Called as this module loads, before any shader is compiled. */
function install(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
  chunk.uv_pars_vertex += `
#ifdef TOY_WINDOWS
  attribute vec4 pane; // which window it is (0 or less: it's not glass), how far across and up it (in panes), and how many panes make a room (across, and up as sixteenths, up to 7; none is one, and 8 more means no curtains)
  varying vec4 vPane;
  varying float vHouse; // 0 to 1, different for each building
#endif
#ifdef TOY_PAINT
  uniform float toyTime;
  varying vec4 vPaint; // rgb, and how much it glows (-1: not painted)
  const vec3 TOY_PALETTE[${NAMES.length}] = vec3[${NAMES.length}](${NAMES.map((n) => glsl(PALETTE[n])).join(', ')});
#endif
#if defined(TOY_ROAD) || defined(TOY_SHORE) || defined(TOY_TIMBER) || defined(TOY_TILES_LAID) || defined(TOY_BARK) || defined(TOY_TRACK) || defined(TOY_TOWN)
  varying vec2 vRoad; // metres from the middle (or the water's edge), and along it
#endif
#ifdef TOY_CROSSING
  attribute vec4 arms;
  varying vec4 vArms; // whether there's a road off to +x, -x, +z and -z
#endif
`;
  chunk.uv_vertex += `
#ifdef TOY_WINDOWS
  vPane = pane;
  // Every copy of a building has different people up late.
  if (pane.x > 0.0) vPane.x = 1.0 + fract(pane.x * 7.31 + dot(modelMatrix[3].xz, vec2(0.0137, 0.0291)));
  vHouse = fract(sin(dot(floor(modelMatrix[3].xz * 4.0), vec2(12.9898, 78.233))) * 43758.5453);
#endif
#if defined(TOY_ROAD) || defined(TOY_SHORE) || defined(TOY_TIMBER) || defined(TOY_TILES_LAID) || defined(TOY_BARK) || defined(TOY_TRACK) || defined(TOY_TOWN)
  vRoad = uv;
#endif
#ifdef TOY_CROSSING
  vArms = arms;
#endif
#ifdef TOY_PAINT
  vPaint = vec4(0.0, 0.0, 0.0, -1.0);
  if (uv.x > ${(PAINT_BASE - 0.5).toFixed(1)}) {
    vPaint.rgb = TOY_PALETTE[int(uv.x - ${(PAINT_BASE - 0.5).toFixed(1)})];
    // From ${TWINKLE}.0 up it's a fairy light, and the fraction is where it is in its twinkle.
    float beat = 0.5 + 0.5 * sin(toyTime * 2.4 + uv.y * 6.2832);
    vPaint.a = uv.y < ${TWINKLE}.0 ? uv.y : 0.35 + 1.5 * beat * beat;
  }
#endif
`;
  chunk.uv_pars_fragment += `
#ifdef TOY_WINDOWS
  varying vec4 vPane;
  varying float vHouse;
  struct ToyNight { float dark; };
  uniform ToyNight toyNight;
  float toyPaneHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
#endif
#ifdef TOY_PAINT
  varying vec4 vPaint;
#endif
#if defined(TOY_ROAD) || defined(TOY_SHORE) || defined(TOY_TIMBER) || defined(TOY_TILES_LAID) || defined(TOY_BARK) || defined(TOY_TRACK) || defined(TOY_TOWN)
  varying vec2 vRoad;
#endif
#ifdef TOY_CROSSING
  varying vec4 vArms;
#endif
#ifdef TOY_PAVED_ROOF
  uniform vec2 toyRoofAt;
  uniform vec4 toyRoofSize;
#endif
#if defined(TOY_GROUND_EARTH) || defined(TOY_REGOLITH)
  struct ToySoil { highp sampler2DArray look; highp sampler2DArray shape; };
  uniform ToySoil toySoil;
  uniform vec3 toyMeadow;
#endif
#if defined(TOY_SNOW) || defined(TOY_GROUND_EARTH) || defined(TOY_GROUND_SNOW) || defined(TOY_STONE) || defined(TOY_AGED) || defined(TOY_REGOLITH)
  #define TOY_WORLD
  float toySnowCover = 0.0;
${TOY_NOISE}
#ifdef TOY_ROAD
/** How much of a pixel 'wide' metres across is covered by a painted line this far ('d') from its middle. */
float toyLine(float d, float half_, float wide) {
  return (clamp(d + wide * 0.5, -half_, half_) - clamp(d - wide * 0.5, -half_, half_)) / wide;
}
/** The same for dashes: 'at' counts them, and 'on' is the share of each that's painted. */
float toyDashes(float at, float on, float wide) {
  vec2 e = at + vec2(0.5, -0.5) * wide;
  vec2 sum = floor(e) * on + min(fract(e), on);
  return (sum.x - sum.y) / wide;
}
#endif
#if defined(TOY_THATCH) && TOY_THATCH == 0
/** Stalks of straw lying over each other every way there is, though more of them level than not: 0 in the dark between them to 1. finer is how much of it there is to a pixel. */
float toyStalks(vec2 on, float finer) {
  float straw = 0.12;
  for (int i = 0; i < 8; i++) {
    float k = float(i);
    float lean = (i > 5 ? 0.35 : 1.0) * (toyHash(vec2(k, 31.0)) - 0.5) * 2.7;
    vec2 along = mat2(cos(lean), -sin(lean), sin(lean), cos(lean)) * on;
    along += toyNoise(on * 2.3 + k * 9.0).yz * 0.012; // (none of them quite straight)
    float wide = i < 4 ? 0.021 : 0.014;
    float reach = i < 4 ? 0.34 : 0.23;
    float row = floor(along.y / wide);
    along.x += toyHash(vec2(row, k + 3.0)) * reach;
    vec2 one = vec2(floor(along.x / reach), row + k * 57.0);
    float id = toyHash(one);
    float fx = along.x / reach - one.x - 0.5;
    float fy = abs(fract(along.y / wide) - 0.5 + (toyHash(one + 7.0) - 0.5) * fx) / 0.36;
    float soft = clamp(finer / wide * 2.8, 0.08, 1.0);
    float there = step(0.42, id) * (1.0 - smoothstep(1.0 - soft, 1.0 + soft, fy)) * (1.0 - smoothstep(0.44, 0.49, abs(fx)));
    // Round, so it's darker at its edges, and each has its own colour.
    float tone = (0.3 + 0.7 * toyHash(one + 19.0)) * (1.0 - 0.45 * min(fy * fy, 1.0));
    straw = mix(straw, tone, there);
  }
  // From further off there's only what they average out as.
  return mix(0.46, straw, 1.0 - smoothstep(0.35, 1.1, finer / 0.014));
}
#endif
/** A surface's normal, with bumps this tall (metres) on it. */
vec3 toyBumped(vec3 up, vec3 at, float tall) {
  vec3 dx = dFdx(at);
  vec3 dy = dFdy(at);
  vec3 r1 = cross(dy, up);
  vec3 r2 = cross(up, dx);
  float det = dot(dx, r1);
  return normalize(abs(det) * up - sign(det) * (dFdx(tall) * r1 + dFdy(tall) * r2));
}
#endif
#ifdef TOY_REGOLITH
/** How much of the sun gets here past the rims and stones that are only drawn on (see Sunlight). */
float toySunlit = 1.0;
/**
 * Craters, at most one to a cell this wide, each somewhere different in it. Gives the ground's slope
 * there (xy) and how fresh the crater is by its rim (z). sun: which way it is over the ground (xy), and how steeply it comes down (z).
 */
vec3 toyPits(vec2 at, float cell, float seed, vec3 sun, float seen) {
  vec2 id = floor(at / cell);
  float size = toyHash(id + seed);
  if (size < 0.38) return vec3(0.0);
  size = (size - 0.38) / 0.62;
  float r = cell * (0.045 + 0.215 * size * size * size);
  vec2 middle = vec2(toyHash(id + seed + 17.3), toyHash(id + seed + 41.7)) - 0.5;
  vec2 d = at - (id + 0.5 + middle * (1.0 - 3.4 * r / cell)) * cell;
  float far = length(d);
  // (Not quite round.)
  float q = far / (r * (0.9 + 0.2 * toyNoise(d / r * 1.3 + id * 5.0).x));
  if (q > 1.7) return vec3(0.0);
  // The old ones are worn almost flat.
  float fresh = toyHash(id + seed + 70.0);
  float steep = mix(0.05, 0.38, fresh * fresh * fresh) * seen;
  float soft = mix(0.42, 0.24, fresh);
  float rim = exp(-pow((q - 1.0) / soft, 2.0));
  float slope = 2.0 * q * (1.0 - smoothstep(1.02 - soft, 0.96 + soft * 0.6, q)) - 0.84 / (soft * soft) * (q - 1.0) * rim;
  if (q < 1.0) {
    // The near wall's in the shadow of its own rim.
    float ahead = dot(d, sun.xy);
    float over = -ahead + sqrt(max(ahead * ahead + r * r - far * far, 0.0));
    float rise = steep * r * (1.36 - q * q);
    toySunlit *= mix(1.0, smoothstep(-0.05, 0.05, (over * sun.z - rise) / r), seen);
  }
  return vec3(d / max(far, 0.001) * slope * steep, rim * fresh * fresh * seen);
}
/** Stones lying about, at most one to a cell, each with its shadow: how much it's a stone here (z), and its slope (xy). */
vec3 toyPebbles(vec2 at, float cell, float seed, vec3 sun, float seen) {
  vec2 id = floor(at / cell);
  float size = toyHash(id + seed);
  if (size < 0.35) return vec3(0.0);
  size = (size - 0.35) / 0.65;
  float r = cell * (0.02 + 0.1 * size * size * size);
  vec2 d = at - (id + 0.5 + (vec2(toyHash(id + seed + 3.7), toyHash(id + seed + 9.1)) - 0.5) * 0.45) * cell;
  if (dot(d, d) > cell * cell * 0.1) return vec3(0.0);
  vec3 knobbly = toyNoise(d / r * 1.15 + id * 3.0 + seed);
  float q = length(d) / (r * (0.72 + 0.6 * knobbly.x));
  float high = r * (0.7 + 0.5 * toyHash(id + seed + 5.0));
  float behind = -dot(d, sun.xy);
  float beside = abs(dot(d, vec2(-sun.y, sun.x)));
  float reach = high / sun.z;
  if (behind > 0.0) {
    // Round-ended, and softer the further it is from the stone.
    float t = behind / (reach + r * 0.3);
    float in0 = length(vec2(beside / (r * 0.94), max(t - 0.25, 0.0) / 0.75));
    toySunlit *= 1.0 - seen * smoothstep(0.62, 0.8, q) * (1.0 - smoothstep(0.92 - 0.3 * t, 1.04, in0));
  }
  float stone = 1.0 - smoothstep(0.86, 1.0, q);
  return vec3((-d / r * 1.1 + (knobbly.yz) * 0.55) * stone, stone) * seen;
}
#endif
`;
  chunk.color_fragment += `
#ifdef TOY_PLAIN_GREYS
  // The kits' greys lean to purple; steel, stone and lead don't.
  {
    vec3 kit = diffuseColor.rgb;
    float strong = max(kit.r, max(kit.g, kit.b)) - min(kit.r, min(kit.g, kit.b));
    diffuseColor.rgb = mix(kit, vec3(dot(kit, vec3(0.3, 0.55, 0.15))) * vec3(1.02, 1.0, 0.96), 0.85 * (1.0 - smoothstep(TOY_PLAIN_GREYS, TOY_PLAIN_GREYS * 1.5, strong)));
  }
#endif
#ifdef TOY_PAINT
  if (vPaint.a > -0.5) diffuseColor.rgb = vPaint.rgb;
#endif
`;
  // `normal` is the finished view-space normal by here, and the lighting hasn't been set up yet.
  chunk.emissivemap_fragment += `
float toyClear = 0.0; // (how much of this is bare glass)
#ifdef TOY_WINDOWS
  if (vPane.x > 0.5) {
    float which = floor((vPane.x - 1.0) * 997.0 + 0.5);
    float wide = floor(vPane.w + 0.02);
    float high = floor((vPane.w - wide) * 16.0 + 0.5);
    float bare = step(7.5, high);
    vec2 panes = vec2(wide, max(1.0, high - 8.0 * bare));
    vec2 room = floor(vPane.yz / panes);
    vec2 inRoom = fract(vPane.yz / panes);
    float who = toyPaneHash(room * 3.7 + which + 0.5);
    float taste = toyPaneHash(room * 5.3 + which + 9.5);
    // Glazing bars between the panes, as long as they're wide enough to see.
    vec2 edge = abs(fract(vPane.yz) - 0.5) * 2.0;
    vec2 thin = fwidth(vPane.yz) * 2.0;
    vec2 bars = smoothstep(vec2(0.9) - thin, vec2(0.94) + thin * 0.5, edge);
    float bar = max(bars.x, bars.y) * (1.0 - smoothstep(0.25, 0.6, max(thin.x, thin.y)));
    // Curtains at the sides, or a blind part of the way down.
    float drawn = 0.1 + 0.32 * fract(taste * 7.0);
    float cloth = taste < 0.62 ? smoothstep(-0.02, 0.02, abs(inRoom.x - 0.5) - (0.5 - drawn)) : smoothstep(-0.02, 0.02, inRoom.y - (1.0 - drawn * 1.3));
    cloth *= 1.0 - bare;
    vec3 weave = mix(vec3(0.62, 0.55, 0.44), taste < 0.3 ? vec3(0.42, 0.13, 0.1) : vec3(0.2, 0.27, 0.32), step(fract(taste * 13.0), 0.5));
    if (taste < 0.62) weave *= 0.75 + 0.25 * sin(inRoom.x * 95.0) * (1.0 - smoothstep(0.02, 0.06, fwidth(inRoom.x)));
    float on = smoothstep(0.0, 0.05, toyNight.dark - (0.26 + who * TOY_WINDOWS.x));
    // The room: lit from the ceiling, by a lamp in a corner, or by the television.
    vec2 lamp = inRoom - vec2(0.25 + 0.5 * fract(who * 31.0), 0.72);
    vec3 glow = fract(who * 57.0) < 0.1 ? vec3(0.4, 0.62, 1.0) * 0.55 : mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.78, 0.5), fract(taste * 23.0));
    glow *= 0.34 + 0.95 * exp(-dot(lamp, lamp) * 5.0);
    diffuseColor.rgb = mix(mix(vec3(0.016, 0.02, 0.024), weave * 0.4, cloth), diffuseColor.rgb * 0.7, bar);
    totalEmissiveRadiance = glow * mix(vec3(1.0), weave * 0.95, cloth) * on * (1.0 - bar) * TOY_WINDOWS.y;
    roughnessFactor = mix(0.07, 0.6, bar);
    metalnessFactor = 0.0;
    toyClear = 1.0 - bar;
  }
#endif
#ifdef TOY_CAR
  // Glossy toy cars with smoked windows, which have a square of the kit's palette to themselves. (The tyres are its darkest greys.)
  if (vMapUv.x > 0.0625 && vMapUv.x < 0.125 && vMapUv.y > 0.75) {
    diffuseColor.rgb = vec3(0.01, 0.013, 0.016);
    roughnessFactor = 0.05;
    toyClear = 1.0;
  } else {
    roughnessFactor = mix(0.75, 0.3, smoothstep(0.05, 0.16, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b))));
    // (The kit's colours go right up to full strength, which no paint does: in the sun they'd glow.)
    diffuseColor.rgb *= 0.72;
  }
#endif
#if defined(TOY_WINDOWS) || defined(TOY_CAR)
  if (toyClear > 0.0) {
    ${plainSkyInGlass('toyClear')}
  }
#endif
#ifdef TOY_LUMINOUS
  // Glow-in-the-dark plastic lights up all through, so it's brightest where you look into the thick of it, and dim at its edges.
  {
    float into = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
    totalEmissiveRadiance *= 0.16 + 0.95 * into * into;
  }
#endif
#ifdef TOY_PAINT
  if (vPaint.a > -0.5) totalEmissiveRadiance = vPaint.rgb * vPaint.a;
#endif
#ifdef TOY_WORLD
{
  vec3 toyAt = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz;
  vec3 toyUp = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  vec3 toySmooth = toyUp; // before anything roughens it up
  float toyFar = length(vViewPosition);
  float toyNear = 1.0 - smoothstep(18.0, 70.0, toyFar); // fine detail fades out before it can shimmer
  vec2 toySlope = vec2(0.0);
  #ifdef TOY_AGED
  {
    // Where on the surface this is, in metres: along it and up it, whichever way it faces.
    vec3 side = abs(toyUp);
    vec2 on = side.y > 0.72 ? toyAt.xz : side.x > side.z ? toyAt.zy : toyAt.xy;
    #if defined(TOY_TILES) || defined(TOY_THATCH)
      // On a roof, up it is up the slope.
      if (side.y < 0.97) on = vec2(side.x > side.z ? toyAt.z : toyAt.x, toyAt.y / max(length(toyUp.xz), 0.2));
    #endif
    #ifdef TOY_TOWN
      // (The town's houses face every way there is, so it's measured along each wall and up each roof.)
      if (side.y < 0.985) {
        vec2 level2 = normalize(vec2(toyUp.z, -toyUp.x));
        on = vec2(dot(toyAt.xz, level2), toyAt.y / max(length(toyUp.xz), 0.2));
      }
    #endif
    float close = 1.0 - smoothstep(6.0, 34.0, toyFar);
    float px = toyFar * 0.0013;
    // How much of a roof's slope is squeezed into a pixel: a lot, seen edge-on, and rows of tiles would make rings.
    float squeezed = fwidth(toyAt.y) / max(length(toyUp.xz), 0.2);
    float tall = 0.0;
    vec3 c = diffuseColor.rgb;
    float cloudy = toyNoise(on * 0.5 + 3.0).x * 0.6 + toyNoise(on * 1.9 + 8.0).x * 0.4;
    #ifdef TOY_TIMBER
      float at = vRoad.x / 0.18;
      float board = floor(at);
      float within = at - board;
      float id = toyHash(vec2(board, 7.0));
      float run = vRoad.y + id * 9.0;
      float bend = toyNoise(vec2(board * 3.0, run * 0.9)).x - 0.5;
      vec2 cell = vec2(board, floor(run / 0.8));
      float knot = length(vec2((within - 0.3 - 0.4 * toyHash(cell + 3.0)) * 0.18, (run / 0.8 - cell.y - 0.5) * 0.34));
      float knotty = step(0.6, toyHash(cell));
      float rings = toyNoise(vec2(within * 6.0 + bend * 3.0 + id * 20.0 + knotty * 2.2 * exp(-knot * 30.0), run * 0.6)).x;
      // (Fibres finer than a couple of pixels would come out as rows of dots, so they fade away before that.)
      float fine = 1.0 - smoothstep(0.22, 0.5, fwidth(vRoad.x) * 140.0);
      float fibre = mix(0.5, toyNoise(vec2(vRoad.x * 140.0, run * 4.0)).x, fine);
      // (Never drawn thinner than a pixel, or it'd be a row of dashes: fainter instead.)
      float seen = fwidth(at);
      float gap = (1.0 - smoothstep(0.02, 0.05 + seen * 1.3, min(within, 1.0 - within))) * 0.07 / (0.07 + seen * 1.3);
      c *= 0.72 + 0.36 * id + (rings - 0.5) * 0.36 + (fibre - 0.5) * 0.3 * close;
      c *= 1.0 - knotty * smoothstep(0.034, 0.012, knot) * 0.55 * close;
      // The weather turns it silver.
      c = mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))) * vec3(1.08, 1.0, 0.9), 0.2 + 0.4 * cloudy);
      c *= (1.0 - 0.62 * gap) * (0.82 + 0.32 * cloudy);
      tall = rings * 0.0025 + fibre * 0.0012 * close - gap * 0.006;
      roughnessFactor = 0.86;
    #endif
    #ifdef TOY_MASONRY
      float speck = toyNoise(on * 11.0).x * 0.55 + toyNoise(on * 37.0).x * 0.45;
      if (TOY_MASONRY > 0.0) {
        // Dressed stone in courses, no two blocks quite the same.
        float row = floor(on.y / TOY_MASONRY);
        float wide = TOY_MASONRY * (1.75 + 0.6 * toyHash(vec2(row, 5.0)));
        float along = on.x / wide + 0.5 * mod(row, 2.0) + 0.3 * toyHash(vec2(row, 9.0));
        vec2 block = vec2(floor(along), row);
        vec2 inside = vec2(fract(along) * wide, on.y - row * TOY_MASONRY);
        vec2 rim2 = min(inside, vec2(wide, TOY_MASONRY) - inside);
        float rim = min(rim2.x, rim2.y) + (toyNoise(on * 5.0).x - 0.5) * 0.03 + (speck - 0.5) * 0.012 * close;
        float joint = (1.0 - smoothstep(0.01, 0.026 + px, rim)) / (1.0 + px * 25.0);
        // (Courses only a few pixels high would beat against the pixels in swirls, so they give way to what they average out as.)
        float told = 1.0 - smoothstep(0.16, 0.42, max(px, fwidth(on.y)) / TOY_MASONRY);
        float id = mix(0.5, toyHash(block), told);
        c *= (0.78 + 0.4 * id) * mix(vec3(1.0), mix(vec3(1.05, 1.0, 0.92), vec3(0.95, 1.0, 1.05), toyHash(block + 11.0)), told);
        c = mix(c, diffuseColor.rgb * vec3(0.46, 0.44, 0.4), mix(0.09, joint * 0.8, told));
        tall += (smoothstep(0.0, 0.05, rim) * 0.016 + (id - 0.5) * 0.004) * told;
      } else {
        // Concrete or render: little holes, and a hairline crack here and there.
        float hole = 0.0;
        if (toyFar < 6.0) {
          // (Where air was caught against the shutter: round, few of them big, and none of them in rows.)
          for (int i = 0; i < 2; i++) {
            float many = i == 0 ? 9.0 : 27.0;
            vec2 spot = floor(on * many + float(i) * 13.7);
            vec2 off = fract(on * many + float(i) * 13.7) - 0.5 - (vec2(toyHash(spot + 3.0), toyHash(spot + 19.0)) - 0.5) * 0.7;
            float size = toyHash(spot + 41.0);
            size = 0.02 + 0.12 * size * size * size;
            hole = max(hole, step(0.45, toyHash(spot + 67.0)) * (1.0 - smoothstep(size * 0.6, size + px * many, length(off))));
          }
          hole *= smoothstep(6.0, 2.5, toyFar);
        }
        vec2 patch3 = floor(on / 3.1);
        float lean = (toyHash(patch3 + 21.0) - 0.5) * 2.4;
        vec2 inPatch = on - (patch3 + 0.5) * 3.1;
        float line = inPatch.x * cos(lean) + inPatch.y * sin(lean) + (toyHash(patch3 + 33.0) - 0.5) * 1.6 + (toyNoise(on * 1.6).x - 0.5) * 0.7 + (toyNoise(on * 7.0).x - 0.5) * 0.12;
        // It starts from an edge, and gives out partway.
        float reach = smoothstep(0.5, 0.0, inPatch.y * cos(lean) - inPatch.x * sin(lean) + (toyHash(patch3 + 71.0) - 0.7) * 2.0) * smoothstep(1.55, 1.3, max(abs(inPatch.x), abs(inPatch.y)));
        float crack = (1.0 - smoothstep(0.002, 0.007 + 0.0011 * toyFar, abs(line))) * step(0.66, toyHash(patch3 + 57.0)) * reach;
        c *= (1.0 - hole * 0.35) * (1.0 - crack * 0.45);
        // (Its edges slope a good way in: a groove narrower than the pixels are apart comes out as a string of beads.)
        float groove = (1.0 - smoothstep(0.0, 0.016 + 0.003 * toyFar, abs(line))) * step(0.66, toyHash(patch3 + 57.0)) * reach;
        tall -= hole * 0.0012 + groove * 0.0022;
        c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))) * vec3(1.02, 1.0, 0.96), c, 0.4);
        #ifndef TOY_MASONRY_PLAIN
        if (side.y < 0.72) {
          // Cast a panel at a time: each came out a little different, with a seam round it and the holes where the ties went through.
          const vec2 PANEL = vec2(2.44, 1.22);
          vec2 form = on / PANEL;
          vec2 panel = floor(form);
          vec2 within2 = (form - panel) * PANEL;
          vec2 edge2 = min(within2, PANEL - within2);
          float seam = (1.0 - smoothstep(0.004, 0.012 + px * 0.8, min(edge2.x, edge2.y) + (speck - 0.5) * 0.008)) / (1.0 + px * 34.0);
          vec2 tie = abs(within2 - PANEL * 0.5) - PANEL * vec2(0.27, 0.25);
          float ties = (1.0 - smoothstep(0.012, 0.02 + px * 0.6, length(tie))) / (1.0 + px * 60.0);
          c *= (0.92 + 0.16 * toyHash(panel + 2.0)) * (1.0 - seam * 0.34) * (1.0 - ties * 0.6);
          // It's darker and smoother low down in each lift, where the mix settled.
          c *= 1.0 - 0.07 * smoothstep(0.5, 0.0, within2.y / PANEL.y + (cloudy - 0.5) * 0.5);
          tall -= seam * 0.004 + ties * 0.01;
        }
        #endif
      }
      bool poured = TOY_MASONRY <= 0.0;
      c *= mix(1.0, 0.8 + speck * 0.4, poured ? close * 0.6 : close) * (poured ? 0.84 + 0.3 * cloudy : 0.74 + 0.5 * cloudy);
      // Rain has run down it, and carried the dirt with it.
      float upright = 1.0 - smoothstep(0.4, 0.75, side.y);
      // (Each streak starts and stops at its own height, and wanders: the noise's own grid would show otherwise.)
      float stray = on.x + (toyNoise(on * vec2(2.3, 0.9) + 17.0).x - 0.5) * 0.45;
      float runs = smoothstep(0.42, 0.78, toyNoise(vec2(stray * 1.7, on.y * 0.16 + toyNoise(vec2(on.x * 0.83, 3.0)).x * 5.0)).x * 0.6 + toyNoise(vec2(stray * 6.5, on.y * 0.35 + toyNoise(vec2(on.x * 2.9, 8.0)).x * 6.0) + 4.0).x * 0.4);
      if (poured) runs = smoothstep(0.68, 0.9, toyNoise(vec2(stray * 2.6, on.y * 0.05 + 3.0)).x * 0.75 + cloudy * 0.25) * (0.55 + 0.45 * speck);
      c *= 1.0 - runs * 0.24 * upright;
      #ifdef TOY_MASONRY_FOOT
        // Splashed with mud at the bottom, and green where it stays damp.
        float splashed = smoothstep(0.9, 0.0, toyAt.y - TOY_MASONRY_FOOT + (cloudy - 0.5) * 0.9) * upright * step(TOY_MASONRY_FOOT - 0.2, toyAt.y);
        c = mix(c, c * vec3(0.55, 0.56, 0.42), splashed * 0.8);
      #endif
      tall += (speck * 0.006 + toyNoise(on * 3.1).x * 0.006) * mix(0.3, 1.0, close);
      roughnessFactor = 0.93;
    #endif
    #ifdef TOY_HOUSE
      // The building kits: render or brick walls, tiled roofs, and shrubs by the door (see 'glaze' for which is which).
      float kind = floor(0.5 - vPane.x);
      float speck = toyNoise(on * 11.0).x * 0.55 + toyNoise(on * 37.0).x * 0.45;
      float also = fract(vHouse * 57.31);
      float upright = 1.0 - smoothstep(0.4, 0.75, side.y);
      float level = c.g; // how light the kit has it
      if (kind > 0.5 && kind < 1.5 && upright > 0.5) {
        #ifdef TOY_HOUSE_HOMELY
        if (vHouse < 0.42) {
          float row = floor(on.y / 0.16);
          float along = on.x / 0.46 + 0.5 * mod(row, 2.0);
          vec2 brick = vec2(floor(along), row);
          vec2 inside = vec2(fract(along) * 0.46, on.y - row * 0.16);
          vec2 rim = min(inside, vec2(0.46, 0.16) - inside);
          float seen = 1.0 / (1.0 + px * 26.0);
          float joint = (1.0 - smoothstep(0.008, 0.018 + px, min(rim.x, rim.y))) * seen;
          vec3 fired = also < 0.6 ? mix(vec3(0.21, 0.088, 0.06), vec3(0.28, 0.135, 0.085), also / 0.6) : vec3(0.4, 0.33, 0.225);
          c = fired * (0.35 + 0.72 * level) * mix(1.0, 0.68 + 0.64 * toyHash(brick), seen);
          c = mix(c, vec3(0.36, 0.33, 0.29), joint * 0.75);
          tall -= joint * 0.006;
        } else {
          c *= also < 0.45 ? vec3(0.86, 0.85, 0.82) : also < 0.75 ? vec3(0.86, 0.77, 0.6) : also < 0.88 ? vec3(0.72, 0.77, 0.78) : vec3(0.8, 0.62, 0.5);
        }
        #else
          c *= vec3(0.84, 0.83, 0.8);
        #endif
      }
      #ifdef TOY_HOUSE_HOMELY
      if (kind > 1.5 && kind < 2.5) {
        vec3 clay = also < 0.38 ? vec3(0.085, 0.093, 0.107) : also < 0.72 ? vec3(0.25, 0.092, 0.05) : also < 0.88 ? vec3(0.135, 0.088, 0.062) : vec3(0.075, 0.105, 0.078);
        c = clay * (0.55 + 0.75 * level);
        if (side.y < 0.97) on = vec2(side.x > side.z ? toyAt.z : toyAt.x, toyAt.y / max(length(toyUp.xz), 0.2));
        float row = floor(on.y / 0.33);
        float lap = on.y / 0.33 - row;
        float along = on.x / 0.28 + 0.5 * mod(row, 2.0) + 0.06 * toyHash(vec2(row, 3.0));
        float id = toyHash(vec2(floor(along), row));
        float side2 = min(fract(along), 1.0 - fract(along));
        float blurred = step(0.2, side.y) / (1.0 + px * 36.0) * (1.0 - smoothstep(0.06, 0.16, squeezed)); // (no tiles on the ends of it)
        float shade = max(1.0 - smoothstep(0.02, 0.1 + px * 3.0, lap - 0.05 * id), 0.75 * (1.0 - smoothstep(0.015, 0.05 + px * 3.0, side2)));
        c *= (0.72 + 0.5 * id * blurred + 0.25 * (1.0 - blurred)) * (1.0 - 0.62 * shade * blurred);
        c = mix(c, vec3(0.13, 0.135, 0.065), smoothstep(0.62, 0.8, toyNoise(on * 3.3 + 31.0).x * 0.62 + cloudy * 0.38) * 0.5);
        tall += (lap * -0.02 + id * 0.006 - shade * 0.006) * blurred;
      }
      #endif
      #ifdef TOY_HOUSE_HOMELY
      if (kind < 0.5 && vPane.x < 0.5) {
        // Bands, sills and window surrounds: dressed stone, painted, or left dark.
        float trim = fract(vHouse * 131.7);
        vec3 dressed = trim < 0.4 ? vec3(0.46, 0.42, 0.34) : trim < 0.7 ? vec3(0.62, 0.61, 0.57) : vec3(0.0);
        c = mix(c, dressed * (0.45 + 0.9 * smoothstep(0.0, 0.3, level)), trim < 0.7 ? 0.8 * (1.0 - smoothstep(0.04, 0.1, max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)))) : 0.0); // (not awnings and signs)
      }
      #endif
      if (kind > 2.5) {
        // Shrubs: clumps of leaves, dark in between.
        float clump = toyNoise(on * 3.1 + 5.0).x * 0.4 + toyNoise(on * 9.0).x * 0.35 + toyNoise(on * 26.0).x * 0.25;
        c = vec3(0.055, 0.095, 0.028) * (0.35 + 1.5 * clump) * (0.6 + 0.7 * clamp(toyUp.y, 0.0, 1.0));
        tall += clump * 0.09;
      } else {
        c *= mix(1.0, 0.86 + speck * 0.28, close) * (0.8 + 0.38 * cloudy);
        float stray = on.x + (toyNoise(on * vec2(2.3, 0.9) + 17.0).x - 0.5) * 0.45;
        float runs = smoothstep(0.46, 0.8, toyNoise(vec2(stray * 1.7, on.y * 0.16 + toyNoise(vec2(on.x * 0.83, 3.0)).x * 5.0)).x * 0.6 + toyNoise(vec2(stray * 6.5, on.y * 0.35 + toyNoise(vec2(on.x * 2.9, 8.0)).x * 6.0) + 4.0).x * 0.4);
        c *= 1.0 - runs * 0.13 * upright;
        tall += speck * 0.003 * close;
      }
      roughnessFactor = 0.9;
      if (vPane.x > 0.5) {
        c = diffuseColor.rgb;
        tall = 0.0;
        roughnessFactor = 0.07;
      }
    #endif
    #ifdef TOY_TOWN
      // A new estate: harled walls or brick, and slates. Which is which goes by the colour.
      float light = dot(c, vec3(0.3, 0.59, 0.11));
      float speck = toyNoise(on * 11.0).x * 0.55 + toyNoise(on * 37.0).x * 0.45;
      roughnessFactor = 0.92;
      if (vRoad.x > 0.5) {
        roughnessFactor = 0.42; // plastic trimmings
        c *= 0.86 + 0.2 * cloudy;
      } else if (side.y > 0.25 && light > 0.035 && c.b < c.r * 1.9) {
        // Slates: 300 mm across, with 230 mm of each showing.
        float row = floor(on.y / 0.23);
        float lap = on.y / 0.23 - row;
        float along = on.x / 0.3 + 0.5 * mod(row, 2.0) + 0.04 * toyHash(vec2(row, 3.0));
        float id = toyHash(vec2(floor(along), row));
        float side2 = min(fract(along), 1.0 - fract(along));
        float seen = side.y > 0.97 ? 0.0 : (1.0 - smoothstep(0.045, 0.12, squeezed)) / (1.0 + px * 42.0);
        float shade = max(1.0 - smoothstep(0.03, 0.1 + px * 4.0, lap - 0.04 * id), 0.7 * (1.0 - smoothstep(0.01, 0.03 + px * 4.0, side2)));
        c *= (0.8 + 0.36 * id * seen + 0.18 * (1.0 - seen)) * (1.0 - 0.55 * shade * seen) * (0.8 + 0.4 * cloudy);
        c = mix(c, vec3(0.16, 0.165, 0.1), smoothstep(0.63, 0.82, toyNoise(on * 2.7 + 31.0).x * 0.62 + cloudy * 0.38) * 0.4);
        tall = (lap * -0.012 + id * 0.003 - shade * 0.004) * seen;
        roughnessFactor = 0.76 + 0.14 * (id - 0.5) * seen;
      } else if (side.y < 0.3 && light > 0.07) {
        float dirt = 1.0;
        if (c.r - c.b > 0.13) {
          // Bricks: 215 by 65 mm, and 10 mm of mortar.
          float row = floor(on.y / 0.075);
          float along = on.x / 0.225 + 0.5 * mod(row, 2.0);
          vec2 brick = vec2(floor(along), row);
          vec2 inside = vec2(fract(along) * 0.225, on.y - row * 0.075);
          vec2 rim = min(inside, vec2(0.225, 0.075) - inside);
          float seen = 1.0 / (1.0 + px * 55.0);
          float joint = 1.0 - smoothstep(0.004, 0.008 + px * 0.9, min(rim.x, rim.y));
          float id = toyHash(brick);
          vec3 fired = c * mix(1.0, 0.7 + 0.52 * id, max(seen, 0.3)) * mix(vec3(1.0), vec3(1.1, 0.94, 0.86), toyHash(brick + 7.0) * seen);
          c = mix(fired, vec3(light) * vec3(0.98, 0.94, 0.86) * 1.05, joint * mix(0.2, 0.75, seen));
          c *= mix(1.0, 0.84 + 0.32 * speck, close);
          tall = -joint * 0.004 * seen + speck * 0.0012 * close;
        } else {
          // Harling: small stones thrown at wet lime, then painted over.
          float stones = toyNoise(on * 46.0).x * 0.6 + toyNoise(on * 95.0 + 3.0).x * 0.4;
          float seen = 1.0 - smoothstep(0.004, 0.016, px);
          c *= mix(1.0, 0.8 + 0.4 * stones, seen * 0.8) * (0.95 + 0.1 * speck);
          tall = stones * 0.006 * seen;
          dirt = 0.75;
        }
        c *= 0.88 + 0.22 * cloudy;
        // Streaks where the rain comes off the roof, and splashes off the ground with green in them.
        float stray = on.x + (toyNoise(on * vec2(2.3, 0.9) + 17.0).x - 0.5) * 0.4;
        float runs = smoothstep(0.62, 0.9, toyNoise(vec2(stray * 3.4, on.y * 0.11 + 3.0)).x * 0.75 + cloudy * 0.25);
        c *= 1.0 - runs * 0.14 * dirt;
        float foot = vRoad.y + (cloudy - 0.5) * 0.5 + (speck - 0.5) * 0.25;
        c = mix(c, c * vec3(0.66, 0.67, 0.55), (1.0 - smoothstep(0.05, 0.75, foot)) * 0.75);
        c *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.12, vRoad.y));
      } else if (c.b > c.r * 1.9 && light < 0.06) {
        // Solar panels: cells behind glass.
        vec2 cell = abs(fract(on / vec2(0.166, 0.166)) - 0.5) * 0.166;
        vec2 sheet = abs(fract(on / vec2(1.0, 1.66)) - 0.5) * vec2(1.0, 1.66);
        float wire = 1.0 - smoothstep(0.001, 0.003 + px, 0.083 - max(cell.x, cell.y));
        float frame2 = 1.0 - smoothstep(0.012, 0.02 + px, min(0.5 - sheet.x, 0.83 - sheet.y));
        c = mix(vec3(0.006, 0.009, 0.022), vec3(0.05, 0.055, 0.065), wire / (1.0 + px * 160.0));
        c = mix(c, vec3(0.085), frame2 / (1.0 + px * 60.0));
        roughnessFactor = mix(0.16 + 0.2 * smoothstep(0.01, 0.1, px), 0.5, frame2);
      } else {
        roughnessFactor = 0.55;
      }
    #endif
    #ifdef TOY_THATCH
      #if TOY_THATCH > 0
        // Straw running down the slope, combed smooth: the coats it's laid in hardly show, but for the cut ends of
        // one here and there. (Each size of straw goes before it's finer than a pixel, or it would sparkle.)
        vec3 seenAt = 1.0 - smoothstep(vec3(0.35), vec3(1.1), fwidth(on.x) * vec3(13.0, 46.0, 118.0));
        float across = on.x + (toyNoise(on * 0.8).x - 0.5) * 0.09;
        float ends = (toyNoise(vec2(on.x * 0.5, 3.0)).x - 0.5) * 0.9 + (toyNoise(vec2(on.x * 2.6, 6.0)).x - 0.5) * 0.3 + (toyNoise(vec2(on.x * 34.0, 9.0)).x - 0.5) * 0.24 * seenAt.y;
        float layer = on.y / 0.62 + ends;
        float lap = fract(layer);
        float soft = clamp(fwidth(on.y) / 0.62 * 2.0, 0.09, 0.5);
        float shown = 0.34 * smoothstep(0.4, 0.75, toyNoise(on * vec2(0.55, 1.6) + 30.0).x);
        float lapped = mix(1.0, smoothstep(0.0, soft, lap) * mix(1.0, 0.92, smoothstep(1.0 - soft, 1.0, lap)), shown * 0.09 / soft);
        // (The thick edge at the eaves is one coat, cut off square: a mass of ends.)
        if (side.y < 0.5) lapped = 1.0;
        float straw = 0.5 + (toyNoise(vec2(across * 46.0, on.y * 1.3)).x - 0.5) * 0.9 * seenAt.y + (toyNoise(vec2(across * 118.0, on.y * 2.8)).x - 0.5) * 0.8 * seenAt.z;
        float bundle = 0.5 + (toyNoise(vec2(across * 13.0, on.y * 0.5)).x - 0.5) * 0.8 * seenAt.x + (toyNoise(vec2(across * 4.0, on.y * 0.3)).x - 0.5) * 0.6;
        // Where the rain runs down it it's darker, and it greys as it weathers.
        float run = toyNoise(vec2(across * 1.1, on.y * 0.12 + 40.0)).x * 0.6 + toyNoise(vec2(across * 3.7, on.y * 0.2 + 11.0)).x * 0.4;
        c = mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))) * vec3(1.12, 1.0, 0.8), 0.42) * mix(0.68, 1.04, smoothstep(0.25, 0.62, run));
      #else
        // Hay and straw, baled or loose: stalks lying over each other every way there is, though more of them level than not.
        // (Not measured up the slope as a roof is, since it's lumpy, and the stalks would curl round every lump.)
        on = side.y > 0.72 ? toyAt.xz : side.x > side.z ? toyAt.zy : toyAt.xy;
        float lapped = 1.0;
        float lap = 0.0;
        float finer = max(fwidth(on.x), fwidth(on.y));
        float straw = toyStalks(on, finer);
        // And the tufts it lies in, which are much the same three times as big: they're what shows from further off.
        float bundle = toyStalks(on * 0.34 + 5.0, finer * 0.34);
      #endif
      float seen = mix(TOY_THATCH > 0 ? 0.5 : 0.46, straw, max(close, 0.25));
      #if TOY_THATCH > 0
        c *= 0.34 + 0.72 * seen + 0.36 * bundle;
      #else
        c *= (0.08 + 1.5 * seen) * (0.45 + 1.05 * bundle);
      #endif
      c *= mix(0.62, 1.1, lapped) * (0.75 + 0.45 * cloudy);
      c = mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))) * vec3(1.05, 1.0, 0.86), 0.45 * cloudy);
      #if TOY_THATCH > 0
        tall = (straw * 0.012 * close + bundle * 0.02 + lapped * 0.02) / (1.0 + px * 40.0);
      #else
        tall = (straw * 0.0022 * close + bundle * 0.012) / (1.0 + px * 40.0);
      #endif
      roughnessFactor = 1.0;
    #endif
    #ifdef TOY_TILES
      // Slates or tiles in rows, each row lying over the one below.
      #ifdef TOY_TILES_LAID
        on = vRoad; // (laid course by course round a spire: see roofs.ts)
      #endif
      float row = floor(on.y / TOY_TILES);
      float lap = on.y / TOY_TILES - row;
      float along = on.x / (TOY_TILES * 0.8) + 0.5 * mod(row, 2.0) + 0.06 * toyHash(vec2(row, 3.0));
      vec2 tile = vec2(floor(along), row);
      float id = toyHash(tile);
      float side2 = min(fract(along), 1.0 - fract(along));
      float blurred = (1.0 - smoothstep(0.2, 0.5, squeezed / TOY_TILES)) / (1.0 + px * 12.0 / TOY_TILES);
      float shade = max(1.0 - smoothstep(0.02, 0.1 + px * 3.0, lap - 0.05 * id), 0.75 * (1.0 - smoothstep(0.015, 0.05 + px * 3.0, side2)));
      c *= (0.72 + 0.5 * id * blurred + 0.25 * (1.0 - blurred)) * (1.0 - 0.62 * shade * blurred) * (0.76 + 0.46 * cloudy);
      c *= mix(1.0, 0.84 + 0.32 * toyNoise(on * 21.0).x, close);
      // Lichen and moss.
      float grown = smoothstep(0.56, 0.8, toyNoise(on * 3.3 + 31.0).x * 0.34 + toyNoise(on * 11.0 + 5.0).x * 0.2 + toyNoise(on * 29.0).x * 0.1 + cloudy * 0.36);
      c = mix(c, vec3(0.16, 0.165, 0.09), grown * 0.55);
      tall = (lap * -0.02 + id * 0.006 - shade * 0.006) * blurred + grown * 0.004;
      roughnessFactor = 0.78;
    #endif
    #ifdef TOY_SAND
      // A beach, wet and smooth by the sea (which is at z = TOY_SAND.x, with the land TOY_SAND.y ways from it), dry and trodden above.
      float inland = (toyAt.z - TOY_SAND.x) * TOY_SAND.y + (toyNoise(toyAt.xz * 0.16).x - 0.5) * 5.0;
      // The turf's edge, in bays and tongues, with loose tufts of it further down.
      if (inland + (toyNoise(toyAt.xz * 0.31 + 3.0).x - 0.5) * 6.0 + (toyNoise(toyAt.xz * 1.7).x - 0.5) * 3.4 + (toyNoise(toyAt.xz * 7.0).x - 0.5) * 2.2 > TOY_SAND.z) discard;
      float dry = (smoothstep(3.6, 4.7, inland) * 0.72 + 0.28 * smoothstep(3.0, 11.0, inland)) * smoothstep(-0.55, -0.12, toyAt.y);
      float ripple = sin(toyAt.z * 38.0 + toyAt.x * 6.0 + (toyNoise(toyAt.xz * 0.6).x - 0.5) * 24.0 + (toyNoise(toyAt.xz * 2.1).x - 0.5) * 7.0) * 0.5 + 0.5;
      float trodden = toyNoise(toyAt.xz * 1.7).x * 0.55 + toyNoise(toyAt.xz * 4.3).x * 0.3 + toyNoise(toyAt.xz * 11.0).x * 0.15;
      float grain = toyNoise(toyAt.xz * 90.0).x * close;
      // A line of weed and broken shells where the last tide turned.
      float tide = (1.0 - smoothstep(0.1, 0.9, abs(inland - 8.6 - toyNoise(toyAt.xz * 0.5).y * 1.6))) * smoothstep(0.55, 0.8, toyNoise(toyAt.xz * 7.3).x * 0.55 + toyNoise(toyAt.xz * 23.0).x * 0.45);
      float blown = smoothstep(0.5, 0.74, toyNoise(toyAt.xz * 0.11 + 5.0).x * 0.7 + toyNoise(toyAt.xz * 0.43).x * 0.3) * smoothstep(7.0, 12.0, inland) * smoothstep(0.03, 0.012, px);
      c *= 0.74 + 0.36 * trodden + 0.2 * (grain - 0.5) + 0.5 * (cloudy - 0.5);
      c *= 1.0 + 0.09 * (ripple - 0.5) * blown;
      c = mix(c * vec3(0.4, 0.365, 0.335), c, dry);
      c = mix(c, vec3(0.09, 0.075, 0.045), tide * 0.7);
      tall = (trodden * 0.05 + grain * 0.0012) * mix(0.12, 1.0, dry) * (1.0 - 0.6 * blown) + ripple * 0.007 * blown;
      // (Only in the air does it shine: on the bottom the sea's as wet as it is, and the moon would glare up from under the water.)
      roughnessFactor = mix(mix(1.0, 0.22, smoothstep(-0.33, -0.24, toyAt.y)), 1.0, smoothstep(0.0, 0.5, dry));
    #endif
    #ifdef TOY_HEDGE
      // The mass of a hedge, seen from too far off to make out its leaves.
      float clump = toyNoise(on * 3.4).x * 0.45 + toyNoise(on * 8.7 + 4.0).x * 0.33 + toyNoise(on * 23.0).x * 0.22;
      float gap2 = smoothstep(0.5, 0.28, clump);
      c *= (0.45 + 1.15 * clump) * (1.0 - 0.6 * gap2) * mix(0.75, 1.2, cloudy) * mix(0.6, 1.25, clamp(toyUp.y, 0.0, 1.0));
      tall = clump * 0.16;
      roughnessFactor = 0.9;
    #endif
    #ifdef TOY_BARK
      // Long fissures up the trunk between plates of bark, with a scorch here and there.
      vec2 onto = vRoad;
      float plates = toyNoise(vec2(onto.x * 13.0 + (toyNoise(onto * 2.6).x - 0.5) * 2.2, onto.y * 2.1)).x * 0.7 + toyNoise(vec2(onto.x * 29.0, onto.y * 3.3) + 7.0).x * 0.3;
      float fine = toyNoise(vec2(onto.x * 31.0, onto.y * 4.0) + 3.0).x;
      float split = smoothstep(0.5, 0.33, plates) * mix(0.35, 1.0, close);
      c *= (0.62 + 0.5 * plates + 0.36 * (fine - 0.5)) * (1.0 - 0.6 * split) * (0.6 + 0.75 * cloudy);
      c = mix(c, vec3(0.022, 0.019, 0.017), smoothstep(0.56, 0.74, toyNoise(onto * vec2(1.6, 0.9) + 60.0).x) * 0.8);
      tall = -split * 0.022 + fine * 0.007;
      roughnessFactor = 1.0;
    #endif
    #ifdef TOY_MATTING
      // Split bamboo woven over two and under two, each strip with its own colour.
      vec2 strip = on / 0.036;
      vec2 cell = floor(strip);
      vec2 inStrip = fract(strip) - 0.5;
      bool lengthways = mod(cell.x + cell.y, 4.0) < 2.0;
      float plain = smoothstep(0.35, 1.1, px / 0.036);
      float across2 = lengthways ? inStrip.y : inStrip.x;
      float which2 = lengthways ? toyHash(vec2(cell.y, floor(on.x / 1.3))) : toyHash(vec2(cell.x + 71.0, floor(on.y / 1.3)));
      float duck = lengthways ? mod(cell.x + cell.y, 4.0) + inStrip.x + 0.5 : mod(cell.x + cell.y, 4.0) - 2.0 + inStrip.y + 0.5;
      float under2 = smoothstep(0.0, 0.35, duck) * smoothstep(2.0, 1.65, duck);
      float rounded = 1.0 - 2.6 * across2 * across2;
      c *= mix((0.62 + 0.62 * which2) * (0.35 + 0.65 * rounded) * (0.55 + 0.45 * under2) * (lengthways ? 1.06 : 0.92), 0.62, plain);
      c *= 0.66 + 0.5 * cloudy;
      c = mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))) * vec3(1.05, 1.0, 0.86), 0.3 * cloudy);
      tall = (rounded * 0.003 + under2 * 0.003) * (1.0 - plain);
      roughnessFactor = 0.72;
    #endif
    #ifdef TOY_CLOTH
      // Woven, creased and none too clean.
      vec2 thread = on * TOY_CLOTH;
      float weave = 1.0 - smoothstep(0.1, 0.27, px * TOY_CLOTH); // (any later and it beats against the pixels)
      float woven = (sin(thread.x * 6.2832) * sin(thread.y * 6.2832) * 0.5 + 0.5) * weave + 0.5 * (1.0 - weave);
      float crease = toyNoise(on * vec2(2.7, 1.3) + 9.0).x * 0.6 + toyNoise(on * 6.0).x * 0.4;
      c *= (0.72 + 0.3 * woven + 0.18 * crease) * (0.72 + 0.5 * cloudy);
      tall = crease * 0.02 + woven * 0.0012;
      roughnessFactor = 1.0;
    #endif
    #ifdef TOY_METAL
      // Paint and mill-scale, with rust coming through it and running down.
      float flakes = toyNoise(on * 2.3 + 17.0).x * 0.5 + toyNoise(on * 9.0).x * 0.32 + toyNoise(on * 31.0).x * 0.18;
      float runs = toyNoise(vec2(on.x * 8.0, on.y * 0.5)).x;
      float rust = smoothstep(0.62, 0.76, flakes + (runs - 0.5) * 0.18 + (cloudy - 0.5) * 0.24) * TOY_METAL;
      c *= 0.82 + 0.34 * cloudy;
      c = mix(c, mix(vec3(0.05, 0.026, 0.017), vec3(0.135, 0.062, 0.033), flakes), rust);
      tall = rust * 0.0015 * flakes;
      roughnessFactor = mix(0.42 + 0.2 * cloudy, 0.95, rust);
      metalnessFactor = mix(metalnessFactor, 0.0, rust);
      #ifdef TOY_RIBS
      if (side.y < 0.72) {
        // Ribs with flat tops, sloping sides and narrow gutters. (Seen edge-on or from far off they run together, and would only beat against the pixels.)
        float at = fract(on.x / TOY_RIBS) - 0.5;
        float wide = fwidth(on.x) / TOY_RIBS;
        float told = 1.0 - smoothstep(0.12, 0.4, wide);
        float gutter = 1.0 - smoothstep(0.1 - wide, 0.1 + wide, abs(at));
        float slopes = smoothstep(0.1 - wide, 0.1 + wide, abs(at)) * (1.0 - smoothstep(0.22 - wide, 0.22 + wide, abs(at)));
        c *= 1.0 - told * (0.42 * gutter + 0.16 * slopes);
        vec3 level3 = normalize(cross(vec3(0.0, 1.0, 0.0), toyUp));
        toyUp = normalize(toyUp - level3 * (side.x > side.z ? -sign(toyUp.x) : sign(toyUp.z)) * sign(at) * slopes * told * 0.95);
      }
      #endif
    #endif
    diffuseColor.rgb = c;
    toyUp = toyBumped(toyUp, toyAt, tall);
  }
  #endif
  #ifdef TOY_STONE
  {
    // Looked at from whichever way it faces, so that nothing's stretched down its sides.
    vec3 w = pow(abs(toyUp), vec3(4.0));
    w /= w.x + w.y + w.z;
    #define TOY_ALL(s, o) (toyNoise(toyAt.zy * s + o).x * w.x + toyNoise(toyAt.xz * s + o).x * w.y + toyNoise(toyAt.xy * s + o).x * w.z)
    float broad = TOY_ALL(0.7, 0.0);
    float lumps = TOY_ALL(2.6, 5.0);
    float pits = TOY_ALL(9.5, 9.0);
    float specks = TOY_ALL(34.0, 13.0);
    float layers = toyNoise(vec2(dot(toyAt, vec3(0.5, 3.4, 0.35)) + lumps * 0.8, 7.0)).x;
    // It splits along planes: the beds it was laid down in, and joints across them, that open and close along their length.
    // (Lines drawn where some noise crosses a level would do for a map, or a jigsaw. Stone doesn't break like that.)
    float wob = (broad - 0.5) * 0.5 + (lumps - 0.5) * 0.3 + (pits - 0.5) * 0.07;
    float open1 = smoothstep(0.42, 0.66, TOY_ALL(0.9, 21.0));
    float open2 = smoothstep(0.46, 0.7, TOY_ALL(1.3, 33.0));
    float bed = dot(toyAt, vec3(0.34, 0.92, 0.19)) + wob;
    float joint = dot(toyAt, vec3(0.78, -0.2, 0.59)) + wob * 1.3;
    float gap1 = abs(fract(bed / 0.74 + 0.3 * toyHash(vec2(floor(bed / 0.74), 3.0))) - 0.5) * 0.74;
    float gap2 = abs(fract(joint / 1.18) - 0.5) * 1.18;
    float px2 = toyFar * 0.0016;
    float crack = (1.0 - open1 * (1.0 - smoothstep(0.006 * open1, 0.02 + px2, gap1)) / (1.0 + px2 * 40.0)) * (1.0 - open2 * (1.0 - smoothstep(0.004 * open2, 0.016 + px2, gap2)) / (1.0 + px2 * 40.0));
    float fineShow = 1.0 - smoothstep(8.0, 40.0, toyFar);
    float tall = broad * 0.05 + lumps * 0.03 + layers * 0.018 + (pits * 0.012 + specks * 0.003) * fineShow + crack * 0.02;
    diffuseColor.rgb *= (0.55 + broad * 0.4 + layers * 0.3 + lumps * 0.2) * mix(1.0, 0.72 + pits * 0.36 + specks * 0.24, fineShow) * mix(0.5, 1.0, crack);
    // Lichen: pale and grey-green, with a clean edge to it. Moss: only on top.
    float lichen = smoothstep(0.62, 0.68, TOY_ALL(1.7, 50.0) * 0.6 + pits * 0.4) * smoothstep(-0.4, 0.4, toyUp.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.43, 0.33) * (0.7 + specks * 0.6), lichen * 0.5);
    float moss = smoothstep(0.3, 0.55, toyUp.y * 0.62 + (lumps - 0.5) * 0.7 + (pits - 0.5) * 0.4 + TOY_STONE - 0.62) * step(0.01, TOY_STONE);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.135, 0.032) * (0.55 + pits * 0.5 + specks * 0.5), moss * 0.9);
    toyUp = toyBumped(toyUp, toyAt, tall * 1.6);
  }
  #endif
  #ifdef TOY_SNOW
  {
    vec3 broad = toyNoise(toyAt.xz * 0.8 + toyAt.y * 0.35);
    vec3 fine = toyNoise(toyAt.xz * 3.1 - toyAt.y * 0.6);
    float ragged = (broad.x - 0.5) * 0.3 + (fine.x - 0.5) * 0.16 * toyNear;
    #ifdef TOY_SNOW_LEAFY
      // On a tree it lies along the tops of the boughs, has slid off some of them, and what's under shows through.
      // (Seen from two sides at once, or it'd smear into streaks on whatever lies along one of them.)
      vec2 east = vec2(toyAt.x, toyAt.y * 1.25);
      vec2 south = vec2(toyAt.z + 17.0, toyAt.y * 1.25);
      float boughs = 0.5 + ((toyNoise(east * 1.15).x + toyNoise(south * 1.15).x) * 0.55 + (toyNoise(east * 2.9 + 7.0).x + toyNoise(south * 2.9 + 7.0).x) * 0.45 - 1.0) * 0.72;
      float twigs = toyNoise(east * 9.0 + south.x * 5.0).x;
      float leafLight = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
      toySnowCover = min(1.0, TOY_SNOW * 1.6) * smoothstep(TOY_SNOW_FROM, TOY_SNOW_FROM + 0.3, toyUp.y + (boughs - 0.5) * 1.7 + (twigs - 0.5) * 0.7 * toyNear - 0.12 - (0.9 - TOY_SNOW) * 0.75);
      toySnowCover *= smoothstep(0.0, 0.05, leafLight + toySnowCover * 0.02); // (not down in the dark between the leaves)
    #else
      toySnowCover = TOY_SNOW * smoothstep(TOY_SNOW_FROM, TOY_SNOW_FROM + 0.16, mix(toySmooth.y, toyUp.y, 0.25 * toyNear) + ragged);
    #endif
    #ifdef TOY_SNOW_ABOVE
      toySnowCover *= step(TOY_SNOW_ABOVE, toyAt.y);
    #endif
    #ifdef TOY_PAINT
      if (vPaint.a > -0.5) toySnowCover *= 0.25; // decorations are hung on top of the snow
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.86, 0.95) * (0.93 + 0.12 * broad.x), toySnowCover);
    toyUp = normalize(mix(toyUp, toySmooth, toySnowCover * 0.9)); // it fills in what it lies on
    roughnessFactor = mix(roughnessFactor, 0.82, toySnowCover);
    totalEmissiveRadiance *= 1.0 - toySnowCover;
    toySlope = (broad.yz * 0.16 + fine.yz * 0.1 * toyNear) * toySnowCover;
    #ifdef TOY_SNOW_LEAFY
      toySlope = vec2(0.0);
    #endif
  }
  #endif
  #ifdef TOY_REGOLITH
  {
    // The Moon: grey dust, pitted at every size by craters, the big ones too far apart to be worth building.
    vec2 at = toyAt.xz;
    vec3 sun = vec3(0.6, 0.8, 0.6);
    #if NUM_DIR_LIGHTS > 0
      vec3 toSun = (vec4(directionalLights[0].direction, 0.0) * viewMatrix).xyz;
      float flat0 = max(length(toSun.xz), 0.001);
      sun = vec3(toSun.xz / flat0, max(toSun.y / flat0, 0.05));
    #endif
    float smoothed = 0.0; // how far it's been rolled flat
    #ifdef TOY_TRACK
      float edge = TOY_TRACK - abs(vRoad.x) + (toyNoise(at * 0.7).x - 0.5) * 1.3 + (toyNoise(at * 3.1).x - 0.5) * 0.7;
      #ifdef TOY_TRACK_RUTS
        // It doesn't start all at once, in a straight line.
        edge = min(edge, vRoad.y * 0.8 - 0.6 + (toyNoise(at * 0.7).x - 0.5) * 1.3 + (toyNoise(at * 3.1).x - 0.5) * 0.7);
      #endif
      edge = min(edge, vRoad.y * 0.8 + 0.3); // (and rounded off where it starts)
      // (Its edge fades into the dust.)
      diffuseColor.a = smoothstep(0.05, 0.9, edge + (toyNoise(at * 4.7).x - 0.5) * 0.7);
      if (diffuseColor.a <= 0.0) discard;
      smoothed = smoothstep(0.2, 1.6, edge);
    #endif
    vec3 pits = vec3(0.0);
    #define TOY_SEEN(cell) (1.0 - smoothstep((cell) * 16.0, (cell) * 46.0, toyFar))
    // (Each size on a grid turned a different way, or you'd see it.)
    // (And not on steep ground: they're laid on from above, so there they'd be stretched into slits, and the dust slides off and fills them.)
    float level4 = smoothstep(0.74, 0.92, toyUp.y);
    float rough = (1.0 - smoothed) * level4;
    pits += toyPits(at, 46.0, 3.0, sun, TOY_SEEN(46.0) * rough);
    mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
    vec3 pit = toyPits(turn * at, 13.0, 31.0, vec3(turn * sun.xy, sun.z), TOY_SEEN(13.0) * rough);
    pits += vec3(pit.xy * turn, pit.z);
    turn = mat2(0.28, 0.96, -0.96, 0.28);
    pit = toyPits(turn * at, 4.1, 57.0, vec3(turn * sun.xy, sun.z), TOY_SEEN(4.1) * rough);
    pits += vec3(pit.xy * turn, pit.z);
    pits += toyPits(at + 0.7, 1.35, 83.0, sun, TOY_SEEN(1.35) * (1.0 - 0.7 * smoothed) * level4);
    turn = mat2(0.6, 0.8, -0.8, 0.6);
    pit = toyPits(turn * at, 0.43, 11.0, vec3(turn * sun.xy, sun.z), TOY_SEEN(0.43) * (1.0 - 0.5 * smoothed) * level4);
    pits += vec3(pit.xy * turn, pit.z);
    vec3 broad = toyNoise(at * 0.031 + 3.0);
    vec3 mid = toyNoise(at * 0.23 + 9.0);
    vec3 clods = toyNoise(at * 1.9);
    vec3 crumbs = toyNoise(mat2(0.8, 0.6, -0.6, 0.8) * at * 5.3 + 4.0) * 0.6 + toyNoise(turn * at * 9.1) * 0.4;
    // Close to, it's the grain of real earth (see soil.ts), at two sizes and angles.
    vec2 one = at * 0.42;
    vec2 two = turn * at * 0.273 + 0.37;
    float blend = smoothstep(0.38, 0.62, toyNoise(at * 0.55 + 3.0).x);
    vec4 grit = mix(texture(toySoil.shape, vec3(one, 2.0)), texture(toySoil.shape, vec3(two, 2.0)), blend);
    float speck = mix(texture(toySoil.look, vec3(one, 2.0)).g, texture(toySoil.look, vec3(two, 2.0)).g, blend) * 2.5;
    float n1 = 1.0 - smoothstep(60.0, 200.0, toyFar);
    float n2 = 1.0 - smoothstep(14.0, 48.0, toyFar);
    toySlope = pits.xy + (mid.yz * 0.2 * (1.0 - 0.75 * smoothstep(60.0, 420.0, toyFar)) + clods.yz * 0.26 * n1 + crumbs.yz * 0.2 * n2) * (1.0 - 0.72 * smoothed) + (grit.xy - 0.5) * 1.9 * n1 * (1.0 - 0.45 * smoothed);
    vec3 stones = vec3(0.0);
    if (toyFar < 110.0) stones += toyPebbles(at + 5.0, 2.7, 19.0, sun, TOY_SEEN(2.4) * rough);
    if (toyFar < 36.0) {
      pit = toyPebbles(turn * at, 0.72, 47.0, vec3(turn * sun.xy, sun.z), TOY_SEEN(0.78) * (1.0 - 0.8 * smoothed));
      stones += vec3(pit.xy * turn, pit.z);
    }
    toySlope = mix(toySlope, stones.xy, min(stones.z, 1.0));
    float tone = 0.72 + 0.34 * broad.x + 0.18 * mid.x + 0.2 * (clods.x - 0.5) * n1 + 0.24 * (crumbs.x - 0.5) * n2 + pits.z * 0.3 + min(stones.z, 1.0) * 0.2;
    tone *= mix(1.0, mix(1.0, speck, 0.55) * mix(1.0, grit.b, 0.8), n1);
    #ifdef TOY_TRACK
      // Packed down, and darker for it, with the marks of tyres.
      tone *= mix(1.0, 0.72, smoothed);
            #ifdef TOY_TRACK_RUTS
        float weave = (toyNoise(vec2(vRoad.y * 0.045, 4.0)).x - 0.5) * 1.6;
        for (int i = 0; i < 2; i++) {
          float off = vRoad.x - (i == 0 ? weave : 0.9 - weave * 1.4);
          float wheel = abs(abs(off) - 1.05);
          float mark = (1.0 - smoothstep(0.16, 0.24, wheel)) * smoothed;
          float tread = fract((vRoad.y + wheel * 0.8) / 0.19);
          tone *= 1.0 - mark * (0.16 + 0.24 * step(0.5, tread) * (1.0 - smoothstep(9.0, 30.0, toyFar)));
          toySlope *= 1.0 - mark * 0.7;
        }
      #endif
    #endif
    // Dust throws light back the way it came, so it's brightest round your own shadow.
    float back = max(dot(normalize(vViewPosition), normalize((viewMatrix * vec4(sun.x, sun.z, sun.y, 0.0)).xyz)), 0.0);
    diffuseColor.rgb *= tone * (1.0 + 0.35 * pow(back, 14.0));
    roughnessFactor = 1.0;
  }
  #endif
  #if defined(TOY_GROUND_EARTH) || defined(TOY_GROUND_SNOW)
  {
    vec3 wide = toyNoise(toyAt.xz * 0.045);
    vec3 mid = toyNoise(toyAt.xz * 0.37 + 11.0);
    float midFade = 1.0 - smoothstep(120.0, 420.0, toyFar);
    #ifdef TOY_GROUND_SNOW
      // Wind-blown drifts, a crust of fine grain, blue in the hollows, and glints that come and go as you move.
      // (Bent, and laid across itself at two angles: under a headlight you'd see the noise's own grid otherwise.)
      vec2 blown = toyAt.xz + (vec2(toyNoise(toyAt.xz * 1.3).x, toyNoise(toyAt.xz * 1.1 + 40.0).x) - 0.5) * 0.4;
      const mat2 askew = mat2(0.86, 0.51, -0.51, 0.86);
      const mat2 across = mat2(0.42, 0.91, -0.91, 0.42);
      vec3 one = toyNoise(askew * blown * vec2(4.6, 3.1));
      vec3 two = toyNoise(across * blown * vec2(8.3, 7.1) + 5.0);
      vec3 grain = vec3(one.x * 0.6 + two.x * 0.4, (one.yz * askew) * 0.6 + (two.yz * across) * 0.4);
      float h = 0.5 * wide.x + 0.35 * mid.x * midFade + 0.15 * grain.x * toyNear;
      // Long low drifts laid by the wind, steep on their lee side.
      vec2 gone = askew * toyAt.xz * vec2(0.045, 0.16) + (toyNoise(toyAt.xz * 0.06 + 30.0).x - 0.5) * 1.6;
      vec3 laid = toyNoise(gone);
      vec3 finer = toyNoise(gone * vec2(2.6, 3.4) + 8.0);
      float drifted = 1.0 - smoothstep(60.0, 260.0, toyFar);
      h = mix(h, h * 0.55 + laid.x * 0.3 + finer.x * 0.15, 0.8);
      diffuseColor.rgb *= mix(vec3(0.76, 0.85, 0.985), vec3(0.985, 0.975, 0.95), smoothstep(0.24, 0.66, h));
      toySlope = wide.yz * 0.07 + mid.yz * 0.11 * midFade + grain.yz * 0.1 * toyNear;
      toySlope += ((laid.yz * vec2(0.28, 1.0)) * askew * 0.2 + (finer.yz * vec2(0.4, 1.0)) * askew * 0.1) * drifted;
      if (toyNear > 0.0) {
        vec2 cell = floor(toyAt.xz * 26.0);
        float glint = toyHash(cell);
        vec3 eye = normalize(vViewPosition);
        float facing = fract(glint * 57.0 + dot(eye.xy, vec2(5.0, 7.0)) * 1.4);
        // (Each a grain that's a pixel or so across, however near it is.)
        float speckle = min(0.0011 * toyFar, 0.019);
        speckle = smoothstep(speckle, speckle * 0.3, length((fract(toyAt.xz * 26.0) - 0.5) / 26.0));
        totalEmissiveRadiance += vec3(0.75, 0.85, 1.0) * step(0.992, glint) * smoothstep(0.86, 1.0, facing) * speckle * toyNear;
      }
    #else
      // Close up it's the photographed soils (see soil.ts), each at two sizes and angles, so that it never repeats;
      // further off, drifts of lighter and darker. Where the ground's own colour is green it's turf, and elsewhere earth.
      vec2 at = toyAt.xz;
      #ifdef TOY_DUSTED_WHITE
        // Its colour says where there's snow: that's laid on the mud further down, and here it's only the mud.
        float white = smoothstep(0.1, 0.6, dot(diffuseColor.rgb, vec3(0.333)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.089, 0.066), white);
      #endif
      vec3 plain = diffuseColor.rgb;
      float lush = toyLush(at);
      vec3 patchy = toyNoise(at * 0.29 + 5.0);
      float ragged = (patchy.x - 0.5) * 0.5 + (toyNoise(at * 1.7).x - 0.5) * 0.3 * toyNear;
      float green = (diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) / max(diffuseColor.g, 0.001);
      // (Grass that's been cut for hay is as red as it's green, but there's far less blue in it than in stone or sand.)
      green += 0.17 * smoothstep(0.3, 0.55, (diffuseColor.g - diffuseColor.b) / max(diffuseColor.g, 0.001)) * smoothstep(-0.16, -0.06, green);
      float grassy = smoothstep(-0.01, 0.13, green + ragged * 0.16);
      // Bare earth shows through where it's thinnest, and where it's too steep for much to grow.
      // (From further off it's thin grass with the earth behind it, rather than holes in the green.)
      float steep = smoothstep(0.86, 0.6, toyUp.y);
      float bare = smoothstep(0.7, 0.9, (1.0 - lush) + ragged * 0.22 + steep * 0.5) * max(mix(0.5, 1.0, toyNear), steep);
      vec2 one = at * 0.42;
      vec2 two = mat2(0.8, 0.6, -0.6, 0.8) * at * 0.293 + 0.37;
      float turn = smoothstep(0.38, 0.62, toyNoise(at * 0.55 + 3.0).x);
      #define TOY_LAYER(n) mix(texture(toySoil.look, vec3(one, n)), texture(toySoil.look, vec3(two, n)), turn)
      #define TOY_SHAPE(n) mix(texture(toySoil.shape, vec3(one, n)), texture(toySoil.shape, vec3(two, n)), turn)
      const float EARTH = TOY_GROUND_EARTH;
      vec4 turf = TOY_LAYER(0.0);
      vec4 earth = TOY_LAYER(EARTH);
      // Churned up here and packed smooth there: all of it alike, seen from above, would be a pattern of spots.
      float churned = smoothstep(0.42, 0.66, toyNoise(at * 0.09 + 47.0).x * 0.6 + toyNoise(at * 0.37 + 13.0).x * 0.4);
      earth.rgb = mix(vec3(0.4), earth.rgb, mix(0.3, 1.0, churned));
      // The taller of the two shows: blades stand up through the soil at the edge of a worn patch.
      float over = grassy * (1.0 - bare * 0.85);
      over = smoothstep(0.35, 0.65, over + (turf.a - earth.a) * 0.35 * toyNear * step(0.02, over) * step(over, 0.98));
      vec4 shape = mix(TOY_SHAPE(EARTH), TOY_SHAPE(0.0), over);
      shape = mix(vec4(0.5, 0.5, 1.0, shape.a * 0.3), shape, mix(0.4, 1.0, max(churned, over)));
      vec3 soilColor = mix(diffuseColor.rgb, vec3(0.15, 0.118, 0.062), grassy);
      float tone = (lush - 0.5) * 0.5;
      vec3 turfColor = toyTurf(diffuseColor.rgb, lush);
      // (Dark down among the blades: as many as the ground's picture says stand on it, if it has one that does.)
      float standing = diffuseColor.a;
      turfColor *= 1.0 - toyMeadow.z * standing * smoothstep(0.25, 0.45, lush) * (1.0 - smoothstep(toyMeadow.x * 0.7, toyMeadow.y * 0.85, toyFar));
      // Seen from further off the blades run together, and what's left is tussocks and the dark between them (again at two sizes and angles).
      vec2 rough = mat2(0.94, 0.342, -0.342, 0.94) * at * 0.047;
      vec2 rougher = mat2(0.5, -0.866, 0.866, 0.5) * at * 0.031 + 0.21;
      float swap = smoothstep(0.35, 0.65, toyNoise(at * 0.06 + 17.0).x);
      vec4 sward = mix(texture(toySoil.look, vec3(rough, 4.0)), texture(toySoil.look, vec3(rougher, 4.0)), swap);
      vec4 swell = mix(texture(toySoil.shape, vec3(rough, 4.0)), texture(toySoil.shape, vec3(rougher, 4.0)), swap);
      float tussocky = mix(0.62, 1.0, 1.0 - toyNear) * smoothstep(0.1, 0.3, lush) * mix(0.3, 1.0, standing);
      vec3 tufts = sward.rgb * 2.5 * mix(1.0, swell.b, 0.5);
      tufts = mix(vec3(dot(tufts, vec3(0.3, 0.6, 0.1))), tufts, 0.5);
      turfColor *= mix(vec3(1.0), max(tufts + (tufts - 0.93) * 0.75, 0.1), tussocky);
      diffuseColor.rgb = mix(soilColor * (1.0 + tone) * earth.rgb, turfColor * turf.rgb, over) * 2.5;
      diffuseColor.rgb *= mix(1.0, shape.b, 0.85);
      toySlope = (shape.xy - 0.5) * mix(2.6, 1.5, over) + mid.yz * 0.07 * midFade + (swell.xy - 0.5) * over * tussocky * 1.2;
      // Wet lies in some places and not in others, or every hollow in the photograph would be a spot on a leopard.
      float soaked = toyNoise(at * 0.13 + 19.0).x * 0.6 + toyNoise(at * 0.43 + 71.0).x * 0.4;
      float damp = shape.a * TOY_GROUND_WET * (1.0 - over) * smoothstep(0.42, 0.62, soaked);
      roughnessFactor = mix(mix(roughnessFactor, 0.72, TOY_GROUND_WET * (1.0 - over) * 0.7), 0.06, damp);
      toySlope *= 1.0 - damp;
      diffuseColor.rgb *= 1.0 - damp * 0.45;
      #if !defined(USE_ENVMAP) && defined(USE_FOG)
        diffuseColor.rgb = mix(diffuseColor.rgb, fogColor * 0.3, damp * 0.6); // the sky in it, on Low
      #endif
      #ifdef TOY_DUSTED
      {
        // Snow that's been walked on all day: deep in the drifts and filling the hollows between the stones, worn through to the earth elsewhere.
        float lying = wide.x * 0.55 + patchy.x * 0.3 + mid.x * 0.15 + (0.5 - earth.a) * 0.3 * (0.35 + 0.65 * toyNear) + (toyNoise(at * 2.3).x - 0.5) * 0.14 * midFade;
        #ifdef TOY_DUSTED_WHITE
          lying = white + (lying - 0.5) * 1.6 - 0.14;
        #endif
        lying = smoothstep(0.4, 0.56, lying);
        float churned = toyNoise(at * 4.3 + 7.0).x;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.78, 0.86) * (0.88 + 0.2 * churned), lying * 0.94);
        toySlope = mix(toySlope, (shape.xy - 0.5) * 0.5 + (toyNoise(at * 2.3).yz + mid.yz) * 0.13 * midFade, lying);
        roughnessFactor = mix(roughnessFactor, 0.85, lying);
      }
      #endif
      #ifdef TOY_PAVED
      {
        // Slabs, each a little different; small ones are laid like bricks.
        vec2 g = at / TOY_PAVED;
        if (TOY_PAVED < 2.0) g.x += 0.5 * mod(floor(g.y), 2.0) + (toyHash(vec2(floor(g.y), 3.0)) - 0.5) * 0.3;
        vec2 rim = min(fract(g), 1.0 - fract(g)) * TOY_PAVED;
        float px = toyFar * 0.0016;
        float joint = (1.0 - smoothstep(0.012, 0.03 + px, min(rim.x, rim.y) + (toyNoise(at * 9.0).x - 0.5) * 0.014)) / (1.0 + px * 30.0);
        float cloudy = toyNoise(at * 0.33 + 20.0).x * 0.6 + toyNoise(at * 1.3 + 4.0).x * 0.4;
        float oily = smoothstep(0.62, 0.95, toyNoise(at * 0.8 + 70.0).x * 0.7 + toyNoise(at * 2.7 + 12.0).x * 0.3) * smoothstep(0.35, 0.7, cloudy);
        float speck = toyNoise(at * 7.0).x * 0.5 + toyNoise(at * 23.0).x * 0.5;
        #ifdef TOY_PAVED_UNDER
          vec3 slab = TOY_PAVED_UNDER;
        #else
          vec3 slab = plain;
        #endif
        slab *= (0.86 + 0.24 * toyHash(floor(g))) * (0.78 + 0.44 * cloudy) * mix(1.0, 0.8 + speck * 0.4, toyNear);
        vec2 from = floor(at / TOY_PAVED);
        float lean = (toyHash(from + 21.0) - 0.5) * 1.6;
        vec2 in01 = at / TOY_PAVED - from - 0.5;
        float hair = abs(in01.x * cos(lean * 2.0) + in01.y * sin(lean * 2.0) + (toyHash(from + 33.0) - 0.5) * 0.5 + (toyNoise(at * 3.1).x - 0.5) * 0.12 + (toyNoise(at * 13.0).x - 0.5) * 0.03) * TOY_PAVED;
        slab *= mix(0.7, 1.0, smoothstep(0.002, 0.008 + 0.001 * toyFar, hair + step(toyHash(from + 57.0), 0.86)));
        slab *= 1.0 - oily * 0.34;
        slab = mix(slab, plain * vec3(0.34, 0.33, 0.28), joint * 0.85);
        #ifdef TOY_PAVED_UNDER
          // Painted long ago, and driven over since: gone altogether in places, but mostly only scuffed and chipped.
          float trodden = toyNoise(at * 0.42 + 33.0).x * 0.6 + toyNoise(at * 1.5 + 14.0).x * 0.4;
          float kept = smoothstep(0.3, 0.38, 0.66 + (speck - 0.5) * 0.62 - 0.72 * smoothstep(0.52, 0.86, trodden) - joint * 0.3);
          slab = mix(slab, plain * (0.86 + 0.2 * cloudy) * (1.0 - oily * 0.3), kept * mix(0.78, 0.94, speck) * (1.0 - joint * 0.6));
        #endif
        diffuseColor.rgb = slab;
        roughnessFactor = mix(0.88, 0.55, oily);
        toySlope = (shape.xy - 0.5) * 0.35 + joint * 0.25 * (step(rim.x, rim.y) * vec2(sign(fract(g.x) - 0.5), 0.0) + step(rim.y, rim.x) * vec2(0.0, sign(fract(g.y) - 0.5))) * toyNear;
        #ifdef TOY_PAVED_SNOW
          float drift = smoothstep(0.42, 0.7, wide.x * 0.35 + mid.x * 0.4 + speck * 0.25 + joint * 0.12);
          #ifdef TOY_PAVED_ROOF
            // None indoors, but for what's blown in at the ends.
            vec2 off = at - toyRoofAt;
            vec2 inside = toyRoofSize.xy - abs(vec2(off.x * toyRoofSize.w - off.y * toyRoofSize.z, off.x * toyRoofSize.z + off.y * toyRoofSize.w));
            float indoors = min(smoothstep(-0.2, 0.5, inside.x), smoothstep(-0.6, 2.4 + speck * 2.4, inside.y));
            drift *= 1.0 - indoors;
          #endif
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.8, 0.88), drift * 0.9);
        #endif
        #ifdef TOY_PAVED_EDGE
          // Slabs have gone here and there along the edge, and earth's been trodden over the outer ones.
          vec2 slabAt = (floor(g) + 0.5) * TOY_PAVED - vec2(g.x * TOY_PAVED - at.x, 0.0);
          float loose = toyHash(floor(g) + 91.0);
          if (TOY_PAVED_EDGE(slabAt) < loose * loose * loose * 2.2) discard;
          float silt = TOY_PAVED_EDGE(at) - (toyNoise(at * 0.7 + 8.0).x * 0.6 + toyNoise(at * 2.6 + 40.0).x * 0.4) * 3.0 + 0.55;
          diffuseColor.a *= smoothstep(-0.35, 0.5, silt + (speck - 0.5) * 0.9 * toyNear - joint * 0.5);
        #endif
      }
      #endif
      #ifdef TOY_LINE
      {
        // A painted line: chipped, scuffed and driven over.
        float chips = mix(0.5, toyNoise(at * 8.0).x * 0.5 + toyNoise(at * 25.0).x * 0.5, toyNear);
        float trodden = toyNoise(at * 0.35 + 33.0).x * 0.6 + toyNoise(at * 1.4 + 14.0).x * 0.4;
        // (Softly, by how much of it changes across a pixel: cut off sharply, it'd be a scatter of specks.)
        float stuck = 0.62 + (chips - 0.5) * 0.9 - 0.55 * smoothstep(0.5, 0.85, trodden) - 0.3;
        float soften = 0.03 + min(fwidth(chips) * 0.9, 0.3);
        diffuseColor.a *= smoothstep(-soften, soften, stuck);
        if (diffuseColor.a < 0.02) discard;
        diffuseColor.rgb = plain * (0.78 + 0.3 * chips) * (1.0 - 0.3 * smoothstep(0.45, 0.8, trodden));
        roughnessFactor = 0.7;
        toySlope = vec2(0.0);
      }
      #endif
      #ifdef TOY_SHORE
      {
        // Bare earth, dark and wet where the water laps it, running out raggedly into the grass.
        float crumble = (toyNoise(at * 0.55).x - 0.5) * 2.2 + (toyNoise(at * 2.6).x - 0.5) * 1.1 + (toyNoise(at * 13.0).x - 0.5) * 0.4 * toyNear;
        float left = TOY_SHORE - vRoad.x + crumble;
        if (left < 0.0) discard;
        diffuseColor.a *= smoothstep(0.0, 0.55, left + (0.5 - turf.a) * 0.5 * toyNear);
        float wetness = smoothstep(1.15, 0.1, vRoad.x + crumble * 0.22);
        diffuseColor.rgb *= mix(1.0, 0.4, wetness);
        roughnessFactor = mix(roughnessFactor, 0.32, wetness * smoothstep(-0.2, 0.05, vRoad.x)); // (nothing shines on the bottom)
        toySlope *= 1.0 - wetness * 0.5;
        #ifdef TOY_WINTER
          float edging = smoothstep(1.5, 0.35, left + (toyNoise(at * 3.7 + 4.0).x - 0.5) * 1.3);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.79, 0.86), edging * 0.95);
          roughnessFactor = mix(roughnessFactor, 0.85, edging);
          toySlope *= 1.0 - edging * 0.8;
        #else
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.15, 0.055) * turf.rgb * 2.5, smoothstep(0.9, 0.0, left) * 0.75);
        #endif
      }
      #endif
      #ifdef TOY_ROAD
      {
        // Its edge is wherever the verge has got to, not a ruled line.
        float crumble = (toyNoise(at * 0.9).x - 0.5) * 0.9 + (toyNoise(at * 4.3).x - 0.5) * 0.45 + (toyNoise(at * 17.0).x - 0.5) * 0.22 * toyNear;
        float within = TOY_ROAD - abs(vRoad.x);
        float across = abs(vRoad.x);
        float wheels = 1.0;
        #ifdef TOY_CROSSING
          // Where roads meet: vRoad is metres from the middle of it. The corners are rounded off.
          vec2 off = abs(vRoad);
          bool armX = (vRoad.x > 0.0 ? vArms.x : vArms.y) > 0.5;
          bool armZ = (vRoad.y > 0.0 ? vArms.z : vArms.w) > 0.5;
          const float ROUND = 4.0;
          vec2 corner = off - (TOY_ROAD + ROUND);
          if (armX && armZ) within = max(corner.x, corner.y) < 0.0 ? length(corner) - ROUND : TOY_ROAD - min(off.x, off.y);
          else within = TOY_ROAD - (armX ? off.y : armZ ? off.x : max(off.x, off.y));
          across = off.x > off.y ? off.y : off.x;
          wheels = smoothstep(TOY_ROAD - 2.0, TOY_ROAD + 2.0, max(off.x, off.y));
          // Which one has right of way: the one that goes straight on.
          bool majorX = vArms.x + vArms.y > 1.5;
          vec2 way = majorX ? vRoad : vRoad.yx; // along it, and across it
          bool minor = abs(way.y) > TOY_ROAD - 0.2;
        #endif
        #ifdef TOY_TRODDEN
          // Ground worn bare by feet: no ruts, and an edge that wanders in and out.
          wheels = 0.0;
          float roam = (toyNoise(at * 0.22 + 40.0).x - 0.5) * 3.4 + (toyNoise(at * 0.61 + 12.0).x - 0.5) * 1.6;
          within += roam * smoothstep(5.5, 1.0, within);
        #endif
        float inside = within + crumble * TOY_ROAD_RAGGED;
        if (inside < 0.0) discard;
        // The verge: loose and wide in one place and hardly there in the next, with the grass growing in over it.
        float verge = TOY_ROAD_RAGGED * mix(0.12, 2.1, smoothstep(0.25, 0.8, toyNoise(at * 0.13 + 80.0).x * 0.6 + toyNoise(at * 0.51 + 23.0).x * 0.4));
        diffuseColor.a *= smoothstep(0.0, verge * 0.7 + 0.05, inside + (0.45 - turf.a) * min(verge, 0.6) * toyNear);
        float worn = toyNoise(at * 2.7 + 9.0).x * 0.6 + toyNoise(at * 11.0).x * 0.4;
        #ifdef TOY_ROAD_TARMAC
          float gritty = (1.0 - smoothstep(verge * 0.7, verge * 1.5 + 0.02, inside)) * step(0.01, TOY_ROAD_RAGGED);
          // Darker where tyres have polished it, paler between, and patched here and there.
          float lane = abs(across - TOY_ROAD * 0.5);
          float tyres = smoothstep(0.55, 0.0, abs(lane - 0.95)) * wheels;
          // (Where it's been dug up and mended: cut square, laid darker, and sealed round with tar.)
          float patched = 0.0;
          float seam = 0.0;
          #ifndef TOY_CROSSING
          {
            float bay = floor(vRoad.y / 27.0);
            vec4 dug = vec4(toyHash(vec2(bay, 1.0)), toyHash(vec2(bay, 2.0)), toyHash(vec2(bay, 3.0)), toyHash(vec2(bay, 4.0)));
            float halfWide = min(TOY_ROAD * 0.5 - 0.35, 0.5 + 1.6 * dug.y);
            float middle = (dug.z < 0.5 ? -1.0 : 1.0) * (TOY_ROAD * 0.5 + (fract(dug.z * 7.0) - 0.5) * (TOY_ROAD - 0.7 - 2.0 * halfWide));
            vec2 from = vec2(abs(vRoad.x - middle) - halfWide, abs(vRoad.y - (bay + 0.35 + 0.3 * dug.w) * 27.0) - (0.8 + 5.0 * dug.w * dug.w));
            float outside = max(from.x, from.y) + (toyNoise(at * 3.1).x - 0.5) * 0.09;
            float soft = 0.02 + 0.0016 * toyFar;
            float is = step(0.52, dug.x);
            patched = is * (1.0 - smoothstep(-soft, soft, outside));
            seam = is * (1.0 - smoothstep(0.03, 0.05 + soft, abs(outside))) * 0.05 / (0.05 + soft);
          }
          #endif
          vec3 tar = TOY_ROAD_TARMAC * (0.82 + 0.36 * earth.r * 1.25) * (1.0 + (worn - 0.5) * 0.24) * mix(1.0, 0.86, tyres * (1.0 - 0.6 * patched)) * mix(1.0, 0.8, patched) * (1.0 - 0.5 * seam);
          // Cracks, filled with tar: one across a stretch here and there, and some running along it.
          vec2 stretch = vec2(floor(at / 6.3));
          vec2 in02 = at - (stretch + 0.5) * 6.3;
          float lean2 = toyHash(stretch + 5.0) * 3.1416;
          float jag = (toyNoise(at * 0.9).x - 0.5) * 1.1 + (toyNoise(at * 4.3).x - 0.5) * 0.22 + (toyNoise(at * 15.0).x - 0.5) * 0.05;
          float crack = abs(in02.x * cos(lean2) + in02.y * sin(lean2) + (toyHash(stretch + 8.0) - 0.5) * 2.4 + jag);
          float ends = smoothstep(2.9, 2.3, max(abs(in02.x), abs(in02.y))) * step(0.5, toyHash(stretch + 14.0));
          tar *= 1.0 - 0.42 * ends * (1.0 - smoothstep(0.012, 0.028 + 0.0012 * toyFar, crack));
          float paint = 0.0;
          // (How much ground there is to a pixel, so that far-off lines get fainter instead of breaking up.)
          vec2 brush = max(fwidth(vRoad), vec2(0.03));
          #ifdef TOY_CROSSING
            if (!majorX) brush = brush.yx;
            float dash = minor
              ? toyLine(way.x, TOY_ROAD_LINE + 0.02, brush.x) * step(TOY_ROAD + 0.9, abs(way.y))
              : toyLine(way.y, TOY_ROAD_LINE + 0.02, brush.y) * toyDashes(way.x / 4.5 + 0.3, 0.4, brush.x / 4.5);
            // Give way: two broken lines across your side of the road (which is the left).
            float mine = (way.x > 0.0 ? 1.0 : -1.0) * (way.y > 0.0 ? 1.0 : -1.0) * (majorX ? -1.0 : 1.0);
            float yield = abs(abs(abs(way.y) - TOY_ROAD - 0.35) - 0.22) - 0.1;
            if (mine > 0.0 && abs(way.x) < TOY_ROAD - 0.85) dash = max(dash, smoothstep(0.05, 0.0, yield) * step(fract(way.x / 0.95), 0.64));
          #else
            float dash = toyLine(vRoad.x, TOY_ROAD_LINE + 0.02, brush.x) * toyDashes(vRoad.y / 9.0, 0.4, brush.y / 9.0);
          #endif
          #ifdef TOY_CROSSING
            brush = vec2(max(brush.x, brush.y));
          #endif
          float side = toyLine(within - 0.75, TOY_ROAD_LINE * 0.7 + 0.02, brush.x);
          #ifdef TOY_ROAD_NO_EDGES
            side = 0.0;
          #endif
          paint = max(dash, side) * step(0.001, TOY_ROAD_LINE) * smoothstep(0.24, 0.5, worn + 0.12) * 0.86;
          tar = mix(tar, vec3(0.62, 0.61, 0.56), paint);
          diffuseColor.rgb = mix(tar, vec3(0.2, 0.165, 0.115) * earth.rgb * 2.5, gritty);
          roughnessFactor = mix(0.86 - tyres * 0.14, 0.97, gritty);
          toySlope = mix((shape.xy - 0.5) * 0.7, toySlope, gritty);
          #ifdef TOY_WINTER
            // Banked up along the sides, and a thin crust left where no tyres go.
            // (Swept clear in two tracks to a lane, and drawn out along the road between them.)
            #ifdef TOY_CROSSING
              vec2 drawn = at * 0.5;
            #else
              // (Car parks and yards are drawn as very wide roads. The snow lies on those in patches, trodden and driven over any way.)
              vec2 drawn = TOY_ROAD > 8.0 ? mat2(0.86, 0.51, -0.51, 0.86) * at * vec2(0.34, 0.23) : vec2(vRoad.x * 1.9, vRoad.y * 0.11);
            #endif
            float streaks = toyNoise(drawn + 71.0).x * 0.62 + toyNoise(drawn * vec2(2.7, 5.0) + 9.0).x * 0.38;
            float track = smoothstep(0.82, 0.38, abs(lane - 0.95) + (streaks - 0.5) * 0.55 + (worn - 0.5) * 0.2) * wheels * step(TOY_ROAD, 8.0);
            float spell = smoothstep(0.3, 0.6, toyNoise(at * 0.021 + 55.0).x);
            float between = smoothstep(0.34, 0.66, streaks + (worn - 0.5) * 0.45 + spell * 0.16 - 0.1) * mix(0.5, 0.9, spell);
            float crust = between * (1.0 - track * 0.95);
            crust = min(1.0, crust + smoothstep(1.5, 0.1, inside + (worn - 0.5) * 1.6));
            // Slush in the tracks themselves, and dirt thrown up out of them.
            vec3 lyingSnow = mix(vec3(0.5, 0.52, 0.55), vec3(0.76, 0.8, 0.86), smoothstep(0.3, 1.0, crust)) * (0.86 + 0.22 * worn);
            diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.72, track), lyingSnow, crust * 0.92);
            roughnessFactor = mix(mix(roughnessFactor, 0.34, track * 0.75), 0.85, crust);
            toySlope *= 1.0 - crust * 0.7;
          #endif
        #else
          // Two ruts, damp at the bottom, with a crown between them that's drier and has weeds on it.
          float rut = smoothstep(0.62, 0.1, abs(abs(across + (toyNoise(at * 0.21).x - 0.5) * 0.7) - 0.92)) * wheels;
          float weeds = smoothstep(0.55, 0.0, across - 0.1) * wheels + smoothstep(1.1, 0.0, inside);
          weeds *= smoothstep(0.42, 0.62, worn + lush * 0.35 - 0.1);
          #ifdef TOY_TRODDEN
            // The grass that's left at the edges, and in islands, is what's underneath showing through.
            #ifdef TOY_YARD
              float left2 = smoothstep(1.9, -0.2, inside) + smoothstep(0.7, 0.86, toyNoise(at * 0.17 + 77.0).x * 0.7 + toyNoise(at * 0.9 + 7.0).x * 0.3) * 0.75;
              // Paler where it's packed hard, darker where oil and rain have lain, and the arcs of tracks turning.
              float packed = toyNoise(at * 0.07 + 13.0).x * 0.6 + toyNoise(at * 0.31 + 50.0).x * 0.4;
              vec2 hub = (floor(at / 23.0) + 0.5) * 23.0 + (vec2(toyHash(floor(at / 23.0)), toyHash(floor(at / 23.0) + 9.0)) - 0.5) * 9.0;
              float ring = length(at - hub) - 6.0 - 5.0 * toyHash(floor(at / 23.0) + 4.0);
              float arc = smoothstep(0.24, 0.14, abs(abs(ring) - 0.92)) * smoothstep(0.42, 0.62, toyNoise(at * 0.12 + 31.0).x) * smoothstep(1.0, 3.0, 11.5 - max(abs(at.x - (floor(at.x / 23.0) + 0.5) * 23.0), abs(at.y - (floor(at.y / 23.0) + 0.5) * 23.0)));
              // Packed so hard that it's mostly earth, with fewer stones showing than on a road.
              float hard = smoothstep(0.35, 0.6, packed);
              diffuseColor.rgb = mix(diffuseColor.rgb, soilColor * (0.82 + 0.36 * dot(earth.rgb, vec3(1.0))) * mix(0.9, 1.0, hard), 0.35 + 0.4 * hard);
              toySlope *= 1.0 - 0.55 * hard;
              diffuseColor.rgb *= (0.62 + 0.72 * packed) * (1.0 - arc * 0.24);
              // Rain lies in the hollows, with a dark margin of mud round it.
              float low = toyNoise(at * 0.085 + 91.0).x * 0.62 + toyNoise(at * 0.33 + 17.0).x * 0.28 + toyNoise(at * 1.4 + 3.0).x * 0.1;
              low -= smoothstep(4.5, 1.0, inside) * 0.2;
              float muddy = smoothstep(0.6, 0.69, low);
              float pool = smoothstep(0.7, 0.712, low);
              diffuseColor.rgb *= mix(vec3(1.0), vec3(0.5, 0.46, 0.42), muddy);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.04, 0.03), pool * 0.8);
              #if !defined(USE_ENVMAP) && defined(USE_FOG)
                // (Low quality has no reflections, and a puddle without the sky in it is a stain.)
                diffuseColor.rgb = mix(diffuseColor.rgb, fogColor * 0.34, pool * 0.9);
              #endif
              toySlope *= (1.0 - muddy * 0.5) * (1.0 - pool);
              roughnessFactor = mix(mix(roughnessFactor, 0.5, muddy), 0.045, pool);
              // Straw dropped about, a stalk at a time close to.
              float strewn = smoothstep(0.56, 0.76, toyNoise(at * 0.14 + 63.0).x * 0.6 + toyNoise(at * 0.75 + 29.0).x * 0.4) * (1.0 - pool);
              float stalks = 0.0;
              for (int k = 0; k < 5; k++) {
                float a = float(k) * 0.71 + 0.3;
                vec2 lay = mat2(cos(a), sin(a), -sin(a), cos(a)) * at * vec2(5.0, 62.0) + float(k) * 13.0;
                stalks = max(stalks, smoothstep(0.72, 0.84, toyNoise(lay).x));
              }
              stalks = mix(0.34, stalks, smoothstep(26.0, 9.0, toyFar));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.33, 0.15) * (0.7 + 0.6 * worn), strewn * stalks * 0.8);
            #else
              float left2 = smoothstep(1.9, -0.2, inside) + smoothstep(0.58, 0.72, toyNoise(at * 0.5 + 77.0).x) * 0.75;
            #endif
            diffuseColor.a *= 1.0 - smoothstep(0.42, 0.62, left2 + (worn - 0.5) * 0.9 * toyNear + (toyNoise(at * 23.0).x - 0.5) * 0.35 * toyNear);
            weeds = 0.0;
          #endif
          diffuseColor.rgb *= mix(1.08, 0.62, rut);
          #ifdef TOY_WINTER
            float lying = smoothstep(0.3, 0.75, weeds * 1.2 - rut * 0.6 + (worn - 0.5) * 0.9 * toyNear);
            #ifdef TOY_YARD
              // Trodden into the mud in the middle, and deep where nobody's been.
              float deepest = toyNoise(at * 0.12 + 5.0).x * 0.6 + toyNoise(at * 0.47 + 33.0).x * 0.4;
              lying = max(lying, smoothstep(0.38, 0.6, deepest + (worn - 0.5) * 0.5 - pool * 0.5) * (1.0 - arc * 0.7));
            #endif
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.79, 0.86) * (0.88 + 0.2 * worn), lying * 0.94);
            roughnessFactor = mix(roughnessFactor, 0.85, lying);
            toySlope *= 1.0 - lying * 0.8;
          #else
            diffuseColor.rgb = mix(diffuseColor.rgb, TOY_ROAD_WEEDS * turf.rgb * 2.5, min(weeds, 1.0) * 0.8);
          #endif
          // Rain stands in the bottoms of the ruts: with an edge as crisp as water's, and dark mud round it.
          float lying2 = smoothstep(0.47, 0.64, toyNoise(at * 0.16 + 60.0).x * 0.45 + toyNoise(at * 0.42 + 21.0).x * 0.55) * min(TOY_GROUND_WET * 1.6, 1.0);
          float standing = rut - mix(1.5, 0.3, lying2) + (toyNoise(at * 2.3 + 6.0).x - 0.5) * 0.34 + (toyNoise(at * 9.0 + 2.0).x - 0.5) * 0.14 * toyNear;
          float brim = 0.035 + 0.002 * toyFar;
          float puddle = smoothstep(-brim, brim, standing);
          float mire = smoothstep(-0.34, 0.0, standing);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.5, 0.46, 0.42), mire);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.045, 0.026), puddle * 0.85);
          #if !defined(USE_ENVMAP) && defined(USE_FOG)
            diffuseColor.rgb = mix(diffuseColor.rgb, fogColor * 0.3, puddle * 0.7);
          #endif
          toySlope *= (1.0 - mire * 0.4) * (1.0 - puddle * 0.97);
          roughnessFactor = mix(mix(roughnessFactor, 0.45, mire), 0.05, puddle);
        #endif
      }
      #endif
    #endif
  }
  #endif
  normal = normalize((viewMatrix * vec4(normalize(toyUp - vec3(toySlope.x, 0.0, toySlope.y)), 0.0)).xyz);
}
#endif
`;
  // Shared by every material with ground on it. (A plain object: three.js leaves those shared.)
  for (const lit of [THREE.ShaderLib.standard, THREE.ShaderLib.physical]) Object.assign(lit.uniforms, { toySoil: { value: soil }, toyMeadow: { value: meadowShade.value }, toyNight: { value: nightfall } });
  // Snow isn't glossy, whatever it's lying on.
  // On a sliver of a triangle seen edge-on, what's worked out per corner can be carried on past the
  // corner's own value and come out below nothing, or huge, which would show up as a bright speck.
  chunk.opaque_fragment = `outgoingLight = min(max(outgoingLight, vec3(0.0)), vec3(60.0));
${chunk.opaque_fragment}`;
  chunk.lights_physical_fragment += `
#ifdef TOY_REGOLITH
  material.specularF90 = 0.0;
  material.specularColor *= 0.1;
#endif
#ifdef TOY_GROUND_EARTH
  // Earth and grass are too rough and broken up to shine at a low angle, except where they're wet.
  material.specularF90 = mix(1.0, 0.12, smoothstep(0.3, 0.7, roughnessFactor));
  material.specularColor *= mix(1.0, 0.45, smoothstep(0.3, 0.7, roughnessFactor));
  #ifdef TOY_ROAD_WOODED
    // The sky's reflection knows nothing of the trees that stand between it and a puddle, so here's a ragged
    // tree line, with gaps in it, for whichever way it's looking.
    {
      vec3 look = -normalize((vec4(vViewPosition, 0.0) * viewMatrix).xyz);
      vec2 way = normalize(look.xz);
      vec2 spot = (cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz).xz;
      float line = 0.1 + 0.42 * toyNoise(way * 2.6 + spot * 0.03).x + 0.22 * (toyNoise(way * 11.0 + spot * 0.11 + vec2(0.0, look.y * 9.0)).x - 0.5);
      material.specularF90 *= mix(0.16, 0.95, smoothstep(line - 0.035, line + 0.035, -look.y));
    }
  #endif
#endif
#if defined(TOY_SNOW) && defined(USE_CLEARCOAT)
  material.clearcoat *= 1.0 - toySnowCover;
#endif
#if defined(TOY_SNOW) && defined(USE_SHEEN)
  material.sheenColor *= 1.0 - toySnowCover;
#endif
`;
}
install();

/**
 * For one of the building kits' materials (see `glaze`): rooms behind its windows, and walls that have
 * stood in the rain. A `homely` one also has bricks or render in a colour of its own, and a tiled roof.
 */
export function builtDetail<T extends THREE.Material>(mat: T, homely: boolean): T {
  define(mat, { TOY_PLAIN_GREYS: '0.16', TOY_WINDOWS: 'vec2(1.05, 1.9)', TOY_AGED: '', TOY_HOUSE: '', ...(homely ? { TOY_HOUSE_HOMELY: '' } : {}) });
  return mat;
}

/**
 * For the houses of a real town, all in one mesh coloured corner by corner: harling, brick, slates and
 * solar panels, told apart by their colour. `uv.y` is how far up a wall a corner is from the ground.
 */
export function estateDetail<T extends THREE.Material>(mat: T): T {
  define(mat, { TOY_TOWN: '', TOY_AGED: '' });
  return mat;
}

/** For glass with rooms behind it and nothing else (see `windowPanes`); `lit` is about how many have a light on at night, 0 to 1, and `bright` how bright it is. */
export function roomsBehind<T extends THREE.Material>(mat: T, lit: number, bright: number): T {
  define(mat, { TOY_WINDOWS: `vec2(${(0.74 / Math.max(lit, 0.01)).toFixed(3)}, ${bright.toFixed(3)})` });
  return mat;
}

/** For the rest of the kits' materials: takes the purple out of their greys. */
export function plainGreys<T extends THREE.Material>(mat: T, upTo = 0.16): T {
  define(mat, { TOY_PLAIN_GREYS: upTo.toFixed(3) });
  return mat;
}

/** For the kits' cars: shiny paint, and glass in their windows. */
export function carPaint<T extends THREE.Material>(mat: T): T {
  define(mat, { TOY_CAR: '' });
  return mat;
}

/** Paints a geometry (in place) a palette colour, for materials with TOY_PAINT. `glow` above 0 lights it up. */
export function paint<T extends THREE.BufferGeometry>(geo: T, color: PaintColor, glow = 0): T {
  const n = geo.attributes.position.count;
  const uv = new Float32Array(n * 2);
  const index = PAINT_BASE + NAMES.indexOf(color);
  for (let i = 0; i < n; i++) {
    uv[i * 2] = index;
    uv[i * 2 + 1] = glow;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

function define(mat: THREE.Material, defines: Record<string, string>): void {
  mat.defines = { ...mat.defines, ...defines };
  mat.needsUpdate = true;
  keepWhenCloned(mat);
}

/** three.js leaves defines and `onBeforeCompile` behind when it clones a material; these looks go along with it. */
function keepWhenCloned(mat: THREE.Material): void {
  if (Object.prototype.hasOwnProperty.call(mat, 'clone')) return;
  mat.clone = function clone(this: THREE.Material) {
    const copy = Object.getPrototypeOf(this).clone.call(this) as THREE.Material;
    copy.defines = { ...copy.defines, ...this.defines };
    copy.onBeforeCompile = this.onBeforeCompile;
    if (Object.prototype.hasOwnProperty.call(this, 'customProgramCacheKey')) copy.customProgramCacheKey = this.customProgramCacheKey;
    keepWhenCloned(copy);
    return copy;
  } as typeof mat.clone;
}

function shareTime(shader: { uniforms: Record<string, THREE.IUniform> }): void {
  shader.uniforms.toyTime = lookTime;
}

/**
 * For a wire `radius` metres thick, in tubes. Past where it'd be thinner than a pixel, which breaks up
 * into dashes that crawl as you move, it's drawn a pixel thick, but the fainter for it.
 */
export function spunThin<T extends THREE.Material>(mat: T, radius: number): T {
  mat.transparent = true;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying float vSpun;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float wide = max(1.0, distance((modelMatrix * vec4(position, 1.0)).xyz, cameraPosition) * ${(0.0007 / radius).toFixed(5)});
      transformed += normalize(normal) * ${radius.toFixed(4)} * (wide - 1.0);
      vSpun = 1.0 / wide;`,
    );
    shader.fragmentShader = `varying float vSpun;\n${shader.fragmentShader}`.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.a *= vSpun;');
  };
  return mat;
}

/** Lets a material take `paint`. (Not for materials with an `onBeforeCompile` of their own.) */
export function paintable<T extends THREE.Material>(mat: T): T {
  define(mat, { TOY_PAINT: '' });
  mat.onBeforeCompile = shareTime;
  return mat;
}

/** Glow-in-the-dark plastic: how brightly is up to its `emissive`. */
export function luminous<T extends THREE.Material>(mat: T): T {
  define(mat, { TOY_LUMINOUS: '' });
  return mat;
}

/** A roof over some paving, open at its two ends (along its own z), that keeps the snow off. */
export interface Roof { x: number; z: number; halfX: number; halfZ: number; yaw: number }

/**
 * Lays snow on everything the material covers that faces up. `from` is how level a surface must
 * be to hold it (the up part of its normal): 0.5 for roofs, lower for steep trees. `above` keeps
 * it to what's higher than that in the world (the roof of a building, and not its floors). `leafy`
 * is for trees, where it lies in patches.
 */
export function snowy<T extends THREE.Material>(mat: T, amount = 1, from = 0.55, above?: number, leafy = false): T {
  define(mat, { TOY_SNOW: amount.toFixed(3), TOY_SNOW_FROM: from.toFixed(3), ...(leafy ? { TOY_SNOW_LEAFY: '' } : {}), ...(above === undefined ? {} : { TOY_SNOW_ABOVE: above.toFixed(3) }) });
  return mat;
}

/**
 * The Moon's dust, craters and stones. For a \`track\` packed down over it, give half its width: its
 * uv must be metres from its middle, and along it. \`ruts\` are the marks of wheels.
 */
export function regolith<T extends THREE.Material>(mat: T, track?: number, ruts = false): T {
  if (track !== undefined) feathered(mat);
  define(mat, { TOY_REGOLITH: '', ...(track === undefined ? {} : { TOY_TRACK: track.toFixed(3) }), ...(ruts ? { TOY_TRACK_RUTS: '' } : {}) });
  return mat;
}

export type Ground = 'grass' | 'mud' | 'grit' | 'litter' | 'snow';

/**
 * Gives a big flat-coloured ground material some texture: turf where its colour is green, and
 * otherwise mud, grit (dry earth and gravel) or litter (dead leaves). `wet` is how much water's
 * lying about in the hollows of it, 0 to 1.
 */
export function groundDetail<T extends THREE.Material>(mat: T, kind: Ground, wet = 0.25): T {
  if (kind === 'snow') define(mat, { TOY_GROUND_SNOW: '' });
  else define(mat, { TOY_GROUND_EARTH: `${SOILS.indexOf(kind === 'grass' ? 'grit' : kind)}.0`, TOY_GROUND_WET: wet.toFixed(3) });
  return mat;
}

/**
 * Trodden snow over ground that has `groundDetail` already, with the earth showing where it's worn
 * through. With `white` it lies where the ground's own colour is as pale as snow, and not elsewhere.
 */
export function dusted<T extends THREE.Material>(mat: T, white = false): T {
  define(mat, { TOY_DUSTED: '', ...(white ? { TOY_DUSTED_WHITE: '' } : {}) });
  return mat;
}

/**
 * Paves ground (that has `groundDetail` already) with slabs this many metres across: 4 for a
 * concrete yard, 1 or so for flagstones, a third for setts. With `under` (the colour of the
 * concrete) the material's own colour is worn paint on top of it.
 */
export function pavedDetail<T extends THREE.Material>(mat: T, slab: number, under?: number, snow = false, roof?: Roof, edge?: string): T {
  define(mat, { TOY_PAVED: slab.toFixed(3), ...(under === undefined ? {} : { TOY_PAVED_UNDER: glsl(under) }), ...(snow ? { TOY_PAVED_SNOW: '' } : {}), ...(snow && roof ? { TOY_PAVED_ROOF: '' } : {}), ...(edge ? { 'TOY_PAVED_EDGE(p)': edge } : {}) });
  if (edge) feathered(mat);
  if (snow && roof) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.toyRoofAt = { value: new THREE.Vector2(roof.x, roof.z) };
      shader.uniforms.toyRoofSize = { value: new THREE.Vector4(roof.halfX, roof.halfZ, Math.sin(roof.yaw), Math.cos(roof.yaw)) };
    };
  }
  return mat;
}

/** Makes it a line painted on whatever's under it, long enough ago to have worn. (See `painted` in ground.ts.) */
export function lineDetail<T extends THREE.Material>(mat: T): T {
  feathered(mat);
  define(mat, { TOY_LINE: '' });
  return mat;
}

/**
 * Lets the edge of something laid on the ground fade into it. It's still one of the solid things
 * (water needs to find the bank under it, and shadows and corners are shaded on it), so whatever
 * it lies on has to be drawn first: give that a `renderOrder` below its own.
 */
function feathered(mat: THREE.Material): void {
  if (mat.transparent) return;
  mat.blending = THREE.CustomBlending;
  mat.blendSrc = THREE.SrcAlphaFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  mat.blendSrcAlpha = THREE.ZeroFactor;
  mat.blendDstAlpha = THREE.OneFactor;
}

/**
 * Makes ground into a road. Its geometry's `uv` must be metres: across from the middle, and along.
 * With `tarmac` (its colour) it's a surfaced one with a line down the middle (`line` is half as
 * wide as that is; 0 for none) and, unless `edges` is false, one along each side, and otherwise a
 * rutted track with `weeds` of that colour on its crown. `half` is half its width. `snow` lies along the
 * sides and wherever wheels don't go. A `yard` is dry, driven all over, and has only a few weeds left in it.
 * One that's `wooded` has trees over it, so its puddles don't mirror so much of the sky.
 */
export function roadDetail<T extends THREE.Material>(mat: T, half: number, look: { tarmac?: number; weeds?: number; line?: number; edges?: boolean; ragged?: number; trodden?: boolean; yard?: boolean; snow?: boolean; wooded?: boolean }): T {
  feathered(mat);
  define(mat, {
    ...(look.trodden ? { TOY_TRODDEN: '' } : {}),
    ...(look.yard ? { TOY_YARD: '' } : {}),
    ...(look.snow ? { TOY_WINTER: '' } : {}),
    ...(look.wooded ? { TOY_ROAD_WOODED: '' } : {}),
    TOY_ROAD: half.toFixed(3),
    TOY_ROAD_RAGGED: (look.ragged ?? 0.5).toFixed(3),
    TOY_ROAD_LINE: (look.line ?? 0.09).toFixed(3),
    TOY_ROAD_WEEDS: glsl(look.weeds ?? 0x5f7a3a),
    ...(look.edges === false ? { TOY_ROAD_NO_EDGES: '' } : {}),
    ...(look.tarmac === undefined ? {} : { TOY_ROAD_TARMAC: glsl(look.tarmac) }),
  });
  return mat;
}

/**
 * Makes a `roadDetail` material into the place where roads meet. Its `uv` is metres from the middle
 * (x and z), and its `arms` (a vec4 attribute) say whether there's a road off to +x, -x, +z and -z.
 */
export function crossingDetail<T extends THREE.Material>(mat: T): T {
  define(mat, { TOY_CROSSING: '' });
  return mat;
}

/**
 * Makes ground into the bank of a river or a pond. Its geometry's `uv` must be metres: from the
 * water's edge (below 0 is under it), and along. `reach` is about how far the bare part goes.
 */
export function shoreDetail<T extends THREE.Material>(mat: T, reach: number, snow = false): T {
  feathered(mat);
  define(mat, { TOY_SHORE: reach.toFixed(3), ...(snow ? { TOY_WINTER: '' } : {}) });
  return mat;
}

/** Weathered stone, with cracks, layers and lichen, and `moss` on top (0 to 1). */
export function stoneDetail<T extends THREE.Material>(mat: T, moss = 0): T {
  define(mat, { TOY_STONE: moss.toFixed(3) });
  return mat;
}

/** What a building or a piece of kit is made of, for `agedDetail`. */
export type Stuff =
  /** Wood, with its grain along each part (see PartBuilder), in boards 18 cm wide. */
  | { timber: true }
  /** Bark, or wood torn open: its texture coordinates are metres round the trunk, and up it. */
  | { bark: true }
  /** Stone in courses this many metres high, or 0 for concrete and render. `foot` is the height of the ground it stands on, if that's level. */
  | { masonry: number; foot?: number }
  /** Straw: a thatched roof, or (false) a bale of it. */
  | { thatch: boolean }
  /** Roof tiles or slates, in rows this many metres apart. */
  | { tiles: number; laid?: boolean }
  | { hedge: true }
  /** A beach: the z of the water's edge, and which way (1 or -1 along z) the land is. */
  | { sand: [number, number, number] }
  /** Cloth with this many threads to the metre. */
  | { cloth: number }
  /** Matting woven from split bamboo. */
  | { matting: true }
  /** Iron and steel, and how rusty it is, 0 to 1. `ribs`: it's in ribbed sheets, with ribs this many metres apart. */
  | { metal: number; ribs?: number };

/** Gives a plain-coloured material the look of something real that's been left out in the weather. */
export function agedDetail<T extends THREE.Material>(mat: T, stuff: Stuff): T {
  const more: Record<string, string> =
    'timber' in stuff ? { TOY_TIMBER: '' }
    : 'bark' in stuff ? { TOY_BARK: '' }
    : 'masonry' in stuff ? { TOY_MASONRY: stuff.masonry.toFixed(3), ...(stuff.foot === undefined ? {} : { TOY_MASONRY_FOOT: stuff.foot.toFixed(3) }) }
    : 'thatch' in stuff ? { TOY_THATCH: stuff.thatch ? '1' : '0' }
    : 'sand' in stuff ? { TOY_SAND: `vec3(${stuff.sand[0].toFixed(2)}, ${stuff.sand[1].toFixed(1)}, ${stuff.sand[2].toFixed(1)})` }
    : 'hedge' in stuff ? { TOY_HEDGE: '' }
    : 'tiles' in stuff ? { TOY_TILES: stuff.tiles.toFixed(3), ...(stuff.laid ? { TOY_TILES_LAID: '' } : {}) }
    : 'matting' in stuff ? { TOY_MATTING: '' }
    : 'cloth' in stuff ? { TOY_CLOTH: stuff.cloth.toFixed(1) }
    : { TOY_METAL: stuff.metal.toFixed(3), ...(stuff.ribs ? { TOY_RIBS: stuff.ribs.toFixed(3) } : {}) };
  define(mat, { TOY_AGED: '', ...more });
  return mat;
}
