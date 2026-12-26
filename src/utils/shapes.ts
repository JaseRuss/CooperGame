import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { LoftSection } from './modelKit';

/** Shapes to model with beyond three's boxes, balls and cylinders: pressed panels, turned things, sheets and cords. */

export const lathe = (pts: number[][], sides = 40) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), sides);

/**
 * A side view (points are z, y) cut out `wide` across X, with rolled edges: car bodies, vans,
 * buses. Its outline ends up exactly where it's drawn.
 */
export function sideways(shape: THREE.Shape, wide: number, roll = 0.08): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: wide - roll * 2, bevelEnabled: roll > 0, bevelSize: roll, bevelThickness: roll, bevelOffset: -roll, bevelSegments: 3, curveSegments: 14 });
  return toCreasedNormals(g.translate(0, 0, -(wide - roll * 2) / 2).rotateY(-Math.PI / 2), 0.7);
}

/** A shape drawn from above (x, and z the other way up), `tall` high from y 0, with rolled edges. */
export function upright(shape: THREE.Shape, tall: number, roll = 0.1): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: tall - roll * 2, bevelEnabled: roll > 0, bevelSize: roll, bevelThickness: roll, bevelOffset: -roll, bevelSegments: 3, curveSegments: 16 });
  return toCreasedNormals(g.rotateX(-Math.PI / 2).translate(0, roll, 0), 0.7);
}

/** Fills in between a loft's sections with a smooth curve, `per` steps to each. */
export function flowing(sections: LoftSection[], per = 5): LoftSection[] {
  const out: LoftSection[] = [];
  const at = (i: number) => sections[THREE.MathUtils.clamp(i, 0, sections.length - 1)];
  const mix = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < sections.length - 1; i++) {
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const v = (key: keyof LoftSection) => mix(at(i - 1)[key], at(i)[key], at(i + 1)[key], at(i + 2)[key], t);
      out.push({ z: THREE.MathUtils.lerp(sections[i].z, sections[i + 1].z, t), w: Math.max(0.02, v('w')), h: Math.max(0.02, v('h')), y: v('y') });
    }
  }
  out.push(sections[sections.length - 1]);
  return out;
}

/** A grid of points drawn as a smooth sheet, `at(u, v)` for u and v from 0 to 1. Its front is the side that u × v points to. */
export function sheet(at: (u: number, v: number, out: THREE.Vector3) => void, nu: number, nv: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      at(i / nu, j / nv, p);
      pos.push(p.x, p.y, p.z);
      uv.push(i / nu, j / nv);
      if (i < nu && j < nv) {
        const a = i * (nv + 1) + j;
        index.push(a, a + nv + 1, a + 1, a + 1, a + nv + 1, a + nv + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** The same surface seen from its other side. */
export function insideOut(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g.clone();
  for (const name of Object.keys(out.attributes)) {
    const a = out.attributes[name] as THREE.BufferAttribute;
    const n = a.itemSize;
    const v = a.array;
    for (let i = 0; i < a.count; i += 3) for (let k = 0; k < n; k++) [v[(i + 1) * n + k], v[(i + 2) * n + k]] = [v[(i + 2) * n + k], v[(i + 1) * n + k]];
  }
  const normal = out.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  return out;
}

/** A cord hanging or lying along these points. */
export const cord = (pts: number[][], r: number, steps = 40, sides = 8) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))), steps, r, sides);

/** A five-pointed star `r` across to its points, `thick`, facing +Z. */
export function star(r: number, thick: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return new THREE.Vector2(Math.sin(a), Math.cos(a)).multiplyScalar(i % 2 ? r * 0.42 : r);
  }));
  return new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelSize: thick * 0.3, bevelThickness: thick * 0.3, bevelOffset: -thick * 0.3, bevelSegments: 1 });
}

export interface Hole {
  /** Along the face from its first corner, and up it, in metres. */
  u: number;
  v: number;
  r: number;
}

/**
 * A slab with upright sides and rounded edges, and round holes scooped out of it (as Swiss cheese
 * has). `plan` goes round it anticlockwise from above (x, z). `holes[i]` are in the side from corner i
 * to the next; the last list is the top's, in (x, z). Gives the outside and the insides of the holes.
 */
export function holedSlab(plan: [number, number][], tall: number, roll: number, holes: Hole[][]): { skin: THREE.BufferGeometry[]; bowls: THREE.BufferGeometry[] } {
  const skin: THREE.BufferGeometry[] = [];
  const bowls: THREE.BufferGeometry[] = [];
  const cut = (shape: THREE.Shape, list: Hole[], place: THREE.Matrix4) => {
    for (const h of list) {
      const ring = new THREE.Path();
      ring.absarc(h.u, h.v, h.r, 0, Math.PI * 2, true);
      shape.holes.push(ring);
      bowls.push(insideOut(new THREE.SphereGeometry(h.r, 26, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2)).translate(h.u, h.v, 0).applyMatrix4(place));
    }
    skin.push(new THREE.ShapeGeometry(shape, 26).applyMatrix4(place));
  };
  const n = plan.length;
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    const a = new THREE.Vector3(plan[i][0], roll, plan[i][1]);
    const b = new THREE.Vector3(plan[(i + 1) % n][0], roll, plan[(i + 1) % n][1]);
    const along = b.clone().sub(a);
    const len = along.length();
    along.normalize();
    const out = along.clone().cross(up);
    const place = new THREE.Matrix4().makeBasis(along, up, out).setPosition(a.clone().addScaledVector(out, roll));
    const face = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(len, 0), new THREE.Vector2(len, tall - roll * 2), new THREE.Vector2(0, tall - roll * 2)]);
    cut(face, holes[i] ?? [], place);
    // The rounded edges: along the top and bottom, up the corner, and a ball at each end of that.
    for (const y of [roll, tall - roll]) {
      skin.push(new THREE.CylinderGeometry(roll, roll, len, 16, 1, true).rotateZ(Math.PI / 2).applyMatrix4(new THREE.Matrix4().makeBasis(along, up, out).setPosition(a.clone().addScaledVector(along, len / 2).setY(y))));
      skin.push(new THREE.SphereGeometry(roll, 16, 12).translate(a.x, y, a.z));
    }
    skin.push(new THREE.CylinderGeometry(roll, roll, tall - roll * 2, 16, 1, true).translate(a.x, tall / 2, a.z));
  }
  const lid = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), up).setPosition(0, tall, 0);
  cut(new THREE.Shape(plan.map(([x, z]) => new THREE.Vector2(x, -z))), (holes[n] ?? []).map((h) => ({ ...h, v: -h.v })), lid);
  return { skin, bowls };
}
