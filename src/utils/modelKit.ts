import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const tmp = new THREE.Object3D();

/** The width of a board in the timber's texture (see `agedDetail`). */
const BOARD = 0.18;

/**
 * Texture coordinates for a piece of wood, in metres: across the grain, and along it, which is
 * down the longest way of the piece. One narrower than a couple of boards is all one board.
 */
export function grainOf(g: THREE.BufferGeometry, matrix: THREE.Matrix4, seed: number): Float32Array {
  const scale = new THREE.Vector3().setFromMatrixScale(matrix).toArray();
  if (!g.boundingBox) g.computeBoundingBox();
  const box = g.boundingBox as THREE.Box3;
  const low = box.min.toArray();
  const size = box.getSize(new THREE.Vector3()).toArray().map((v, i) => v * scale[i]);
  const long = size.indexOf(Math.max(...size));
  const at = g.attributes.position;
  const normal = g.attributes.normal;
  const uv = new Float32Array(at.count * 2);
  const read = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number, k: number) => (k === 0 ? a.getX(i) : k === 1 ? a.getY(i) : a.getZ(i));
  const board = ((seed * 7) % 23) + 1;
  for (let i = 0; i < at.count; i += 3) {
    // Which way each triangle faces, and so which way is across it.
    const facing = [0, 1, 2].map((k) => Math.abs(read(normal, i, k) + read(normal, i + 1, k) + read(normal, i + 2, k)));
    const others = [0, 1, 2].filter((k) => k !== long);
    const across = facing[others[0]] < facing[others[1]] ? others[0] : others[1];
    const wide = size[across];
    for (let j = i; j < i + 3; j++) {
      const a = (read(at, j, across) - low[across]) * scale[across];
      uv[j * 2] = wide < BOARD * 1.9 ? BOARD * (board + 0.08 + (0.84 * a) / Math.max(wide, BOARD)) : BOARD * board + (a * (Math.round(wide / BOARD) * BOARD)) / wide;
      uv[j * 2 + 1] = (read(at, j, long) - low[long]) * scale[long] + seed * 1.37;
    }
  }
  return uv;
}

/**
 * Collects many small parts and merges them into one mesh per material, so a detailed toy
 * (hundreds of rivets, track links and sandbags) still draws in a handful of calls.
 */
export class PartBuilder {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  /** What the parts that have one look like from far away (see `sandbagGeometry`), and where in the list each is. */
  private readonly coarse = new Map<THREE.Material, Map<number, THREE.BufferGeometry>>();
  private count = 0;

  /** Adds `geo` (not modified) at a position, with optional Euler rotation and scale. */
  add(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = sx,
    sz = sx,
  ): this {
    tmp.position.set(x, y, z);
    tmp.rotation.set(rx, ry, rz);
    tmp.scale.set(sx, sy, sz);
    tmp.updateMatrix();
    return this.addMatrix(geo, mat, tmp.matrix);
  }

  addMatrix(geo: THREE.BufferGeometry, mat: THREE.Material, matrix: THREE.Matrix4): this {
    const g = this.placed(geo, mat, matrix);
    let list = this.parts.get(mat);
    if (!list) {
      list = [];
      this.parts.set(mat, list);
    }
    list.push(g);
    if (geo.userData.coarse) {
      const some = this.coarse.get(mat) ?? new Map<number, THREE.BufferGeometry>();
      this.coarse.set(mat, some.set(list.length - 1, this.placed(geo.userData.coarse as THREE.BufferGeometry, mat, matrix)));
    }
    return this;
  }

  private placed(geo: THREE.BufferGeometry, mat: THREE.Material, matrix: THREE.Matrix4): THREE.BufferGeometry {
    // Normalise so everything merges: non-indexed, position/normal/uv only.
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (mat.userData.grain) g.setAttribute('uv', new THREE.BufferAttribute(grainOf(g, matrix, this.count++), 2));
    g.applyMatrix4(matrix);
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.clearGroups();
    return g;
  }

  /** Adds a box spanning two points in the XZ plane at height y (for rails, braces, ropes). */
  beam(a: THREE.Vector3, b: THREE.Vector3, thickness: number, mat: THREE.Material, round = false): this {
    const len = a.distanceTo(b);
    const geo = round ? new THREE.CylinderGeometry(thickness / 2, thickness / 2, len, 6) : new THREE.BoxGeometry(thickness, len, thickness);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    return this.addMatrix(geo, mat, m);
  }

  /** Merges everything added so far into `parent` (one mesh per material). */
  buildInto(parent: THREE.Object3D, castShadow = true, receiveShadow = true): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    for (const [mat, geos] of this.parts) {
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      parent.add(mesh);
      meshes.push(mesh);
      this.addCoarse(mat, geos, merged);
    }
    for (const geos of this.parts.values()) for (const g of geos) g.dispose();
    this.parts.clear();
    this.coarse.clear();
    return meshes;
  }

  /** If some of the parts have a coarser version, `merged` gets one too, for `viewers.ts` to draw it with from far away. */
  private addCoarse(mat: THREE.Material, geos: THREE.BufferGeometry[], merged: THREE.BufferGeometry): void {
    const some = this.coarse.get(mat);
    const far = some && mergeGeometries(geos.map((g, i) => some.get(i) ?? g), false);
    if (!far) return;
    far.boundingSphere = merged.boundingSphere;
    merged.userData.coarse = far;
  }

  /** Merges into one geometry per material without making meshes (for sharing between copies). */
  buildGeometries(): Map<THREE.Material, THREE.BufferGeometry> {
    const out = new Map<THREE.Material, THREE.BufferGeometry>();
    for (const [mat, geos] of this.parts) {
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      this.addCoarse(mat, geos, merged);
      out.set(mat, merged);
      for (const g of geos) g.dispose();
    }
    this.parts.clear();
    this.coarse.clear();
    return out;
  }

  /** Merges everything into a single geometry (for one-material models like the soldiers). */
  buildGeometry(): THREE.BufferGeometry {
    const all = [...this.parts.values()].flat();
    const merged = mergeGeometries(all, false) as THREE.BufferGeometry;
    for (const g of all) g.dispose();
    this.parts.clear();
    this.coarse.clear();
    return merged;
  }
}

/** One cross-section of a lofted body: a rounded rectangle `w` × `h` centred at height `y`. */
export interface LoftSection {
  z: number;
  w: number;
  h: number;
  y: number;
}

/**
 * A smooth body swept along +Z through rounded-rectangle cross-sections (superellipses): good for
 * fuselages and hulls. `roundness` 2 = ellipse, higher = boxier. `arc` limits it to part of the
 * ring (radians, measured from +X toward +Y), for window panels laid over a body; full rings
 * get their ends capped.
 */
export function loftGeometry(sections: LoftSection[], segments = 28, roundness = 3.5, arc?: [number, number]): THREE.BufferGeometry {
  const closed = !arc;
  const [a0, a1] = arc ?? [0, Math.PI * 2];
  const ringCount = closed ? segments : segments + 1;
  const e = 2 / roundness;
  const point = (s: LoftSection, t: number) => {
    const c = Math.cos(t);
    const n = Math.sin(t);
    return new THREE.Vector3(Math.sign(c) * Math.abs(c) ** e * (s.w / 2), s.y + Math.sign(n) * Math.abs(n) ** e * (s.h / 2), s.z);
  };
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  sections.forEach((s, i) => {
    for (let j = 0; j < ringCount; j++) {
      const p = point(s, a0 + ((a1 - a0) * j) / segments);
      positions.push(p.x, p.y, p.z);
      uvs.push(j / segments, i / (sections.length - 1));
    }
  });
  for (let i = 0; i < sections.length - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const j1 = closed ? (j + 1) % segments : j + 1;
      const a = i * ringCount + j;
      const b = (i + 1) * ringCount + j;
      const c = i * ringCount + j1;
      const d = (i + 1) * ringCount + j1;
      index.push(a, c, b, c, d, b); // wound so faces point outward
    }
  }
  const side = new THREE.BufferGeometry();
  side.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  side.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  side.setIndex(index);
  side.computeVertexNormals();
  if (!closed) return side;

  // Flat end caps, with their own vertices so the sides stay smooth.
  const caps: number[] = [];
  const cap = (s: LoftSection, front: boolean) => {
    const centre = new THREE.Vector3(0, s.y, s.z);
    for (let j = 0; j < segments; j++) {
      const p = point(s, (Math.PI * 2 * j) / segments);
      const q = point(s, (Math.PI * 2 * (j + 1)) / segments);
      const [u, v] = front ? [q, p] : [p, q];
      caps.push(centre.x, centre.y, centre.z, u.x, u.y, u.z, v.x, v.y, v.z);
    }
  };
  cap(sections[0], true);
  cap(sections[sections.length - 1], false);
  const capGeo = new THREE.BufferGeometry();
  capGeo.setAttribute('position', new THREE.Float32BufferAttribute(caps, 3));
  capGeo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((caps.length / 3) * 2), 2));
  capGeo.computeVertexNormals();
  return mergeGeometries([side.toNonIndexed(), capGeo]) as THREE.BufferGeometry;
}

/** A cylinder lying along Z (the usual "barrel" orientation). */
export function tubeZ(rTop: number, rBottom: number, length: number, segments = 12): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(rTop, rBottom, length, segments).rotateX(Math.PI / 2);
}

/** A cylinder lying along X (wheels, axles). */
export function tubeX(radius: number, length: number, segments = 14): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(radius, radius, length, segments).rotateZ(Math.PI / 2);
}

/**
 * A sandbag along X, `length` + 2 `radius` long: full in the middle, settled flat underneath, and
 * sewn flat at the ends. A wall of them is a lot of triangles, so it brings a plainer one with it
 * (`userData.coarse`) that a PartBuilder's mesh is drawn with from far away.
 */
export function sandbagGeometry(length = 0.75, radius = 0.3): THREE.BufferGeometry {
  const bag = (sides: number, rings: number[]) => sack(length + radius * 2, radius * 1.44, radius * 2, sides, rings);
  const g = bag(12, [0, 0.3, 0.6, 0.8, 0.93, 1]);
  g.userData.coarse = bag(6, [0, 0.72, 1]);
  return g;
}

/** A filled sack along X, this long, tall and wide. `rings`: where along it (0 the middle, 1 the end) to put its points. */
export function sack(long: number, tall: number, wide: number, sides: number, rings: number[]): THREE.BufferGeometry {
  const along = [...rings.filter((t) => t > 0).reverse().map((t) => -t), ...rings];
  const positions: number[] = [];
  const index: number[] = [];
  for (const t of along) {
    const end = Math.abs(t);
    const body = Math.pow(1 - Math.pow(end, 3.4), 0.55);
    const high = Math.max(body, 0.13);
    const across = 0.8 + 0.2 * Math.sqrt(1 - end * end) - 0.1 * Math.pow(end, 6) + (end === 1 ? 0.06 : 0);
    for (let i = 0; i < sides; i++) {
      const a = ((i + 0.5) / sides) * Math.PI * 2;
      const [s, c] = [Math.sin(a), Math.cos(a)];
      // A squarish oval, and squarer below, where it's resting on something.
      const round = s < 0 ? 0.62 : 0.8;
      const y = Math.sign(s) * Math.pow(Math.abs(s), round) * high - (1 - high) * 0.22;
      positions.push(t * long * 0.5, y * tall * 0.5, Math.sign(c) * Math.pow(Math.abs(c), 0.8) * across * wide * 0.5);
    }
  }
  const last = (along.length - 1) * sides;
  for (let r = 0; r < last; r += sides) for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    index.push(r + i, r + i + sides, r + next, r + next, r + i + sides, r + next + sides);
  }
  for (let i = 1; i + 1 < sides; i++) index.push(0, i, i + 1, last, last + i + 1, last + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  return g;
}
