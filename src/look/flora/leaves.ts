import * as THREE from 'three';
import { mulberry32 } from '../../utils/rng';

/** Sprays of leaves, each painted once on one sheet that every plant shares. */
export type Spray = 'oak' | 'birch' | 'spruce' | 'pine' | 'palm' | 'jungle' | 'fern' | 'banana' | 'bamboo' | 'grass' | 'reed' | 'meadow';

const CELL = 512;
const COLUMNS = 4;
const ROWS = 3;
const LIST: Spray[] = ['oak', 'birch', 'spruce', 'pine', 'palm', 'jungle', 'fern', 'banana', 'bamboo', 'grass', 'reed', 'meadow'];

/** Where a spray is on the sheet: (left, bottom, width, height), a little inside its square so its neighbours don't bleed in. */
export function sprayRect(spray: Spray): [number, number, number, number] {
  const i = LIST.indexOf(spray);
  const pad = 6 / CELL;
  return [((i % COLUMNS) + pad) / COLUMNS, (ROWS - 1 - Math.floor(i / COLUMNS) + pad) / ROWS, (1 - pad * 2) / COLUMNS, (1 - pad * 2) / ROWS];
}

/** A leaf's outline, as half-widths from stalk to tip. */
type Outline = (t: number) => number;
const OVAL: Outline = (t) => Math.sin(Math.PI * Math.pow(t, 0.8)) * 0.5;
const LANCE: Outline = (t) => Math.sin(Math.PI * Math.pow(t, 0.55)) * 0.5;
const LOBED: Outline = (t) => Math.sin(Math.PI * Math.pow(t, 1.15)) * 0.5 * (0.78 + 0.3 * Math.cos(t * 24));
const BLADE: Outline = (t) => 0.5 * Math.min(1, t * 9) * Math.pow(1 - t, 0.62);

interface Tone {
  h: number;
  s: number;
  l: number;
}

/**
 * Paints the same leaves three times over: their colour, where they are, and which way they face
 * (so that light catches some and not others, though the whole spray's one flat card).
 */
class Painter {
  readonly color = Painter.canvas();
  readonly mask = Painter.canvas();
  readonly facing = Painter.canvas();
  ox = 0;
  oy = 0;

  constructor(readonly rng: () => number) {}

  private static canvas(): CanvasRenderingContext2D {
    const c = document.createElement('canvas');
    c.width = COLUMNS * CELL;
    c.height = ROWS * CELL;
    return c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  }

  /** Starts a square of the sheet. Its background is the leaves' own colour, so their edges don't go dark from further off. */
  begin(index: number, back: Tone): void {
    this.ox = (index % COLUMNS) * CELL;
    this.oy = Math.floor(index / COLUMNS) * CELL;
    for (const [ctx, fill] of [[this.color, css(back)], [this.mask, '#000'], [this.facing, 'rgb(128,128,255)']] as const) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(this.ox, this.oy, CELL, CELL);
      ctx.clip();
      ctx.fillStyle = fill;
      ctx.fillRect(this.ox, this.oy, CELL, CELL);
    }
  }

  end(): void {
    for (const ctx of [this.color, this.mask, this.facing]) ctx.restore();
  }

  /** A stalk through a few points, getting thinner. */
  stalk(points: [number, number][], from: number, to: number, tone: Tone): void {
    for (let i = 1; i < points.length; i++) {
      const w = from + ((to - from) * i) / points.length;
      for (const [ctx, style] of [[this.color, css(tone)], [this.mask, '#fff'], [this.facing, 'rgb(128,150,235)']] as const) {
        ctx.strokeStyle = style;
        ctx.lineWidth = w;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(this.ox + points[i - 1][0], this.oy + points[i - 1][1]);
        ctx.lineTo(this.ox + points[i][0], this.oy + points[i][1]);
        ctx.stroke();
      }
    }
  }

  /**
   * One leaf from its stalk at (x, y), pointing along `angle`. The two halves either side of its
   * rib tilt away from each other, and the whole leaf leans its own way.
   */
  leaf(x: number, y: number, length: number, width: number, angle: number, outline: Outline, tone: Tone, options: { lean?: number; vein?: number; curl?: number } = {}): void {
    const { rng } = this;
    const lean = options.lean ?? 0.5;
    const leanX = (rng() - 0.5) * 2 * lean;
    const leanY = (rng() - 0.5) * 2 * lean;
    const curl = (options.curl ?? 0.15) * (rng() - 0.5) * 2;
    const N = 12;
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    const rib: [number, number][] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const bend = curl * t * t * length;
      const px = x + Math.cos(angle) * length * t - Math.sin(angle) * bend;
      const py = y + Math.sin(angle) * length * t + Math.cos(angle) * bend;
      const half = outline(t) * width;
      rib.push([px, py]);
      left.push([px - Math.sin(angle) * half, py + Math.cos(angle) * half]);
      right.push([px + Math.sin(angle) * half, py - Math.cos(angle) * half]);
    }
    const fill = (ctx: CanvasRenderingContext2D, side: [number, number][], style: string | CanvasGradient) => {
      ctx.fillStyle = style;
      ctx.beginPath();
      rib.forEach(([px, py], i) => (i ? ctx.lineTo(this.ox + px, this.oy + py) : ctx.moveTo(this.ox + px, this.oy + py)));
      for (let i = side.length - 1; i >= 0; i--) ctx.lineTo(this.ox + side[i][0], this.oy + side[i][1]);
      ctx.closePath();
      ctx.fill();
    };
    const tip = rib[N];
    [left, right].forEach((side, k) => {
      const lit = tone.l * (k ? 1.08 : 0.92) * (1 + leanY * -0.25);
      const g = this.color.createLinearGradient(this.ox + x, this.oy + y, this.ox + tip[0], this.oy + tip[1]);
      g.addColorStop(0, css({ ...tone, l: lit * 0.78 }));
      g.addColorStop(0.55, css({ ...tone, l: lit }));
      g.addColorStop(1, css({ h: tone.h - 4, s: tone.s * 0.95, l: lit * 1.14 }));
      fill(this.color, side, g);
      fill(this.mask, side, '#fff');
      const s = k ? 1 : -1;
      const nx = leanX + Math.sin(angle) * 0.42 * s;
      const ny = -leanY + Math.cos(angle) * 0.42 * s;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz);
      fill(this.facing, side, `rgb(${Math.round(128 + (nx / len) * 127)},${Math.round(128 + (ny / len) * 127)},${Math.round(128 + (nz / len) * 127)})`);
    });
    if (options.vein) {
      const c = this.color;
      c.strokeStyle = css({ h: tone.h - 8, s: tone.s * 0.7, l: tone.l * 1.45 });
      c.lineWidth = options.vein;
      c.beginPath();
      rib.slice(0, -1).forEach(([px, py], i) => (i ? c.lineTo(this.ox + px, this.oy + py) : c.moveTo(this.ox + px, this.oy + py)));
      c.stroke();
    }
  }
}

const css = (t: Tone): string => `hsl(${t.h.toFixed(1)} ${(t.s * 100).toFixed(1)}% ${(t.l * 100).toFixed(1)}%)`;
const TWIG: Tone = { h: 28, s: 0.25, l: 0.2 };

/**
 * A few twigs from one stalk, each with side shoots that have leaves along them, back ones first
 * and darker. There are gaps between the shoots: it's those that make a tree look like leaves
 * and not like cut-out paper.
 */
function twig(p: Painter, tone: Tone, shape: { length: number; width: number; outline: Outline; leaves: number; twigs: number; vary: number; vein?: number; yellow?: number }): void {
  const { rng } = p;
  const base: [number, number] = [CELL / 2, CELL - 8];
  const all: { x: number; y: number; angle: number; depth: number }[] = [];
  const along = (a: [number, number], b: [number, number], n: number, depth: number, from: number) => {
    const way = Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (let i = 0; i < n; i++) {
      const t = from + ((1 - from) * (i + rng() * 0.5)) / Math.max(1, n - 1);
      all.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, angle: t > 0.94 ? way : way + (i % 2 ? 1 : -1) * (0.55 + rng() * 0.6), depth: depth + rng() * 0.35 });
    }
  };
  for (let k = 0; k < shape.twigs; k++) {
    // Fanned out from the stalk, no two the same length.
    const f = shape.twigs === 1 ? 0 : k / (shape.twigs - 1) - 0.5;
    const way = -Math.PI / 2 + f * 2.05 + (rng() - 0.5) * 0.22;
    const len = CELL * (0.93 - Math.abs(f) * 0.72) * (0.86 + rng() * 0.16);
    const start: [number, number] = [base[0], base[1] - (0.5 - Math.abs(f)) * 60];
    const end: [number, number] = [Math.min(CELL - 46, Math.max(46, start[0] + Math.cos(way) * len)), Math.max(40, start[1] + Math.sin(way) * len)];
    p.stalk([start, [(start[0] + end[0]) / 2 + (rng() - 0.5) * 14, (start[1] + end[1]) / 2], end], 5, 1.6, TWIG);
    const depth = rng() * 0.65;
    const shoots = Math.round(len / (shape.length * 1.55));
    for (let i = 0; i < shoots; i++) {
      const t = 0.26 + (0.72 * (i + rng() * 0.4)) / shoots;
      const from: [number, number] = [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t];
      const a = way + (i % 2 ? 1 : -1) * (0.5 + rng() * 0.55);
      const l = shape.length * (1.5 + rng() * 1.3) * (1.15 - t * 0.6);
      const to: [number, number] = [from[0] + Math.cos(a) * l, from[1] + Math.sin(a) * l];
      p.stalk([from, to], 2.4, 1.2, TWIG);
      along(from, to, shape.leaves, depth, 0.25);
    }
    along(start, end, Math.round(len / (shape.length * 0.9)), depth, 0.3);
  }
  all.sort((a, b) => a.depth - b.depth);
  for (const l of all) {
    const shade = 0.56 + 0.52 * l.depth;
    const old = rng() < (shape.yellow ?? 0.04);
    const size = 0.72 + rng() * 0.46;
    p.leaf(l.x, l.y, shape.length * size, shape.width * size, l.angle, shape.outline, { h: tone.h + (rng() - 0.5) * shape.vary - (old ? 22 : 0), s: tone.s * (0.85 + rng() * 0.3), l: tone.l * shade * (old ? 1.3 : 1) }, { vein: shape.vein });
  }
}

/** A flat spray of needles, like the end of a spruce branch: it fills the square from the bottom to the top. */
function needles(p: Painter, tone: Tone, side: number, length: number): void {
  const { rng } = p;
  const branch = (x: number, y: number, way: number, len: number, level: number) => {
    const ex = x + Math.cos(way) * len;
    const ey = y + Math.sin(way) * len;
    if (level < 2) {
      const n = level === 0 ? side : len > 90 ? 7 : 3;
      for (let i = 0; i < n; i++) {
        const t = 0.08 + (0.86 * i) / n;
        const s = i % 2 ? 1 : -1;
        // (Some twigs longer than their neighbours, so that the edge of it isn't a smooth line.)
        const l = (level === 0 ? len * 0.68 * (1 - t * 0.78) : len * 0.42 * (1 - t * 0.6)) * (0.5 + rng() * 0.62);
        branch(x + (ex - x) * t, y + (ey - y) * t, way + s * (0.72 + rng() * 0.22), l, level + 1);
      }
    }
    p.stalk([[x, y], [ex, ey]], 5 - level * 1.5, 2, { h: 28, s: 0.3, l: 0.17 });
    const count = Math.round(len / 2.7);
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const s = i % 2 ? 1 : -1;
      const a = way + s * (0.5 + rng() * 0.45);
      const shade = 0.62 + rng() * 0.5 + (level === 2 ? 0.12 : 0) + t * 0.12;
      p.leaf(x + (ex - x) * t, y + (ey - y) * t, length * (0.75 + rng() * 0.5), 3.8, a, BLADE, { h: tone.h + (rng() - 0.5) * 14, s: tone.s, l: tone.l * shade }, { lean: 0.9, curl: 0.1 });
    }
  };
  branch(CELL / 2, CELL - 8, -Math.PI / 2, CELL * 0.86, 0);
}

/** A long leaf cut into ribbons either side of a rib (palms and ferns), from the bottom of the square to the top. */
function frond(p: Painter, tone: Tone, options: { pairs: number; half: (t: number) => number; width: number; rake: number; droop: number; gaps: number; rib: Tone; ribWidth: number }): void {
  const { rng } = p;
  const x = CELL / 2;
  const y0 = CELL - 6;
  const y1 = 14;
  for (const back of [true, false]) {
    for (let i = 0; i < options.pairs; i++) {
      const t = (i + 0.5) / options.pairs;
      for (const s of [-1, 1]) {
        if (rng() < options.gaps) continue;
        if (back !== (i * 7 + (s > 0 ? 3 : 0)) % 5 < 2) continue;
        const len = options.half(t) * (0.88 + rng() * 0.2);
        const rake = options.rake * (0.8 + t * 0.75) + (rng() - 0.5) * 0.12;
        const a = s > 0 ? -rake : Math.PI + rake;
        const old = rng() < 0.05;
        p.leaf(x, y0 + (y1 - y0) * t, len, options.width * (0.8 + rng() * 0.4), a, LANCE, { h: tone.h + (rng() - 0.5) * 12 - (old ? 24 : 0), s: tone.s, l: tone.l * (back ? 0.72 : 1) * (0.85 + rng() * 0.3) }, { lean: 0.35, curl: -s * options.droop * 2, vein: 0.8 });
      }
    }
  }
  p.stalk([[x, y0], [x, (y0 + y1) / 2], [x, y1]], options.ribWidth, 2, options.rib);
}

/** Blades of grass standing in a row, back ones darker. */
function blades(p: Painter, tone: Tone, options: { count: number; height: [number, number]; width: [number, number]; bend: number; vary: number; dry: number; heads?: number }): void {
  const { rng } = p;
  for (let i = 0; i < options.count; i++) {
    const depth = i / options.count;
    const x = 26 + rng() * (CELL - 52);
    // Tallest in the middle, so that a tuft has a shape.
    const middle = 1 - Math.pow(Math.abs(x / CELL - 0.5) * 2, 2) * 0.45;
    const h = (options.height[0] + rng() * (options.height[1] - options.height[0])) * middle;
    const w = options.width[0] + rng() * (options.width[1] - options.width[0]);
    const old = rng() < options.dry;
    const angle = -Math.PI / 2 + (x / CELL - 0.5) * 0.75 + (rng() - 0.5) * options.bend;
    const t: Tone = { h: tone.h + (rng() - 0.5) * options.vary - (old ? 34 : 0), s: tone.s * (old ? 0.75 : 1), l: tone.l * (0.62 + depth * 0.5) * (old ? 1.45 : 1) };
    p.leaf(x, CELL + 4, h, w, angle, BLADE, t, { lean: 0.35, curl: 0.5 * options.bend, vein: w > 9 ? 1 : 0 });
    if (options.heads && rng() < options.heads) {
      const tip: [number, number] = [x + Math.cos(angle) * h, CELL + 4 + Math.sin(angle) * h];
      for (let k = 0; k < 9; k++) p.leaf(tip[0] - Math.cos(angle) * k * 5, tip[1] - Math.sin(angle) * k * 5, 13, 5, angle + (k % 2 ? 0.5 : -0.5), OVAL, { h: 46, s: 0.36, l: 0.5 + rng() * 0.12 });
    }
  }
}

const PAINT: Record<Spray, { tone: Tone; draw: (p: Painter, tone: Tone) => void }> = {
  oak: { tone: { h: 80, s: 0.44, l: 0.32 }, draw: (p, t) => twig(p, t, { length: 36, width: 21, outline: LOBED, leaves: 5, twigs: 5, vary: 16, vein: 0.8 }) },
  birch: { tone: { h: 75, s: 0.45, l: 0.35 }, draw: (p, t) => twig(p, t, { length: 27, width: 18, outline: OVAL, leaves: 5, twigs: 6, vary: 18, vein: 0.6, yellow: 0.06 }) },
  jungle: { tone: { h: 96, s: 0.44, l: 0.29 }, draw: (p, t) => twig(p, t, { length: 58, width: 24, outline: OVAL, leaves: 4, twigs: 5, vary: 20, vein: 1.1 }) },
  spruce: { tone: { h: 108, s: 0.32, l: 0.2 }, draw: (p, t) => needles(p, t, 17, 19) },
  pine: {
    tone: { h: 100, s: 0.28, l: 0.3 },
    draw: (p, t) => {
      const { rng } = p;
      const tufts: [number, number, number][] = [[256, 420, 130], [120, 330, 125], [392, 335, 125], [250, 262, 135], [92, 178, 110], [420, 184, 110], [180, 120, 110], [330, 116, 115]];
      p.stalk([[256, 506], [256, 330], [256, 130]], 9, 4, TWIG);
      for (const [x, y] of tufts) p.stalk([[256, y + 60], [x, y]], 6, 3, TWIG);
      for (const [x, y, r] of tufts) for (let i = 0; i < 105; i++) {
        const a = -Math.PI / 2 + (rng() - 0.5) * 4.6;
        p.leaf(x + (rng() - 0.5) * 14, y + (rng() - 0.5) * 30, r * (0.44 + rng() * 0.32), 3.4, a, BLADE, { h: t.h + (rng() - 0.5) * 18, s: t.s, l: t.l * (0.55 + (i / 105) * 0.65) }, { lean: 0.9, curl: 0.12 });
      }
    },
  },
  palm: { tone: { h: 76, s: 0.44, l: 0.3 }, draw: (p, t) => frond(p, t, { pairs: 62, half: (x) => 238 * Math.pow(Math.sin(Math.PI * (0.13 + x * 0.82)), 0.6), width: 11, rake: 0.42, droop: 0.12, gaps: 0.04, rib: { h: 56, s: 0.4, l: 0.42 }, ribWidth: 8 }) },
  fern: { tone: { h: 92, s: 0.5, l: 0.31 }, draw: (p, t) => frond(p, t, { pairs: 40, half: (x) => 205 * Math.pow(1 - x, 0.75) * Math.min(1, x * 7 + 0.4), width: 19, rake: 0.3, droop: 0.05, gaps: 0, rib: { h: 62, s: 0.35, l: 0.28 }, ribWidth: 6 }) },
  banana: {
    tone: { h: 88, s: 0.5, l: 0.33 },
    draw: (p, t) => {
      const { rng } = p;
      const x = CELL / 2;
      const n = 44;
      for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
        const k = i / n;
        const half = 172 * Math.pow(Math.sin(Math.PI * (0.06 + k * 0.9)), 0.55);
        const tear = rng() < 0.14;
        p.leaf(x, CELL - 30 - (CELL - 60) * k, half * (tear ? 0.8 : 1), 34, s > 0 ? -0.34 : Math.PI + 0.34, (u) => 0.5 * (1 - Math.pow(u, 7)), { h: t.h + (rng() - 0.5) * 6 - (tear ? 14 : 0), s: t.s, l: t.l * (0.86 + rng() * 0.24) }, { lean: 0.12, curl: s * -0.08 });
      }
      p.stalk([[x, CELL], [x, CELL / 2], [x, 26]], 14, 4, { h: 74, s: 0.42, l: 0.5 });
    },
  },
  bamboo: { tone: { h: 82, s: 0.46, l: 0.35 }, draw: (p, t) => twig(p, t, { length: 96, width: 15, outline: LANCE, leaves: 5, twigs: 7, vary: 20, vein: 0.8, yellow: 0.06 }) },
  grass: { tone: { h: 82, s: 0.44, l: 0.32 }, draw: (p, t) => blades(p, t, { count: 135, height: [190, 470], width: [9, 17], bend: 0.55, vary: 20, dry: 0.1 }) },
  reed: { tone: { h: 80, s: 0.36, l: 0.31 }, draw: (p, t) => blades(p, t, { count: 46, height: [330, 495], width: [11, 20], bend: 0.22, vary: 16, dry: 0.13 }) },
  meadow: { tone: { h: 74, s: 0.4, l: 0.36 }, draw: (p, t) => blades(p, t, { count: 105, height: [180, 480], width: [6, 11], bend: 0.7, vary: 24, dry: 0.3, heads: 0.22 }) },
};

export interface LeafSheet {
  /** Colour, and where there's leaf at all (alpha). */
  map: THREE.Texture;
  /** Which way each leaf faces, against its card. */
  normalMap: THREE.Texture;
}

let sheet: LeafSheet | null = null;

/** The painted sheet (made the first time it's wanted). */
export function leafSheet(): LeafSheet {
  if (sheet) return sheet;
  const p = new Painter(mulberry32(1917));
  LIST.forEach((name, i) => {
    const { tone, draw } = PAINT[name];
    p.begin(i, { ...tone, l: tone.l * 0.85 });
    draw(p, tone);
    p.end();
  });
  const w = COLUMNS * CELL;
  const h = ROWS * CELL;
  const color = p.color.getImageData(0, 0, w, h).data;
  const mask = p.mask.getImageData(0, 0, w, h).data;
  const facing = p.facing.getImageData(0, 0, w, h).data;
  // Canvases are upside down to a texture, and lose the colour of what's see-through: so the sheet's put together by hand.
  const map = new Uint8Array(w * h * 4);
  const normal = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = (y * w + x) * 4;
      const to = ((h - 1 - y) * w + x) * 4;
      map[to] = color[from];
      map[to + 1] = color[from + 1];
      map[to + 2] = color[from + 2];
      map[to + 3] = mask[from];
      normal[to] = facing[from];
      normal[to + 1] = facing[from + 1];
      normal[to + 2] = facing[from + 2];
      normal[to + 3] = 255;
    }
  }
  const texture = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  sheet = { map: texture(map, true), normalMap: texture(normal, false) };
  return sheet;
}
