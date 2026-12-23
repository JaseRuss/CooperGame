import * as THREE from 'three';
import type { GraphicsQuality } from '../core/Settings';
import { CHRISTMAS } from '../core/season';
import { SantaFlight } from './SantaFlight';
import { Snowfall } from './Snowfall';
import { drawnFrom } from './viewers';
import { lookTime } from './shader';

export interface SkyLook {
  /** What the sky fades to overhead, by day. At night (a dark horizon) it goes nearly black by itself. */
  zenith?: number;
  /** How much of the sky the clouds cover, 0 to 1 (0: none). */
  clouds?: number;
  /** Strength of the reflections and soft light from the sky on the plastic. */
  reflections?: number;
  /** No air (the Moon): only the reflections and tone mapping, no sky. */
  airless?: boolean;
  exposure?: number;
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
uniform vec3 horizon;
uniform vec3 zenith;
uniform vec3 sunColor;
uniform vec3 sunDirection;
uniform float clouds;
uniform float time;
varying vec3 vRay;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 ray = normalize(vRay);
  float up = max(ray.y, 0.0);
  float day = smoothstep(0.02, 0.45, dot(horizon, vec3(0.2126, 0.7152, 0.0722)));
  // The horizon is exactly the fog's colour, so the far hills melt into it.
  vec3 top = mix(horizon * 0.45, mix(horizon * zenith * 1.5, zenith, 0.55), day);
  vec3 color = mix(horizon, top, 1.0 - pow(1.0 - up, 2.4));
  float toSun = max(dot(ray, sunDirection), 0.0);
  color += sunColor * (pow(toSun, 420.0) * 1.4 + pow(toSun, 24.0) * 0.12 + pow(toSun, 5.0) * 0.06) * day;
  if (clouds > 0.0 && ray.y > 0.01) {
    vec2 at = ray.xz / (ray.y + 0.12) * 0.9 + vec2(time * 0.004, time * 0.0015);
    float body = fbm(at);
    float cover = smoothstep(1.0 - clouds, 1.18 - clouds * 0.75, body + 0.18);
    // Lit from the sun's side: compare with the cloud a little nearer the sun.
    float lit = clamp(0.62 + (body - fbm(at + sunDirection.xz * 0.16)) * 2.6, 0.0, 1.0);
    vec3 shade = mix(mix(horizon, top, 0.35) * 0.86, mix(vec3(1.0), sunColor, 0.35), lit);
    color = mix(color, mix(horizon * 1.25, shade, day), cover * smoothstep(0.015, 0.2, ray.y) * mix(0.35, 0.92, day));
  }
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // A breath of noise, so the smooth fade doesn't band.
  gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
}`;

/**
 * What every level's light and air have in common: filmic tone mapping that keeps the toys'
 * colours, a proper sky (a fade up from the fog's colour, a sun and drifting clouds) in place of
 * a flat one, and reflections of that sky on the plastic.
 *
 * It follows the level's own fog and sun, so nights, storms and dawns need nothing extra. It has
 * no update to call: the sky brings everything up to date each time it's drawn, for either player.
 */
export class Atmosphere {
  private readonly sky: THREE.Mesh | null = null;
  private readonly uniforms;
  private environment: THREE.Texture | null = null;
  private readonly reflections: number;
  private readonly black = new THREE.Color(0);
  private readonly snowfall: Snowfall | null = null;
  private readonly santa: SantaFlight | null = null;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly sun: THREE.DirectionalLight,
    private readonly look: SkyLook = {},
  ) {
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = look.exposure ?? 1;
    this.reflections = look.reflections ?? 0.42;
    this.uniforms = {
      horizon: { value: scene.fog?.color ?? this.black },
      zenith: { value: new THREE.Color(look.zenith ?? 0x3f7fc8) },
      sunColor: { value: sun.color },
      sunDirection: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
      clouds: { value: look.clouds ?? 0.5 },
      time: lookTime,
    };
    if (!look.airless) {
      const triangle = new THREE.BufferGeometry();
      triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
      this.sky = new THREE.Mesh(
        triangle,
        new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms, depthWrite: false, fog: false }),
      );
      this.sky.name = 'sky';
      this.sky.frustumCulled = false;
      this.sky.renderOrder = 1000; // last of the solid things, so it only fills the gaps; the stars are see-through and come after
      this.sky.onBeforeRender = (_renderer, _scene, camera) => {
        drawnFrom(camera);
        this.follow();
      };
      scene.add(this.sky);
      if (CHRISTMAS) {
        this.snowfall = new Snowfall(scene);
        if (look.santa) this.santa = new SantaFlight(scene, look.santa);
      }
    }
  }

  /** The lighter settings leave out the clouds, and Low the reflections too. */
  setQuality(quality: GraphicsQuality): void {
    this.uniforms.clouds.value = quality === 'low' ? 0 : (this.look.clouds ?? 0.5);
    if (quality !== 'low') this.environment ??= this.bake();
    this.scene.environment = quality === 'low' ? null : this.environment;
    this.snowfall?.setQuality(quality);
    this.follow();
  }

  private follow(): void {
    lookTime.value = performance.now() / 1000;
    this.santa?.update(lookTime.value);
    const { sun, scene } = this;
    this.uniforms.sunDirection.value.copy(sun.position).sub(sun.target.position).normalize();
    if (this.look.airless) {
      scene.environmentIntensity = this.reflections;
      return;
    }
    // The reflections were baked for a bright sky: they dim with the real one.
    const c = scene.fog?.color ?? this.black;
    const light = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    scene.environmentIntensity = this.reflections * Math.min(1, 0.12 + light * 1.5);
  }

  /** A little studio version of the outdoors (bright sky, a soft sun, dark ground) for the plastic to reflect. */
  private bake(): THREE.Texture {
    const studio = new THREE.Scene();
    const at = this.uniforms.sunDirection.value.copy(this.sun.position).sub(this.sun.target.position).normalize();
    const airless = !!this.look.airless;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(50, 32, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: { sun: { value: at.lengthSq() > 0 ? at : new THREE.Vector3(0, 1, 0) }, air: { value: airless ? 0 : 1 } },
        vertexShader: 'varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          uniform vec3 sun;
          uniform float air;
          varying vec3 vAt;
          void main() {
            vec3 d = normalize(vAt);
            vec3 sky = mix(vec3(0.95, 0.98, 1.0), vec3(0.32, 0.52, 0.85), pow(max(d.y, 0.0), 0.6)) * air;
            vec3 ground = mix(vec3(0.34, 0.34, 0.33), vec3(0.2, 0.2, 0.19), -d.y);
            vec3 c = mix(ground, sky, smoothstep(-0.04, 0.06, d.y));
            float s = max(dot(d, sun), 0.0);
            c += vec3(1.0, 0.95, 0.86) * (pow(s, 90.0) * 9.0 + pow(s, 8.0) * 0.5);
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    );
    studio.add(dome);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const texture = pmrem.fromScene(studio, 0.02).texture;
    pmrem.dispose();
    dome.geometry.dispose();
    dome.material.dispose();
    return texture;
  }
}
