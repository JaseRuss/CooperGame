import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ironwork, laidTiles, masonry, windowGlass } from '../look/aged';
import { PartBuilder } from '../utils/modelKit';
import { plastic } from '../utils/plastic';

/**
 * Things that stand about in army yards, built here instead of loaded. `AssetLibrary` hands them
 * out along with the kits' models, so they're in the kits' own units: a container is `CONTAINER`
 * times this size in the game, a length of fence `FENCE` times, a fuel tank `FUEL_TANK` times, and
 * the water tower and the chimney `PLANT` times.
 */
const CONTAINER = 11;
const FENCE = 12;
const FUEL_TANK = 8;
const PLANT = 10;

function scaled(p: PartBuilder, by: number): { root: THREE.Group; inner: THREE.Group } {
  const root = new THREE.Group();
  const inner = new THREE.Group();
  inner.scale.setScalar(1 / by);
  p.buildInto(inner);
  root.add(inner);
  return { root, inner };
}

/** Sheet steel pressed into ribs, `long` by `tall`, standing up along X with its foot at y 0 and facing +Z. */
function ribbed(long: number, tall: number, rib: number, deep: number): THREE.BufferGeometry {
  const count = Math.round(long / rib);
  const w = long / count;
  const profile: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const x = -long / 2 + i * w;
    profile.push([x, 0], [x + w * 0.3, 0], [x + w * 0.45, -deep], [x + w * 0.85, -deep]);
  }
  profile.push([long / 2, 0]);
  const position: number[] = [];
  for (let i = 0; i + 1 < profile.length; i++) {
    const [[x0, z0], [x1, z1]] = [profile[i], profile[i + 1]];
    position.push(x0, 0, z0, x1, 0, z1, x1, tall, z1, x0, 0, z0, x1, tall, z1, x0, tall, z0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.computeVertexNormals();
  return g;
}

/** A sheet of corrugated iron standing up along X with its foot at y 0, facing +Z, its corrugations `rib` metres apart. */
export function corrugatedSheet(long: number, tall: number, rib: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(long, tall, Math.round((long / rib) * 6), 1).translate(0, tall / 2, 0);
  const [at, nor] = [g.attributes.position, g.attributes.normal];
  const turn = (Math.PI * 2) / rib;
  const deep = rib * 0.11;
  for (let i = 0; i < at.count; i++) {
    const a = at.getX(i) * turn;
    at.setZ(i, Math.sin(a) * deep);
    const slope = -Math.cos(a) * deep * turn;
    const l = Math.hypot(1, slope);
    nor.setXYZ(i, slope / l, 0, 1 / l);
  }
  return g;
}

/**
 * A hangar's shell, `r` metres high and `long` deep (along Z): sheets of iron with corrugations
 * `rib` metres apart running over the top, and flat ends.
 */
export function corrugatedArch(r: number, long: number, rib: number): THREE.BufferGeometry {
  const sheet = new THREE.CylinderGeometry(r, r, long, 28, Math.round((long / rib) * 5), true, -Math.PI / 2, Math.PI);
  const [at, nor] = [sheet.attributes.position, sheet.attributes.normal];
  const turn = (Math.PI * 2) / rib;
  const deep = rib * 0.106;
  for (let i = 0; i < at.count; i++) {
    const [nx, nz, y] = [nor.getX(i), nor.getZ(i), at.getY(i)];
    const out = r + Math.sin(y * turn) * deep;
    const slope = -Math.cos(y * turn) * deep * turn;
    const l = Math.hypot(1, slope);
    at.setXYZ(i, nx * out, y, nz * out);
    nor.setXYZ(i, nx / l, slope / l, nz / l);
  }
  const ends = [1, -1].map((e) => new THREE.CircleGeometry(r + 0.05, 28, 0, Math.PI).rotateX(e > 0 ? -Math.PI / 2 : Math.PI / 2).rotateY(e > 0 ? Math.PI : 0).translate(0, (e * long) / 2, 0));
  return (mergeGeometries([sheet, ...ends]) ?? sheet).rotateX(-Math.PI / 2);
}

let lettering: THREE.MeshStandardMaterial | null = null;
/** The numbers stencilled on a container: three sets of them, one above another. */
function stencils(): THREE.MeshStandardMaterial {
  if (lettering) return lettering;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const c = canvas.getContext('2d') as CanvasRenderingContext2D;
  c.fillStyle = '#e8e6de';
  ['TOYU 402117', 'CPRU 193358', 'GRNU 770264'].forEach((name, i) => {
    c.font = 'bold 62px "Arial Narrow", Arial, sans-serif';
    c.fillText(name, 8, i * 128 + 58, 420);
    c.font = '26px "Arial Narrow", Arial, sans-serif';
    c.fillText('MAX.GR. 30,480 KG   TARE 2,230 KG', 10, i * 128 + 94, 430);
    c.strokeStyle = '#e8e6de';
    c.lineWidth = 4;
    c.strokeRect(446, i * 128 + 16, 42, 46);
    c.font = 'bold 40px Arial, sans-serif';
    c.fillText(String([4, 7, 1][i]), 456, i * 128 + 54);
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  lettering = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  return lettering;
}

/** A steel shipping container: ribbed sides, a frame with castings at its corners, and a pair of doors at the +Z end. */
export function shippingContainer(color: number, which: number): THREE.Group {
  const [w, h, l] = [0.38 * CONTAINER, 0.35 * CONTAINER, 0.82 * CONTAINER - 0.08];
  const paint = ironwork(color, 0.75);
  const frame = ironwork(new THREE.Color(color).multiplyScalar(0.82).getHex(), 0.85);
  const steel = ironwork(0x8d9194, 0.5);
  const dark = plastic(0x17181a);
  const p = new PartBuilder();
  const [hw, hl] = [w / 2, l / 2];
  const base = 0.17;
  // The sheet: sides, the far end, and the roof.
  const side = ribbed(l - 0.3, h - base - 0.2, 0.29, 0.055);
  for (const s of [-1, 1]) p.add(side, paint, s * (hw - 0.045), base + 0.14, 0, 0, (s * Math.PI) / 2, 0);
  p.add(ribbed(w - 0.3, h - base - 0.2, 0.29, 0.055), paint, 0, base + 0.14, -hl + 0.05, 0, Math.PI, 0);
  p.add(ribbed(l - 0.24, w - 0.24, 0.33, 0.02).rotateX(-Math.PI / 2), paint, hw - 0.12, h - 0.045, 0, 0, Math.PI / 2, 0);
  // The frame, and the castings a crane takes hold of.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      p.add(new THREE.BoxGeometry(0.15, h - 0.3, 0.15), frame, sx * (hw - 0.075), h / 2, sz * (hl - 0.075));
      for (const y of [0.1, h - 0.09]) {
        p.add(new THREE.BoxGeometry(0.2, 0.19, 0.24), steel, sx * (hw - 0.1), y, sz * (hl - 0.12));
        p.add(new THREE.BoxGeometry(0.012, 0.075, 0.12), dark, sx * hw, y, sz * (hl - 0.12));
        p.add(new THREE.BoxGeometry(0.09, 0.075, 0.012), dark, sx * (hw - 0.1), y, sz * hl);
      }
    }
    p.add(new THREE.BoxGeometry(0.1, 0.2, l - 0.4), frame, sx * (hw - 0.05), base + 0.05, 0);
    p.add(new THREE.BoxGeometry(0.09, 0.1, l - 0.4), frame, sx * (hw - 0.045), h - 0.05, 0);
  }
  for (const sz of [-1, 1]) {
    p.add(new THREE.BoxGeometry(w - 0.34, 0.18, 0.12), frame, 0, base + 0.04, sz * (hl - 0.06));
    p.add(new THREE.BoxGeometry(w - 0.34, 0.16, 0.12), frame, 0, h - 0.08, sz * (hl - 0.06));
  }
  // Forklift pockets, and the floor under it.
  p.add(new THREE.BoxGeometry(w - 0.12, 0.08, l - 0.3), dark, 0, base + 0.02, 0);
  // Doors: a panel each with shallow swages, on hinges, with two locking bars and their handles.
  const doorW = (w - 0.32) / 2;
  const doorH = h - base - 0.3;
  for (const s of [-1, 1]) {
    const x = s * (doorW / 2 + 0.01);
    p.add(new THREE.BoxGeometry(doorW - 0.03, doorH, 0.05), paint, x, base + 0.14 + doorH / 2, hl - 0.075);
    for (let i = 0; i < 5; i++) p.add(new THREE.BoxGeometry(doorW - 0.32, doorH * 0.115, 0.03), paint, x, base + 0.14 + doorH * (0.12 + i * 0.19), hl - 0.045);
    for (let i = 0; i < 4; i++) p.add(new THREE.BoxGeometry(0.14, 0.12, 0.05), steel, s * (hw - 0.17), base + 0.14 + doorH * (0.09 + i * 0.27), hl - 0.02);
    for (const at of [0.27, 0.74]) {
      const bx = s * doorW * at;
      p.add(new THREE.CylinderGeometry(0.022, 0.022, doorH + 0.24, 10), steel, bx, base + 0.14 + doorH / 2, hl + 0.005);
      for (const y of [0.05, 0.36, 0.68, 0.96]) p.add(new THREE.BoxGeometry(0.12, 0.055, 0.05), steel, bx, base + 0.14 + doorH * y, hl - 0.012);
      p.add(new THREE.BoxGeometry(0.42, 0.045, 0.02), steel, bx - s * 0.18, base + 0.14 + doorH * 0.34 + (at > 0.5 ? 0.07 : 0), hl + 0.03);
      p.add(new THREE.BoxGeometry(0.07, 0.1, 0.05), steel, bx - s * 0.34, base + 0.14 + doorH * 0.34 + (at > 0.5 ? 0.07 : 0), hl + 0.012);
    }
  }
  p.add(new THREE.BoxGeometry(0.02, doorH, 0.02), dark, 0, base + 0.14 + doorH / 2, hl - 0.045);
  const { root, inner } = scaled(p, CONTAINER);
  // Its number, high up on a door and at one end of each side.
  const plate = (long: number, x: number, y: number, z: number, turn: number) => {
    const g = new THREE.PlaneGeometry(long, long / 4);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (which + 1 - uv.getY(i)) / 3);
    const mesh = new THREE.Mesh(g, stencils());
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
    mesh.receiveShadow = true;
    mesh.userData.noSnow = true;
    inner.add(mesh);
  };
  plate(1.35, 0.98, h - 0.62, hl + 0.004, 0);
  for (const s of [-1, 1]) plate(2.1, s * (hw - 0.03), h - 0.72, s * -(hl - 1.6), (s * Math.PI) / 2);
  return root;
}

/** Chain-link: wire woven into diamonds. Its `uv` is in metres. From far off, where the wires are finer than a pixel, it's a grey haze. */
function chainLink(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0x9aa09f, roughness: 0.5, metalness: 0.5, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
  mat.defines = { USE_UV: '' };
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 at = vec2(vUv.x + vUv.y, vUv.x - vUv.y) / 0.085;
  vec2 pixel = max(fwidth(at), vec2(1e-4));
  vec2 d = abs(fract(at) - 0.5);
  float wire = 0.055;
  vec2 thin = smoothstep(vec2(0.35), vec2(0.9), pixel);
  vec2 line = mix(clamp((wire + pixel * 0.5 - d) / pixel, 0.0, 1.0), vec2(2.0 * wire), thin);
  diffuseColor.a *= 1.0 - (1.0 - line.x) * (1.0 - line.y);
}`);
  };
  mat.customProgramCacheKey = () => 'chain-link';
  return mat;
}

/** A length of security fence along Z: chain-link between steel posts, with three strands of barbed wire leaning out (to +X) at the top. */
export function securityFence(): THREE.Group {
  const long = 0.38 * FENCE;
  const h = 2.35;
  const p = new PartBuilder();
  const steel = ironwork(0x868c8c, 0.35);
  const wire = ironwork(0x5c605f, 0.6);
  for (const z of [-long / 2, 0]) {
    p.add(new THREE.CylinderGeometry(0.035, 0.035, h + 0.6, 10), steel, 0, h / 2 - 0.3, z);
    p.beam(new THREE.Vector3(0, h, z), new THREE.Vector3(0.32, h + 0.36, z), 0.05, steel, true);
    p.add(new THREE.CylinderGeometry(0.15, 0.19, 0.3, 10), ironwork(0x8d8a82, 0), 0, -0.05, z);
  }
  p.add(new THREE.CylinderGeometry(0.02, 0.02, long, 8), steel, 0, h, 0, Math.PI / 2);
  p.add(new THREE.CylinderGeometry(0.008, 0.008, long, 5), wire, 0, 0.1, 0, Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const at = 0.35 + i * 0.32;
    const [x, y] = [0.32 * at, h + 0.36 * at];
    p.add(new THREE.CylinderGeometry(0.006, 0.006, long, 4), wire, x, y, 0, Math.PI / 2);
    for (let k = 0; k < 14; k++) p.add(new THREE.CylinderGeometry(0.004, 0.004, 0.09, 3), wire, x, y, -long / 2 + (k + 0.5 + i * 0.3) * (long / 14), k * 1.3, 0, 1 + k);
  }
  const { root, inner } = scaled(p, FENCE);
  for (const m of inner.children) if (m instanceof THREE.Mesh) m.userData.slight = m.material === wire ? 0.12 : m.material === steel ? 0.6 : 0.2;
  const mesh = new THREE.PlaneGeometry(long, h - 0.1).rotateY(Math.PI / 2).translate(0, 0.1 + (h - 0.1) / 2, 0);
  const uv = mesh.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * long, uv.getY(i) * (h - 0.1));
  const link = new THREE.Mesh(mesh, chainLink());
  link.userData.noShadow = true;
  link.receiveShadow = true;
  link.userData.noSnow = true;
  inner.add(link);
  return root;
}

/** A ladder up the outside of something: from `y0` to `y1` at `x`, `z`, facing out along +Z turned by `turn`, in a cage of hoops above head height. */
function ladder(p: PartBuilder, mat: THREE.Material, x: number, z: number, y0: number, y1: number, turn = 0, caged = true): void {
  const at = (dx: number, y: number, dz: number) => new THREE.Vector3(dx, y, dz).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn).add(new THREE.Vector3(x, 0, z));
  const rail = (dx: number, dz: number, from: number, to: number, thick: number) => p.beam(at(dx, from, dz), at(dx, to, dz), thick, mat);
  for (const s of [-1, 1]) rail(s * 0.2, 0.12, y0, y1, 0.035);
  for (let y = y0 + 0.3; y < y1; y += 0.3) p.beam(at(-0.2, y, 0.12), at(0.2, y, 0.12), 0.024, mat, true);
  for (let y = y0 + 0.8; y < y1; y += 2.2) for (const s of [-1, 1]) p.beam(at(s * 0.2, y, -0.05), at(s * 0.2, y, 0.12), 0.03, mat);
  if (!caged) return;
  for (let y = y0 + 2.3; y <= y1 + 0.9; y += 0.9) {
    for (let i = 0; i < 6; i++) {
      const [a, b] = [i, i + 1].map((k) => (k / 6) * Math.PI);
      p.beam(at(Math.cos(a) * 0.36, y, 0.12 + Math.sin(a) * 0.62), at(Math.cos(b) * 0.36, y, 0.12 + Math.sin(b) * 0.62), 0.03, mat);
    }
  }
  for (const a of [0.9, Math.PI / 2, Math.PI - 0.9]) rail(Math.cos(a) * 0.36, 0.12 + Math.sin(a) * 0.62, y0 + 2.3, y1 + 0.9, 0.03);
}

/** A handrail round the edge of a round platform at height `y`, with a gap from angle `gap[0]` to `gap[1]`. */
function railing(p: PartBuilder, mat: THREE.Material, r: number, y: number, posts: number, gap?: [number, number]): void {
  for (let i = 0; i < posts; i++) {
    const [a, b] = [i, i + 1].map((k) => (k / posts) * Math.PI * 2);
    const [ax, az, bx, bz] = [Math.cos(a) * r, Math.sin(a) * r, Math.cos(b) * r, Math.sin(b) * r];
    p.beam(new THREE.Vector3(ax, y, az), new THREE.Vector3(ax, y + 1.05, az), 0.045, mat);
    if (gap && (a + b) / 2 > gap[0] && (a + b) / 2 < gap[1]) continue;
    for (const h of [0.55, 1.05]) p.beam(new THREE.Vector3(ax, y + h, az), new THREE.Vector3(bx, y + h, bz), 0.04, mat, true);
  }
}

/** An oil storage tank: rolled plates in rings, a wind girder, a stair winding up the side to a railed roof, and the pipes and valve that fill it. */
export function fuelTank(): THREE.Group {
  const p = new PartBuilder();
  const shell = ironwork(0xd3d1c7, 0.5);
  const band = ironwork(0xc4761c, 0.55);
  const steel = ironwork(0x757b7d, 0.55);
  const pad = ironwork(0x8f8b81, 0);
  const r = 0.72 * FUEL_TANK;
  const h = 0.72 * FUEL_TANK;
  const sides = 56;
  p.add(new THREE.CylinderGeometry(r + 0.22, r + 0.34, 1.1, sides), pad, 0, -0.35, 0);
  // Four courses of plate, each lapped a little inside the one below, with the weld between.
  const course = (h - 0.2) / 4;
  for (let i = 0; i < 4; i++) {
    p.add(new THREE.CylinderGeometry(r - i * 0.012, r - i * 0.012, course, sides, 1, true), i === 2 ? band : shell, 0, 0.2 + course * (i + 0.5), 0);
    p.add(new THREE.TorusGeometry(r - i * 0.012, 0.014, 6, sides), shell, 0, 0.2 + course * (i + 1), 0, Math.PI / 2);
    for (let k = 0; k < 8; k++) {
      const a = ((k + (i % 2) / 2) / 8) * Math.PI * 2 + 0.2;
      p.add(new THREE.BoxGeometry(0.02, course, 0.03), i === 2 ? band : shell, Math.sin(a) * (r - i * 0.012), 0.2 + course * (i + 0.5), Math.cos(a) * (r - i * 0.012), 0, a, 0);
    }
  }
  p.add(new THREE.TorusGeometry(r + 0.03, 0.07, 6, sides).scale(1, 1, 0.7), steel, 0, h - 0.05, 0, Math.PI / 2);
  p.add(new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.08, sides), steel, 0, 0.24, 0);
  // The roof: a very shallow cone of plates, a vent, a hatch, and a rail round the edge.
  p.add(new THREE.ConeGeometry(r + 0.02, 0.62, sides, 1, true), shell, 0, h + 0.31, 0);
  p.add(new THREE.CylinderGeometry(0.2, 0.2, 0.42, 14), steel, 0, h + 0.78, 0);
  p.add(new THREE.CylinderGeometry(0.36, 0.3, 0.14, 14), steel, 0, h + 1.02, 0);
  p.add(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 18), steel, 2.4, h + 0.42, 2.2, 0.03, 0, -0.03);
  p.add(new THREE.CylinderGeometry(0.47, 0.47, 0.06, 18), band, 2.4, h + 0.58, 2.2, 0.03, 0, -0.03);
  const turn = 1.55; // how far round the stair goes
  const start = 0.6;
  railing(p, steel, r - 0.06, h, 30, [start + turn - 0.16, start + turn + 0.12]);
  // The stair, winding up the shell on brackets.
  const treads = 26;
  const on = (i: number, out: number, up = 0) => {
    const a = start + (i / treads) * turn;
    return new THREE.Vector3(Math.cos(a) * (r + out), 0.25 + (i / treads) * (h - 0.25) + up, Math.sin(a) * (r + out));
  };
  for (let i = 0; i <= treads; i++) {
    const a = start + (i / treads) * turn;
    const at = on(i, 0.42);
    p.add(new THREE.BoxGeometry(0.72, 0.035, 0.27), steel, at.x, at.y, at.z, 0, -a, 0);
    if (i % 3 === 0) {
      p.beam(on(i, 0.8), on(i, 0.8, 1), 0.04, steel);
      p.beam(on(i, 0.02, -0.5), on(i, 0.74, -0.04), 0.045, steel);
    }
    if (i === treads) continue;
    for (const up of [0.5, 1]) p.beam(on(i, 0.8, up), on(i + 1, 0.8, up), 0.035, steel, true);
    for (const out of [0.06, 0.79]) p.beam(on(i, out, -0.05), on(i + 1, out, -0.05), 0.05, steel);
  }
  // Pipes: in and out at the foot (to -Z), with flanges, a valve and its wheel.
  for (const [x, wide] of [[-0.7, 0.17], [0.55, 0.12]]) {
    const z = -Math.sqrt(r * r - x * x);
    p.add(new THREE.CylinderGeometry(wide, wide, 1.1, 14), steel, x, 0.72, z - 0.45, Math.PI / 2);
    p.add(new THREE.SphereGeometry(wide, 12, 8), steel, x, 0.72, z - 1);
    p.add(new THREE.CylinderGeometry(wide, wide, 1.2, 14), steel, x, 0.12, z - 1);
    for (const dz of [0.18, 0.5, 0.78]) p.add(new THREE.CylinderGeometry(wide + 0.08, wide + 0.08, 0.05, 14), steel, x, 0.72, z - dz, Math.PI / 2);
    p.add(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8), steel, x, 1.05, z - 0.64);
    p.add(new THREE.TorusGeometry(0.17, 0.022, 6, 18), band, x, 1.3, z - 0.64, Math.PI / 2);
    for (const a of [0, Math.PI / 2]) p.add(new THREE.BoxGeometry(0.32, 0.02, 0.025), band, x, 1.3, z - 0.64, 0, a, 0);
  }
  // A manhole, bolted shut.
  p.add(new THREE.CylinderGeometry(0.42, 0.42, 0.16, 20), steel, r + 0.02, 1.0, -0.2, 0, 0, Math.PI / 2);
  p.add(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 20), steel, r + 0.1, 1.0, -0.2, 0, 0, Math.PI / 2);
  return scaled(p, FUEL_TANK).root;
}

/** A water tower: a riveted tank with a conical roof, on four battered legs braced with rods, and a riser up the middle. */
export function waterTower(): THREE.Group {
  const p = new PartBuilder();
  const shell = ironwork(0xbfc6c3, 0.75);
  const band = ironwork(0xa8551c, 0.7);
  const steel = ironwork(0x4c5356, 0.8);
  const pad = ironwork(0x8f8b81, 0);
  const [foot, head, deck] = [3.6, 2.5, 11.6];
  const leg = (sx: number, sz: number, y: number) => {
    const r = foot + ((head - foot) * y) / deck;
    return new THREE.Vector3(sx * r, y, sz * r);
  };
  const corners: [number, number][] = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  const floors = [0.5, 4.2, 7.9, deck];
  for (const [i, [sx, sz]] of corners.entries()) {
    const [nx, nz] = corners[(i + 1) % 4];
    p.add(new THREE.BoxGeometry(1.1, 1, 1.1), pad, sx * foot, -0.12, sz * foot);
    p.add(new THREE.BoxGeometry(0.62, 0.05, 0.62), steel, sx * foot, 0.4, sz * foot);
    // Each leg is a pair of channels, laced together.
    for (const s of [-1, 1]) {
      const off = new THREE.Vector3(s * sx * 0.1, 0, -s * sz * 0.1);
      p.beam(leg(sx, sz, 0.38).add(off), leg(sx, sz, deck).add(off), 0.13, steel);
    }
    for (let k = 0; k < 22; k++) {
      const [y0, y1] = [0.5 + k * 0.5, 1 + k * 0.5];
      const s = k % 2 ? 1 : -1;
      p.beam(leg(sx, sz, y0).add(new THREE.Vector3(s * sx * 0.1, 0, -s * sz * 0.1)), leg(sx, sz, y1).add(new THREE.Vector3(-s * sx * 0.1, 0, s * sz * 0.1)), 0.05, steel);
    }
    for (let f = 0; f + 1 < floors.length; f++) {
      const [y0, y1] = [floors[f], floors[f + 1]];
      if (f > 0) p.beam(leg(sx, sz, y0), leg(nx, nz, y0), 0.15, steel);
      p.beam(leg(sx, sz, y0 + 0.1), leg(nx, nz, y1 - 0.1), 0.045, steel, true);
      p.beam(leg(nx, nz, y0 + 0.1), leg(sx, sz, y1 - 0.1), 0.045, steel, true);
      const middle = leg(sx, sz, (y0 + y1) / 2).add(leg(nx, nz, (y0 + y1) / 2)).multiplyScalar(0.5);
      p.add(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 12), steel, middle.x, middle.y, middle.z, Math.PI / 2, 0, sx === nx ? Math.PI / 2 : 0);
    }
  }
  // The platform, with its beams, plates and rail.
  for (const s of [-1, 1]) {
    p.add(new THREE.BoxGeometry(7.2, 0.3, 0.16), steel, 0, deck + 0.05, s * head);
    p.add(new THREE.BoxGeometry(0.16, 0.3, 7.2), steel, s * head, deck + 0.05, 0);
  }
  p.add(new THREE.CylinderGeometry(3.95, 3.95, 0.1, 40), steel, 0, deck + 0.25, 0);
  railing(p, steel, 3.86, deck + 0.3, 20, [1.4, 1.75]);
  // The tank: three courses, hoops round it, seams down it, and a roof with a ball on top.
  const [r, y, tall] = [3.05, deck + 0.3, 5.4];
  p.add(new THREE.CylinderGeometry(r, r, tall, 48, 1, true), shell, 0, y + tall / 2, 0);
  p.add(new THREE.CylinderGeometry(r + 0.012, r + 0.012, 1.1, 48, 1, true), band, 0, y + tall * 0.62, 0);
  for (const t of [0.01, 0.33, 0.66, 0.99]) p.add(new THREE.CylinderGeometry(r + 0.04, r + 0.04, 0.12, 48, 1, true), t === 0.01 || t === 0.99 ? steel : shell, 0, y + tall * t, 0);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    p.add(new THREE.BoxGeometry(0.1, tall, 0.03), shell, Math.sin(a) * r, y + tall / 2, Math.cos(a) * r, 0, a, 0);
  }
  p.add(new THREE.ConeGeometry(r + 0.32, 2.5, 48, 1), shell, 0, y + tall + 1.25, 0);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    p.beam(new THREE.Vector3(Math.sin(a) * (r + 0.32), y + tall + 0.01, Math.cos(a) * (r + 0.32)), new THREE.Vector3(0, y + tall + 2.5, 0), 0.05, shell);
  }
  p.add(new THREE.SphereGeometry(0.2, 14, 10), steel, 0, y + tall + 2.62, 0);
  p.add(new THREE.CylinderGeometry(0.3, 0.3, deck + 0.3, 16), shell, 0, deck / 2, 0);
  p.add(new THREE.CylinderGeometry(0.8, 0.85, 0.5, 16), pad, 0, 0.1, 0);
  // (Up between the legs, then up the tank and over its edge.)
  ladder(p, steel, 0, 3.86, 0.2, deck + 1.2, 0);
  ladder(p, steel, 0, r, deck + 0.4, y + tall + 0.3, 0, false);
  return scaled(p, PLANT).root;
}

/** A boiler house with a tall brick chimney rising out of it: tapered, banded with iron and corbelled out at the top. */
export function brickChimney(): THREE.Group {
  const p = new PartBuilder();
  const brick = masonry(0x7d5546, 0.15);
  const cap = masonry(0x9b9486, 0.4);
  const iron = ironwork(0x3f4346, 0.8);
  const paint = ironwork(0x4d5f52, 0.7);
  const glass = windowGlass();
  const half = 5.2;
  // The house: brick piers with tall windows between them, and a roof lifted in the middle.
  const eaves = 4.1;
  p.add(new THREE.BoxGeometry(half * 2 - 0.3, eaves + 1, half * 2 - 0.3), brick, 0, (eaves - 1) / 2, 0);
  p.add(new THREE.BoxGeometry(half * 2, 1.3, half * 2), cap, 0, -0.3, 0);
  p.add(new THREE.BoxGeometry(half * 2 + 0.12, 0.28, half * 2 + 0.12), cap, 0, eaves, 0);
  for (let side = 0; side < 4; side++) {
    const turn = (side * Math.PI) / 2;
    const put = (g: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const at = new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
      p.add(g, mat, at.x, at.y, at.z, 0, turn, 0);
    };
    for (let i = 0; i < 4; i++) put(new THREE.BoxGeometry(0.55, eaves, 0.3), brick, -half + 0.3 + i * ((half * 2 - 0.6) / 3), eaves / 2, half - 0.12);
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * ((half * 2 - 0.6) / 3);
      if (side === 0 && i === 1) {
        // The doors.
        put(new THREE.BoxGeometry(2.1, 2.9, 0.1), paint, x, 1.45, half - 0.12);
        put(new THREE.BoxGeometry(0.03, 2.9, 0.03), iron, x, 1.45, half - 0.06);
        for (const s of [-1, 1]) for (const y of [0.6, 2.3]) put(new THREE.BoxGeometry(0.8, 0.08, 0.03), iron, x + s * 0.6, y, half - 0.06);
        put(new THREE.BoxGeometry(2.5, 0.3, 0.2), cap, x, 3.05, half - 0.1);
        continue;
      }
      put(new THREE.BoxGeometry(1.7, 2.3, 0.06), glass, x, 2.25, half - 0.14);
      for (const dx of [-0.85, -0.28, 0.28, 0.85]) put(new THREE.BoxGeometry(0.06, 2.3, 0.05), iron, x + dx, 2.25, half - 0.11);
      for (let k = 0; k < 5; k++) put(new THREE.BoxGeometry(1.76, 0.05, 0.05), iron, x, 1.1 + k * 0.575, half - 0.11);
      put(new THREE.BoxGeometry(2, 0.16, 0.3), cap, x, 1.02, half - 0.08);
      put(new THREE.BoxGeometry(2, 0.3, 0.2), cap, x, 3.52, half - 0.1);
    }
  }
  p.add(new THREE.CylinderGeometry(2.6, (half - 0.05) * Math.SQRT2, 1.5, 4, 1), laidTiles(0x4a4d52, 0.34), 0, eaves + 0.85, 0, 0, Math.PI / 4, 0);
  // The chimney: square at the bottom, then round, drawn in as it goes up.
  const [y0, top, r0, r1] = [eaves + 2.5, 16.4, 1.72, 1.12];
  p.add(new THREE.BoxGeometry(3.7, 1.9, 3.7), brick, 0, eaves + 1.5, 0);
  p.add(new THREE.BoxGeometry(3.95, 0.24, 3.95), cap, 0, y0, 0);
  const radius = (y: number) => r0 + ((r1 - r0) * (y - y0)) / (top - y0);
  p.add(new THREE.CylinderGeometry(r1, r0, top - y0, 36, 8, true), brick, 0, (y0 + top) / 2, 0);
  for (let i = 0; i < 5; i++) {
    const y = y0 + 1.4 + i * 1.75;
    p.add(new THREE.CylinderGeometry(radius(y) + 0.03, radius(y) + 0.03, 0.1, 36, 1, true), iron, 0, y, 0);
    p.add(new THREE.BoxGeometry(0.16, 0.16, 0.14), iron, radius(y) + 0.07, y, 0);
  }
  for (const [y, out, tall] of [[top - 1.1, 0.1, 0.18], [top - 0.92, 0.2, 0.18], [top - 0.72, 0.3, 0.24]]) p.add(new THREE.CylinderGeometry(r1 + out, r1 + out, tall, 36), brick, 0, y, 0);
  p.add(new THREE.CylinderGeometry(r1 + 0.12, r1 + 0.2, 0.65, 36), brick, 0, top - 0.3, 0);
  // The lip, and the soot-black hole down the middle.
  p.add(new THREE.LatheGeometry([[r1 - 0.26, -1.2], [r1 - 0.26, 0.26], [r1 + 0.28, 0.2], [r1 + 0.28, -0.02], [r1 + 0.1, -0.06]].map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 36), cap, 0, top + 0.05, 0);
  p.add(new THREE.CylinderGeometry(r1 - 0.24, r1 - 0.24, 0.02, 24), plastic(0x0b0b0b), 0, top + 0.1, 0);
  p.beam(new THREE.Vector3(r1 + 0.32, top - 1.4, 0), new THREE.Vector3(r1 + 0.32, top + 0.75, 0), 0.035, iron, true);
  ladder(p, iron, 0, radius(y0 + 3), y0 + 0.1, top - 1.2, 0);
  return scaled(p, PLANT).root;
}
