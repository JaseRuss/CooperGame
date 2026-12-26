import * as THREE from 'three';

/**
 * How a level's picture is "developed", like choosing a film stock: `Lens` does this as the last
 * step of drawing, and on Low (which has no Lens) every material does it for itself.
 */
export interface FilmLook {
  /** Overall brightness, before the film sees it. */
  exposure?: number;
  /** Above 1 deepens the shadows and lifts the lights. */
  contrast?: number;
  saturation?: number;
  /** What the darkest and the brightest parts lean towards. White leaves them alone. */
  shadows?: number;
  lights?: number;
  /** How much darker the corners are, 0 to 1. */
  vignette?: number;
  /** How far the camera opens up in the dark: how many times brighter the picture is at dead of night. */
  night?: number;
}

export const FILM_DEFAULTS: Required<FilmLook> = { exposure: 1.7, contrast: 1.6, saturation: 1.1, shadows: 0xffffff, lights: 0xffffff, vignette: 0.22, night: 2.1 };

/** Shared by everything that develops a picture. A plain object: three.js leaves it shared (see `mist` in Mist.ts). */
export const film = {
  contrast: FILM_DEFAULTS.contrast,
  saturation: FILM_DEFAULTS.saturation,
  shadows: new THREE.Color(FILM_DEFAULTS.shadows),
  lights: new THREE.Color(FILM_DEFAULTS.lights),
  /** What counts as black and as white: haze and film both leave a picture milky, and a print is made to use all of the paper. */
  levels: new THREE.Vector2(),
};
/** ...by day and by night. */
const DAY_LEVELS = [0.07, 0.885];
const NIGHT_LEVELS = [0.03, 0.93];

/**
 * What to dim a mark drawn in light by (a guard's line of sight, the column over a pick-up), so
 * that it's as bright in the picture at night, with the camera wide open, as it is by day.
 */
export const glare = { value: 1 };

/** How dark it is out, 0 by day to 1 at dead of night: windows and street lamps come on by it. (An object, so that every material shares it.) */
export const nightfall = { dark: 0 };

/**
 * Opens the camera up as it gets dark, and softens the film (by moonlight there's not much colour to see): `day` is 0 at night and 1 in daylight.
 * `evening` is 1 once the sun's nearly down: it's still light, but the lamps are on.
 * Gives back the exposure. (On Low, only that changes: its film is written into the shaders.)
 */
export function filmFor(look: Required<FilmLook>, day: number, evening = 0): number {
  film.contrast = THREE.MathUtils.lerp(Math.min(look.contrast, 1.22), look.contrast, day);
  film.saturation = THREE.MathUtils.lerp(Math.min(look.saturation, 0.95), look.saturation, day);
  film.levels.set(THREE.MathUtils.lerp(NIGHT_LEVELS[0], DAY_LEVELS[0], day), THREE.MathUtils.lerp(NIGHT_LEVELS[1], DAY_LEVELS[1], day));
  const exposure = look.exposure * look.night ** (1 - day);
  glare.value = FILM_DEFAULTS.exposure / exposure;
  nightfall.dark = Math.max(1 - day, evening * 0.62);
  return exposure;
}

/**
 * AgX (Troy Sobotka's; the fit is Benjamin Wrensch's): colours lose their strength as they get
 * brighter, the way they do on film, rather than turning into flat slabs of pure green or yellow.
 * Takes linear light and gives back what the screen shows (already gamma-encoded).
 */
export const FILM_GLSL = /* glsl */ `
struct Film { float contrast; float saturation; vec3 shadows; vec3 lights; vec2 levels; };
vec3 filmCurve(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 develop(vec3 light, Film stock) {
  const mat3 into = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  const mat3 back = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  vec3 c = into * max(light, vec3(0.0));
  c = clamp((log2(max(c, vec3(1e-10))) + 12.47393) / 16.5, 0.0, 1.0);
  c = filmCurve(c);
  // The grade: contrast, then colour, then what the ends lean towards.
  c = pow(max(c, vec3(0.0)), vec3(stock.contrast));
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = grey + (c - grey) * mix(1.0, stock.saturation, smoothstep(0.0, 0.3, grey)); // (what's dark is strong enough already)
  c *= mix(stock.shadows, stock.lights, smoothstep(0.0, 0.8, grey));
  c = back * c;
  // The levels: eased into the black, so that nothing's crushed.
  c = (c - stock.levels.x) / (stock.levels.y - stock.levels.x);
  c = 0.5 * (c + sqrt(c * c + 0.0012));
  return clamp(c, 0.0, 1.0);
}
`;

let installed = false;
/**
 * Gives three's own "custom" tone mapping the same film, for Low, which draws straight to the
 * screen. Called before anything is drawn (each level is a page of its own, so it's written into
 * the shaders once).
 */
export function installFilm(look: Required<FilmLook>): void {
  film.contrast = look.contrast;
  film.saturation = look.saturation;
  film.shadows.set(look.shadows);
  film.lights.set(look.lights);
  film.levels.fromArray(DAY_LEVELS);
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
  chunk.tonemapping_pars_fragment = chunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    `${FILM_GLSL}
vec3 CustomToneMapping( vec3 color ) {
  Film stock = Film(${look.contrast.toFixed(3)}, ${look.saturation.toFixed(3)}, ${vec3(film.shadows)}, ${vec3(film.lights)}, vec2(${film.levels.x}, ${film.levels.y}));
  return pow(develop(color * toneMappingExposure, stock), vec3(2.2));
}`,
  );
}

const vec3 = (c: THREE.Color): string => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
