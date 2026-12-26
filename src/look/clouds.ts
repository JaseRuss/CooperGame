import * as THREE from 'three';
import { mulberry32 } from '../utils/rng';

/** The noise the clouds are carved from: a cube this many cells along each side, repeating. */
const CELLS = 48;
/** The panorama: all the way round, and from the horizon up to straight overhead. */
const WIDTH = 2560;
const HEIGHT = 640;
/** When the sun moves, the panorama is redrawn this many strips at a time, one strip a frame. */
const STRIPS = 40;

/** Billows (r) and wisps (g): a repeating cube of Perlin-Worley noise, after Schneider's clouds for Horizon Zero Dawn. */
function noiseCube(): THREE.Data3DTexture {
  const rng = mulberry32(4242);
  const worley = (grid: number): Float32Array => {
    const points = new Float32Array(grid ** 3 * 3).map(() => rng());
    const out = new Float32Array(CELLS ** 3);
    const scale = grid / CELLS;
    let o = 0;
    for (let z = 0; z < CELLS; z++) for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++, o++) {
      const px = x * scale;
      const py = y * scale;
      const pz = z * scale;
      const cx = Math.floor(px);
      const cy = Math.floor(py);
      const cz = Math.floor(pz);
      let best = 9;
      for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const c = (((cz + k + grid) % grid) * grid + ((cy + j + grid) % grid)) * grid + ((cx + i + grid) % grid);
        const dx = cx + i + points[c * 3] - px;
        const dy = cy + j + points[c * 3 + 1] - py;
        const dz = cz + k + points[c * 3 + 2] - pz;
        best = Math.min(best, dx * dx + dy * dy + dz * dz);
      }
      out[o] = 1 - Math.min(1, Math.sqrt(best));
    }
    return out;
  };
  const value = (grid: number): Float32Array => {
    const corners = new Float32Array(grid ** 3).map(() => rng());
    const at = (x: number, y: number, z: number) => corners[((z % grid) * grid + (y % grid)) * grid + (x % grid)];
    const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const out = new Float32Array(CELLS ** 3);
    let o = 0;
    for (let z = 0; z < CELLS; z++) for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++, o++) {
      const p = [x, y, z].map((v) => (v * grid) / CELLS);
      const [i, j, k] = p.map(Math.floor);
      const [u, v, w] = p.map((n) => fade(n - Math.floor(n)));
      out[o] = lerp(
        lerp(lerp(at(i, j, k), at(i + 1, j, k), u), lerp(at(i, j + 1, k), at(i + 1, j + 1, k), u), v),
        lerp(lerp(at(i, j, k + 1), at(i + 1, j, k + 1), u), lerp(at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1), u), v),
        w,
      );
    }
    return out;
  };
  const w4 = worley(4);
  const w8 = worley(8);
  const w16 = worley(16);
  const v4 = value(4);
  const v8 = value(8);
  const v16 = value(16);
  const data = new Uint8Array(CELLS ** 3 * 4);
  for (let i = 0; i < CELLS ** 3; i++) {
    const smooth = v4[i] * 0.55 + v8[i] * 0.3 + v16[i] * 0.15;
    const billow = w4[i] * 0.6 + w8[i] * 0.27 + w16[i] * 0.13;
    data[i * 4] = Math.round(255 * Math.min(1, Math.max(0, billow * 0.62 + smooth * 0.5 - 0.06)));
    data[i * 4 + 1] = Math.round(255 * (w8[i] * 0.62 + w16[i] * 0.38));
    data[i * 4 + 2] = Math.round(255 * smooth);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.Data3DTexture(data, CELLS, CELLS, CELLS);
  tex.format = THREE.RGBAFormat;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Where on the panorama a direction is. More of it is spent near the horizon, where people look. */
export const PANORAMA_GLSL = /* glsl */ `
vec2 panoramaAt(vec3 ray) {
  return vec2(atan(ray.z, ray.x) / 6.2831853 + 0.5, sqrt(clamp(asin(clamp(ray.y, 0.0, 1.0)) / 1.5707963, 0.0, 1.0)));
}
`;

/**
 * Marches through a slab of cloud. What's kept isn't a colour but how much sunlight (r) and sky
 * light (g) comes off it towards us, how far off it is (b), and how much of the sky it hides (a), so
 * the same clouds can be lit for noon, dusk or moonlight.
 */
const MARCH = /* glsl */ `
precision highp sampler3D;
uniform sampler3D noise;
uniform vec3 sun;
uniform float cover;
varying vec2 vUv;

const float BASE = 1300.0;
const float TOP = 3300.0;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

float density(vec3 p, float fine) {
  float h = clamp((p.y - BASE) / (TOP - BASE), 0.0, 1.0);
  // Where there's cloud at all, and how tall it stands there.
  float where = textureLod(noise, vec3(p.x, 900.0, p.z) / 15000.0, 0.0).b * 0.55 + textureLod(noise, vec3(p.z, 400.0, p.x) / 6100.0, 0.0).r * 0.45;
  float patchy = clamp((where - mix(0.7, 0.28, cover)) / 0.3, 0.0, 1.0);
  if (patchy <= 0.0) return 0.0;
  // Flat underneath, and rounded on top.
  float shape = smoothstep(0.0, 0.07, h) * (1.0 - smoothstep(patchy * 0.75, patchy * 0.95 + 0.12, h));
  float body = textureLod(noise, p / 3600.0, 0.0).r * 0.72 + textureLod(noise, p.zxy / 1300.0, 0.0).r * 0.28;
  float d = clamp(body - (1.0 - shape * mix(0.62, 0.8, patchy)), 0.0, 1.0) * 3.2;
  if (d <= 0.0 || fine < 0.5) return d;
  // Worn away at the edges: wisps underneath, billows on top.
  float wear = textureLod(noise, p / 520.0, 0.0).g * 0.7 + textureLod(noise, p.yzx / 190.0, 0.0).g * 0.3;
  return clamp(d - mix(wear, 1.0 - wear, clamp(h * 3.0, 0.0, 1.0)) * 0.42 * (1.0 - min(d * 0.7, 0.8)), 0.0, 1.0);
}

float phase(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.0795775; }

void main() {
  float up = vUv.y * vUv.y * 1.5707963;
  float round = (vUv.x - 0.5) * 6.2831853;
  vec3 ray = vec3(cos(round) * cos(up), sin(up), sin(round) * cos(up));
  gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
  if (ray.y < 0.012) return;
  // The Earth curves away, or the clouds would never come down to the horizon.
  float bend = 0.045;
  float t0 = BASE / (ray.y + bend);
  float t1 = min(TOP / (ray.y + bend), t0 + 9000.0);
  const int STEPS = 56;
  float dt = (t1 - t0) / float(STEPS);
  float t = t0 + dt * hash(gl_FragCoord.xy);
  float through = 1.0;
  float sunlit = 0.0;
  float skylit = 0.0;
  float away = 0.0;
  float toSun = dot(ray, sun);
  // Cloud scatters light so many times over that it's bright from anywhere, with a silver lining towards the sun.
  float bright = 0.78 + phase(toSun, 0.74) * 1.5 + phase(toSun, -0.2) * 1.6;
  vec3 light = normalize(vec3(sun.x, max(sun.y, 0.1), sun.z));
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ray * t;
    p.y = (ray.y + bend) * t;
    float d = density(p, 1.0);
    if (d > 0.002) {
      float deep = 0.0;
      float reach = 70.0;
      for (int k = 0; k < 5; k++) {
        deep += density(p + light * reach, k < 2 ? 1.0 : 0.0) * reach;
        reach *= 1.85;
      }
      float h = (p.y - BASE) / (TOP - BASE);
      // Light that's bounced about inside gets further than light that goes straight (Beer's law, twice over).
      float got = max(exp(-deep * 0.0075), exp(-deep * 0.0019) * 0.5) * (1.0 - exp(-d * 14.0) * 0.4);
      float lost = exp(-d * dt * 0.012);
      float seen = through * (1.0 - lost);
      sunlit += seen * got * bright;
      skylit += seen * mix(0.42, 1.0, smoothstep(0.0, 0.5, h)) * mix(1.0, 0.72, d);
      away += seen * t;
      through *= lost;
      if (through < 0.01) break;
    }
    t += dt;
  }
  float hidden = 1.0 - through;
  if (hidden < 0.002) return;
  // Kept multiplied by how much is hidden, so that the edges blend properly.
  gl_FragColor = vec4(min(sunlit * 0.5, 1.0), min(skylit, 1.0), min(away / 40000.0, 1.0), hidden);
}`;

/** Draws a sky full of clouds to a panorama, and again a strip at a time when the sun has moved. */
export class Clouds {
  /** What the sky reads. */
  readonly map = { value: null as THREE.Texture | null };
  private readonly targets: THREE.WebGLRenderTarget[];
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly drawnFor = new THREE.Vector3(0, -2, 0);
  private shown = 0;
  private strip = -1;

  constructor(private readonly renderer: THREE.WebGLRenderer, cover: number) {
    this.targets = [0, 1].map(
      () => new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping }),
    );
    this.material = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: MARCH,
      uniforms: { noise: { value: noiseCube() }, sun: { value: new THREE.Vector3(0, 1, 0) }, cover: { value: cover } },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(triangle, this.material);
    this.quad.frustumCulled = false;
  }

  /** Keeps the clouds lit from where the sun is. Not during a render: it draws. */
  update(sun: THREE.Vector3): void {
    if (this.strip < 0) {
      if (this.drawnFor.dot(sun) > 0.9985 && this.map.value) return; // within about 3 degrees
      this.drawnFor.copy(sun);
      this.material.uniforms.sun.value.copy(sun);
      this.strip = 0;
    }
    const to = this.targets[1 - this.shown];
    const first = !this.map.value;
    const { renderer } = this;
    const was = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    to.scissorTest = !first;
    if (!first) to.scissor.set(0, Math.floor((this.strip * HEIGHT) / STRIPS), WIDTH, Math.ceil(HEIGHT / STRIPS) + 1);
    renderer.setRenderTarget(to);
    renderer.render(this.quad, this.flat);
    renderer.setRenderTarget(was);
    renderer.autoClear = autoClear;
    this.strip = first ? STRIPS : this.strip + 1;
    if (this.strip < STRIPS) return;
    this.strip = -1;
    this.shown = 1 - this.shown;
    this.map.value = to.texture;
  }
}
