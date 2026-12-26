import * as THREE from 'three';
import type { GraphicsQuality } from '../core/Settings';
import { mulberry32 } from '../utils/rng';

/** The noise the clouds are carved from: a cube this many cells along each side, repeating. */
const CELLS = 48;
/**
 * The panorama: all the way round, and from the horizon up to straight overhead. When the sun moves
 * it's redrawn this many strips at a time, one strip a frame.
 */
const SIZES: Record<GraphicsQuality, { width: number; height: number; strips: number }> = {
  high: { width: 6144, height: 1024, strips: 128 },
  balanced: { width: 4096, height: 768, strips: 96 },
  low: { width: 2048, height: 512, strips: 128 },
};
/** The clouds are laid out on a square of sky this wide, which repeats, on a grid of this many points. */
const TILE = 26000;
const GRID = 512;

/** Billows (r), and two sorts of drifting (g and b): a repeating cube of noise. */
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
      out[o] = 1 - Math.min(1, best); // round on top, with creases between, like a cauliflower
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
  const u4 = value(4);
  const u8 = value(8);
  const data = new Uint8Array(CELLS ** 3 * 4);
  for (let i = 0; i < CELLS ** 3; i++) {
    data[i * 4] = Math.round(255 * (w4[i] * 0.6 + w8[i] * 0.28 + w16[i] * 0.12));
    data[i * 4 + 1] = Math.round(255 * (v4[i] * 0.65 + v8[i] * 0.35));
    data[i * 4 + 2] = Math.round(255 * (u4[i] * 0.65 + u8[i] * 0.35));
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.Data3DTexture(data, CELLS, CELLS, CELLS);
  tex.format = THREE.RGBAFormat;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Where the clouds are, and how tall each stands (r, in metres over their flat bases): every one is
 * a heap of round puffs, the big ones in the middle. Also how steep it is there (g: what to multiply
 * a height by to get the distance to the surface), and how big the puffs are (b). More `cover` is
 * more of them, and bigger. Each `sky` is a different lot of them.
 */
function heaps(cover: number, sky: number): THREE.DataTexture {
  const rng = mulberry32(311 + sky * 7919);
  const total = new Float32Array(GRID * GRID);
  const girth = new Float32Array(GRID * GRID);
  const cell = TILE / GRID;
  const puff = (x: number, z: number, r: number, tall: number) => {
    const reach = Math.ceil(r / cell);
    const ci = Math.round(x / cell);
    const cj = Math.round(z / cell);
    for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
      const d = Math.hypot((ci + i) * cell - x, (cj + j) * cell - z) / r;
      if (d >= 1) continue;
      const at = ((cj + j + GRID * 4) % GRID) * GRID + ((ci + i + GRID * 4) % GRID);
      // Added up so that puffs which overlap run together, without a crease.
      total[at] += (tall * Math.sqrt(1 - d * d)) ** 4;
      girth[at] = Math.max(girth[at], r * Math.min(1, (1 - d) * 3));
    }
  };
  const count = Math.round(40 + 420 * cover * cover);
  for (let n = 0; n < count; n++) {
    const x = rng() * TILE;
    const z = rng() * TILE;
    // A few big ones, and a lot of scraps.
    const size = (300 + 1500 * rng() ** 1.9) * (0.75 + cover * 0.6);
    // Leave some blue straight overhead, or it's a lid.
    const off = Math.hypot(((x + TILE / 2) % TILE) - TILE / 2, ((z + TILE / 2) % TILE) - TILE / 2);
    if (cover < 0.75 && off < 1500 + size) continue;
    // A scrap that's nearly overhead is only a smudge, seen from underneath.
    if (off < 3600 && size < 700) continue;
    // Wider than it's tall: a few heads in a row, of different heights, each a heap of puffs.
    const lean = rng() * Math.PI;
    const heads = 1 + Math.floor(size / 330 + rng() * 1.6);
    for (let h = 0; h < heads; h++) {
      const place = heads > 1 ? (h / (heads - 1)) * 2 - 1 : 0;
      const along = place * size * 0.95 + (rng() - 0.5) * size * 0.35;
      const across = (rng() - 0.5) * size * 0.6;
      const wide = (size * (0.5 + rng() * 0.4) * (1 - 0.35 * Math.abs(place))) / (1 + heads * 0.06);
      const cx = x + along * Math.cos(lean) - across * Math.sin(lean);
      const cz = z + along * Math.sin(lean) + across * Math.cos(lean);
      const grown = 0.7 + rng() * 0.85;
      const puffs = 5 + Math.floor(wide / 90);
      for (let k = 0; k < puffs; k++) {
        const a = rng() * Math.PI * 2;
        const out = Math.sqrt(rng()) * wide;
        const r = Math.max(cell * 2.2, wide * (0.62 - 0.34 * (out / wide)) * (0.65 + rng() * 0.6));
        puff(cx + Math.cos(a) * out, cz + Math.sin(a) * out, r, r * grown * (1.25 - 0.5 * (out / wide)));
      }
    }
  }
  const data = new Uint16Array(GRID * GRID * 4);
  const top = total.map((v) => v ** 0.25);
  const topAt = (i: number, j: number) => top[((j + GRID) % GRID) * GRID + ((i + GRID) % GRID)];
  for (let j = 0, o = 0; j < GRID; j++) for (let i = 0; i < GRID; i++, o++) {
    const slope = Math.hypot(topAt(i + 1, j) - topAt(i - 1, j), topAt(i, j + 1) - topAt(i, j - 1)) / (2 * cell);
    data[o * 4] = THREE.DataUtils.toHalfFloat(top[o]);
    data[o * 4 + 1] = THREE.DataUtils.toHalfFloat(1 / Math.hypot(1, slope));
    data[o * 4 + 2] = THREE.DataUtils.toHalfFloat(girth[o]);
  }
  const tex = new THREE.DataTexture(data, GRID, GRID, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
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
uniform sampler2D heaps;
uniform vec3 sun;
varying vec2 vUv;

const float BASE = 1250.0;
const float DEEP = 2600.0;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

/** How thick the cloud is at p, 0 to 1. The closer the look (fine, 0 to 1), the smaller the billows. */
float density(vec3 p, float fine) {
  float high = p.y - BASE;
  if (high < -60.0 || high > DEEP) return 0.0;
  // Pushed about sideways, so that the tops lean and overhang.
  vec4 drift = textureLod(noise, p / 2300.0, 0.0);
  vec3 heap = textureLod(heaps, (p.xz + (drift.gb - 0.5) * 520.0) / ${TILE.toFixed(1)}, 0.0).rgb;
  if (heap.r < 20.0 || heap.r < high) return 0.0;
  float billow = drift.r * 0.3 + textureLod(noise, p.zxy / 1050.0, 0.0).r * 0.34;
  float tiny = 0.5;
  if (fine > 0.0) {
    // (Turned a little each time, or the grid the noise is on shows.)
    vec3 q = vec3(p.x * 0.8 + p.z * 0.6, p.y, p.z * 0.8 - p.x * 0.6);
    billow += mix(0.13, textureLod(noise, q.yzx / 430.0, 0.0).r * 0.22, fine);
    billow += mix(0.085, textureLod(noise, q.xzy / 170.0, 0.0).r * 0.14, fine);
    tiny = textureLod(noise, q / 74.0, 0.0).r;
  } else billow += 0.215;
  // How far inside it p is, in metres, with the creases between the billows cut into it from all sides.
  float carve = 70.0 + heap.b * 0.66;
  // Where it's thin, and in the little scraps, it's torn to shreds you can see through.
  float wisp = 1.0 - smoothstep(140.0, 620.0, heap.r);
  float inside = (heap.r - max(high, 0.0)) * heap.g - (0.82 - billow) * 1.9 * carve + (tiny - 0.55) * 46.0 * fine;
  float under = high + (billow - 0.55) * 260.0 + (tiny - 0.55) * 50.0 * fine - 190.0 * (1.0 - smoothstep(0.0, 420.0, heap.r));
  if (fine > 0.0 && wisp > 0.0) {
    // Drawn out sideways by the wind.
    vec3 w = vec3(p.x * 0.55, p.y * 1.3, p.z);
    float torn = textureLod(noise, w.zyx / 620.0, 0.0).g * 0.5 + textureLod(noise, w.yxz / 210.0, 0.0).b * 0.32 + textureLod(noise, w.xzy / 80.0, 0.0).g * 0.18;
    inside += 40.0 - wisp * smoothstep(0.34, 0.66, torn) * 330.0;
  }
  float soft = mix(mix(60.0, 26.0, fine), 130.0, wisp);
  return smoothstep(0.0, 1.0, min(inside / soft, under / 60.0)) * mix(1.0, 0.55, wisp);
}

/** Whether there might be any cloud about p: the outside of what the billows could come to. */
bool near(vec3 p) {
  float high = p.y - BASE;
  if (high < -120.0 || high > DEEP) return false;
  vec2 drift = textureLod(noise, p / 2300.0, 0.0).gb;
  return textureLod(heaps, (p.xz + (drift - 0.5) * 520.0) / ${TILE.toFixed(1)}, 0.0).r > high;
}

float phase(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.0795775; }

void main() {
  float up = vUv.y * vUv.y * 1.5707963;
  float round = (vUv.x - 0.5) * 6.2831853;
  vec3 ray = vec3(cos(round) * cos(up), sin(up), sin(round) * cos(up));
  gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
  if (ray.y < 0.006) return;
  // The Earth curves away, or the clouds would never come down to the horizon.
  float bend = 0.04;
  float t0 = (BASE - 60.0) / (ray.y + bend);
  float t1 = min((BASE + DEEP) / (ray.y + bend), t0 + 12000.0);
  // Long strides through clear air, and short ones once there's something there.
  float stride = clamp((t1 - t0) / 46.0, 60.0, 230.0);
  float small = clamp(t0 * 0.0024, 14.0, 42.0);
  float jitter = hash(gl_FragCoord.xy);
  float t = t0;
  float through = 1.0;
  float sunlit = 0.0;
  float skylit = 0.0;
  float away = 0.0;
  bool strode = true;
  int careful = 0;
  float toSun = dot(ray, sun);
  // Cloud scatters light so many times over that it's bright from anywhere, with a silver lining towards the sun.
  float bright = 1.0 + phase(toSun, 0.74) * 1.3 + phase(toSun, -0.2) * 1.5;
  vec3 light = normalize(vec3(sun.x, max(sun.y, 0.1), sun.z));
  for (int i = 0; i < 200; i++) {
    if (t > t1) break;
    vec3 p = ray * t;
    p.y = (ray.y + bend) * t;
    float fine = 1.0 - smoothstep(9000.0, 26000.0, t);
    if (careful < 1) {
      if (!near(p)) {
        t += stride;
        strode = true;
        continue;
      }
      // Back to where it could have begun, and on from there with care.
      if (strode) {
        strode = false;
        careful = 7;
        t = max(t0, t - stride * (0.95 - jitter * 0.12));
        continue;
      }
    }
    careful--;
    float d = density(p, max(fine, 0.01));
    if (d > 0.004) {
      float deep = 0.0;
      float reach = 38.0;
      for (int k = 0; k < 6; k++) {
        deep += density(p + light * reach * 1.4, k < 2 ? fine : 0.0) * reach;
        reach *= 1.75;
      }
      float h = clamp((p.y - BASE) / 900.0, 0.0, 1.0);
      // Light that's bounced about inside gets further than light that goes straight (Beer's law, twice over).
      float got = max(exp(-deep * 0.011), exp(-deep * 0.0024) * 0.42) * (1.0 - exp(-d * 9.0) * 0.12);
      float lost = exp(-d * small * 0.021);
      float seen = through * (1.0 - lost);
      sunlit += seen * got * bright;
      skylit += seen * mix(0.5, 1.0, sqrt(h)) * mix(1.0, 0.8, d);
      away += seen * t;
      through *= lost;
      if (through < 0.01) break;
    }
    t += d > 0.0 ? small : small * 1.7;
  }
  float hidden = 1.0 - through;
  if (hidden < 0.004) return;
  if (hidden > 0.985) hidden = 1.0;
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
  private size = SIZES.high;

  constructor(private readonly renderer: THREE.WebGLRenderer, cover: number, sky = 0) {
    const { width, height } = this.size;
    this.targets = [0, 1].map(
      () => new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping }),
    );
    this.material = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: MARCH,
      uniforms: { noise: { value: noiseCube() }, sun: { value: new THREE.Vector3(0, 1, 0) }, heaps: { value: heaps(cover, sky) } },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(triangle, this.material);
    this.quad.frustumCulled = false;
  }

  setQuality(quality: GraphicsQuality): void {
    if (this.size === SIZES[quality]) return;
    this.size = SIZES[quality];
    for (const t of this.targets) t.setSize(this.size.width, this.size.height);
    // (Drawn afresh, all at once, before the next frame.)
    this.map.value = null;
    this.strip = -1;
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
    const { width, height, strips } = this.size;
    const { renderer } = this;
    const was = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    to.scissorTest = true;
    // The first time there's nothing to show meanwhile, so it's all of it at once (though still in strips: one big job could trip a slow graphics card's watchdog).
    do {
      to.scissor.set(0, Math.floor((this.strip * height) / strips), width, Math.ceil(height / strips) + 1);
      renderer.setRenderTarget(to);
      renderer.render(this.quad, this.flat);
      this.strip++;
    } while (!this.map.value && this.strip < strips);
    renderer.setRenderTarget(was);
    renderer.autoClear = autoClear;
    if (this.strip < strips) return;
    this.strip = -1;
    this.shown = 1 - this.shown;
    this.map.value = to.texture;
  }
}
