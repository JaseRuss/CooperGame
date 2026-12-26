import * as THREE from 'three';
import type { GraphicsQuality } from '../core/Settings';
import { CHRISTMAS } from '../core/season';
import { Clouds } from './clouds';
import { shareSky, SKY_GLSL } from './skyColor';
import { FILM_DEFAULTS, filmFor, installFilm, type FilmLook } from './film';
import { setGroveQuality, tendGroves } from './flora/Grove';
import { Lens } from './Lens';
import { SantaFlight } from './SantaFlight';
import { Snowfall } from './Snowfall';
import { Meadow, type Lay, type MeadowLook } from './Meadow';
import { makeSoil } from './soil';
import { fillWater } from './water';
import { fillSmoke } from './smoke';
import { Sunlight, type ShadowReach } from './Sunlight';
import { drawingDone, drawingFor, drawnFrom } from './viewers';
import { lookTime } from './shader';

export interface SkyLook {
  /** What the sky fades to overhead, by day. At night (a dark horizon) it goes nearly black by itself. */
  zenith?: number;
  /** How much of the sky the clouds cover, 0 to 1 (0: none). */
  clouds?: number;
  /** Which clouds: each number has its own, so that no two levels have the same sky. */
  sky?: number;
  /** Strength of the light and reflections that come from the whole sky, rather than the sun. */
  reflections?: number;
  /** What colour the ground throws back up (snow's, at Christmas). */
  ground?: number;
  /** No air (the Moon): only the reflections and the film, no sky. */
  airless?: boolean;
  /** How the picture's developed: brightness, contrast, colour. */
  film?: FilmLook;
  /** How far the sharp and the soft shadows reach. */
  shadows?: ShadowReach;
  /** How much the haze glows towards the sun. */
  glow?: number;
  /**
   * Hills on the horizon: how tall they look (0.05 is modest, 0.1 is mountains), how jagged (0 to 2), their colour,
   * which way (x, z) they're highest, and how hazy they are (1, unless you can see the edge of the level: then less, and there's land beyond it).
   */
  hills?: { tall: number; jagged?: number; color?: number; toward?: [number, number]; haze?: number };
  /**
   * Fields and woods from the edge of the level to those hills: their colour, how high up they lie, and how much
   * the fog may hide (it stops there, so that the land goes on fading instead of ending in a wall of mist).
   */
  plain?: { color: number; level?: number; haze: number };
  /** It's sea out to the horizon, not land. */
  sea?: boolean;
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
  // The sky's painted bluer than a real one lights things: shade is only a little blue.
  above = mix(vec3(dot(above, vec3(0.2126, 0.7152, 0.0722))), above, 0.32);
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
  private readonly view = new THREE.Vector4();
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
  /** On Low, what stands in for the light from the sky and off the ground. */
  private readonly fill = new THREE.HemisphereLight(0, 0, 0);
  private readonly snowfall: Snowfall | null = null;
  private readonly santa: SantaFlight | null = null;
  private meadow: Meadow | null = null;
  private readonly film: Required<FilmLook>;
  /** The colour of the ground all round, more or less. */
  private readonly soil: THREE.Color;
  /** Cameras drawn from so far this frame: seeing one again means a new frame has begun. */
  private readonly seen = new Set<THREE.Camera>();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly sun: THREE.DirectionalLight,
    private readonly look: SkyLook = {},
  ) {
    const film = (this.film = { ...FILM_DEFAULTS, ...look.film });
    installFilm(film);
    renderer.toneMapping = THREE.CustomToneMapping;
    renderer.toneMappingExposure = film.exposure;
    makeSoil(renderer);
    this.lens = new Lens(renderer);
    this.lens.exposure = film.exposure;
    this.lens.vignette = film.vignette;
    this.soil = new THREE.Color(CHRISTMAS && !look.airless ? 0x9ca5b2 : (look.ground ?? 0x6c6a50));
    this.fill.name = 'light from the sky (low quality)';
    scene.add(this.fill);
    this.sunlight = new Sunlight(scene, sun, look.shadows ?? { near: 34, far: 200 });
    this.uniforms = {
      horizon: { value: scene.fog?.color ?? this.black },
      zenith: { value: new THREE.Color(look.zenith ?? 0x4279ba) },
      sunColor: { value: new THREE.Color() },
      sunDirection: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
      cloudMap: { value: null as THREE.Texture | null },
      cloudy: { value: 0 },
      hills: { value: new THREE.Vector4(look.hills?.tall ?? 0, look.hills?.jagged ?? 1, ...(look.hills?.toward ?? [0, 0])) },
      hillColor: { value: new THREE.Color(look.hills?.color ?? 0x59683f) },
      hillHaze: { value: look.hills?.haze ?? 1 },
      plain: { value: new THREE.Vector4(0, 0, 0, look.sea ? -2e5 : -1e5) },
      airTo: { value: new THREE.Vector3(1e6, 2e6, 1) },
    };
    if (look.plain) {
      const c = new THREE.Color(CHRISTMAS ? 0xe6ebf2 : look.plain.color);
      this.uniforms.plain.value.set(c.r, c.g, c.b, look.plain.level ?? 0);
      this.uniforms.airTo.value.z = look.plain.haze;
      const thickens = 'smoothstep( fogNear, fogFar, vFogDepth )';
      THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(thickens, `${look.plain.haze.toFixed(3)} * ${thickens}`);
    }
    if (CHRISTMAS) this.uniforms.hillColor.value.lerp(new THREE.Color(0xc4d0dc), 0.75);
    shareSky(this.uniforms);
    fillWater(this.lens);
    fillSmoke(this.lens);
    if (!look.airless) {
      if (look.clouds !== 0) {
        this.clouds = new Clouds(renderer, look.clouds ?? 0.5, look.sky);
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

  /** Low leaves out the light from the sky, the grass and everything the Lens does. */
  setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    this.uniforms.cloudy.value = this.clouds ? 1 : 0;
    this.clouds?.setQuality(quality);
    this.lens.setQuality(quality);
    this.sunlight.setQuality(quality);
    setGroveQuality(quality);
    this.meadow?.setQuality(quality);
    this.snowfall?.setQuality(quality);
    this.fill.visible = quality === 'low';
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
      this.uniforms.airTo.value.setX(air.near).setY(air.far);
      air.contact = this.sun.intensity > 0.05 ? 1 : 0;
      air.glow.copy(this.uniforms.sunColor.value).multiplyScalar((this.look.glow ?? 0.25) * (fog ? 1 : 0));
    } else {
      // Somewhere else altogether (the moon base): no haze, and it has a sun of its own.
      this.lens.exposure = this.renderer.toneMappingExposure = filmFor(this.film, 1);
      air.near = 1e6;
      air.far = 2e6;
      air.contact = 0;
      air.glow.setScalar(0);
    }
    this.meadow?.tend(camera);
    tendGroves(this.renderer, scene, camera, this.sunlight.reach.near * 1.7, this.quality === 'low' ? 0 : this.sunlight.reach.far * 1.5);
    this.renderer.shadowMap.needsUpdate = true;
    drawingFor(camera, this.renderer.getViewport(this.view).w, this.quality === 'low' ? 5 : 3);
    this.lens.render(scene, camera);
    drawingDone();
  }

  private follow(): void {
    lookTime.value = performance.now() / 1000;
    this.santa?.update(lookTime.value);
    const { sun, scene, uniforms } = this;
    uniforms.sunDirection.value.copy(sun.position).sub(sun.target.position).normalize();
    // A light's strength counts for a third as much off a matt surface as it says (the BRDF's 1 / pi).
    uniforms.sunColor.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI);
    // How light it is out: the sky says.
    const h = uniforms.horizon.value as THREE.Color;
    const day = this.look.airless ? 1 : THREE.MathUtils.smoothstep(h.r * 0.2126 + h.g * 0.7152 + h.b * 0.0722, 0.004, 0.13);
    this.lens.exposure = this.renderer.toneMappingExposure = filmFor(this.film, day, this.look.airless ? 0 : 1 - THREE.MathUtils.smoothstep(uniforms.sunDirection.value.y, 0.26, 0.45));
    this.clouds?.update(uniforms.sunDirection.value);
    if (this.quality === 'low') {
      this.fillFrom();
      return;
    }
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

  /** The same light as `takeSurroundings` gives, near enough, from two colours. */
  private fillFrom(): void {
    const { fill, look, uniforms } = this;
    const h = uniforms.horizon.value as THREE.Color;
    const grey = h.r * 0.2126 + h.g * 0.7152 + h.b * 0.0722;
    if (look.airless) fill.color.setScalar(0.004);
    else fill.color.setScalar(grey).lerp(h, 0.32).multiplyScalar(0.65);
    fill.groundColor
      .copy(uniforms.sunColor.value)
      .multiplyScalar(Math.max(0, uniforms.sunDirection.value.y) * 0.4)
      .add(h)
      .multiply(this.soil)
      .multiplyScalar(0.8);
    fill.intensity = Math.PI * (look.reflections ?? 0.6);
  }

  /** The sky all round, blurred for every roughness, for things to be lit by and reflect. */
  private takeSurroundings(): THREE.WebGLRenderTarget {
    const around = new THREE.Scene();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(50, 48, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { ...this.uniforms, ground: { value: this.soil }, air: { value: this.look.airless ? 0 : 1 } },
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
