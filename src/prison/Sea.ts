import * as THREE from 'three';
import { glare } from '../look/film';
import { waterMaterial, waterMesh } from '../look/water';
import { mulberry32 } from '../utils/rng';

/** The water's surface (just below the beach). */
export const SEA_LEVEL = -0.25;
const SIZE = 1700;

export interface MistBank {
  x: number;
  z: number;
  radius: number;
}

export interface Buoy {
  x: number;
  z: number;
  /** How far along the crossing it is (0 to 1). */
  progress: number;
}

/**
 * A drift of fog seen from the side: many soft puffs, thick low down and torn along the top. It's
 * gone by its very bottom, so it doesn't end in a line where it meets the water.
 */
function fogBankTexture(seed: number): THREE.CanvasTexture {
  const [w, h] = [512, 128];
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const rng = mulberry32(seed);
  for (let i = 0; i < 190; i++) {
    const up = rng() ** 1.7;
    const spread = 1 - up * 0.45;
    const x = w / 2 + (rng() + rng() + rng() - 1.5) * 0.52 * w * spread;
    const y = h * (0.8 - up * 0.52);
    const r = (10 + rng() * 26) * (1 - up * 0.55);
    const puff = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    const a = 0.055 + 0.075 * (1 - up);
    puff.addColorStop(0, `rgba(255,255,255,${a})`);
    puff.addColorStop(0.5, `rgba(255,255,255,${a * 0.45})`);
    puff.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.setTransform(2.4, 0, 0, 1, x, y);
    ctx.fillStyle = puff;
    ctx.fillRect(-r, -r, r * 2, r * 2);
  }
  // Feathered at both ends, and at the foot.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  const ends = ctx.createLinearGradient(0, 0, w, 0);
  ends.addColorStop(0, 'rgba(0,0,0,0)');
  ends.addColorStop(0.25, '#000');
  ends.addColorStop(0.75, '#000');
  ends.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = ends;
  ctx.fillRect(0, 0, w, h);
  const foot = ctx.createLinearGradient(0, h * 0.72, 0, h);
  foot.addColorStop(0, '#000');
  foot.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = foot;
  ctx.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * The bottom of the sea round some flat land: it shelves away from the edge all round, further out
 * in some places than others, until it's too deep to see.
 */
export function seabed(land: { minX: number; maxX: number; minZ: number; maxZ: number }, material: THREE.Material): THREE.Mesh {
  const rim: [number, number, number, number][] = []; // x and z, and which way is out
  const side = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number) => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 3));
    for (let i = 0; i <= n; i++) rim.push([x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, nx, nz]);
    // Round the corner to the next side.
    for (let k = 1; k < 8; k++) {
      const a = (k / 8) * (Math.PI / 2);
      rim.push([x1, z1, nx * Math.cos(a) - nz * Math.sin(a), nz * Math.cos(a) + nx * Math.sin(a)]);
    }
  };
  const { minX, maxX, minZ, maxZ } = land;
  side(minX, minZ, maxX, minZ, 0, -1);
  side(maxX, minZ, maxX, maxZ, 1, 0);
  side(maxX, maxZ, minX, maxZ, 0, 1);
  side(minX, maxZ, minX, minZ, -1, 0);
  const OUT = [0, 1.5, 3, 5, 8, 12, 17, 24, 34];
  const at: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  let along = 0;
  rim.forEach(([x, z, nx, nz], i) => {
    const before = rim[(i + rim.length - 1) % rim.length];
    along += Math.hypot(x - before[0], z - before[1]) + Math.hypot(nx - before[2], nz - before[3]) * 12;
    const steep = 1.05 + Math.sin(along * 0.043 + 1.3) * 0.38 + Math.sin(along * 0.117 + 4) * 0.24 + Math.sin(along * 0.31) * 0.12;
    OUT.forEach((d, j) => {
      const fall = d * steep;
      at.push(x + nx * d, -0.03 - 0.075 * fall - 0.014 * fall * fall, z + nz * d);
      uv.push(0, 0);
      if (j) {
        const a = i * OUT.length + j;
        const b = ((i + 1) % rim.length) * OUT.length + j;
        index.push(a - 1, a, b - 1, b - 1, a, b);
      }
    });
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  if (geo.attributes.normal.getY(1) < 0) {
    geo.setIndex(index.map((_, i) => index[i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1]));
    geo.computeVertexNormals();
  }
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.userData.noSnow = true;
  return mesh;
}

/**
 * The sea between the prison and the far shore: a dark sheet of water that follows the
 * raft (its waves are pinned to the world, so they slide past), banks of sea mist to hide
 * in from the search helicopters, and lit buoys along the way (each a checkpoint).
 */
export class Sea {
  readonly group = new THREE.Group();
  readonly mist: MistBank[];
  readonly buoys: Buoy[];
  private readonly water: THREE.Mesh;
  private readonly mistSprites: THREE.Sprite[] = [];
  private readonly mistMaterials: THREE.SpriteMaterial[];
  private readonly lamps: THREE.Sprite[] = [];

  /**
   * `from` and `to` are the z of the jetty's end and of the far beach; the mist and buoys are
   * strung out between them.
   */
  constructor(from: number, to: number) {
    this.water = waterMesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), waterMaterial({ deep: 0x1b3a42, clear: 2.2, chop: 1.7, foam: 0.8 }));
    this.water.position.y = SEA_LEVEL;
    this.group.add(this.water);

    // Banks of mist, alternating sides of the course, every 130 m or so (the beam of a helicopter can't see into one).
    const rng = mulberry32(2024);
    this.mist = [];
    const length = from - to;
    for (let i = 0; i < 8; i++) {
      const z = from - length * (0.1 + i * 0.105 + rng() * 0.03);
      const side = i % 2 === 0 ? -1 : 1;
      this.mist.push({ x: side * (22 + rng() * 38), z, radius: 34 + rng() * 14 });
    }
    // A few lit buoys down the middle, each a checkpoint (and a spare life jacket).
    this.buoys = [0.2, 0.4, 0.6, 0.8].map((progress, i) => ({ x: (i % 2 ? 1 : -1) * 6, z: from - length * progress, progress }));

    this.mistMaterials = [3, 14, 159].map((seed) => new THREE.SpriteMaterial({ map: fogBankTexture(seed), color: 0xaab8cc, transparent: true, opacity: 0.5, depthWrite: false }));
    for (const bank of this.mist) {
      const count = Math.round(bank.radius / 2.6);
      for (let i = 0; i < count; i++) {
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * bank.radius * 0.85;
        const sprite = new THREE.Sprite(this.mistMaterials[i % 3]);
        const size = 44 + rng() * 40;
        const tall = 6.5 + rng() * 6;
        sprite.scale.set(size * (rng() < 0.5 ? -1 : 1), tall, 1);
        sprite.position.set(bank.x + Math.cos(a) * r, SEA_LEVEL + tall * 0.46, bank.z + Math.sin(a) * r);
        this.group.add(sprite);
        this.mistSprites.push(sprite);
      }
    }
    const buoyBody = new THREE.CylinderGeometry(0.35, 0.5, 1.1, 10);
    const stripe = new THREE.CylinderGeometry(0.38, 0.4, 0.3, 10);
    const lampTexture = glowTexture();
    for (const b of this.buoys) {
      const g = new THREE.Group();
      g.position.set(b.x, SEA_LEVEL + 0.35, b.z);
      g.add(new THREE.Mesh(buoyBody, new THREE.MeshStandardMaterial({ color: 0xc8302a, roughness: 0.5 })));
      const band = new THREE.Mesh(stripe, new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.5 }));
      band.position.y = 0.1;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 6), new THREE.MeshStandardMaterial({ color: 0x444444 }));
      mast.position.y = 1.3;
      const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: lampTexture, color: 0xff5030, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      lamp.scale.set(6, 6, 1);
      lamp.position.y = 2.2;
      g.add(band, mast, lamp);
      this.group.add(g);
      this.lamps.push(lamp);
    }
  }

  /** Low graphics: half the mist sprites (the big overlapping sheets are the costly part). */
  setLite(lite: boolean): void {
    this.mistSprites.forEach((s, i) => (s.visible = !lite || i % 2 === 0));
  }

  /** How hidden a point on the water is by the mist (0 in the clear, 1 in the middle of a bank). */
  mistAt(x: number, z: number): number {
    let best = 0;
    for (const m of this.mist) {
      const d = Math.hypot(x - m.x, z - m.z);
      best = Math.max(best, THREE.MathUtils.smoothstep(m.radius * 0.95 - d, 0, m.radius * 0.45));
    }
    return best;
  }

  /** Slides the water under `center` (the raft or the camera), ripples drifting, mist tinted to the sky. */
  update(center: THREE.Vector3, time: number, mist: THREE.Color): void {
    this.water.position.x = center.x;
    this.water.position.z = center.z;
    // (By night the picture's exposed for the dark, and pale mist would shine out like a lamp.)
    for (const m of this.mistMaterials) m.color.copy(mist).multiplyScalar(glare.value ** 1.35);
    const blink = Math.sin(time * 4) > 0.2 ? 1 : 0.25;
    for (const lamp of this.lamps) lamp.material.opacity = blink;
  }
}
