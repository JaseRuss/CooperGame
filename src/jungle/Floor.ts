import * as THREE from 'three';
import { groundMaterial } from '../look/ground';
import { CHRISTMAS } from '../core/season';
import { inside, type Clearing } from './Forest';

/** Metres between the places it's worked out at, and how far that goes. */
const STEP = 2.4;
const SIDE = 200;
const HALF = (STEP * SIDE) / 2;
/** How many dots of colour across the picture that's laid over it. */
const DOTS = 512;

const LITTER = new THREE.Color(0x4b4231);
const MOSS = new THREE.Color(0x44512a);
const GRASS = new THREE.Color(0x566a30);
const mid = new THREE.Color();

const hash = (x: number, z: number): number => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const ease = (t: number): number => t * t * (3 - 2 * t);
function noise(x: number, z: number): number {
  const [ix, iz] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [ease(x - ix), ease(z - iz)];
  const a = hash(ix, iz) + (hash(ix + 1, iz) - hash(ix, iz)) * u;
  const b = hash(ix, iz + 1) + (hash(ix + 1, iz + 1) - hash(ix, iz + 1)) * u;
  return a + (b - a) * v;
}

/**
 * The floor of the jungle. Little grows where the light doesn't get to: under the trees it's dead
 * leaves with patches of moss, and the grass is out where they stop, along the water and the
 * roads and round the camps.
 */
export class Floor {
  readonly mesh: THREE.Mesh;
  private readonly dark = new Float32Array(SIDE * SIDE);

  constructor(clearings: Clearing[]) {
    const { dark } = this;
    const open = new Float32Array(SIDE * SIDE);
    for (let iz = 0; iz < SIDE; iz++) {
      for (let ix = 0; ix < SIDE; ix++) open[iz * SIDE + ix] = clearings.some((c) => inside(c, (ix + 0.5) * STEP - HALF, (iz + 0.5) * STEP - HALF, 0.4)) ? 0 : 1;
    }
    // The shade comes on over a few metres.
    for (let iz = 0; iz < SIDE; iz++) {
      for (let ix = 0; ix < SIDE; ix++) {
        let sum = 0;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) sum += open[Math.min(SIDE - 1, Math.max(0, iz + dz)) * SIDE + Math.min(SIDE - 1, Math.max(0, ix + dx))];
        dark[iz * SIDE + ix] = sum / 9;
      }
    }
    // (900 m of it, but the picture only covers where the forest is: past that the last of it's carried on.)
    const g = new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2);
    for (let i = 0; i < g.attributes.uv.count; i++) g.attributes.uv.setXY(i, g.attributes.position.getX(i) / (HALF * 2) + 0.5, g.attributes.position.getZ(i) / (HALF * 2) + 0.5);
    this.mesh = new THREE.Mesh(g, groundMaterial('litter', CHRISTMAS ? {} : { map: this.picture() }));
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = -1; // (tracks and banks fade into it at their edges)
  }

  /** How deep in the trees somewhere is: 0 out in the open, and 1 well in under them. */
  shade(x: number, z: number): number {
    const u = Math.min(SIDE - 1.001, Math.max(0, (x + HALF) / STEP - 0.5));
    const v = Math.min(SIDE - 1.001, Math.max(0, (z + HALF) / STEP - 0.5));
    const [ix, iz] = [Math.floor(u), Math.floor(v)];
    const at = (dx: number, dz: number) => this.dark[Math.min(SIDE - 1, iz + dz) * SIDE + Math.min(SIDE - 1, ix + dx)];
    const [fx, fz] = [u - ix, v - iz];
    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fz) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fz;
  }

  /** What colour the ground is there. */
  color(x: number, z: number, out: THREE.Color): THREE.Color {
    const { under, moss } = this.cover(x, z);
    return out.copy(GRASS).lerp(mid.copy(LITTER).lerp(MOSS, moss), under);
  }

  /** How thick the grass is there, 0 to 1: rank out in the light, short on the moss, and only odd blades among the leaves. */
  grass(x: number, z: number): number {
    const { shade, under, moss } = this.cover(x, z);
    const odd = Math.sin(x * 0.31 + Math.sin(z * 0.23) * 2) * Math.sin(z * 0.37 + Math.sin(x * 0.19) * 2);
    return 0.78 * (1 - under) * (1 - 0.4 * shade) + Math.max(0.3 * moss, Math.max(0, odd - 0.25) * 0.5) * under;
  }

  /** How far it's leaves rather than grass there (`under`), and moss rather than leaves. */
  private cover(x: number, z: number): { shade: number; under: number; moss: number } {
    const patch = noise(x * 0.16 + 9, z * 0.16) * 0.6 + noise(x * 0.47, z * 0.47 + 5) * 0.4;
    const shade = this.shade(x, z);
    return { shade, under: Math.min(1, Math.max(0, (shade - 0.32 + (patch - 0.5) * 0.7) * 2.6)), moss: Math.min(1, Math.max(0, (patch - 0.56) * 6)) };
  }

  private picture(): THREE.DataTexture {
    const data = new Uint8Array(DOTS * DOTS * 4);
    const c = new THREE.Color();
    for (let iz = 0; iz < DOTS; iz++) {
      for (let ix = 0; ix < DOTS; ix++) {
        const [x, z] = [((ix + 0.5) / DOTS - 0.5) * HALF * 2, ((iz + 0.5) / DOTS - 0.5) * HALF * 2];
        this.color(x, z, c).convertLinearToSRGB();
        // (How see-through it is says how much grass stands on it, which is how dark it is down there: see shader.ts.)
        data.set([c.r * 255, c.g * 255, c.b * 255, Math.min(1, this.grass(x, z) * 1.5) * 255], (iz * DOTS + ix) * 4);
      }
    }
    const t = new THREE.DataTexture(data, DOTS, DOTS);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }
}
