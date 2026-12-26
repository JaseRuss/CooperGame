import * as THREE from 'three';
import type { GraphicsQuality } from '../../core/Settings';
import type { Trimmings } from '../dressModels';
import { leafSheet } from './leaves';
import { plantDepthMaterial, plantMaterial, plantView, type PlantUniforms } from './plantMaterial';
import { portraitCard, portraitMaterial, takePortrait } from './portrait';
import type { Species } from './species';

const CARD = portraitCard();
const QUALITY: Record<GraphicsQuality, number> = { low: 0.45, balanced: 0.75, high: 1 };
let quality: GraphicsQuality = 'high';
/** Half the angle an ordinary camera sees, to tell how far a scope's zoomed in. */
const NORMAL = Math.tan((35 * Math.PI) / 180);

/** A species' three versions, made once each and shared by every grove of it. */
interface Model {
  near: THREE.BufferGeometry;
  mid: THREE.BufferGeometry;
  shade: THREE.BufferGeometry;
  /** How far it spreads from its root, in its own units. */
  spread: number;
}
const models = new Map<string, Model>();
function modelOf(species: Species): Model {
  let m = models.get(species.name);
  if (!m) {
    m = { near: species.build('near'), mid: species.build('mid'), shade: species.build('shade'), spread: 0 };
    const pos = m.near.attributes.position;
    for (let i = 0; i < pos.count; i++) m.spread = Math.max(m.spread, Math.hypot(pos.getX(i), pos.getY(i) - species.height / 2, pos.getZ(i)));
    models.set(species.name, m);
  }
  return m;
}

/** A stand-in for loaded models: the species, in something that can be measured like one. */
export function plantTemplate(species: Species): THREE.Object3D {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(modelOf(species).mid);
  root.add(mesh);
  root.userData.species = species;
  return root;
}
export const speciesOf = (template: THREE.Object3D): Species | undefined => template.userData.species as Species | undefined;

const _sphere = new THREE.Sphere();
const _frustum = new THREE.Frustum();
const _view = new THREE.Matrix4();
const all = new Set<Grove>();

/**
 * Any number of one kind of plant. Each time a view is drawn it works out which of them to draw
 * with every leaf, which with fewer, and which as a picture, and leaves out what's off screen.
 * They fade from one to the next, so nothing pops as you walk up to it.
 */
export class Grove extends THREE.Group {
  private readonly model: Model;
  private readonly places: THREE.Matrix4[] = [];
  /** All of them. */
  private readonly ball = new THREE.Sphere();
  /** x, y, z, and size, of each. */
  private spots = new Float32Array(0);
  private readonly tones: number[] = [];
  /** Ones that have been knocked over: a picture of a standing tree won't do for them. */
  private readonly down = new Set<number>();
  private near!: THREE.InstancedMesh;
  private mid!: THREE.InstancedMesh;
  private far: THREE.InstancedMesh | null = null;
  private shadowNear!: THREE.InstancedMesh;
  private shadowFar!: THREE.InstancedMesh;
  private readonly trims: THREE.InstancedMesh[] = [];
  private built = 0;
  private readonly counts = { near: 0, mid: 0, far: 0, shadowNear: 0, shadowFar: 0 };
  private readonly stand: { value: THREE.Vector2 };
  private readonly fades = { near: new THREE.Vector4(), mid: new THREE.Vector4(), far: new THREE.Vector4() };

  constructor(
    readonly species: Species,
    private readonly castsShadow = species.shadow,
    private readonly decoration: Trimmings | null = null,
  ) {
    super();
    this.name = `grove of ${species.name}`;
    this.model = modelOf(species);
    this.stand = { value: new THREE.Vector2(species.height, species.sway) };
    all.add(this);
  }

  get size(): number {
    return this.places.length;
  }

  /** Plants another; returns its number. `tone` varies its colour a little (0 to 1). */
  plant(matrix: THREE.Matrix4, tone = fract(matrix.elements[12] * 12.9898 + matrix.elements[14] * 78.233)): number {
    this.places.push(matrix.clone());
    this.tones.push(tone);
    return this.places.length - 1;
  }

  /** Moves one of them (a tree that's falling over). */
  move(index: number, matrix: THREE.Matrix4): void {
    this.places[index].copy(matrix);
    // The up axis of its own, against the world's.
    const e = matrix.elements;
    if (e[5] / Math.hypot(e[4], e[5], e[6]) < 0.98) this.down.add(index);
    this.measure(index);
  }

  private measure(i: number): void {
    if (this.spots.length < (i + 1) * 4) return;
    const e = this.places[i].elements;
    const size = Math.hypot(e[4], e[5], e[6]);
    const h = this.species.height * 0.5;
    this.spots.set([e[12] + e[4] * h, e[13] + e[5] * h, e[14] + e[6] * h, size], i * 4);
  }

  private uniforms(fade: THREE.Vector4): PlantUniforms {
    return { fade: { value: fade }, stand: this.stand };
  }

  private build(renderer: THREE.WebGLRenderer): void {
    const n = this.places.length;
    this.built = n;
    for (const m of [...this.children]) {
      this.remove(m);
      (m as THREE.InstancedMesh).dispose();
    }
    this.trims.length = 0;
    this.spots = new Float32Array(n * 4);
    const box = new THREE.Box3();
    for (let i = 0; i < n; i++) {
      this.measure(i);
      box.expandByPoint(_sphere.center.fromArray(this.spots, i * 4));
    }
    box.getBoundingSphere(this.ball);
    this.ball.radius += this.model.spread * this.spots.reduce((most, v, i) => (i % 4 === 3 ? Math.max(most, v) : most), 0) * 1.1;
    const mesh = (g: THREE.BufferGeometry, mat: THREE.Material, count: number, colored: boolean) => {
      const m = new THREE.InstancedMesh(g, mat, count);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (colored) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.add(m);
      return m;
    };
    this.near = mesh(this.model.near, plantMaterial(this.uniforms(this.fades.near), this.species.snow), n, true);
    this.mid = mesh(this.model.mid, plantMaterial(this.uniforms(this.fades.mid), this.species.snow), n, true);
    if (this.species.solid) {
      this.far = null;
      this.shadows(mesh, n);
      return;
    }
    const portrait = portraitOf(renderer, this.species, this.model);
    this.far = mesh(CARD, portraitMaterial(portrait, this.uniforms(this.fades.far), this.species.snow), n, true);
    this.far.receiveShadow = false; // it stands right in the middle of its own tree's shadow
    this.shadows(mesh, n);
  }

  private shadows(mesh: (g: THREE.BufferGeometry, mat: THREE.Material, count: number, colored: boolean) => THREE.InstancedMesh, n: number): void {
    if (this.castsShadow) {
      const depth = plantDepthMaterial(this.uniforms(this.fades.near));
      const shade = (g: THREE.BufferGeometry, wide: boolean) => {
        const m = mesh(g, shadowOnlyMaterial(), n, false);
        m.castShadow = true;
        m.receiveShadow = false;
        m.customDepthMaterial = depth;
        // Seen only by the lights: and each by just the one it's for.
        m.onBeforeRender = () => { m.count = 0; };
        m.onBeforeShadow = (_r, _o, _c, light) => { m.count = light.userData.wide === wide || (!wide && light.userData.wide === undefined) ? (wide ? this.counts.shadowFar : this.counts.shadowNear) : 0; };
        return m;
      };
      this.shadowNear = shade(this.model.mid, false);
      this.shadowFar = shade(this.model.shade, true);
    }
    if (this.decoration) for (const g of [this.decoration.near, this.decoration.mid]) this.trims.push(mesh(g, this.decoration.material, n, false));
  }

  /** Sorts out which of them this view needs, and how. `sharp` and `wide` are how far the two shadow maps reach. */
  tend(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, zoom: number, sharp: number, wide: number, limit: number): void {
    const n = this.places.length;
    if (!n) return;
    if (this.built !== n) this.build(renderer);
    const { spots, counts, model, species, fades } = this;
    const [r0, r1, r2] = species.reach;
    const q = QUALITY[quality];
    // Distances go by how tall the plants usually stand here.
    const usual = species.height * spots[3];
    const a = r0 * usual * q;
    const b = r1 * usual * q;
    const c = Math.min(limit * 1.05, r2 * usual * (0.5 + q * 0.5));
    fades.near.set(-2, -1, a * 0.86, a * 1.06);
    fades.mid.set(a * 0.86, a * 1.06, b * 0.88, b * 1.06);
    fades.far.set(b * 0.88, b * 1.06, c * 0.82, c);
    if (species.solid) fades.mid.setZ(c * 0.7).setW(c);
    counts.near = counts.mid = counts.far = counts.shadowNear = counts.shadowFar = 0;
    const eye = camera.matrixWorld.elements;
    const ex = eye[12];
    const ez = eye[14];
    // None of them in sight, and none of their shadows?
    const away = Math.hypot(this.ball.center.x - ex, this.ball.center.z - ez) - this.ball.radius;
    if (away * zoom > c || !_frustum.intersectsSphere(this.ball)) {
      if (!this.castsShadow || away > wide) {
        for (const m of this.children) m.visible = false;
        return;
      }
    }
    const white = this.tones;
    const put = (m: THREE.InstancedMesh, at: number, i: number) => {
      const e = this.places[i].elements;
      (m.instanceMatrix.array as Float32Array).set(e, at * 16);
      if (m.instanceColor) {
        const t = white[i];
        const s = fract(t * 7.31);
        const bright = 0.84 + s * 0.3;
        const array = m.instanceColor.array as Float32Array;
        array[at * 3] = bright * (0.92 + t * 0.2);
        array[at * 3 + 1] = bright;
        array[at * 3 + 2] = bright * (1.06 - t * 0.2);
      }
    };
    for (let i = 0; i < n; i++) {
      const x = spots[i * 4];
      const y = spots[i * 4 + 1];
      const z = spots[i * 4 + 2];
      const size = spots[i * 4 + 3];
      const e = this.places[i].elements;
      const real = Math.hypot(e[12] - ex, e[14] - ez);
      const d = real * zoom;
      const radius = model.spread * size * 1.05;
      if (this.castsShadow) {
        if (real < sharp + radius) put(this.shadowNear, counts.shadowNear++, i);
        if (!species.low && real < wide + radius && real > sharp * 0.35) put(this.shadowFar, counts.shadowFar++, i);
      }
      if (d > c) continue;
      _sphere.center.set(x, y, z);
      _sphere.radius = radius;
      if (!_frustum.intersectsSphere(_sphere)) continue;
      if (d < a * 1.06) put(this.near, counts.near++, i);
      if (d > a * 0.86 && (d < b * 1.06 || this.down.has(i))) put(this.mid, counts.mid++, i);
      if (this.far && d > b * 0.88 && !this.down.has(i)) put(this.far, counts.far++, i);
    }
    if (this.down.size) fades.mid.setZ(1e8).setW(2e8);
    this.show(this.near, counts.near);
    this.show(this.mid, counts.mid);
    if (this.far) this.show(this.far, counts.far);
    if (this.castsShadow) {
      this.show(this.shadowNear, counts.shadowNear);
      this.show(this.shadowFar, counts.shadowFar);
    }
    if (this.trims.length) {
      [this.near, this.mid].forEach((from, k) => {
        const m = this.trims[k];
        (m.instanceMatrix.array as Float32Array).set((from.instanceMatrix.array as Float32Array).subarray(0, from.count * 16));
        this.show(m, from.count);
      });
    }
  }

  private show(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.visible = count > 0;
    if (!count) return;
    for (const a of [mesh.instanceMatrix, mesh.instanceColor]) {
      if (!a) continue;
      a.clearUpdateRanges();
      a.addUpdateRange(0, count * a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** What was drawn last, for checking on. */
  get drawn(): Readonly<{ near: number; mid: number; far: number; shadowNear: number; shadowFar: number }> {
    return this.counts;
  }
}

const fract = (x: number): number => x - Math.floor(x);
/**
 * The meshes that only throw shadows still need a material. It's never drawn with (see
 * `onBeforeRender`), but three.js takes the leaves' outline for the shadow from it.
 */
let shadowOnly: THREE.MeshBasicMaterial | null = null;
const shadowOnlyMaterial = (): THREE.MeshBasicMaterial =>
  (shadowOnly ??= new THREE.MeshBasicMaterial({ map: leafSheet().map, alphaTest: 0.4, colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));

const portraits = new Map<string, ReturnType<typeof takePortrait>>();
function portraitOf(renderer: THREE.WebGLRenderer, species: Species, model: Model): ReturnType<typeof takePortrait> {
  let p = portraits.get(species.name);
  if (!p) portraits.set(species.name, (p = takePortrait(renderer, model.near, species.height)));
  return p;
}

export function setGroveQuality(q: GraphicsQuality): void {
  quality = q;
}

/** Gets every plant in a scene ready to be seen from a camera. The sky calls this before each view's drawn. */
export function tendGroves(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, sharp: number, wide: number): void {
  if (!all.size) return;
  camera.updateMatrixWorld();
  _view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _frustum.setFromProjectionMatrix(_view, camera.coordinateSystem);
  const zoom = Math.min(1, Math.tan((camera.fov * Math.PI) / 360) / NORMAL);
  plantView.zoom.value = zoom;
  const fog = scene.fog as THREE.Fog | null;
  const limit = Math.min(camera.far, fog?.far ?? camera.far) * zoom;
  for (const grove of all) {
    let top: THREE.Object3D = grove;
    let shown = true;
    while (top.parent) {
      shown &&= top.visible;
      top = top.parent;
    }
    if (top === scene && shown) grove.tend(renderer, camera, zoom, sharp, wide, limit);
  }
}

/** The grove of this kind of plant under `parent`, made if there isn't one: every one of a kind is drawn together. */
export function groveIn(parent: THREE.Object3D, species: Species, castsShadow?: boolean, decoration: Trimmings | null = null): Grove {
  const there = parent.children.find((o): o is Grove => o instanceof Grove && o.species === species);
  if (there) return there;
  const grove = new Grove(species, castsShadow, decoration);
  parent.add(grove);
  return grove;
}
