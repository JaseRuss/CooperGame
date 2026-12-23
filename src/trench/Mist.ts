import * as THREE from 'three';
import { lookTime } from '../look/shader';
import { mulberry32 } from '../utils/rng';
import { FRONT, X_HALF, levelAt } from './Plan';

/** The mist lies between the lines: this far either side of the middle. */
const EDGE = FRONT - 3;
/** Roughly the level of the ground out there. */
const BASE = -0.4;
/** Banks of it drifting about. */
const BANKS = 70;

/**
 * What the shaders are told: how thick the mist is at ground level (per metre), how fast it thins
 * out with height, where the ground is and the time. It's a plain object on purpose: three.js
 * copies a material's uniforms one by one when it's first drawn, and leaves an object like this one
 * shared, so changing it here changes it for everything.
 */
const mist = { thick: 0, thin: 0.5, base: BASE, time: 0 };

let installed = false;
/**
 * Adds the mist to three's own fog, for every material that has fog. Called before anything is
 * drawn, and only on this level (each level is a page of its own).
 *
 * Mist that gets thinner with height has an exact answer for how much of it lies between the eye
 * and whatever's being looked at, so there's nothing to march through: it costs about the same as
 * the plain fog. Standing on a fire step you look out over the top of it; down in it, you can't
 * see far.
 */
function install(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
  chunk.fog_pars_vertex += `
#ifdef USE_FOG
  varying vec3 vMistAt;
#endif
`;
  chunk.fog_vertex += `
#ifdef USE_FOG
  vMistAt = cameraPosition + (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
#endif
`;
  chunk.fog_pars_fragment += `
#ifdef USE_FOG
  varying vec3 vMistAt;
  struct Mist { float thick; float thin; float base; float time; };
  uniform Mist mist;
  float mistHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float mistNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = p - i;
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mistHash(i), mistHash(i + vec2(1.0, 0.0)), f.x), mix(mistHash(i + vec2(0.0, 1.0)), mistHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  /** How much of the light from vMistAt is lost in the mist on the way here. */
  float mistAmount() {
    if (mist.thick <= 0.0) return 0.0;
    vec3 ray = vMistAt - cameraPosition;
    float far = length(ray);
    // The part of the way that's between the lines.
    float dz = abs(ray.z) < 0.001 ? 0.001 : ray.z;
    float a = (-${EDGE.toFixed(1)} - cameraPosition.z) / dz;
    float b = (${EDGE.toFixed(1)} - cameraPosition.z) / dz;
    float t0 = clamp(min(a, b), 0.0, 1.0);
    float t1 = clamp(max(a, b), 0.0, 1.0);
    if (t1 <= t0) return 0.0;
    float y0 = max((cameraPosition.y + ray.y * t0 - mist.base) * mist.thin, -1.0);
    float y1 = max((cameraPosition.y + ray.y * t1 - mist.base) * mist.thin, -1.0);
    float fall = y1 - y0;
    float mean = abs(fall) < 0.01 ? exp(-0.5 * (y0 + y1)) : (exp(-y0) - exp(-y1)) / fall;
    // Thicker in some places than others, and drifting along the line.
    vec2 at = mix(vMistAt.xz, cameraPosition.xz + ray.xz * mix(t0, t1, 0.5), 0.35) * 0.045 + vec2(mist.time * 0.035, mist.time * 0.012);
    float patchy = 0.55 + 0.9 * (0.65 * mistNoise(at) + 0.35 * mistNoise(at * 2.7 + 5.0));
    return min(0.96, 1.0 - exp(-mist.thick * patchy * mean * far * (t1 - t0)));
  }
#endif
`;
  chunk.fog_fragment += `
#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * 1.12 + 0.015, mistAmount());
#endif
`;
  for (const shader of Object.values(THREE.ShaderLib)) if (shader.uniforms.fogColor) shader.uniforms.mist = { value: mist };
}

/**
 * The mist over no man's land. There's always some lying in the shell holes; at the whistle our
 * guns add a smoke screen to it, and it closes in until you can only see across a hole or two.
 */
export class Mist {
  /** 0: a thin morning mist you can shoot across. 1: a smoke screen on top. */
  private amount = 0;
  private readonly banks: THREE.Mesh;
  private readonly uniforms;

  constructor(scene: THREE.Scene) {
    install();
    const rng = mulberry32(77);
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    const at = new Float32Array(BANKS * 4);
    for (let i = 0; i < BANKS; i++) {
      const x = (rng() * 2 - 1) * (X_HALF + 12);
      const z = (rng() * 2 - 1) * (EDGE - 6);
      at.set([x, levelAt(x, z) - 0.2 + rng() * 1.1, z, rng()], i * 4);
    }
    geo.setAttribute('at', new THREE.InstancedBufferAttribute(at, 4));
    this.uniforms = { time: lookTime, tint: { value: scene.fog?.color ?? new THREE.Color(0xffffff) }, strength: { value: 0 } };
    this.banks = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: this.uniforms,
        vertexShader: /* glsl */ `
          attribute vec4 at; // where it is, and a random number
          uniform float time;
          varying vec2 vUv;
          varying float vShow;
          varying float vSeed;
          void main() {
            vUv = uv;
            vSeed = at.w;
            vec3 mid = at.xyz;
            // Drifting along the line, round and round.
            mid.x = mod(mid.x + time * (0.35 + at.w * 0.5) + ${(X_HALF + 12).toFixed(1)}, ${((X_HALF + 12) * 2).toFixed(1)}) - ${(X_HALF + 12).toFixed(1)};
            vec2 size = vec2(15.0 + at.w * 12.0, 3.2 + fract(at.w * 7.0) * 2.6);
            vec2 away = mid.xz - cameraPosition.xz;
            float d = max(length(away), 0.01);
            vec2 across = vec2(-away.y, away.x) / d;
            vec3 p = mid + vec3(across.x, 0.0, across.y) * position.x * size.x + vec3(0.0, (position.y + 0.42) * size.y, 0.0);
            // Gone before you walk into it, and before the far edge.
            vShow = smoothstep(3.0, 13.0, d) * (1.0 - smoothstep(70.0, 125.0, d)) * smoothstep(${(X_HALF + 12).toFixed(1)}, ${(X_HALF - 6).toFixed(1)}, abs(mid.x));
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 tint;
          uniform float strength;
          uniform float time;
          varying vec2 vUv;
          varying float vShow;
          varying float vSeed;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 4375.85); }
          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
          }
          void main() {
            vec2 c = (vUv - 0.5) * 2.0;
            float soft = max(0.0, 1.0 - dot(c, c));
            float wisps = noise(vUv * vec2(5.0, 2.2) + vec2(vSeed * 30.0 + time * 0.06, time * 0.03)) * 0.65 + noise(vUv * vec2(11.0, 5.0) - vec2(time * 0.05, vSeed * 9.0)) * 0.35;
            float a = soft * soft * smoothstep(0.2, 0.85, wisps) * vShow * strength;
            if (a < 0.004) discard;
            gl_FragColor = vec4(tint * 1.16 + 0.02, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.banks.frustumCulled = false;
    this.banks.renderOrder = 3;
    scene.add(this.banks);
    this.update(0, 0);
  }

  /** How far anyone can make out a man in it, in metres. */
  get sight(): number {
    return THREE.MathUtils.lerp(150, 44, this.amount);
  }

  /** Rolls it in (or away) toward `want`. */
  update(dt: number, want: number): void {
    this.amount += THREE.MathUtils.clamp(want - this.amount, -dt / 14, dt / 7);
    const k = this.amount;
    mist.thick = THREE.MathUtils.lerp(0.0105, 0.05, k);
    mist.thin = 1 / THREE.MathUtils.lerp(1.5, 2.9, k);
    mist.time = lookTime.value;
    this.uniforms.strength.value = THREE.MathUtils.lerp(0.4, 0.62, k);
  }
}
