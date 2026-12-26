import * as THREE from 'three';

/**
 * Detail textures for the town's fences and walls, which are instanced boxes with no texture
 * coordinates of their own. (The houses have `estateDetail` in look/shader.ts.) The texture is projected from the world position and the way the surface faces, in the
 * shader, and multiplies the surface's own colour (each tile averages mid grey, so it adds detail
 * without shifting the colour):
 *
 * - planks: vertical timber boards. stone: coursed stone.
 */
export type Detail = 'planks' | 'stone';

function rnd(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function canvas(w: number, h: number, fill: string): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = fill;
  g.fillRect(0, 0, w, h);
  return [c, g];
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, n: number, r: () => number, dark: string, light: string, size = 1.5): void {
  for (let i = 0; i < n; i++) {
    g.fillStyle = r() < 0.5 ? dark : light;
    const s = 0.6 + r() * size;
    g.fillRect(r() * w, r() * h, s, s);
  }
}

function tex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Vertical timber boards with grain (1.2 m square, boards 150 mm wide). */
function planks(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256, 'rgb(128,128,128)');
  const r = rnd(12);
  const n = 8, w = 256 / n;
  for (let k = 0; k < n; k++) {
    const v = 110 + r() * 40;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(k * w, 0, w, 256);
    g.strokeStyle = 'rgba(60,60,60,0.25)';
    for (let j = 0; j < 6; j++) {
      g.lineWidth = 0.5 + r();
      const x = k * w + 3 + r() * (w - 6);
      g.beginPath();
      g.moveTo(x, 0);
      g.bezierCurveTo(x + (r() - 0.5) * 6, 80, x + (r() - 0.5) * 6, 170, x, 256);
      g.stroke();
    }
    g.fillStyle = 'rgba(30,30,30,0.6)';
    g.fillRect(k * w, 0, 2, 256);
  }
  return tex(c);
}

/** Coursed stone: rough blocks of different lengths in rows, with dark joints (2 m square). */
function stone(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256, 'rgb(80,80,80)');
  const r = rnd(21);
  for (let y = 0; y < 256; ) {
    const h = 22 + r() * 18;
    for (let x = -r() * 40; x < 256; ) {
      const w = 30 + r() * 50;
      const v = 110 + r() * 50;
      g.fillStyle = `rgb(${v},${v},${v - 4})`;
      g.fillRect(x + 2, y + 2, w - 4, h - 4);
      x += w;
    }
    y += h;
  }
  speckle(g, 256, 256, 4000, r, 'rgba(50,50,50,0.3)', 'rgba(220,220,220,0.25)');
  return tex(c);
}

const cache = new Map<string, THREE.CanvasTexture>();
function get(name: string, make: () => THREE.CanvasTexture): THREE.CanvasTexture {
  let t = cache.get(name);
  if (!t) cache.set(name, (t = make()));
  return t;
}

/** The surface's horizontal direction along it (for walls and roofs), and its coordinates: across, and up. */
const PROJECT = `
vec3 dN = normalize(vDNormal);
bool dFlat = abs(dN.y) > 0.95;
vec3 dH = dFlat ? vec3(1.0, 0.0, 0.0) : normalize(vec3(dN.z, 0.0, -dN.x));
vec2 dUV = dFlat ? vDPos.xz : vec2(dot(vDPos, dH), vDPos.y);
`;

const FRAGMENT: Record<Detail, string> = {
  planks: `${PROJECT}
diffuseColor.rgb *= texture2D(dTexA, dUV / 1.2).rgb * 2.0;
`,
  stone: `${PROJECT}
diffuseColor.rgb *= texture2D(dTexA, dUV / 2.0).rgb * 2.0;
`,
};

/** Works a detail texture into `mat` (see the notes at the top); returns it. */
export function withDetail<T extends THREE.Material>(mat: T, kind: Detail): T {
  const maps: THREE.Texture[] =
    kind === 'planks' ? [get('planks', planks)] : [get('stone', stone)];
  mat.onBeforeCompile = (shader) => {
    ['dTexA', 'dTexB', 'dTexC'].forEach((name, i) => (shader.uniforms[name] = { value: maps[Math.min(i, maps.length - 1)] }));
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDPos;\nvarying vec3 vDNormal;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  vDPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  vDNormal = mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal;
#else
  vDPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vDNormal = mat3(modelMatrix) * objectNormal;
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D dTexA;\nuniform sampler2D dTexB;\nuniform sampler2D dTexC;\nvarying vec3 vDPos;\nvarying vec3 vDNormal;')
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAGMENT[kind]}`);
  };
  // Each kind compiles its own program.
  mat.customProgramCacheKey = () => `town-detail-${kind}`;
  return mat;
}
