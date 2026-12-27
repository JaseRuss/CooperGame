import * as THREE from 'three';
import { builtDetail, carPaint, plainGreys, roomsBehind } from './shader';

/** The pale blue strip of each building kit's palette that its window glass is coloured from: u from, u to, v from, v to. */
const GLASS: Record<string, [number, number, number, number]> = {
  house: [10 / 16, 12 / 16, 0.25, 0.5],
  commercial: [10 / 16, 12 / 16, 0.25, 0.5],
  industrial: [8 / 16, 10 / 16, 0.75, 1],
};
/** What else its strips are, by column and row (of 16 and 4): walls (1), roofs (2) and shrubs (3). The shader has them as minus those. */
const PARTS: Record<string, Record<string, number>> = {
  house: { '7,2': 1, '6,2': 1, '1,1': 2, '0,1': 2, '3,3': 3, '2,3': 3 },
  commercial: { '7,2': 1, '6,2': 1, '1,1': 2, '0,1': 2, '3,3': 3, '2,3': 3 },
  industrial: { '15,2': 1, '14,2': 1 },
};
/** How big one pane is, in the kits' own units (a house is about one unit wide). */
const PANE = new THREE.Vector2(0.1, 0.12);

/** A flat piece of wall smaller than this (in the kits' units, squared) is a sign, and isn't built of bricks. */
const SIGN = 0.09;

/**
 * Puts rooms behind the windows of a loaded building, bricks or render on its walls and tiles on its
 * roof. The kits are only blocks of colour, so this tells what's what by that, works out which
 * triangles make up each window, and tells the shader where on its window every corner is (`pane`;
 * see TOY_WINDOWS and TOY_HOUSE in shader.ts).
 */
export function glaze(root: THREE.Object3D, kit: string): void {
  const glass = GLASS[kit];
  if (kit === 'prop' || kit === 'car') {
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
      plainGreys(o.material, kit === 'prop' ? 0.4 : 0.16);
      if (kit === 'car') carPaint(o.material);
    });
  }
  if (!glass) return;
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
    // Corners of their own for every triangle, so that glass never shares one with its frame.
    const geometry: THREE.BufferGeometry = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const { position, uv, normal } = geometry.attributes;
    if (!uv || !normal) return;
    const pane = new Float32Array(position.count * 4);
    const parent = new Map<string, string>();
    const find = (k: string): string => {
      while (parent.get(k) !== k) k = parent.get(k) as string;
      return k;
    };
    const n = new THREE.Vector3();
    const corner = (i: number) => [position.getX(i), position.getY(i), position.getZ(i), normal.getX(i), normal.getZ(i)].map((v) => v.toFixed(3)).join();
    const found: number[] = [];
    const walls: number[] = [];
    for (let t = 0; t < position.count; t += 3) {
      const u = (uv.getX(t) + uv.getX(t + 1) + uv.getX(t + 2)) / 3;
      const v = (uv.getY(t) + uv.getY(t + 1) + uv.getY(t + 2)) / 3;
      let part = PARTS[kit][`${Math.floor(u * 16)},${Math.floor(v * 4)}`] ?? 0;
      if (part === 2 && kit === 'commercial' && Math.abs(normal.getY(t)) < 0.2) part = 0; // (a chemist's cross, say)
      for (let i = t; i < t + 3; i++) pane[i * 4] = -part;
      const isGlass = u >= glass[0] && u <= glass[1] && v >= glass[2] && v <= glass[3] && Math.abs(normal.getY(t)) <= 0.5; // (or it's a skylight or a pool)
      if (!isGlass && part !== 1) continue;
      const keys = [corner(t), corner(t + 1), corner(t + 2)];
      for (const k of keys) if (!parent.has(k)) parent.set(k, k);
      parent.set(find(keys[0]), find(keys[1]));
      parent.set(find(keys[1]), find(keys[2]));
      (isGlass ? found : walls).push(t);
    }
    const area = new Map<string, number>();
    for (const t of walls) {
      const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, t + k));
      const key = find(corner(t));
      area.set(key, (area.get(key) ?? 0) + b.sub(a).cross(c.sub(a)).length() / 2);
    }
    for (const t of walls) if ((area.get(find(corner(t))) ?? 0) < SIGN) for (let i = t; i < t + 3; i++) pane[i * 4] = 0;
    const windows = new Map<string, { corners: number[]; box: THREE.Box2 }>();
    const at = new THREE.Vector2();
    for (const t of found) {
      const key = find(corner(t));
      const w = windows.get(key) ?? { corners: [], box: new THREE.Box2() };
      windows.set(key, w);
      for (let i = t; i < t + 3; i++) {
        n.fromBufferAttribute(normal, i);
        // Across is along the wall, whichever way that faces.
        w.box.expandByPoint(at.set(position.getX(i) * n.z - position.getZ(i) * n.x, position.getY(i)));
        w.corners.push(i);
      }
    }
    let which = 0;
    for (const { corners, box } of windows.values()) {
      which += 1;
      const size = box.getSize(new THREE.Vector2());
      const across = Math.max(1, Math.round(size.x / PANE.x));
      const up = Math.max(1, Math.round(size.y / PANE.y));
      for (const i of corners) {
        n.fromBufferAttribute(normal, i);
        at.set(position.getX(i) * n.z - position.getZ(i) * n.x, position.getY(i)).sub(box.min).divide(size);
        pane.set([(which * 0.618) % 1 || 0.5, at.x * across * 0.9998 + 0.0001, at.y * up * 0.9998 + 0.0001, across > 4 ? 2 : across], i * 4);
      }
    }
    geometry.setAttribute('pane', new THREE.BufferAttribute(pane, 4));
    o.geometry = geometry;
    builtDetail(o.material, kit !== 'industrial');
  });
}

/** One window of a building made in code: the middle of its glass, how big it is, which way it faces and how many panes it has. */
export interface Glazing {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  /** Turned from facing +Z, in radians. */
  yaw: number;
  across: number;
  up: number;
  /** No curtains or blinds. */
  bare?: boolean;
}

/**
 * The glass of a lot of windows, as one mesh: rooms behind it, glazing bars of `bars`'s colour, and
 * about `lit` (0 to 1) of them with a light on once it's dark, and `bright` how bright that is. They're only the panes, so give them a
 * surround that stands out from the wall.
 */
export function windowPanes(list: Glazing[], bars: THREE.ColorRepresentation, lit: number, bright: number): THREE.Mesh {
  const position: number[] = [];
  const normal: number[] = [];
  const pane: number[] = [];
  list.forEach((g, i) => {
    const [sin, cos] = [Math.sin(g.yaw), Math.cos(g.yaw)];
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      const across = (a - 0.5) * g.width;
      position.push(g.x + across * cos, g.y + (b - 0.5) * g.height, g.z - across * sin);
      normal.push(sin, 0, cos);
      // (All its panes look into the one room.)
      pane.push((i * 0.618) % 1 || 0.5, a * g.across * 0.9998 + 0.0001, b * g.up * 0.9998 + 0.0001, g.across + (g.up + (g.bare ? 8 : 0)) / 16);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(list.length * 12), 2));
  geometry.setAttribute('pane', new THREE.Float32BufferAttribute(pane, 4));
  const mesh = new THREE.Mesh(geometry, roomsBehind(new THREE.MeshStandardMaterial({ color: bars, envMapIntensity: 1.6 }), lit, bright));
  mesh.receiveShadow = true;
  return mesh;
}
