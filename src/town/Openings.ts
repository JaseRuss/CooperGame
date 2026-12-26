import * as THREE from 'three';

/**
 * The town's windows and doors: painted once into a texture atlas (white uPVC frames with glazing
 * bars, opening lights, reflections and what's behind the glass; panelled front doors in their
 * colours with a glazed panel, letterbox and handle; up-and-over garage doors) and laid on thin
 * quads just out from the walls. The shader then sets each one back into its wall, with the sides of
 * the hole showing as you walk past, and a room behind the glass. A second texture says how rough
 * things are (green: the glass is nearly 0) and whether you can see in (red).
 */

/** A cell of the atlas, in texture coordinates (v up). */
export interface Cell {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

const W = 2048, H = 1024;
/** Pixels trimmed off each side of a cell so mipmaps don't bleed in the neighbours. */
const INSET = 3;

function cell(x: number, y: number, w: number, h: number): Cell {
  return { u0: (x + INSET) / W, u1: (x + w - INSET) / W, v0: 1 - (y + h - INSET) / H, v1: 1 - (y + INSET) / H };
}

/** House windows (1.2 m square): pick one per house. */
export const WINDOWS: Cell[] = [cell(0, 0, 256, 256), cell(256, 0, 256, 256), cell(512, 0, 256, 256), cell(768, 0, 256, 256), cell(0, 256, 256, 256), cell(256, 256, 256, 256)];
/** The school's: a wide aluminium grid. */
export const SCHOOL_WINDOW = cell(512, 256, 256, 256);
/** A double glazed door (the flats' and the school's entrances, 1.9 m wide). */
export const DOUBLE_DOOR = cell(768, 256, 256, 256);
/** Front doors, one per colour in `DOORS` (1 m by 2.05 m). */
export const DOOR_CELLS: Cell[] = [cell(1024, 0, 256, 512), cell(1280, 0, 256, 512), cell(1536, 0, 256, 512), cell(1792, 0, 256, 512), cell(0, 512, 256, 512), cell(256, 512, 256, 512)];
/** Up-and-over garage doors: white, and anthracite grey. */
export const GARAGE_DOORS: Cell[] = [cell(512, 512, 512, 448), cell(1024, 512, 512, 448)];

type G = CanvasRenderingContext2D;

function rnd(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Glass, with sometimes curtains, a blind or nets behind it. (The room and what's reflected are the shader's.) */
function glass(g: G, r: G, x: number, y: number, w: number, h: number, behind: 'none' | 'curtains' | 'blind' | 'nets', seed: number): void {
  const rand = rnd(seed);
  g.fillStyle = '#101417';
  g.fillRect(x, y, w, h);
  r.fillStyle = 'rgb(255,10,0)';
  r.fillRect(x, y, w, h);
  const shut = 'rgb(0,10,0)';
  if (behind === 'curtains') {
    const cw = w * (0.17 + rand() * 0.1);
    const [cr, cg, cb] = [[126, 74, 58], [74, 90, 124], [172, 152, 112], [92, 110, 78]][Math.floor(rand() * 4)];
    for (const cx of [x, x + w - cw]) {
      // Hanging in folds.
      for (let k = 0; k < cw; k++) {
        const v = 0.42 + 0.24 * Math.sin((k / cw) * 19 + seed) + 0.06 * Math.sin((k / cw) * 47);
        g.fillStyle = `rgb(${cr * v},${cg * v},${cb * v})`;
        g.fillRect(cx + k, y, 1.5, h);
      }
      r.fillStyle = shut;
      r.fillRect(cx, y, cw, h);
    }
  } else if (behind === 'blind') {
    const bh = h * (0.25 + rand() * 0.35);
    for (let k = 0; k < bh; k += 7) {
      const slat = g.createLinearGradient(0, y + k, 0, y + k + 7);
      slat.addColorStop(0, '#8f8c82');
      slat.addColorStop(0.8, '#6f6c64');
      slat.addColorStop(1, '#35342f');
      g.fillStyle = slat;
      g.fillRect(x, y + k, w, 7);
    }
    r.fillStyle = shut;
    r.fillRect(x, y, w, bh);
  } else if (behind === 'nets') {
    for (let k = 0; k < w; k++) {
      const v = 96 + 16 * Math.sin(k * 0.33 + seed) + 10 * Math.sin(k * 0.81);
      g.fillStyle = `rgb(${v},${v},${v - 3})`;
      g.fillRect(x + k, y + h * 0.45, 1.5, h * 0.55);
    }
    r.fillStyle = 'rgb(70,10,0)';
    r.fillRect(x, y + h * 0.45, w, h * 0.55);
  }
  // The frame's shadow on what's behind, along the top and left.
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(x, y, w, 4);
  g.fillRect(x, y, 3, h);
}

/** A window frame `fw` wide round (x, y, w, h), with its panes split into columns and an optional top light. */
function windowCell(g: G, r: G, x: number, y: number, w: number, h: number, o: { frame: string; cols: number[]; transom?: number; bars?: [number, number]; behind: 'none' | 'curtains' | 'blind' | 'nets'; seed: number }): void {
  const fw = 14;
  r.fillStyle = 'rgb(0,96,0)'; // (uPVC has a bit of a shine)
  r.fillRect(x, y, w, h);
  g.fillStyle = o.frame;
  g.fillRect(x, y, w, h);
  // Where the opening part shuts into the frame.
  g.strokeStyle = 'rgba(0,0,0,0.28)';
  g.lineWidth = 1.5;
  g.strokeRect(x + 11, y + 11, w - 22, h - 22);
  const ix = x + 6 + fw, iy = y + 6 + fw, iw = w - 12 - 2 * fw, ih = h - 12 - 2 * fw;
  glass(g, r, ix, iy, iw, ih, o.behind, o.seed);
  // Mullions between the columns (fractions across), and transom bars over the opening lights.
  const bar = 10;
  let left = ix;
  const edges = [...o.cols, 1];
  for (let k = 0; k < edges.length; k++) {
    const right = ix + iw * edges[k];
    if (k < edges.length - 1) {
      g.fillStyle = o.frame;
      g.fillRect(right - bar / 2, iy, bar, ih);
      g.fillStyle = 'rgba(0,0,0,0.2)';
      g.fillRect(right + bar / 2, iy, 2, ih);
    }
    // The middle of three panes is fixed: no opening light over it.
    if (o.transom !== undefined && !(edges.length === 3 && k === 1)) {
      const ty = iy + ih * o.transom;
      g.fillStyle = o.frame;
      g.fillRect(left, ty - bar / 2, right - left, bar);
    }
    left = right;
  }
  if (o.bars) {
    // Georgian bars: a thin grid over each pane.
    const [nx, ny] = o.bars;
    g.fillStyle = o.frame;
    for (let i = 1; i < nx; i++) g.fillRect(ix + (iw * i) / nx - 2, iy, 4, ih);
    for (let j = 1; j < ny; j++) g.fillRect(ix, iy + (ih * j) / ny - 2, iw, 4);
  }
  // Highlight on the frame's top edge and shade under it.
  g.fillStyle = 'rgba(255,255,255,0.25)';
  g.fillRect(x, y + h - 18, w, 3);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(x, y + h - 5, w, 5);
}

/** A front door: a white frame, the door in `paint`, raised panels, a glazed panel, letterbox, handle and knocker. */
function doorCell(g: G, r: G, x: number, y: number, w: number, h: number, paint: string, style: number, seed: number): void {
  g.fillStyle = '#f2f2ee';
  g.fillRect(x, y, w, h);
  r.fillStyle = 'rgb(0,150,0)';
  r.fillRect(x, y, w, h);
  // Frame, with a fanlight over the door.
  g.fillStyle = '#f2f2ee';
  g.fillRect(x + 6, y + 6, w - 12, h - 6);
  const fan = 70;
  glass(g, r, x + 22, y + 20, w - 44, fan - 22, 'none', seed);
  g.fillStyle = '#f2f2ee';
  g.fillRect(x + 6, y + fan, w - 12, 12);
  const dx = x + 22, dy = y + fan + 12, dw = w - 44, dh = h - fan - 12;
  g.fillStyle = paint;
  g.fillRect(dx, dy, dw, dh);
  r.fillStyle = 'rgb(0,110,0)';
  r.fillRect(dx, dy, dw, dh);
  /** A raised (or sunk) panel. */
  const panel = (px: number, py: number, pw: number, ph: number) => {
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(px, py, pw, 4);
    g.fillRect(px, py, 4, ph);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(px, py + ph - 4, pw, 4);
    g.fillRect(px + pw - 4, py, 4, ph);
  };
  const m = 18;
  if (style === 0) {
    // Two glazed panels at the top, two raised below.
    const pw = (dw - 3 * m) / 2;
    for (const k of [0, 1]) {
      glass(g, r, dx + m + k * (pw + m), dy + m, pw, dh * 0.32, 'nets', seed + k);
      panel(dx + m + k * (pw + m), dy + dh * 0.45, pw, dh * 0.45);
    }
  } else if (style === 1) {
    // A tall narrow strip of glass up one side.
    glass(g, r, dx + dw * 0.62, dy + m, dw * 0.18, dh - 2 * m, 'none', seed);
    panel(dx + m, dy + m, dw * 0.45, dh * 0.42);
    panel(dx + m, dy + dh * 0.52, dw * 0.45, dh * 0.42);
  } else if (style === 2) {
    // A half-moon of glass and three panels.
    g.save();
    g.beginPath();
    g.arc(dx + dw / 2, dy + dh * 0.3, dw * 0.3, Math.PI, 0);
    g.closePath();
    g.clip();
    glass(g, r, dx + dw * 0.2, dy + dh * 0.3 - dw * 0.3, dw * 0.6, dw * 0.3, 'none', seed);
    g.restore();
    for (let k = 0; k < 3; k++) panel(dx + m, dy + dh * 0.36 + k * dh * 0.2, dw - 2 * m, dh * 0.16);
  } else {
    // Six panels, Georgian style.
    const pw = (dw - 3 * m) / 2;
    const ph = [dh * 0.14, dh * 0.3, dh * 0.3];
    let py = dy + m;
    for (const hh of ph) {
      panel(dx + m, py, pw, hh);
      panel(dx + 2 * m + pw, py, pw, hh);
      py += hh + m * 0.8;
    }
  }
  // Letterbox, handle and knocker in brushed steel.
  g.fillStyle = '#c9c9c4';
  g.fillRect(dx + dw * 0.3, dy + dh * 0.5, dw * 0.4, 10);
  g.fillStyle = '#3a3a38';
  g.fillRect(dx + dw * 0.32, dy + dh * 0.5 + 3, dw * 0.36, 4);
  g.fillStyle = '#d8d8d2';
  g.fillRect(dx + dw - 30, dy + dh * 0.44, 8, 46);
  g.beginPath();
  g.arc(dx + dw - 26, dy + dh * 0.44 + 70, 6, 0, Math.PI * 2);
  g.fill();
  // Weather bar at the foot.
  g.fillStyle = '#b8b8b4';
  g.fillRect(dx, dy + dh - 12, dw, 12);
  const rand = rnd(seed + 9);
  if (rand() < 0.5) {
    g.fillStyle = '#c9b46a';
    g.font = '700 20px sans-serif';
    g.textAlign = 'center';
    g.fillText(String(1 + Math.floor(rand() * 90)), dx + dw / 2, dy + dh * 0.27);
  }
}

/** An up-and-over garage door: vertical ribs in a frame, with a handle at the bottom. */
function garageCell(g: G, r: G, x: number, y: number, w: number, h: number, paint: string, rib: string): void {
  g.fillStyle = '#e8e8e4';
  g.fillRect(x, y, w, h);
  r.fillStyle = 'rgb(0,130,0)';
  r.fillRect(x, y, w, h);
  g.fillStyle = '#e8e8e4';
  g.fillRect(x + 6, y + 6, w - 12, h - 6);
  g.fillStyle = paint;
  g.fillRect(x + 20, y + 20, w - 40, h - 20);
  for (let k = x + 32; k < x + w - 30; k += 18) {
    g.fillStyle = rib;
    g.fillRect(k, y + 20, 3, h - 20);
    g.fillStyle = 'rgba(255,255,255,0.15)';
    g.fillRect(k + 3, y + 20, 2, h - 20);
  }
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(x + 20, y + 20, w - 40, 6);
  g.fillStyle = '#9a9a96';
  g.fillRect(x + w / 2 - 30, y + h - 70, 60, 14);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(x + 20, y + h - 26, w - 40, 26);
}

/** The atlas's own colours for the doors, in the order of `DOORS` in Buildings. */
export const DOOR_PAINT = ['#7a2a2a', '#2a4a7a', '#2f5a35', '#e8e8e0', '#3a3a3a', '#8a6a2a'];

let material: THREE.MeshStandardMaterial | null = null;

/** How far back in the wall they're set, in metres. */
const SET_BACK = 0.11;

/**
 * Sets the windows and doors back into the wall: what's seen of each is worked out from where the line
 * of sight comes out at the back of the hole, or which of its sides it hits on the way. Behind the
 * glass there's a room, and on it the sky.
 */
function setBack(mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 cell;
attribute vec4 hole; // metres from its left and up from its foot, and its width and height
varying vec4 vCell;
varying vec4 vHole;
varying vec3 vSeed;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vCell = cell;
vHole = hole;
vSeed = position - vec3(normal.z, 0.0, -normal.x) * hole.x - vec3(0.0, hole.y, 0.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vCell;
varying vec4 vHole;
varying vec3 vSeed;
float holeHash(float n) { return fract(sin(n) * 43758.5453); }`)
      .replace('#include <map_fragment>', `
vec3 outward = normalize(vNormal);
vec3 upward = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
vec3 across = cross(upward, outward);
vec3 sight = -normalize(vViewPosition);
vec3 into = vec3(dot(sight, across), dot(sight, upward), max(-dot(sight, outward), 0.02));
vec2 slip = into.xy / into.z;
vec2 size = vHole.zw;
// How deep it goes before it hits a side.
vec2 toSide = (step(vec2(0.0), slip) * size - vHole.xy) / (abs(slip) + 1e-4) * (step(vec2(0.0), slip) * 2.0 - 1.0);
float deep = min(${SET_BACK.toFixed(3)}, min(toSide.x, toSide.y));
bool side = deep < ${SET_BACK.toFixed(3)};
vec2 onIt = clamp(vHole.xy + slip * deep, vec2(0.0), size);
vec2 uvAt = mix(vCell.xy, vCell.zw, onIt / size);
vec2 du = dFdx(vMapUv);
vec2 dv = dFdy(vMapUv);
vec4 kind = textureGrad(roughnessMap, uvAt, du, dv);
diffuseColor *= textureGrad(map, uvAt, du, dv);
bool pane = !side && kind.g < 0.2;
if (side) diffuseColor.rgb = vec3(0.62, 0.61, 0.58) * (toSide.x < toSide.y ? 0.92 : slip.y > 0.0 ? 0.7 : 1.0);
#if NUM_DIR_LIGHTS > 0
{
  // The edge of the hole throws its shadow across the frame.
  vec3 sun = vec3(dot(directionalLights[0].direction, across), dot(directionalLights[0].direction, upward), dot(directionalLights[0].direction, outward));
  vec2 from = onIt + sun.xy / max(sun.z, 0.02) * deep;
  vec2 past = max(-from, from - size);
  diffuseColor.rgb *= mix(1.0, 0.36, smoothstep(-0.004, 0.012, max(past.x, past.y)) * step(0.0, sun.z));
}
#endif
diffuseColor.rgb *= 0.72 + 0.28 * smoothstep(0.0, 0.14, min(min(onIt.x, size.x - onIt.x), min(onIt.y + 0.06, size.y - onIt.y)) + (side ? 0.12 - deep : 0.0));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = side ? 0.95 : pane ? 0.035 : kind.g;')
      .replace('#include <normal_fragment_maps>', `
float who = holeHash(dot(floor(vSeed * 9.0), vec3(12.99, 37.72, 78.23)));
if (side) normal = toSide.x < toSide.y ? -across * sign(slip.x) : -upward * sign(slip.y);
else if (pane) {
  // No two panes hang quite true, and none's quite flat.
  float leaf = step(0.5, onIt.x / size.x) + 2.0 * step(0.7, onIt.y / size.y);
  vec2 lean = vec2(holeHash(who * 91.0 + leaf), holeHash(who * 57.0 + leaf + 5.0)) - 0.5;
  lean = lean * 0.03 + 0.006 * vec2(sin(onIt.y * 7.0 + who * 40.0), sin(onIt.x * 8.0 + who * 60.0));
  normal = normalize(normal + across * lean.x + upward * lean.y);
}`)
      .replace('#include <emissivemap_fragment>', `
if (pane) {
  // The room: as deep as it's wide or so, lit only by the window.
  vec3 room = vec3(size.x + 1.7, 2.4, 3.0 + who * 1.6);
  vec3 at = vec3(onIt.x + 0.5 + 0.7 * who, onIt.y + (size.y > 1.6 ? 0.0 : 0.85), 0.0);
  vec3 dir = vec3(into.xy, into.z);
  vec3 far = (step(vec3(0.0), dir) * room - at) / (dir + vec3(1e-5));
  float t = min(far.x, min(far.y, far.z));
  vec3 hit = at + dir * t;
  vec3 paint = mix(vec3(0.75, 0.7, 0.6), mix(vec3(0.55, 0.63, 0.66), vec3(0.72, 0.62, 0.55), holeHash(who * 7.0)), holeHash(who * 3.0));
  vec3 seen2 = t == far.y ? (dir.y > 0.0 ? vec3(0.85) : vec3(0.33, 0.25, 0.19)) : paint;
  // Something on the back wall: a picture, a door or a dark dresser.
  if (t == far.z) {
    vec2 thing = abs(hit.xy - vec2(room.x * (0.3 + 0.4 * holeHash(who * 11.0)), who < 0.5 ? 1.0 : 1.5)) - (who < 0.5 ? vec2(0.42, 1.0) : vec2(0.35, 0.26));
    seen2 *= mix(0.34, 1.0, step(0.0, max(thing.x, thing.y)));
  }
  float faint = (0.05 + 0.24 / (1.0 + hit.z * hit.z * 0.9)) * (t == far.y && dir.y < 0.0 ? 1.5 : 1.0);
  totalEmissiveRadiance = seen2 * faint * 0.34 * kind.r;
  diffuseColor.rgb *= 0.6 * (1.0 - kind.r);
}`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
if (pane) material.specularColor = material.specularColorBlended = vec3(0.13);`);
  };
  mat.customProgramCacheKey = () => 'set back';
  return mat;
}

/** The one material all the windows and doors share. */
export function openingsMaterial(): THREE.MeshStandardMaterial {
  if (material) return material;
  const make = (fill: string): [HTMLCanvasElement, G] => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d') as G;
    g.fillStyle = fill;
    g.fillRect(0, 0, W, H);
    return [c, g];
  };
  const [cc, g] = make('#808080');
  const [rc, r] = make('rgb(0,192,0)');
  const white = '#f3f3ef', grey = '#3d4145';
  windowCell(g, r, 0, 0, 256, 256, { frame: white, cols: [0.5], transom: 0.3, behind: 'none', seed: 11 });
  windowCell(g, r, 256, 0, 256, 256, { frame: white, cols: [0.5], transom: 0.3, behind: 'curtains', seed: 12 });
  windowCell(g, r, 512, 0, 256, 256, { frame: white, cols: [0.33, 0.67], transom: 0.28, behind: 'nets', seed: 13 });
  windowCell(g, r, 768, 0, 256, 256, { frame: grey, cols: [0.5], behind: 'blind', seed: 14 });
  windowCell(g, r, 0, 256, 256, 256, { frame: white, cols: [0.5], bars: [4, 3], behind: 'none', seed: 15 });
  windowCell(g, r, 256, 256, 256, 256, { frame: grey, cols: [0.4], transom: 0.3, behind: 'curtains', seed: 16 });
  windowCell(g, r, 512, 256, 256, 256, { frame: '#a9aeb2', cols: [0.25, 0.5, 0.75], transom: 0.35, behind: 'blind', seed: 17 });
  // The double door: two glazed leaves in grey aluminium.
  windowCell(g, r, 768, 256, 256, 256, { frame: '#5c6266', cols: [0.5], transom: 0.15, behind: 'none', seed: 18 });
  g.fillStyle = '#c9c9c4';
  g.fillRect(768 + 118, 256 + 120, 6, 50);
  g.fillRect(768 + 132, 256 + 120, 6, 50);
  DOOR_PAINT.forEach((paint, i) => {
    const c = DOOR_CELLS[i];
    doorCell(g, r, Math.round(c.u0 * W) - INSET, Math.round((1 - c.v1) * H) - INSET, 256, 512, paint, i % 4, 30 + i);
  });
  garageCell(g, r, 512, 512, 512, 448, '#ecebe6', 'rgba(0,0,0,0.14)');
  garageCell(g, r, 1024, 512, 512, 448, '#45494d', 'rgba(0,0,0,0.3)');
  const map = new THREE.CanvasTexture(cc);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.anisotropy = 8;
  material = setBack(new THREE.MeshStandardMaterial({ map, roughnessMap, roughness: 1 }));
  return material;
}

/** Textured quads for windows and doors, merged into one mesh. */
export class OpeningWriter {
  private readonly pos: number[] = [];
  private readonly norm: number[] = [];
  private readonly uv: number[] = [];
  private readonly cell: number[] = [];
  private readonly hole: number[] = [];

  /** A quad a-b-c-d (bottom left, bottom right, top right, top left seen from outside) showing `c`. */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, cl: Cell): void {
    const n = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
    const wide = a.distanceTo(b);
    const tall = a.distanceTo(d);
    const put = (p: THREE.Vector3, u: number, v: number) => {
      this.pos.push(p.x, p.y, p.z);
      this.norm.push(n.x, n.y, n.z);
      this.uv.push(u, v);
      this.cell.push(cl.u0, cl.v0, cl.u1, cl.v1);
      this.hole.push(u === cl.u0 ? 0 : wide, v === cl.v0 ? 0 : tall, wide, tall);
    };
    put(a, cl.u0, cl.v0);
    put(b, cl.u1, cl.v0);
    put(c, cl.u1, cl.v1);
    put(a, cl.u0, cl.v0);
    put(c, cl.u1, cl.v1);
    put(d, cl.u0, cl.v1);
  }

  get triangles(): number {
    return this.pos.length / 9;
  }

  build(): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('cell', new THREE.Float32BufferAttribute(this.cell, 4));
    g.setAttribute('hole', new THREE.Float32BufferAttribute(this.hole, 4));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, openingsMaterial());
    m.receiveShadow = true;
    return m;
  }
}
