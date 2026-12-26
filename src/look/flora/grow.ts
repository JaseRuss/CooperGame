import * as THREE from 'three';
import { mulberry32 } from '../../utils/rng';
import { BARKS, type Bark } from './bark';
import { sprayRect, type Spray } from './leaves';

const UP = new THREE.Vector3(0, 1, 0);
export const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

export interface CardOptions {
  /** How far the end hangs down, as a share of the card's length. */
  droop?: number;
  segments?: number;
  /** Fold along the middle: how far the edges are lifted (or, below 0, hang), as a share of the width. */
  fold?: number;
  /** Light and shade: leaves deep in a crown get less light. */
  shade?: number;
  /** Colour over the sheet's own. */
  tint?: THREE.Color;
  /** Leaves are lit as if they were on a ball round here, so that a crown has a light side and a dark side. */
  around?: THREE.Vector3;
  /** How much of its own flat face shows in the lighting. */
  own?: number;
  /** How much the wind catches the end of it. */
  flutter?: number;
  /** Narrower at the base, wider at the end, as a share. */
  taper?: number;
}

/**
 * Puts a plant together: stems as tubes of bark, leaves as cards with a painted spray on them.
 * It all ends up as one mesh. Each point knows what the wind does to it and whether it's wood
 * or leaf (`plant`: flutter, phase, 0 for leaf or 1 + which bark, and 0).
 */
export class Grower {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly plant: number[] = [];
  private readonly index: number[] = [];
  readonly rng: () => number;

  constructor(seed: number) {
    this.rng = mulberry32(seed);
  }

  /** A random number between two others. */
  r(a: number, b: number): number {
    return a + this.rng() * (b - a);
  }

  private point(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, c: THREE.Color, shade: number, flutter: number, phase: number, bark: number): number {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.col.push(c.r * shade, c.g * shade, c.b * shade);
    this.plant.push(flutter, phase, bark, 0);
    return this.pos.length / 3 - 1;
  }

  /** A stem through these points. `repeat` is how many metres of it one length of the bark texture covers. */
  stem(points: THREE.Vector3[], radius: (t: number) => number, bark: Bark, options: { sides?: number; repeat?: number; round?: number; shade?: (t: number) => number; tint?: THREE.Color; flare?: number } = {}): void {
    const sides = options.sides ?? 7;
    const layer = 1 + BARKS.indexOf(bark);
    const curve = points.length > 2 ? new THREE.CatmullRomCurve3(points) : new THREE.LineCurve3(points[0], points[1]);
    const rings = Math.max(1, (points.length - 1) * (points.length > 2 ? 2 : 1));
    const length = curve.getLength();
    const repeat = options.repeat ?? 2.4;
    const tint = options.tint ?? WHITE;
    const n = v3(0, 0, 0);
    let side = v3(1, 0, 0);
    let before = -1;
    for (let i = 0; i <= rings; i++) {
      const t = i / rings;
      const at = curve.getPoint(t);
      const along = curve.getTangent(t).normalize();
      side = side.clone().addScaledVector(along, -side.dot(along));
      if (side.lengthSq() < 1e-4) side.set(0, 0, 1).addScaledVector(along, -along.z);
      side.normalize();
      const other = along.clone().cross(side);
      // A trunk goes on down into the ground, so that no side of it stands clear of a slope.
      const rows = i === 0 && options.flare ? [0.55, 0] : [0];
      for (const under of rows) {
        const first = this.pos.length / 3;
        for (let k = 0; k <= sides; k++) {
          const a = (k / sides) * Math.PI * 2;
          n.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(other, Math.sin(a));
          // Roots spread where the trunk meets the ground.
          const flare = 1 + (options.flare ?? 0) * Math.pow(1 - t, 9) * (1 + 0.5 * Math.sin(a * 4 + 1.3));
          const r = radius(t) * flare;
          this.point(at.clone().addScaledVector(n, r).addScaledVector(along, -under), n.clone(), (k / sides) * (options.round ?? 1), (t * length - under) / repeat, tint, options.shade?.(t) ?? 1, 0, 0, layer);
        }
        if (before >= 0) for (let k = 0; k < sides; k++) {
          const a = before + k;
          const b = first + k;
          this.index.push(a, a + 1, b, b, a + 1, b + 1);
        }
        before = first;
      }
    }
  }

  /** One spray of leaves, its stalk at `base`, reaching out along `along`, its flat face towards `face`. */
  card(base: THREE.Vector3, along: THREE.Vector3, face: THREE.Vector3, length: number, width: number, spray: Spray, options: CardOptions = {}): void {
    const segments = options.segments ?? 1;
    const [u0, v0, uw, vh] = sprayRect(spray);
    const way = along.clone().normalize();
    const side = way.clone().cross(face);
    if (side.lengthSq() < 1e-5) side.set(1, 0, 0).cross(way);
    side.normalize();
    const phase = this.rng();
    const tint = options.tint ?? WHITE;
    const fold = options.fold ?? 0;
    const own = options.own ?? 0.3;
    const flutter = options.flutter ?? 1;
    const across = fold ? [-1, 0, 1] : [-1, 1];
    const at = base.clone();
    let before = -1;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      if (i > 0) at.addScaledVector(way, length / segments);
      const front = side.clone().cross(way).normalize();
      const w = width * 0.5 * (1 + (options.taper ?? 0) * (t - 0.5));
      const first = this.pos.length / 3;
      for (const s of across) {
        const p = at.clone().addScaledVector(side, s * w).addScaledVector(front, Math.abs(s) * fold * width);
        const n = front.clone().addScaledVector(side, -s * fold * 1.6);
        if (options.around) n.multiplyScalar(own).addScaledVector(p.clone().sub(options.around).normalize(), 1 - own);
        this.point(p, n.normalize(), u0 + uw * (s + 1) * 0.5, v0 + vh * t, tint, options.shade ?? 1, flutter * (0.15 + t * 0.85), phase, 0);
      }
      if (before >= 0) for (let k = 0; k < across.length - 1; k++) {
        const a = before + k;
        const b = first + k;
        this.index.push(a, a + 1, b, b, a + 1, b + 1);
      }
      before = first;
      // Each piece hangs a bit more than the one before.
      if (options.droop) way.addScaledVector(UP, -(options.droop * 2.2 * (0.35 + t)) / segments).normalize();
    }
  }

  /** Grows something somewhere other than the middle. */
  at(x: number, y: number, z: number, grow: () => void): void {
    const from = this.pos.length;
    grow();
    for (let i = from; i < this.pos.length; i += 3) {
      this.pos[i] += x;
      this.pos[i + 1] += y;
      this.pos[i + 2] += z;
    }
  }

  /** The finished mesh, sized so that it stands `height` tall. */
  finish(height: number, natural?: number): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('plant', new THREE.Float32BufferAttribute(this.plant, 4));
    g.setIndex(this.index);
    const k = height / (natural ?? this.top());
    g.scale(k, k, k);
    return g;
  }

  top(): number {
    let top = 0;
    for (let i = 1; i < this.pos.length; i += 3) top = Math.max(top, this.pos[i]);
    return top;
  }
}

const WHITE = new THREE.Color(1, 1, 1);
