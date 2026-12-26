import * as THREE from 'three';
import type { GraphicsQuality } from '../core/Settings';
import { CHRISTMAS } from '../core/season';
import { Clouds, PANORAMA_GLSL } from './clouds';
import { FILM_DEFAULTS, installFilm, type FilmLook } from './film';
import { setGroveQuality, tendGroves } from './flora/Grove';
import { Lens } from './Lens';
import { SantaFlight } from './SantaFlight';
import { Snowfall } from './Snowfall';
import { Meadow, type Lay, type MeadowLook } from './Meadow';
import { makeSoil } from './soil';
import { fillWater } from './water';
import { Sunlight, type ShadowReach } from './Sunlight';
import { drawnFrom } from './viewers';
import { lookTime } from './shader';

export interface SkyLook {
  /** What the sky fades to overhead, by day. At night (a dark horizon) it goes nearly black by itself. */
  zenith?: number;
  /** How much of the sky the clouds cover, 0 to 1 (0: none). */
  clouds?: number;
  /** Strength of the light and reflections that come from the whole sky, rather than the sun. */
  reflections?: number;
  /** What colour the ground throws back up. */
  ground?: number;
  /** No air (the Moon): only the reflections and the film, no sky. */
  airless?: boolean;
  /** How the picture's developed: brightness, contrast, colour. */
  film?: FilmLook;
  /** How far the sharp and the soft shadows reach. */
  shadows?: ShadowReach;
  /** How much the haze glows towards the sun. */
  glow?: number;
  /** Whose sky Father Christmas may cross at the moment, at Christmas: nobody's if it's empty, and he never comes if it's left out. */
  santa?: () => THREE.Vector3[];
}

const VERTEX = /* glsl */ `
varying vec3 vRay;
void main() {
  // One triangle over the whole view, at the far end of it; the ray through each pixel comes from
  // the camera that's drawing, so it's right for both halves of a split screen.
  vec4 view = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
  vRay = (vec4(view.xyz / view.w, 0.0) * viewMatrix).xyz;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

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
    vec3 lit = sunColor * mix(0.35, 1.0, day) * c.r * 1.25 + mix(horizon, top, 0.3) * c.g * mix(0.9, 0.6, day);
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

const FRAGMENT = /* glsl */ `
varying vec3 vRay;
${SKY_GLSL}
void main() {
  gl_FragColor = vec4(skyAlong(normalize(vRay), 1.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The same sky, with the ground under it, for things to reflect and be lit by. */
const SURROUNDINGS = /* glsl */ `
varying vec3 vAt;
uniform vec3 ground;
uniform float air;
${SKY_GLSL}
void main() {
  vec3 d = normalize(vAt);
  vec3 below = ground * (horizon + sunColor * max(sunDirection.y, 0.0) * 0.4) * mix(1.0, 0.75, -d.y);
  vec3 above = air > 0.5 ? skyAlong(d, 0.0) : vec3(0.004);
  gl_FragColor = vec4(min(mix(below, above, smoothstep(-0.03, 0.03, d.y)), vec3(12.0)), 1.0);
}`;

/** How different the evening has to look before the surroundings are taken again, and how long to leave it (ms). */
const CHANGED = 0.05;
const REST = 1500;

/**
 * What every level's light and air have in common: a proper sky (a fade up from the fog's colour,
 * a sun, and clouds with some body to them), light and reflections from that sky, shadows from its
 * sun, and the camera it's all seen through (`Lens`).
 *
 * It follows the level's own fog and sun, so nights, storms and dawns need nothing extra. Levels
 * draw each view with `render`, in place of the renderer's own.
 */
export class Atmosphere {
  readonly lens: Lens;
  private readonly sunlight: Sunlight;
  private readonly clouds: Clouds | null = null;
  private readonly sky: THREE.Mesh | null = null;
  /** The sky's own numbers, which water shares. */
  readonly uniforms;
  private quality: GraphicsQuality = 'low';
  private surroundings: THREE.WebGLRenderTarget | null = null;
  private readonly takenOf = new THREE.Color(-1, -1, -1);
  private takenAt = -Infinity;
  private readonly black = new THREE.Color(0);
  private readonly snowfall: Snowfall | null = null;
  private readonly santa: SantaFlight | null = null;
  private meadow: Meadow | null = null;
  /** Cameras drawn from so far this frame: seeing one again means a new frame has begun. */
  private readonly seen = new Set<THREE.Camera>();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly sun: THREE.DirectionalLight,
    private readonly look: SkyLook = {},
  ) {
    const film = { ...FILM_DEFAULTS, ...look.film };
    installFilm(film);
    renderer.toneMapping = THREE.CustomToneMapping;
    renderer.toneMappingExposure = film.exposure;
    if (!look.airless) makeSoil(renderer);
    this.lens = new Lens(renderer);
    this.lens.exposure = film.exposure;
    this.lens.vignette = film.vignette;
    this.sunlight = new Sunlight(scene, sun, look.shadows ?? { near: 34, far: 200 });
    this.uniforms = {
      horizon: { value: scene.fog?.color ?? this.black },
      zenith: { value: new THREE.Color(look.zenith ?? 0x3f7fc8) },
      sunColor: { value: new THREE.Color() },
      sunDirection: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
      cloudMap: { value: null as THREE.Texture | null },
      cloudy: { value: 0 },
    };
    if (!look.airless) {
      fillWater(this.lens, this.uniforms);
      if (look.clouds !== 0) {
        this.clouds = new Clouds(renderer, look.clouds ?? 0.5);
        this.uniforms.cloudMap = this.clouds.map;
      }
      const triangle = new THREE.BufferGeometry();
      triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
      this.sky = new THREE.Mesh(
        triangle,
        new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms, depthWrite: false, fog: false }),
      );
      this.sky.name = 'sky';
      this.sky.frustumCulled = false;
      this.sky.renderOrder = 1000; // last of the solid things, so it only fills the gaps; the stars are see-through and come after
      scene.add(this.sky);
      if (CHRISTMAS) {
        this.snowfall = new Snowfall(scene);
        if (look.santa) this.santa = new SantaFlight(scene, look.santa);
      }
    }
  }

  /** Grows grass round the players, wherever `lay` says there's some (see Meadow). */
  sow(scene: THREE.Scene, lay: Lay, look: MeadowLook): void {
    this.meadow = new Meadow(scene, lay, look);
    this.meadow.setQuality(this.quality);
  }

  /** Low leaves out the clouds, the light from the sky and everything the Lens does. */
  setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    this.uniforms.cloudy.value = quality === 'low' || !this.clouds ? 0 : 1;
    this.lens.setQuality(quality);
    this.sunlight.setQuality(quality);
    setGroveQuality(quality);
    this.meadow?.setQuality(quality);
    this.snowfall?.setQuality(quality);
    if (quality === 'low') this.scene.environment = null;
    this.takenAt = -Infinity;
  }

  /** Draws a view wherever the renderer's viewport is, just as `renderer.render` would. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    drawnFrom(camera);
    if (this.seen.has(camera)) this.seen.clear();
    if (this.seen.size === 0) {
      this.lens.tick(performance.now());
      this.follow();
    }
    this.seen.add(camera);
    const { air } = this.lens;
    if (scene === this.scene) {
      this.sunlight.aim(camera);
      const fog = this.look.airless ? null : (scene.fog as THREE.Fog | null);
      air.sun.copy(this.uniforms.sunDirection.value);
      air.near = fog?.near ?? 1e6;
      air.far = fog?.far ?? 2e6;
      air.contact = this.sun.intensity > 0.05 ? 1 : 0;
      air.glow.copy(this.uniforms.sunColor.value).multiplyScalar((this.look.glow ?? 0.25) * (fog ? 1 : 0));
    } else {
      // Somewhere else altogether (the moon base): no haze, and it has a sun of its own.
      air.near = 1e6;
      air.far = 2e6;
      air.contact = 0;
      air.glow.setScalar(0);
    }
    this.meadow?.tend(camera);
    tendGroves(this.renderer, scene, camera, this.sunlight.reach.near * 1.7, this.quality === 'low' ? 0 : this.sunlight.reach.far * 1.5);
    this.renderer.shadowMap.needsUpdate = true;
    this.lens.render(scene, camera);
  }

  private follow(): void {
    lookTime.value = performance.now() / 1000;
    this.santa?.update(lookTime.value);
    const { sun, scene, uniforms } = this;
    uniforms.sunDirection.value.copy(sun.position).sub(sun.target.position).normalize();
    // A light's strength counts for a third as much off a matt surface as it says (the BRDF's 1 / pi).
    uniforms.sunColor.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI);
    if (this.quality === 'low') return;
    this.clouds?.update(uniforms.sunDirection.value);
    const now = performance.now();
    const c = uniforms.horizon.value;
    const changed = Math.max(Math.abs(c.r - this.takenOf.r), Math.abs(c.g - this.takenOf.g), Math.abs(c.b - this.takenOf.b));
    if (!this.surroundings || (now - this.takenAt > REST && changed > CHANGED * (0.15 + c.g)) || this.takenAt === -Infinity) {
      this.takenAt = now;
      this.takenOf.copy(c);
      const old = this.surroundings;
      this.surroundings = this.takeSurroundings();
      scene.environment = this.surroundings.texture;
      old?.dispose();
    }
    scene.environmentIntensity = this.look.reflections ?? 0.6;
  }

  /** The sky all round, blurred for every roughness, for things to be lit by and reflect. */
  private takeSurroundings(): THREE.WebGLRenderTarget {
    const around = new THREE.Scene();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(50, 48, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { ...this.uniforms, ground: { value: new THREE.Color(this.look.ground ?? 0x6b7a4a) }, air: { value: this.look.airless ? 0 : 1 } },
        vertexShader: 'varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: SURROUNDINGS,
      }),
    );
    around.add(dome);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const target = pmrem.fromScene(around, 0.01);
    pmrem.dispose();
    dome.geometry.dispose();
    dome.material.dispose();
    return target;
  }
}
