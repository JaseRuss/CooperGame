import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type Point = [number, number];

/** How thick the strokes are, for letters 1 high. */
const STROKE = 0.21;

/** Part of an ellipse, from angle `a` to `b` in degrees, anticlockwise from the right. */
function bow(x: number, y: number, rx: number, ry: number, a: number, b: number): Point[] {
  const n = Math.max(3, Math.ceil(Math.abs(b - a) / 18));
  return Array.from({ length: n + 1 }, (_, i): Point => {
    const t = ((a + ((b - a) * i) / n) * Math.PI) / 180;
    return [x + Math.cos(t) * rx, y + Math.sin(t) * ry];
  });
}

/** Each letter's width, and the middles of its strokes. */
const LETTERS: Record<string, [number, Point[][]]> = {
  A: [0.86, [[[0.11, 0.1], [0.43, 0.9]], [[0.43, 0.9], [0.75, 0.1]], [[0.24, 0.35], [0.62, 0.35]]]],
  B: [0.76, [[[0.12, 0.1], [0.12, 0.9]], [[0.12, 0.9], ...bow(0.4, 0.71, 0.19, 0.19, 90, -90), [0.12, 0.52]], [[0.12, 0.52], ...bow(0.43, 0.31, 0.21, 0.21, 90, -90), [0.12, 0.1]]]],
  C: [0.82, [[...bow(0.45, 0.5, 0.33, 0.4, 42, 318)]]],
  E: [0.68, [[[0.58, 0.9], [0.12, 0.9]], [[0.12, 0.9], [0.12, 0.1]], [[0.12, 0.1], [0.58, 0.1]], [[0.12, 0.5], [0.52, 0.5]]]],
  G: [0.88, [[...bow(0.45, 0.5, 0.33, 0.4, 42, 345), [0.77, 0.46], [0.5, 0.46]]]],
  H: [0.82, [[[0.12, 0.1], [0.12, 0.9]], [[0.7, 0.1], [0.7, 0.9]], [[0.12, 0.5], [0.7, 0.5]]]],
  I: [0.26, [[[0.13, 0.1], [0.13, 0.9]]]],
  M: [1, [[[0.12, 0.1], [0.12, 0.9]], [[0.12, 0.88], [0.5, 0.34]], [[0.5, 0.34], [0.88, 0.88]], [[0.88, 0.9], [0.88, 0.1]]]],
  N: [0.82, [[[0.12, 0.1], [0.12, 0.9]], [[0.12, 0.88], [0.7, 0.12]], [[0.7, 0.1], [0.7, 0.9]]]],
  O: [0.88, []],
  P: [0.74, [[[0.12, 0.1], [0.12, 0.9]], [[0.12, 0.9], ...bow(0.41, 0.68, 0.22, 0.22, 90, -90), [0.12, 0.46]]]],
  R: [0.76, [[[0.12, 0.1], [0.12, 0.9]], [[0.12, 0.9], ...bow(0.41, 0.69, 0.21, 0.21, 90, -90), [0.12, 0.48]], [[0.38, 0.48], [0.64, 0.1]]]],
  S: [0.72, [[...bow(0.36, 0.7, 0.24, 0.2, 28, 270), ...bow(0.36, 0.3, 0.24, 0.2, 84, -152)]]],
  T: [0.74, [[[0.1, 0.9], [0.64, 0.9]], [[0.37, 0.9], [0.37, 0.1]]]],
  U: [0.82, [[[0.12, 0.9], ...bow(0.41, 0.39, 0.29, 0.29, 180, 360), [0.7, 0.9]]]],
  W: [1.1, [[[0.1, 0.9], [0.32, 0.12]], [[0.32, 0.12], [0.55, 0.78]], [[0.55, 0.78], [0.78, 0.12]], [[0.78, 0.12], [1, 0.9]]]],
  X: [0.8, [[[0.12, 0.1], [0.68, 0.9]], [[0.12, 0.9], [0.68, 0.1]]]],
  "'": [0.22, [[[0.11, 0.9], [0.11, 0.76]]]],
  1: [0.5, [[[0.12, 0.7], [0.3, 0.9], [0.3, 0.1]]]],
  2: [0.74, [[...bow(0.37, 0.67, 0.25, 0.23, 165, -30), [0.12, 0.1], [0.62, 0.1]]]],
  3: [0.74, [[...bow(0.36, 0.7, 0.22, 0.2, 150, -80)], [...bow(0.36, 0.31, 0.25, 0.21, 80, -150)]]],
  Y: [0.8, [[[0.1, 0.9], [0.4, 0.48]], [[0.7, 0.9], [0.4, 0.48], [0.4, 0.1]]]],
};

/** A stroke `STROKE` thick with round ends along those points. */
function stroke(points: Point[]): THREE.Shape {
  const r = STROKE / 2;
  const at = points.map(([x, y]) => new THREE.Vector2(x, y));
  const way = at.slice(1).map((p, i) => p.clone().sub(at[i]).normalize());
  const left: THREE.Vector2[] = [];
  const right: THREE.Vector2[] = [];
  at.forEach((p, i) => {
    const [a, b] = [way[Math.max(i - 1, 0)], way[Math.min(i, way.length - 1)]];
    const along = a.clone().add(b).normalize();
    const reach = Math.min(r / Math.max(along.dot(a), 0.3), r * 1.6);
    left.push(new THREE.Vector2(p.x - along.y * reach, p.y + along.x * reach));
    right.push(new THREE.Vector2(p.x + along.y * reach, p.y - along.x * reach));
  });
  const end = (p: THREE.Vector2, dir: THREE.Vector2) => [-60, -30, 0, 30, 60].map((deg) => {
    const a = Math.atan2(dir.y, dir.x) - (deg * Math.PI) / 180;
    return new THREE.Vector2(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
  });
  return new THREE.Shape([...left, ...end(at[at.length - 1], way[way.length - 1]), ...right.reverse(), ...end(at[0], way[0].clone().negate())]);
}

/**
 * Fat rounded plastic letters `tall` metres high for a shop's sign, standing on y 0 with the middle
 * of the word at x 0, and `deep` thick in front of z 0. One geometry for each letter. `rounded` takes
 * the sharp edge off their fronts, for ones you can get close to.
 */
export function signLetters(text: string, tall: number, deep: number, rounded = true): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const bevel = rounded ? { bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.02, bevelSegments: 1, bevelOffset: -0.02, curveSegments: 14 } : { bevelEnabled: false, curveSegments: 10 };
  let x = 0;
  for (const letter of text) {
    const [wide, strokes] = LETTERS[letter] ?? [0.42, []];
    const shapes = strokes.map(stroke);
    if (letter === 'O') {
      const ring = new THREE.Shape().absellipse(0.44, 0.5, 0.33 + STROKE / 2, 0.4 + STROKE / 2, 0, Math.PI * 2, false, 0);
      ring.holes.push(new THREE.Path().absellipse(0.44, 0.5, 0.33 - STROKE / 2, 0.4 - STROKE / 2, 0, Math.PI * 2, true, 0));
      shapes.push(ring);
    }
    if (shapes.length) {
      const g = mergeGeometries(shapes.map((s) => new THREE.ExtrudeGeometry(s, { ...bevel, depth: deep / tall - (rounded ? 0.035 : 0) }))) as THREE.BufferGeometry;
      out.push(g.translate(x, 0, 0));
    }
    x += wide + 0.1;
  }
  for (const g of out) g.translate(-(x - 0.1) / 2, 0, 0).scale(tall, tall, tall);
  return out;
}
