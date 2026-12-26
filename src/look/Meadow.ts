import * as THREE from 'three';
import type { GraphicsQuality } from '../core/Settings';
import { CHRISTMAS } from '../core/season';
import { mulberry32 } from '../utils/rng';
import { plantView } from './flora/plantMaterial';
import { lookTime, meadowShade, TOY_NOISE } from './shader';

/** What the ground's like at one place, for the grass on it. */
export interface Spot {
  y: number;
  /** How thick and tall the grass is: 0 for none (a road, a floor, water), 1 for a meadow. */
  grow: number;
  /** The ground's own colour there. */
  color: THREE.Color;
}
export type Lay = (x: number, z: number, out: Spot) => void;

export interface MeadowLook {
  /** How tall the grass stands, in metres. */
  height: number;
  /** Metres from the camera inside which every blade is drawn. */
  near?: number;
  /** How many flowers there are (1 for a summer meadow). */
  flowers?: number;
}

/** Side of the square tiles it's grown in, tufts on each, and how many tiles are kept ready. */
const TILE = 12;
const TUFTS = 2300;
const KEPT = 170;
/** Points along each side of a tile that the ground's looked at. */
const LOOKS = 13;
const FLOWERS = 60;

function shaped(pos: number[], blade: number[], index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('blade', new THREE.Float32BufferAttribute(blade, 4));
  // Worked out in the shader, but without one here three.js would light every triangle flat.
  g.setAttribute('normal', new THREE.Int8BufferAttribute(new Int8Array(pos.length), 3, true));
  g.setIndex(index);
  return g;
}

/** A tuft: blades fanned out from one root. `position` is (across, along, 0) and `blade` is (which way, how far out, how tall, how far over). */
function tuft(blades: number, joints: number, seed: number): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const pos: number[] = [];
  const blade: number[] = [];
  const index: number[] = [];
  for (let b = 0; b < blades; b++) {
    const how = [(b / blades) * Math.PI * 2 + (rng() - 0.5) * 1.6, 0.12 + 0.88 * Math.sqrt(rng()), 0.55 + 0.45 * rng(), 0.18 + rng() * 0.75];
    const first = pos.length / 3;
    for (let j = 0; j < joints; j++) {
      const t = j / joints;
      const w = 1 - 0.75 * t * t;
      pos.push(-w, t, 0, w, t, 0);
      blade.push(...how, ...how);
      if (j) index.push(first + j * 2 - 2, first + j * 2 - 1, first + j * 2, first + j * 2, first + j * 2 - 1, first + j * 2 + 1);
    }
    pos.push(0, 1, 0);
    blade.push(...how);
    const top = first + joints * 2;
    index.push(top - 2, top - 1, top);
  }
  return shaped(pos, blade, index);
}

/** A flower: a thin stalk, and petals round a middle. `blade.w` below 0 is a petal, and `position.z` how far out it is. */
function flower(): THREE.BufferGeometry {
  const pos: number[] = [-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0];
  const blade: number[] = [0, 0, 1, 0.1, 0, 0, 1, 0.1, 0, 0, 1, 0.1, 0, 0, 1, 0.1];
  const index: number[] = [0, 1, 2, 2, 1, 3];
  const PETALS = 7;
  pos.push(0, 1, 0);
  blade.push(0, 0, 1, -1);
  for (let i = 0; i < PETALS * 2; i++) {
    pos.push(0, 1, i % 2 ? 0.4 : 1);
    blade.push((i / PETALS) * Math.PI, 0, 1, -1);
    index.push(4, 5 + ((i + 1) % (PETALS * 2)), 5 + i);
  }
  return shaped(pos, blade, index);
}

const PETALS = [0xf4f2ea, 0xf4f2ea, 0xf0cf2c, 0xe9c21f, 0xc9a2cf, 0xa07ab8].map((c) => new THREE.Color(c));

interface Tile {
  key: number;
  x: number;
  z: number;
  /** The last frame it was wanted. */
  used: number;
  count: number;
  blooms: number;
  near: THREE.InstancedBufferGeometry;
  far: THREE.InstancedBufferGeometry;
  flowers: THREE.InstancedBufferGeometry;
  mesh: THREE.Mesh;
  bloom: THREE.Mesh;
}

/**
 * Grass you can see the blades of, growing round every camera. It's grown a tile at a time from
 * what `lay` says about the ground, thins out with distance (while each blade gets wider, so that
 * the ground stays as covered), and takes its colour from the same drifts of lush and dry as the
 * turf painted on the ground under it, which is all that's left further off.
 */
export class Meadow {
  private readonly group = new THREE.Group();
  private readonly tiles = new Map<number, Tile>();
  private readonly spare: Tile[] = [];
  private readonly material: THREE.MeshStandardMaterial;
  private readonly nearTuft = tuft(9, 2, 5);
  private readonly farTuft = tuft(6, 1, 9);
  private readonly bloom = flower();
  private readonly reach = { value: new THREE.Vector4() };
  private quality: GraphicsQuality = 'high';
  private frame = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere();
  private readonly looks: Spot[] = Array.from({ length: LOOKS * LOOKS }, () => ({ y: 0, grow: 0, color: new THREE.Color() }));

  constructor(scene: THREE.Scene, private readonly lay: Lay, private readonly look: MeadowLook) {
    this.group.name = 'meadow';
    this.group.matrixAutoUpdate = false;
    this.material = this.makeMaterial();
    scene.add(this.group);
    this.setQuality('high');
  }

  setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    this.group.visible = quality !== 'low';
    const near = (this.look.near ?? 10) * (quality === 'high' ? 1 : 0.7);
    const far = near * (quality === 'high' ? 5 : 4);
    this.reach.value.set(near, far, this.look.height * (CHRISTMAS ? 0.8 : 1), 0);
    meadowShade.value.set(near, far, quality === 'low' ? 0 : 0.42);
  }

  /** Grows what's come into range of a camera, and picks what it'll see. Called before each view's drawn. */
  tend(camera: THREE.PerspectiveCamera): void {
    if (this.quality === 'low') return;
    this.frame++;
    const at = camera.getWorldPosition(_eye);
    const zoom = plantView.zoom.value;
    const [near, far] = [this.reach.value.x, this.reach.value.y];
    const reach = far / Math.max(1, zoom);
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const tile of this.tiles.values()) tile.mesh.visible = tile.bloom.visible = false;
    const [ix, iz] = [Math.floor(at.x / TILE), Math.floor(at.z / TILE)];
    const n = Math.ceil(reach / TILE);
    const missing: { d: number; x: number; z: number }[] = [];
    for (let z = iz - n; z <= iz + n; z++) {
      for (let x = ix - n; x <= ix + n; x++) {
        // How far off its nearest corner is, across the ground.
        const dx = Math.max(x * TILE - at.x, at.x - (x + 1) * TILE, 0);
        const dz = Math.max(z * TILE - at.z, at.z - (z + 1) * TILE, 0);
        const flat = Math.hypot(dx, dz);
        if (flat > reach) continue;
        const tile = this.tiles.get(keyOf(x, z));
        if (!tile) {
          missing.push({ d: flat, x, z });
          continue;
        }
        this.show(tile, at, flat * zoom, near, far);
      }
    }
    if (!missing.length) return;
    missing.sort((a, b) => a.d - b.d);
    // A few at a time as you go along, but all of what's close at the start, and wherever the view cuts to.
    const until = performance.now() + (this.tiles.size < 8 || missing[0].d === 0 ? 150 : 3);
    for (const m of missing) {
      this.show(this.grow(m.x, m.z), at, m.d * zoom, near, far);
      if (performance.now() > until) break;
    }
  }

  private show(tile: Tile, eye: THREE.Vector3, flat: number, near: number, far: number): void {
    tile.used = this.frame;
    if (!tile.count) return;
    this.ball.copy(tile.near.boundingSphere as THREE.Sphere);
    if (!this.frustum.intersectsSphere(this.ball)) return;
    const d = Math.hypot(flat, Math.max(0, Math.abs(eye.y - this.ball.center.y) - 4));
    if (d > far) return;
    const kept = Math.min(1, Math.pow(near / Math.max(d, 0.01), 1.5) * 1.18);
    const close = d < near * 1.4;
    tile.mesh.geometry = close ? tile.near : tile.far;
    (tile.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.ceil(tile.count * kept);
    tile.mesh.visible = true;
    tile.bloom.visible = tile.blooms > 0 && d < near * 2.5;
  }

  private grow(x: number, z: number): Tile {
    const tile = this.blank();
    tile.key = keyOf(x, z);
    tile.x = x * TILE;
    tile.z = z * TILE;
    this.tiles.set(tile.key, tile);
    const step = TILE / (LOOKS - 1);
    let any = false;
    let [low, high] = [Infinity, -Infinity];
    for (let j = 0; j < LOOKS; j++) {
      for (let i = 0; i < LOOKS; i++) {
        const s = this.looks[j * LOOKS + i];
        s.grow = 0;
        this.lay(tile.x + i * step, tile.z + j * step, s);
        any ||= s.grow > 0;
        low = Math.min(low, s.y);
        high = Math.max(high, s.y);
      }
    }
    tile.count = tile.blooms = 0;
    if (!any) return tile;
    const spot = tile.near.attributes.spot as THREE.InstancedBufferAttribute;
    const look = tile.near.attributes.look as THREE.InstancedBufferAttribute;
    const how = tile.near.attributes.how as THREE.InstancedBufferAttribute;
    const rng = mulberry32(tile.key | 0);
    const wanted = Math.round(TUFTS * (this.quality === 'high' ? 1 : 0.6) * (CHRISTMAS ? 0.3 : 1));
    // Under snow only the tussocks still show.
    const tussocks = CHRISTMAS ? Array.from({ length: 5 + Math.floor(rng() * 9) }, () => [rng() * (LOOKS - 1), rng() * (LOOKS - 1), 0.12 + rng() * rng() * 1.1]) : null;
    const place = (i: number, spots: THREE.InstancedBufferAttribute, looks: THREE.InstancedBufferAttribute, hows: THREE.InstancedBufferAttribute, petal?: THREE.Color): boolean => {
      let u = rng() * (LOOKS - 1);
      let v = rng() * (LOOKS - 1);
      if (tussocks) {
        const [x, z, wide] = tussocks[Math.floor(rng() * tussocks.length)];
        u = Math.min(LOOKS - 1.01, Math.max(0, x + (rng() + rng() - 1) * wide));
        v = Math.min(LOOKS - 1.01, Math.max(0, z + (rng() + rng() - 1) * wide));
      }
      const [a, b] = [Math.floor(u), Math.floor(v)];
      const [fu, fv] = [u - a, v - b];
      const c = [this.looks[b * LOOKS + a], this.looks[b * LOOKS + a + 1], this.looks[(b + 1) * LOOKS + a], this.looks[(b + 1) * LOOKS + a + 1]];
      const w = [(1 - fu) * (1 - fv), fu * (1 - fv), (1 - fu) * fv, fu * fv];
      let y = 0;
      let grow = 0;
      _color.setRGB(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        y += c[k].y * w[k];
        grow += c[k].grow * w[k];
        _color.r += c[k].color.r * w[k];
        _color.g += c[k].color.g * w[k];
        _color.b += c[k].color.b * w[k];
      }
      if (Math.min(c[0].grow, c[1].grow, c[2].grow, c[3].grow) <= 0 && grow < 0.6) return false;
      if (grow < rng() * 0.9 + 0.02) return false;
      if (petal) _color.copy(petal);
      const sx = (c[1].y - c[0].y) / step;
      const sz = (c[2].y - c[0].y) / step;
      spots.setXYZW(i, tile.x + u * step, y, tile.z + v * step, rng() * Math.PI * 2);
      looks.setXYZW(i, Math.sqrt(_color.r), Math.sqrt(_color.g), Math.sqrt(_color.b), rng());
      hows.setXYZW(i, (0.55 + 0.45 * rng()) * (0.45 + 0.55 * grow), clamp(sx * 0.5 + 0.5), clamp(sz * 0.5 + 0.5), 0);
      return true;
    };
    for (let i = 0; i < wanted; i++) if (place(tile.count, spot, look, how)) tile.count++;
    // The first of them are the ones that are kept further off, so give each its place in the queue.
    for (let i = 0; i < tile.count; i++) how.setW(i, i / tile.count);
    spot.needsUpdate = look.needsUpdate = how.needsUpdate = true;
    if (!CHRISTMAS && this.look.flowers) {
      const [fs, fl, fh] = ['spot', 'look', 'how'].map((n) => tile.flowers.attributes[n] as THREE.InstancedBufferAttribute);
      // They grow in drifts of a kind.
      const kind = PETALS[Math.floor(rng() * PETALS.length)];
      const many = Math.floor(FLOWERS * this.look.flowers * rng() * rng());
      for (let i = 0; i < many; i++) if (place(tile.blooms, fs, fl, fh, rng() < 0.75 ? kind : PETALS[Math.floor(rng() * PETALS.length)])) tile.blooms++;
      tile.flowers.instanceCount = tile.blooms;
      fs.needsUpdate = fl.needsUpdate = fh.needsUpdate = true;
    }
    const ball = tile.near.boundingSphere as THREE.Sphere;
    ball.center.set(tile.x + TILE / 2, (low + high) / 2, tile.z + TILE / 2);
    ball.radius = Math.hypot(TILE * 0.72, (high - low) / 2 + 1);
    return tile;
  }

  /** A tile to grow on: a new one, or the one that's been out of sight longest. */
  private blank(): Tile {
    if (this.tiles.size >= KEPT) {
      let oldest: Tile | undefined;
      for (const t of this.tiles.values()) if (t.used < this.frame - 4 && (!oldest || t.used < oldest.used)) oldest = t;
      if (oldest) {
        this.tiles.delete(oldest.key);
        return oldest;
      }
    }
    const spare = this.spare.pop();
    if (spare) return spare;
    const dressed = (base: THREE.BufferGeometry, from: THREE.BufferGeometry | number): THREE.InstancedBufferGeometry => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = base.index;
      g.attributes.position = base.attributes.position;
      g.attributes.blade = base.attributes.blade;
      g.attributes.normal = base.attributes.normal;
      if (typeof from === 'number') {
        g.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(from * 4), 4));
        g.setAttribute('look', new THREE.InstancedBufferAttribute(new Uint8Array(from * 4), 4, true));
        g.setAttribute('how', new THREE.InstancedBufferAttribute(new Uint8Array(from * 4), 4, true));
        g.boundingSphere = new THREE.Sphere();
      } else {
        for (const n of ['spot', 'look', 'how']) g.setAttribute(n, from.attributes[n]);
        g.boundingSphere = from.boundingSphere;
      }
      return g;
    };
    const near = dressed(this.nearTuft, TUFTS);
    const far = dressed(this.farTuft, near);
    const flowers = dressed(this.bloom, FLOWERS);
    const mesh = new THREE.Mesh(near, this.material);
    const bloom = new THREE.Mesh(flowers, this.material);
    for (const m of [mesh, bloom]) {
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.frustumCulled = false; // done here, for each view
      m.visible = false;
      m.renderOrder = -1e5;
      m.userData.noSnow = true;
      this.group.add(m);
    }
    return { key: 0, x: 0, z: 0, used: 0, count: 0, blooms: 0, near, far, flowers, mesh, bloom };
  }

  private makeMaterial(): THREE.MeshStandardMaterial {
    // Solid, but drawn with the see-through things: after the Lens has shaded the corners of what's
    // there, which would take a field of thin blades for one dark hollow. They have shading of their own.
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.82, side: THREE.DoubleSide, transparent: true, blending: THREE.NoBlending, forceSinglePass: true });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { meadowReach: this.reach, meadowTime: lookTime, meadowWind: plantView.wind, meadowZoom: plantView.zoom });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 blade;
attribute vec4 spot;
attribute vec4 look;
attribute vec4 how;
uniform vec4 meadowReach; // near, far, height
uniform float meadowTime;
uniform vec3 meadowWind;
uniform float meadowZoom;
varying vec3 vBlade;
varying float vTip;
${TOY_NOISE}`)
        .replace('#include <beginnormal_vertex>', GROW)
        .replace('#include <begin_vertex>', 'vec3 transformed = grown;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;\nvarying float vTip;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vBlade;')
        // Lit as the ground is, whichever side of a blade you see.
        .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'))
        .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
void RE_Direct_Blade(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  // Looking toward the sun, it shines through the tips.
  float into = pow(saturate(dot(geometryViewDir, -directLight.direction) * 0.5 + 0.5), 6.0);
  reflectedLight.directDiffuse += directLight.color * BRDF_Lambert(material.diffuseColor) * vec3(1.05, 1.15, 0.45) * into * vTip * 0.85;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Blade`)
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 = 0.1;');
    };
    mat.customProgramCacheKey = () => 'meadow';
    return mat;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const t of [...this.tiles.values(), ...this.spare]) for (const g of [t.near, t.far, t.flowers]) g.dispose();
    this.material.dispose();
  }
}

/** Stands one vertex of one blade up: where it is, which way it's lit and what colour it is. */
const GROW = /* glsl */ `
vec3 objectNormal;
vec3 grown;
{
  vec3 root = spot.xyz;
  float far = distance(root, cameraPosition) * meadowZoom;
  // Fewer further off, and each one wider. They shrink away in turn, so none ever blinks out.
  float kept = min(1.0, pow(meadowReach.x / max(far, 0.01), 1.5));
  float here = smoothstep(kept, kept * 0.82, how.w - 0.0001) * (1.0 - smoothstep(0.72, 1.0, far / meadowReach.y));
  float lush = toyLush(root.xz);
  float thin = smoothstep(0.22, 0.4, lush);
  float a = spot.w + blade.x;
  vec2 dir = vec2(cos(a), sin(a));
  vec2 side = vec2(-dir.y, dir.x);
  float one = fract(look.w * 17.31 + blade.x * 3.7);
  float tall = meadowReach.z * how.x * blade.z * mix(0.45, 1.12, lush) * mix(0.4, 1.0, thin) * here;
  vec2 lean = (how.yz - 0.5) * 2.0;
  bool petal = blade.w < 0.0;
  bool bloom = blade.y == 0.0;
  if (bloom) tall = meadowReach.z * (0.75 + 0.35 * look.w) * here;
  float t = position.y;
  // Gusts cross it in waves.
  float along = dot(root.xz, meadowWind.xz);
  float gust = toyNoise(root.xz * 0.085 - meadowWind.xz * meadowTime * 0.75).x;
  float flutter = sin(meadowTime * (3.1 + one * 1.9) + one * 40.0 + along * 0.8);
  vec2 bend = (bloom ? vec2(cos(spot.w), sin(spot.w)) * 0.35 : dir * blade.w) + meadowWind.xz * (gust * 0.75 + flutter * 0.09 * (0.4 + gust));
  float bent = length(bend);
  root.xz += dir * blade.y * 0.2 * (1.0 + 0.4 / sqrt(max(kept, 0.05)));
  root.y += dot(lean, root.xz - spot.xz) - 0.02;
  grown = root;
  grown.y += tall * (t - 0.32 * min(bent, 1.4) * t * t);
  grown.xz += bend * tall * t * t * 0.75;
  float wide = (0.0045 + 0.0045 * one) * min(3.2, 1.0 / sqrt(max(kept, 0.02))) * step(0.001, here);
  if (bloom) wide = 0.004;
  if (petal) {
    float r = position.z * (0.016 + 0.008 * look.w) * (1.0 + far * 0.03) * step(0.001, here);
    grown.xz += vec2(cos(blade.x), sin(blade.x)) * r;
    grown.y += r * 0.25;
  } else {
    grown.xz += side * position.x * wide;
  }
  vec3 up = normalize(vec3(-lean.x, 1.0, -lean.y));
  objectNormal = normalize(up + vec3(dir.x, 0.0, dir.y) * (0.28 + 0.2 * t) + vec3(side.x, 0.0, side.y) * position.x * 0.3);
  vec3 base = look.rgb * look.rgb;
  vec3 color = ${CHRISTMAS ? 'mix(vec3(0.24, 0.2, 0.1), vec3(0.16, 0.17, 0.07), one)' : 'toyTurf(base, lush) * (0.78 + 0.5 * one)'};
  // Here and there a dead one.
  if (one > 0.9) color = mix(color, vec3(0.36, 0.29, 0.13), 0.65);
  vTip = t;
  if (bloom) {
    color = petal ? base * (position.z > 0.0 ? 1.0 : 0.5) : vec3(0.09, 0.14, 0.035);
    if (petal && position.z == 0.0) color = vec3(0.6, 0.38, 0.03);
    if (petal) objectNormal = up;
  } else {
    color *= mix(0.5, 1.5, t); // dark down among the roots
    ${CHRISTMAS ? 'color = mix(color, vec3(0.75, 0.8, 0.88), smoothstep(0.35, 1.0, t) * 0.6);' : ''}
  }
  vBlade = color;
}`;

const _eye = new THREE.Vector3();
const _color = new THREE.Color();
const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const keyOf = (x: number, z: number): number => (x + 4096) * 8192 + (z + 4096);
