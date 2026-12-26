import * as THREE from 'three';
import { mulberry32 } from '../utils/rng';

/**
 * Close-up ground, photographed from straight above: turf (thousands of blades of grass), mud
 * (clods and hollows), grit (earth with stones in it) and litter (a jungle floor's dead leaves).
 * Each is modelled and drawn once as the level starts, and every ground is textured with them.
 * The last is a rough pasture from higher up, some twenty metres of it: tussocks, the dark between
 * them, and drifts of dry stalks, for grass too far off to see the blades of.
 */
export const SOILS = ['turf', 'mud', 'grit', 'litter', 'sward'] as const;
export type Soil = (typeof SOILS)[number];
const SIZE = 1024;

/** `look`: colour against the average (0.5 is no change), and height. `shape`: which way it leans (rg), how shut in it is (b), and how wet (a). */
export const soil = { look: null as THREE.Texture | null, shape: null as THREE.Texture | null };

const NOISE = /* glsl */ `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/** Smooth noise that repeats every n cells. */
float lump(vec2 uv, float n) {
  vec2 p = uv * n;
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define AT(a, b) hash(mod(i + vec2(a, b), n) + n * 7.13)
  return mix(mix(AT(0.0, 0.0), AT(1.0, 0.0), f.x), mix(AT(0.0, 1.0), AT(1.0, 1.0), f.x), f.y);
}
/** Cells: how far to the nearest point, and to the next. */
vec2 cells(vec2 uv, float n) {
  vec2 p = uv * n;
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 d = vec2(9.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 c = mod(i + g, n) + n * 3.71;
    float r = length(g + vec2(hash(c), hash(c + 91.7)) - f);
    d = r < d.x ? vec2(r, d.x) : vec2(d.x, min(d.y, r));
  }
  return d;
}
float fbm(vec2 uv, float n) { return lump(uv, n) * 0.5 + lump(uv, n * 2.0) * 0.26 + lump(uv, n * 4.0) * 0.14 + lump(uv, n * 8.0) * 0.1; }
`;

/** What's under the blades, stones and leaves: colour (linear) and height, over a tile that joins up with itself. */
const BEDS: Record<Soil, string> = {
  turf: 'float h = fbm(uv, 9.0); color = mix(vec3(0.045, 0.05, 0.02), vec3(0.10, 0.10, 0.045), h); height = h * 0.12;',
  mud: `
    // Trodden and rained on: soft lumps, slumped hollows with water in them, and a crumbly skin.
    float broad = fbm(uv, 5.0);
    float a = abs(lump(uv + broad * 0.05, 17.0) * 2.0 - 1.0);
    float b = abs(lump(uv + broad * 0.03, 39.0) * 2.0 - 1.0);
    float churn = sqrt(a) * 0.6 + sqrt(b) * 0.4;
    float crumbs = lump(uv, 120.0) * 0.55 + lump(uv, 230.0) * 0.45;
    float slump = smoothstep(0.34, 0.6, broad);
    height = broad * 0.42 + churn * 0.16 * slump + crumbs * 0.06 * (0.4 + slump);
    wet = 1.0 - smoothstep(0.13, 0.25, height);
    height = max(height, 0.14);
    color = mix(vec3(0.115, 0.085, 0.055), vec3(0.235, 0.18, 0.12), smoothstep(0.1, 0.5, height) * 0.75 + crumbs * 0.3) * mix(1.0, 0.62, wet);`,
  grit: `
    float h = fbm(uv, 7.0);
    float fine = lump(uv, 190.0) * 0.6 + lump(uv, 95.0) * 0.4;
    height = h * 0.3 + fine * 0.07;
    color = mix(vec3(0.21, 0.165, 0.115), vec3(0.33, 0.27, 0.19), h * 0.65 + fine * 0.4);`,
  litter: `
    float h = fbm(uv, 8.0);
    height = h * 0.25;
    float moss = smoothstep(0.5, 0.68, fbm(uv + 0.31, 5.0));
    float tuft = lump(uv, 150.0);
    color = mix(mix(vec3(0.05, 0.036, 0.022), vec3(0.11, 0.08, 0.05), h + tuft * 0.2), vec3(0.075, 0.105, 0.03) * (0.7 + tuft * 0.7), moss);
    height += moss * (0.1 + tuft * 0.08);`,
  sward: `
    float h = fbm(uv, 24.0);
    float close = lump(uv, 160.0) * 0.6 + lump(uv, 300.0) * 0.4;
    color = mix(vec3(0.062, 0.082, 0.022), vec3(0.115, 0.145, 0.04), h * 0.7 + close * 0.45);
    height = h * 0.08 + close * 0.03;`,
};

/** Lots of one little thing, scattered over the tile. */
interface Scatter {
  geometry: THREE.BufferGeometry;
  count: number;
  place(m: THREE.Matrix4, c: THREE.Color, rng: () => number, i: number, n: number): void;
}

/** One blade lying outwards from its root: along x, `z` is up. Its length is 1, and its foot is darker than its tip. */
function blade(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos: number[] = [];
  const shade: number[] = [];
  const index: number[] = [];
  const N = 4;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const w = 0.5 * (1 - Math.pow(t, 2.2));
    pos.push(Math.pow(t, 1.25) * 0.86, -w, t - 0.52 * t * t, Math.pow(t, 1.25) * 0.86, w, t - 0.52 * t * t + 0.06);
    shade.push(0.2 + 0.9 * t, 0.3 + 1.05 * t);
    if (i < N) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  g.setIndex(index);
  return g;
}

/** A stone; with `crumbly`, a clod of earth. */
function pebble(crumbly = 0): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, crumbly ? 3 : 2);
  const pos = g.attributes.position;
  const rng = mulberry32(3);
  const lumps = Array.from({ length: 5 }, () => new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize());
  const p = new THREE.Vector3();
  const shade: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    // Knocked flat on a few sides, as stones are.
    let r = 1;
    for (const l of lumps) r = Math.min(r, 0.8 / Math.max(0.6, p.dot(l)));
    if (crumbly) r *= 1 + crumbly * (Math.sin(p.x * 7 + p.y * 3) * Math.sin(p.y * 8 - p.z * 4) * Math.sin(p.z * 6 + p.x * 5) + 0.4 * Math.sin(p.x * 17) * Math.sin(p.y * 19) * Math.sin(p.z * 15));
    pos.setXYZ(i, p.x * r, p.y * r, p.z * r);
    shade.push(0.75 + 0.35 * Math.max(0, p.z));
  }
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  return g;
}

/** A dead leaf, curled up a bit at its edges, with a rib. */
function leaf(): THREE.BufferGeometry {
  const pos: number[] = [];
  const shade: number[] = [];
  const index: number[] = [];
  const N = 7;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const w = 0.24 * Math.sin(Math.PI * Math.pow(t, 0.8)) + 0.004;
    const lift = 0.1 * Math.sin(t * 5) + 0.12 * t * t;
    pos.push(t - 0.5, -w, lift + w * 0.5, t - 0.5, 0, lift, t - 0.5, w, lift + w * 0.35);
    shade.push(1.08, 0.72, 0.94);
    if (i < N) for (const k of [0, 1]) {
      const a = i * 3 + k;
      index.push(a, a + 1, a + 3, a + 3, a + 1, a + 4);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  g.setIndex(index);
  return g;
}

/** A tussock from above: blades spilling out all round from a dark heart. About 1 across. */
function tussock(blades: number, seed: number): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const pos: number[] = [];
  const shade: number[] = [];
  const index: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = rng() * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const from = rng() * 0.16;
    const long = 0.24 + rng() * 0.26;
    const wide = 0.022 + rng() * 0.02;
    const tall = 0.75 + rng() * 0.5;
    const tone = 0.75 + rng() * 0.55;
    const first = pos.length / 3;
    for (const [t, w, z] of [[0, 0.7, 0.55], [0.5, 1, 1], [1, 0, 0.62]]) {
      const r = from + long * t;
      for (const k of w ? [-1, 1] : [0]) {
        pos.push(c * r - s * w * wide * k, s * r + c * w * wide * k, z * tall);
        shade.push(tone * (0.42 + 0.75 * t));
      }
    }
    index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3, first + 2, first + 3, first + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  g.setIndex(index);
  return g;
}
/** Where things gather in drifts on a tile that joins up with itself: about -1 to 1. */
const drift = (x: number, y: number, k: number): number => Math.sin((x + 0.13 * Math.sin(y * Math.PI * 4 + k)) * Math.PI * 4 + k) * Math.sin((y + 0.11 * Math.sin(x * Math.PI * 6 + k * 2)) * Math.PI * 4 + k * 3) * 0.6 + Math.sin(x * Math.PI * 10 + k * 5 + Math.sin(y * Math.PI * 6)) * Math.sin(y * Math.PI * 12 + k) * 0.4;

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const SCATTER: Partial<Record<Soil, () => Scatter[]>> = {
  turf: () => [
    {
      geometry: blade(),
      count: 30000,
      place(m, c, rng, i, n) {
        const long = 0.03 + rng() * 0.045;
        _e.set((rng() - 0.5) * 0.9, 0, rng() * Math.PI * 2, 'ZYX');
        m.compose(_p.set(rng(), rng(), 0.02 + (i / n) * 0.06), _q.setFromEuler(_e), _s.set(long, 0.0024 + rng() * 0.0022, long * (0.7 + rng())));
        const dry = rng() < 0.1;
        // Lower ones are in the shade of the rest.
        c.setHSL(dry ? 0.13 + rng() * 0.03 : 0.2 + rng() * 0.07, dry ? 0.42 : 0.5 + rng() * 0.16, (dry ? 0.3 : 0.15 + rng() * 0.1) * (0.6 + (0.6 * i) / n));
      },
    },
  ],
  grit: () => [
    {
      geometry: pebble(),
      count: 3400,
      place(m, c, rng) {
        const r = 0.0016 + 0.0135 * Math.pow(rng(), 5);
        _e.set(rng() * 6.3, rng() * 6.3, rng() * 6.3);
        m.compose(_p.set(rng(), rng(), 0.012 + r * 0.25), _q.setFromEuler(_e), _s.set(r * (0.9 + rng() * 0.5), r, r * 0.75));
        c.setHSL(0.07 + rng() * 0.05, 0.08 + rng() * 0.2, 0.22 + rng() * 0.28);
      },
    },
  ],
  mud: () => [
    {
      // Clods.
      geometry: pebble(0.55),
      count: 3000,
      place(m, c, rng) {
        const r = 0.002 + 0.017 * Math.pow(rng(), 3.4);
        _e.set(rng() * 6.3, rng() * 6.3, rng() * 6.3);
        // They lie in drifts, not all over.
        const x = rng();
        const y = rng();
        const drift = Math.sin(x * 12.566 + 1) * Math.sin(y * 12.566 + x * 6.283) > 0 ? 1 : 0.5;
        m.compose(_p.set(x, y, 0.036 + r * 0.3), _q.setFromEuler(_e), _s.set(r * drift * (0.8 + rng() * 0.8), r * drift, r * drift * 0.8));
        const stone = rng() < 0.06;
        c.setHSL(0.075 + rng() * 0.015, stone ? 0.08 : 0.34, stone ? 0.3 + rng() * 0.15 : 0.13 + rng() * 0.09);
      },
    },
    {
      // Trampled straw and roots.
      geometry: blade(),
      count: 260,
      place(m, c, rng) {
        const long = 0.02 + rng() * 0.05;
        _e.set((rng() - 0.5) * 0.6, 0, rng() * 6.3, 'ZYX');
        m.compose(_p.set(rng(), rng(), 0.045), _q.setFromEuler(_e), _s.set(long, 0.0025, long * 0.35));
        c.setHSL(0.11, 0.35, 0.16 + rng() * 0.16);
      },
    },
  ],
  litter: () => [
    {
      geometry: leaf(),
      count: 2300,
      place(m, c, rng, i, n) {
        const long = 0.02 + rng() * 0.045;
        _e.set((rng() - 0.5) * 0.7, (rng() - 0.5) * 0.5, rng() * 6.3, 'ZYX');
        m.compose(_p.set(rng(), rng(), 0.03 + (i / n) * 0.05), _q.setFromEuler(_e), _s.set(long, long * (0.8 + rng() * 0.6), long));
        const fresh = rng() < 0.1;
        c.setHSL(fresh ? 0.22 : 0.055 + rng() * 0.05, 0.3 + rng() * 0.3, (0.11 + rng() * 0.17) * (0.5 + (0.6 * i) / n));
      },
    },
    {
      geometry: blade(),
      count: 1500,
      place(m, c, rng) {
        const long = 0.03 + rng() * 0.04;
        _e.set((rng() - 0.5) * 0.9, 0, rng() * 6.3, 'ZYX');
        m.compose(_p.set(rng(), rng(), 0.05), _q.setFromEuler(_e), _s.set(long, 0.003 + rng() * 0.003, long));
        c.setHSL(0.22 + rng() * 0.07, 0.5, 0.1 + rng() * 0.1);
      },
    },
  ],
};

/** Tussocks of one kind on the pasture's tile: how many, how big (in tiles), and their colour. */
const tufts = (count: number, blades: number, from: number, to: number, where: (x: number, y: number) => number, tint: (rng: () => number, c: THREE.Color) => void): Scatter => ({
  geometry: tussock(blades, count),
  count,
  place(m, c, rng) {
    let [x, y] = [rng(), rng()];
    // Kept where they like it (they'd rather be somewhere wrong than nowhere, after a few goes).
    for (let go = 0; go < 6 && rng() > where(x, y); go++) [x, y] = [rng(), rng()];
    const r = from + (to - from) * rng() ** 2;
    _e.set(0, 0, rng() * 6.3);
    m.compose(_p.set(x, y, 0), _q.setFromEuler(_e), _s.set(r * (0.8 + rng() * 0.5), r, r * 0.5));
    tint(rng, c);
  },
});
SCATTER.sward = () => [
  tufts(9000, 11, 0.012, 0.024, () => 1, (rng, c) => c.setHSL(0.2 + rng() * 0.06, 0.52 + rng() * 0.14, 0.15 + rng() * 0.09)),
  // The rank ones that nothing grazes, and the drifts of bleached stalks.
  tufts(1500, 22, 0.02, 0.05, (x, y) => (drift(x, y, 1) > 0.12 ? 1 : 0.12), (rng, c) => c.setHSL(0.2 + rng() * 0.07, 0.46, 0.12 + rng() * 0.09)),
  tufts(2600, 9, 0.014, 0.034, (x, y) => (drift(x, y, 2.4) > 0.2 ? 1 : 0.06), (rng, c) => c.setHSL(0.125 + rng() * 0.04, 0.36, 0.26 + rng() * 0.16)),
];

const TRIANGLE = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const FLAT = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.9999, 1.0); }';
/** How tall the things on a tile may stand, in tile widths. */
const TALL = 0.14;

/** Models and photographs every soil. Called as a level starts, before anything's drawn. */
export function makeSoil(renderer: THREE.WebGLRenderer): void {
  if (soil.look) return;
  const mips = { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8 } as const;
  const look = new THREE.WebGLArrayRenderTarget(SIZE, SIZE, SOILS.length, mips);
  const shape = new THREE.WebGLArrayRenderTarget(SIZE, SIZE, SOILS.length, mips);
  const plate = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType, samples: 4, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  const wetPlate = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false });
  const was = renderer.getRenderTarget();
  const autoClear = renderer.autoClear;
  renderer.autoClear = false;
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(TRIANGLE);
  quad.frustumCulled = false;
  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, to: THREE.WebGLRenderTarget | THREE.WebGLArrayRenderTarget, layer = 0) => {
    quad.material = new THREE.ShaderMaterial({ vertexShader: FLAT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    renderer.setRenderTarget(to as THREE.WebGLRenderTarget, layer);
    renderer.render(quad, flat);
    quad.material.dispose();
  };
  const above = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);

  SOILS.forEach((name, layer) => {
    const bed = (out: string) => `varying vec2 vUv; ${NOISE} void main() { vec2 uv = vUv; vec3 color; float height; float wet = 0.0; ${BEDS[name]} ${out} }`;
    renderer.setRenderTarget(plate);
    renderer.clear();
    pass(bed(`gl_FragColor = vec4(color, height * ${TALL.toFixed(3)});`), {}, plate);
    pass(bed('gl_FragColor = vec4(wet);'), {}, wetPlate);
    const rng = mulberry32(77 + layer);
    for (const s of SCATTER[name]?.() ?? []) {
      const mat = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        vertexShader: 'attribute float shade; varying vec3 vC; varying float vH; void main() { vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.0); vC = instanceColor * shade; vH = p.z; gl_Position = projectionMatrix * viewMatrix * p; }',
        fragmentShader: 'varying vec3 vC; varying float vH; void main() { gl_FragColor = vec4(vC, vH); }',
      });
      const many = new THREE.InstancedMesh(s.geometry, mat, s.count);
      many.frustumCulled = false;
      const m = new THREE.Matrix4();
      const c = new THREE.Color();
      for (let i = 0; i < s.count; i++) {
        s.place(m, c, rng, i, s.count);
        many.setMatrixAt(i, m);
        many.setColorAt(i, c);
      }
      // Drawn again off every side, so that what hangs over one edge comes back in at the other.
      renderer.setRenderTarget(plate);
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) {
        many.position.set(x, y, 0);
        renderer.render(many, above);
      }
      many.dispose();
      mat.dispose();
      s.geometry.dispose();
    }
    const from = { plate: { value: plate.texture }, wetness: { value: wetPlate.texture }, px: { value: 1 / SIZE } };
    // The colour, against the tile's average (its smallest mip).
    pass('uniform sampler2D plate; varying vec2 vUv; void main() { vec4 c = texture2D(plate, vUv); vec3 mean = textureLod(plate, vec2(0.5), 12.0).rgb; gl_FragColor = vec4(clamp(c.rgb / max(mean, vec3(0.002)) * 0.4, 0.0, 1.0), c.a * 6.5); }', from, look, layer);
    pass(
      `uniform sampler2D plate; uniform sampler2D wetness; uniform float px; varying vec2 vUv;
       float at(vec2 o) { return textureLod(plate, vUv + o * px, 0.0).a; }
       void main() {
         float h = at(vec2(0.0));
         vec2 lean = vec2(at(vec2(1.0, 0.0)) - at(vec2(-1.0, 0.0)), at(vec2(0.0, 1.0)) - at(vec2(0.0, -1.0))) / (2.0 * px);
         // Lower than what's round it: less light gets in.
         float shut = 0.0;
         for (int i = 2; i <= 5; i++) shut += max(0.0, textureLod(plate, vUv, float(i)).a - h) / (0.004 * exp2(float(i)));
         lean /= 1.0 + length(lean) * 0.35;
         gl_FragColor = vec4(clamp(lean * 0.22 + 0.5, 0.0, 1.0), clamp(1.0 - shut * 0.34, 0.0, 1.0), texture2D(wetness, vUv).r);
       }`,
      from, shape, layer,
    );
  });
  renderer.setRenderTarget(was);
  renderer.autoClear = autoClear;
  plate.dispose();
  wetPlate.dispose();
  soil.look = look.texture;
  soil.shape = shape.texture;
}
