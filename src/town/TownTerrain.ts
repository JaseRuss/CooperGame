import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { TownData, Pt } from './TownData';
import { CHRISTMAS } from '../core/season';
import type { Spot } from '../look/Meadow';
import { groundDetail } from '../look/shader';
import { waterMaterial, waterMesh } from '../look/water';

/** What each kind of ground is painted (the base is rough grass). */
const AREA_COLOR: Record<string, string> = {
  grass: '#6b7b42',
  garden: '#667b3e',
  wood: '#4c5a2e',
  scrub: '#6a7443',
  water: '#4c4631',
  basin: '#5d6f3c',
  pitch: '#5d7a39',
  parking: '#8c8e90',
  playground: '#b56d4e',
  allotment: '#75643f',
  school: '#6e8046',
  // Mauricewood Primary's playground, its little all-weather pitch, the lawn and the yard (traced from photos).
  court: '#6f6c66',
  astro: '#4f8a48',
  lawn: '#627a3a',
  yard: '#8c7c64',
};
/** The same at Christmas: under snow, but for the tarmac and the school's playground, which have been swept. */
const SNOWY_COLOR: Record<string, string> = {
  grass: '#dbe4ec',
  garden: '#e2e9f0',
  wood: '#c2ced6',
  scrub: '#cdd7de',
  water: '#a5c3d6',
  basin: '#ccd8df',
  pitch: '#e4ebf1',
  parking: '#a3a7ab',
  playground: '#c2a89c',
  allotment: '#cfd1ce',
  school: '#e0e8ef',
  court: '#8c8e90',
  astro: '#d6e2e2',
  lawn: '#dfe7ee',
  yard: '#b9b6af',
};
/** Pixels across the copy of the map that says where grass grows. */
const SURVEY = 1024;

/** Paint order: big, soft areas first, small hard ones on top. */
const AREA_ORDER = ['grass', 'basin', 'wood', 'scrub', 'allotment', 'school', 'garden', 'pitch', 'parking', 'playground', 'water', 'yard', 'lawn', 'court', 'astro'];
const FOOT = new Set(['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'track']);

/**
 * The ground of the town: the real lie of the land as a mesh (and the same shape as a Rapier
 * trimesh to walk on), with the map painted on it: gardens, woods, playing fields, car parks,
 * pavements and roads.
 */
export class TownTerrain {
  readonly mesh: THREE.Mesh;
  /** The painted map again, small enough to look things up in. */
  private readonly survey: Uint8ClampedArray;

  constructor(world: RAPIER.World, scene: THREE.Scene, private readonly town: TownData, textureSize: number) {
    const { n, step } = town.grid;
    const half = town.half;
    const positions = new Float32Array(n * n * 3);
    const uvs = new Float32Array(n * n * 2);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        positions[k * 3] = -half + i * step;
        positions[k * 3 + 1] = town.sample(i, j);
        positions[k * 3 + 2] = -half + j * step;
        uvs[k * 2] = i / (n - 1);
        uvs[k * 2 + 1] = j / (n - 1);
      }
    }
    const index = new Uint32Array((n - 1) * (n - 1) * 6);
    let w = 0;
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
        // Split along b-c, the same way TownData.heightAt reads the height.
        index.set([a, c, b, b, c, d], w);
        w += 6;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    const painted = this.paint(textureSize);
    const map = new THREE.CanvasTexture(painted);
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const small = document.createElement('canvas');
    small.width = small.height = SURVEY;
    const pen = small.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    pen.drawImage(painted, 0, 0, SURVEY, SURVEY);
    this.survey = pen.getImageData(0, 0, SURVEY, SURVEY).data;
    this.mesh = new THREE.Mesh(geo, groundDetail(new THREE.MeshStandardMaterial({ map, roughness: 0.95 }), CHRISTMAS ? 'snow' : 'grass'));
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
    this.water(scene);

    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(RAPIER.ColliderDesc.trimesh(positions, index), body);
    // A fence of invisible walls just inside the edge of the map.
    const edge = half - 6;
    for (const [x, z, hx, hz] of [[0, -edge, edge, 1], [0, edge, edge, 1], [-edge, 0, 1, edge], [edge, 0, 1, edge]]) {
      world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 120, hz).setTranslation(x, 100, z), body);
    }
  }

  /** The pond, and the burns that run down through the woods. They lie on the ground, which has no beds for them. */
  private water(scene: THREE.Scene): void {
    const pos: number[] = [];
    const bed: number[] = [];
    const index: number[] = [];
    const put = (x: number, z: number, deep: number) => {
      pos.push(x, this.town.heightAt(x, z) + 0.07, z);
      bed.push(deep);
      return bed.length - 1;
    };
    for (const l of this.town.lines) {
      if (l.kind !== 'stream') continue;
      const pts: Pt[] = [];
      for (let i = 1; i < l.pts.length; i++) {
        const [a, b] = [l.pts[i - 1], l.pts[i]];
        const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.5));
        for (let k = i === 1 ? 0 : 1; k <= n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
      }
      pts.forEach((p, i) => {
        const [a, b] = [pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const wide = 0.95 + 0.3 * Math.sin(i * 0.7 + p.x);
        const row = [-1, -0.45, 0.45, 1].map((k) => put(p.x - ((b.z - a.z) / len) * wide * k, p.z + ((b.x - a.x) / len) * wide * k, Math.abs(k) === 1 ? 0 : 0.3));
        if (i > 0) for (let k = 0; k < 3; k++) index.push(row[k] - 4, row[k + 1] - 4, row[k], row[k + 1] - 4, row[k + 1], row[k]);
      });
    }
    for (const a of this.town.areas) {
      if (a.kind !== 'water') continue;
      const mid = { x: a.pts.reduce((t, p) => t + p.x, 0) / a.pts.length, z: a.pts.reduce((t, p) => t + p.z, 0) / a.pts.length };
      const n = a.pts.length;
      let area = 0;
      a.pts.forEach((p, i) => (area += p.x * a.pts[(i + 1) % n].z - a.pts[(i + 1) % n].x * p.z));
      const rings = [[1, 0], [0.88, 0.4], [0.66, 1], [0.33, 1.5], [0.02, 1.7]].map(([k, deep]) => a.pts.map((p) => put(mid.x + (p.x - mid.x) * k, mid.z + (p.z - mid.z) * k, deep)));
      for (let r = 1; r < rings.length; r++) for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const quad = [rings[r - 1][i], rings[r - 1][j], rings[r][i], rings[r][i], rings[r - 1][j], rings[r][j]];
        index.push(...(area > 0 ? quad.reverse() : quad));
      }
    }
    if (!index.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('bed', new THREE.Float32BufferAttribute(bed, 1));
    g.setIndex(index);
    g.computeVertexNormals();
    scene.add(waterMesh(g, waterMaterial({ deep: 0x2a3018, clear: 0.6, chop: 0.25, bed: true, offset: -3 })));
  }

  /** Painted games on the school playground: a hopscotch, a court outline and a centre line, along its longest side. */
  private courtMarkings(ctx: CanvasRenderingContext2D, pts: Pt[], px: (p: Pt) => readonly [number, number], s: number): void {
    let a = pts[0], b = pts[1];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      if (Math.hypot(q.x - p.x, q.z - p.z) > Math.hypot(b.x - a.x, b.z - a.z)) [a, b] = [p, q];
    }
    const c = { x: pts.reduce((t, p) => t + p.x, 0) / pts.length, z: pts.reduce((t, p) => t + p.z, 0) / pts.length };
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const ux = (b.x - a.x) / len, uz = (b.z - a.z) / len;
    const at = (u: number, v: number) => px({ x: c.x + ux * u - uz * v, z: c.z + uz * u + ux * v });
    ctx.strokeStyle = 'rgba(245,245,235,0.9)';
    ctx.lineWidth = Math.max(1, 0.15 * s);
    ctx.beginPath();
    ctx.moveTo(...at(-12, -7)); ctx.lineTo(...at(12, -7)); ctx.lineTo(...at(12, 7)); ctx.lineTo(...at(-12, 7)); ctx.closePath();
    ctx.moveTo(...at(0, -7)); ctx.lineTo(...at(0, 7));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,214,74,0.95)';
    for (let k = 0; k < 6; k++) {
      ctx.beginPath();
      ctx.moveTo(...at(-16 + k * 0.9, -2)); ctx.lineTo(...at(-15.1 + k * 0.9, -2)); ctx.lineTo(...at(-15.1 + k * 0.9, -1.1)); ctx.lineTo(...at(-16 + k * 0.9, -1.1)); ctx.closePath();
      ctx.stroke();
    }
  }

  /** What grass there is at a spot: wherever the map's painted green (gardens, verges, fields). See Meadow. */
  layTurf(x: number, z: number, out: Spot): void {
    out.y = this.town.heightAt(x, z);
    const at = (v: number) => Math.min(SURVEY - 1, Math.max(0, Math.floor((v / (this.town.half * 2) + 0.5) * SURVEY)));
    const k = (at(z) * SURVEY + at(x)) * 4;
    const [r, g, b] = [this.survey[k], this.survey[k + 1], this.survey[k + 2]];
    out.color.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
    // At Christmas what's snowed over is what would be green: the pale and bluish.
    out.grow = CHRISTMAS ? (b > 205 && b >= r ? 0.7 : 0) : THREE.MathUtils.smoothstep((g - Math.max(r, b)) / Math.max(g, 1), 0.08, 0.2);
  }

  /** The map painted at `size` pixels across. */
  private paint(size: number): HTMLCanvasElement {
    const town = this.town;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    const s = size / (town.half * 2);
    const px = (p: Pt) => [(p.x + town.half) * s, (p.z + town.half) * s] as const;
    ctx.fillStyle = CHRISTMAS ? '#d5dfe8' : '#6a7a43';
    ctx.fillRect(0, 0, size, size);
    // A little mottling, so open grass isn't one flat colour.
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < size * 6; i++) {
      ctx.fillStyle = CHRISTMAS ? (rnd() < 0.5 ? 'rgba(90,120,150,0.05)' : 'rgba(255,255,255,0.08)') : rnd() < 0.5 ? 'rgba(40,70,20,0.07)' : 'rgba(200,230,140,0.06)';
      const r = (2 + rnd() * 9) * s;
      ctx.beginPath();
      ctx.arc(rnd() * size, rnd() * size, r, 0, Math.PI * 2);
      ctx.fill();
    }
    const poly = (pts: Pt[]) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(...px(p)) : ctx.moveTo(...px(p))));
      ctx.closePath();
    };
    for (const kind of AREA_ORDER) {
      for (const a of town.areas) {
        if (a.kind !== kind) continue;
        poly(a.pts);
        ctx.fillStyle = (CHRISTMAS ? SNOWY_COLOR : AREA_COLOR)[kind];
        ctx.fill();
        if (kind === 'basin') {
          // A damp, reedy bottom inside the grassy banks.
          ctx.save();
          ctx.clip();
          ctx.strokeStyle = 'rgba(70,95,50,0.55)';
          ctx.lineWidth = 9 * s;
          ctx.stroke();
          ctx.restore();
        }
        if (kind === 'garden' || kind === 'school') {
          ctx.strokeStyle = 'rgba(40,60,20,0.25)';
          ctx.lineWidth = Math.max(1, 0.4 * s);
          ctx.stroke();
        }
        if (kind === 'court') this.courtMarkings(ctx, a.pts, px, s);
        if (kind === 'pitch') {
          ctx.strokeStyle = 'rgba(255,255,255,0.75)';
          ctx.lineWidth = Math.max(1, 0.25 * s);
          ctx.stroke();
        }
      }
    }
    // Driveways from the houses to the street: red block paving, or tarmac.
    ctx.lineCap = 'butt';
    for (const d of town.driveways) {
      ctx.beginPath();
      ctx.moveTo(...px(d.a));
      ctx.lineTo(...px(d.b));
      ctx.strokeStyle = d.paved ? '#a0634c' : '#77736c';
      ctx.lineWidth = 3.2 * s;
      ctx.stroke();
    }
    // Paths and steps (packed gravel), then the roads with their pavements.
    const line = (pts: Pt[]) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(...px(p)) : ctx.moveTo(...px(p))));
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const l of town.lines) {
      if (l.kind !== 'stream') continue;
      line(l.pts);
      ctx.strokeStyle = CHRISTMAS ? '#8d8a80' : '#5d5136';
      ctx.lineWidth = 2.6 * s;
      ctx.stroke();
    }
    for (const r of town.roads) {
      if (!FOOT.has(r.kind)) continue;
      line(r.pts);
      ctx.strokeStyle = CHRISTMAS ? '#bfc0be' : r.kind === 'steps' ? '#9a9890' : '#77725a';
      ctx.lineWidth = r.width * s;
      ctx.stroke();
    }
    const streets = town.roads.filter((r) => !FOOT.has(r.kind));
    for (const r of streets) {
      line(r.pts);
      ctx.strokeStyle = CHRISTMAS ? '#c4c9ce' : '#a9a9a4';
      ctx.lineWidth = (r.width + (r.kind === 'service' ? 0.6 : 3.4)) * s;
      ctx.stroke();
    }
    for (const r of streets) {
      line(r.pts);
      ctx.strokeStyle = '#4f5256';
      ctx.lineWidth = r.width * s;
      ctx.stroke();
    }
    // White lines down the middle of the main roads.
    ctx.setLineDash([3 * s, 4 * s]);
    for (const r of streets) {
      if (r.width < 6.5) continue;
      line(r.pts);
      ctx.strokeStyle = 'rgba(240,240,230,0.85)';
      ctx.lineWidth = Math.max(1, 0.18 * s);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // Driveways and paths round each house are left to the gardens; a soft shadow at the foot of each building.
    ctx.fillStyle = CHRISTMAS ? 'rgba(50,70,95,0.22)' : 'rgba(30,40,25,0.28)';
    for (const b of town.buildings) {
      poly(b.pts.map((p) => ({ x: p.x + 0.5, z: p.z + 0.6 })));
      ctx.fill();
    }
    return canvas;
  }
}
