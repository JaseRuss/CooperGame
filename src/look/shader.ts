import * as THREE from 'three';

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
 * - TOY_GROUND_GRASS, TOY_GROUND_MUD, TOY_GROUND_SNOW: fine detail for big areas of flat colour.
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

let installed = false;

/** Adds the looks to three's shader chunks. Called as this module loads, before any shader is compiled. */
function install(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
  chunk.uv_pars_vertex += `
#ifdef TOY_PAINT
  uniform float toyTime;
  varying vec4 vPaint; // rgb, and how much it glows (-1: not painted)
  const vec3 TOY_PALETTE[${NAMES.length}] = vec3[${NAMES.length}](${NAMES.map((n) => glsl(PALETTE[n])).join(', ')});
#endif
`;
  chunk.uv_vertex += `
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
#ifdef TOY_PAINT
  varying vec4 vPaint;
#endif
#if defined(TOY_SNOW) || defined(TOY_GROUND_GRASS) || defined(TOY_GROUND_MUD) || defined(TOY_GROUND_SNOW)
  #define TOY_WORLD
  float toySnowCover = 0.0;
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
#endif
`;
  chunk.color_fragment += `
#ifdef TOY_PAINT
  if (vPaint.a > -0.5) diffuseColor.rgb = vPaint.rgb;
#endif
`;
  // `normal` is the finished view-space normal by here, and the lighting hasn't been set up yet.
  chunk.emissivemap_fragment += `
#ifdef TOY_PAINT
  if (vPaint.a > -0.5) totalEmissiveRadiance = vPaint.rgb * vPaint.a;
#endif
#ifdef TOY_WORLD
{
  vec3 toyAt = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz;
  vec3 toyUp = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  float toyFar = length(vViewPosition);
  float toyNear = 1.0 - smoothstep(18.0, 70.0, toyFar); // fine detail fades out before it can shimmer
  vec2 toySlope = vec2(0.0);
  #ifdef TOY_SNOW
  {
    vec3 broad = toyNoise(toyAt.xz * 0.8 + toyAt.y * 0.35);
    vec3 fine = toyNoise(toyAt.xz * 3.1 - toyAt.y * 0.6);
    float ragged = (broad.x - 0.5) * 0.3 + (fine.x - 0.5) * 0.16 * toyNear;
    toySnowCover = TOY_SNOW * smoothstep(TOY_SNOW_FROM, TOY_SNOW_FROM + 0.16, toyUp.y + ragged);
    #ifdef TOY_SNOW_ABOVE
      toySnowCover *= step(TOY_SNOW_ABOVE, toyAt.y);
    #endif
    #ifdef TOY_PAINT
      if (vPaint.a > -0.5) toySnowCover *= 0.25; // decorations are hung on top of the snow
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.86, 0.95) * (0.93 + 0.12 * broad.x), toySnowCover);
    roughnessFactor = mix(roughnessFactor, 0.82, toySnowCover);
    totalEmissiveRadiance *= 1.0 - toySnowCover;
    toySlope = (broad.yz * 0.16 + fine.yz * 0.1 * toyNear) * toySnowCover;
  }
  #endif
  #if defined(TOY_GROUND_GRASS) || defined(TOY_GROUND_MUD) || defined(TOY_GROUND_SNOW)
  {
    vec3 wide = toyNoise(toyAt.xz * 0.045);
    vec3 mid = toyNoise(toyAt.xz * 0.37 + 11.0);
    float midFade = 1.0 - smoothstep(120.0, 420.0, toyFar);
    #ifdef TOY_GROUND_SNOW
      // Wind-blown drifts, a crust of fine grain, blue in the hollows, and glints that come and go as you move.
      vec3 grain = toyNoise(toyAt.xz * vec2(5.2, 3.4));
      float h = 0.5 * wide.x + 0.35 * mid.x * midFade + 0.15 * grain.x * toyNear;
      diffuseColor.rgb *= mix(vec3(0.87, 0.93, 1.03), vec3(1.05, 1.035, 1.0), smoothstep(0.22, 0.68, h));
      toySlope = wide.yz * 0.05 + mid.yz * 0.13 * midFade + grain.yz * 0.1 * toyNear;
      if (toyNear > 0.0) {
        vec2 cell = floor(toyAt.xz * 26.0);
        float glint = toyHash(cell);
        vec3 eye = normalize(vViewPosition);
        float facing = fract(glint * 57.0 + dot(eye.xy, vec2(5.0, 7.0)) * 1.4);
        totalEmissiveRadiance += vec3(0.75, 0.85, 1.0) * step(0.992, glint) * smoothstep(0.86, 1.0, facing) * toyNear;
      }
    #else
      vec3 fine = toyNoise(toyAt.xz * 2.6);
      vec3 blades = toyNoise(toyAt.xz * vec2(13.0, 9.0));
      float tone = (wide.x - 0.5) * 0.34 + (mid.x - 0.5) * 0.26 * midFade + (fine.x - 0.5) * 0.24 * toyNear + (blades.x - 0.5) * 0.34 * toyNear;
      #ifdef TOY_GROUND_GRASS
        diffuseColor.rgb *= 1.0 + tone;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.22, 1.06, 0.72), smoothstep(0.55, 0.9, wide.x * 0.6 + mid.x * 0.4) * 0.5); // drier patches
        toySlope = mid.yz * 0.07 * midFade + (fine.yz * 0.1 + blades.yz * 0.13) * toyNear;
      #else
        diffuseColor.rgb *= 1.0 + tone * 1.15;
        roughnessFactor = mix(roughnessFactor, 0.35, smoothstep(0.62, 0.8, mid.x * 0.7 + fine.x * 0.3) * midFade * 0.8); // wet hollows
        toySlope = mid.yz * 0.13 * midFade + (fine.yz * 0.2 + blades.yz * 0.08) * toyNear;
      #endif
    #endif
  }
  #endif
  normal = normalize((viewMatrix * vec4(normalize(toyUp - vec3(toySlope.x, 0.0, toySlope.y)), 0.0)).xyz);
}
#endif
`;
  // Snow isn't glossy, whatever it's lying on.
  chunk.lights_physical_fragment += `
#if defined(TOY_SNOW) && defined(USE_CLEARCOAT)
  material.clearcoat *= 1.0 - toySnowCover;
#endif
#if defined(TOY_SNOW) && defined(USE_SHEEN)
  material.sheenColor *= 1.0 - toySnowCover;
#endif
`;
}
install();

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

/** Lets a material take `paint`. (Not for materials with an `onBeforeCompile` of their own.) */
export function paintable<T extends THREE.Material>(mat: T): T {
  define(mat, { TOY_PAINT: '' });
  mat.onBeforeCompile = shareTime;
  return mat;
}

/**
 * Lays snow on everything the material covers that faces up. `from` is how level a surface must
 * be to hold it (the up part of its normal): 0.5 for roofs, lower for steep trees. `above` keeps
 * it to what's higher than that in the world (the roof of a building, and not its floors).
 */
export function snowy<T extends THREE.Material>(mat: T, amount = 1, from = 0.55, above?: number): T {
  define(mat, { TOY_SNOW: amount.toFixed(3), TOY_SNOW_FROM: from.toFixed(3), ...(above === undefined ? {} : { TOY_SNOW_ABOVE: above.toFixed(3) }) });
  return mat;
}

export type Ground = 'grass' | 'mud' | 'snow';

/** Gives a big flat-coloured ground material some texture. */
export function groundDetail<T extends THREE.Material>(mat: T, kind: Ground): T {
  define(mat, { [`TOY_GROUND_${kind.toUpperCase()}`]: '' });
  return mat;
}
