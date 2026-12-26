import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { ironwork, masonry, timber } from '../look/aged';
import { groundMaterial } from '../look/ground';
import { PartBuilder } from '../utils/modelKit';
import { plastic } from '../utils/plastic';
import { mulberry32 } from '../utils/rng';

/** What a building's made of, for when it comes down: brick and concrete, timber, or a machine's metal and plastic. */
type Fabric = 'masonry' | 'wood' | 'metal';

const STONE = new Set([0x8a8478, 0x9c9478, 0x9a8a70, 0x8a7a5a]);
const WOOD = new Set([0x7a5a3a, 0x8a6a3a]);
const fabricOf = (color: number): Fabric => (WOOD.has(color) ? 'wood' : STONE.has(color) || greyish(color) ? 'masonry' : 'metal');
/** The castles' and bunkers' own stone colours, and pale render. (Darker greys are cars and fuel tanks.) */
function greyish(color: number): boolean {
  const hsl = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 });
  return (hsl.s < 0.2 && hsl.l > 0.45) || hsl.l > 0.5;
}

const BRICK = 0x8a5142;
const chunks = new Map<string, THREE.BufferGeometry>();

/** A broken lump, about 1 m across: flat faces and sharp edges, no two sides alike. */
function chunk(kind: number, fabric: Fabric): THREE.BufferGeometry {
  const key = `${fabric}${kind % 7}`;
  let g = chunks.get(key);
  if (g) return g;
  const rng = mulberry32(5501 + (kind % 7) * 37);
  if (fabric === 'wood') {
    // A plank, split at the ends.
    const plank: THREE.Vector3[] = [];
    for (const end of [-1, 1]) for (const s of [-1, 1]) for (const t of [-1, 1]) plank.push(new THREE.Vector3(end * (0.75 + rng() * 0.45), t * 0.05, s * (0.1 + rng() * 0.05)));
    g = new ConvexGeometry(plank);
  } else if (fabric === 'metal') {
    // A torn, bent plate.
    g = new THREE.PlaneGeometry(1, 1, 4, 4);
    const p = g.attributes.position;
    const [a, b, bend] = [rng() * 6, rng() * 6, 0.2 + rng() * 0.3];
    for (let i = 0; i < p.count; i++) {
      const [x, y] = [p.getX(i), p.getY(i)];
      const edge = Math.max(Math.abs(x), Math.abs(y)) > 0.45 ? 0.24 : 0;
      p.setXYZ(i, x + (rng() - 0.5) * edge, y + (rng() - 0.5) * edge, Math.sin(x * 3 + a) * bend * 0.6 + Math.sin(y * 4 + b) * bend * 0.5);
    }
    const back = g.clone();
    const index = back.index as THREE.BufferAttribute;
    for (let i = 0; i < index.count; i += 3) {
      const swap = index.getX(i);
      index.setX(i, index.getX(i + 1));
      index.setX(i + 1, swap);
    }
    g = new PartBuilder().add(facets(g), plastic(0), 0, 0, 0).add(facets(back), plastic(0), 0, 0, -0.03).buildGeometry();
  } else {
    // A block with its corners knocked off.
    const points: THREE.Vector3[] = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const whole = rng() < 0.45;
      const n = whole ? 1 : 3;
      for (let i = 0; i < n; i++) {
        const cut = whole ? [0, 0, 0] : [rng() * 0.75, rng() * 0.75, rng() * 0.75];
        if (!whole) cut[i] = 0;
        points.push(new THREE.Vector3(x * (1 - cut[0]) * 0.5, y * (1 - cut[1]) * 0.36, z * (1 - cut[2]) * 0.44));
      }
    }
    g = new ConvexGeometry(points);
  }
  chunks.set(key, g);
  return g;
}

function facets(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.computeVertexNormals();
  return flat;
}

/** A lump to be thrown out of a building as it falls: about `size` metres across. */
export function flyingChunk(color: number, size: number): THREE.Mesh {
  const fabric = fabricOf(color);
  const mesh = new THREE.Mesh(chunk(Math.floor(Math.random() * 7), fabric), flying(fabric === 'masonry' && Math.random() < 0.4 ? BRICK : color, fabric));
  mesh.scale.set(size * (0.8 + Math.random() * 0.7), size * (0.7 + Math.random() * 0.5), size);
  mesh.castShadow = true;
  return mesh;
}

const flights = new Map<string, THREE.MeshStandardMaterial>();
/** (These tumble, so they can't have a grain that's laid out from where they are in the world, as `aged` materials do.) */
function flying(color: number, fabric: Fabric): THREE.MeshStandardMaterial {
  const key = `${color}${fabric}`;
  let mat = flights.get(key);
  if (!mat) flights.set(key, (mat = new THREE.MeshStandardMaterial({ color, roughness: fabric === 'metal' ? 0.5 : 0.95, metalness: 0 })));
  return mat;
}

/** A piece of wall still standing, `w` wide and up to `h` high at one end, broken along the top. Its foot is at y 0. */
function stub(w: number, h: number, rng: () => number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, -0.5);
  shape.lineTo(w / 2, -0.5);
  const steps = Math.max(4, Math.round(w / 0.45));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // It comes down in steps, a course or two at a time.
    const top = Math.max(0.1, h * (1 - t * 0.85) * (0.75 + rng() * 0.4));
    const x = w / 2 - w * (1 - t);
    const at = -x;
    shape.lineTo(at + (w / steps) * 0.12, Math.round(top / 0.16) * 0.16);
    if (rng() < 0.7) shape.lineTo(at - (w / steps) * 0.5, Math.round(top / 0.16) * 0.16);
  }
  return new THREE.ExtrudeGeometry(shape, { depth: 0.32, bevelEnabled: false }).translate(0, 0, -0.16);
}

/**
 * What's left of a building: a low heap of whatever it was made of over a footprint `halfX` by
 * `halfZ`, and for a house, stumps of its walls. Its middle is at the origin, on the ground.
 */
export function rubbleHeap(color: number, halfX: number, halfZ: number, halfY: number, seed: number): THREE.Group {
  const rng = mulberry32(seed);
  const fabric = fabricOf(color);
  const out = new THREE.Group();
  const p = new PartBuilder();
  const reach = Math.min(halfX, halfZ);
  const tall = Math.min(1.5, 0.25 + reach * 0.13, halfY * 0.5);
  const mound = (x: number, z: number) => tall * Math.max(0, 1 - (x / (halfX * 1.12)) ** 2 - (z / (halfZ * 1.12)) ** 2);

  if (fabric === 'masonry' && reach > 1.6) {
    // Everything that was ground up small: plaster, mortar and brick dust.
    const rings = 7;
    const round = 30;
    const positions = [0, mound(0, 0), 0];
    const index: number[] = [];
    for (let r = 1; r <= rings; r++) {
      for (let k = 0; k < round; k++) {
        const a = (k / round) * Math.PI * 2;
        const wobble = 1 + 0.13 * Math.sin(a * 3 + seed) + 0.09 * Math.sin(a * 7 + seed * 2) + (rng() - 0.5) * 0.07;
        const t = (r / rings) * wobble * 1.14;
        const [x, z] = [Math.cos(a) * halfX * t, Math.sin(a) * halfZ * t];
        positions.push(x, r === rings ? -0.35 : mound(x, z) * (0.8 + rng() * 0.4) + (rng() - 0.5) * 0.14, z);
        const here = 1 + (r - 1) * round;
        const next = (k + 1) % round;
        if (r === 1) index.push(0, 1 + next, 1 + k);
        else index.push(here - round + k, here + next, here + k, here - round + k, here - round + next, here + next);
      }
    }
    const dust = new THREE.BufferGeometry();
    dust.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    dust.setIndex(index);
    dust.computeVertexNormals();
    const heap = new THREE.Mesh(dust, dustOf(color));
    heap.receiveShadow = true;
    out.add(heap);
  }

  const pieces = fabric === 'masonry' ? Math.round(THREE.MathUtils.clamp(halfX * halfZ * 1.3, 12, 64) + Math.min(110, halfX * halfZ * 0.25)) : Math.round(THREE.MathUtils.clamp(halfX * halfZ * 1.6, 9, 30));
  const main = fabric === 'wood' ? timber(color) : fabric === 'metal' ? charred(color) : masonry(color, 0);
  const other = fabric === 'masonry' ? masonry(BRICK, 0) : fabric === 'wood' ? timber(new THREE.Color(color).multiplyScalar(0.6).getHex()) : ironwork(0x3f3a35, 1);
  for (let i = 0; i < pieces; i++) {
    const a = rng() * Math.PI * 2;
    const far = Math.sqrt(rng()) * 1.12;
    const [x, z] = [Math.cos(a) * halfX * far, Math.sin(a) * halfZ * far];
    // A few big ones, and a lot of small.
    const size = (0.28 + rng() ** 3 * 1.5) * Math.min(1, 0.45 + reach * 0.12) * (fabric === 'masonry' ? 1 : 1.35);
    p.add(chunk(Math.floor(rng() * 7), fabric), rng() < 0.42 ? other : main, x, mound(x, z) + size * 0.12, z, (rng() - 0.5) * 1.1, rng() * Math.PI * 2, (rng() - 0.5) * 1.1, size * (0.8 + rng() * 0.7), size * (0.8 + rng() * 0.5), size);
  }
  if (fabric === 'masonry' && reach > 2.6) {
    // Joists that came down with the roof.
    for (let i = 0; i < 6; i++) {
      const long = Math.min(5, reach * (0.5 + rng() * 0.6));
      const [x, z] = [(rng() - 0.5) * halfX * 1.2, (rng() - 0.5) * halfZ * 1.2];
      p.add(new THREE.BoxGeometry(0.16, 0.2, long), timber(0x57432f), x, mound(x, z) + 0.2 + rng() * 0.25, z, (rng() - 0.6) * 0.5, rng() * Math.PI, rng());
    }
    // Stumps of wall: at a corner or two, and along the sides.
    const walls = rng() < 0.5 ? masonry(BRICK, 0.16) : masonry(color, 0.3);
    for (let side = 0; side < 4; side++) {
      if (rng() < 0.3) continue;
      const along = side % 2 === 0;
      const run = (along ? halfX : halfZ) * (0.45 + rng() * 0.55);
      const high = Math.min(halfY * 0.55, 0.9 + rng() * 1.7);
      const s = side < 2 ? 1 : -1;
      const slide = ((along ? halfX : halfZ) * 0.94 - run / 2) * (rng() < 0.5 ? 1 : -1);
      const turn = (along ? 0 : -Math.PI / 2) + (slide > 0 ? 0 : Math.PI); // the tall end is at the corner
      p.add(stub(run, high, rng), walls, along ? slide : s * halfX * 0.94, 0, along ? s * halfZ * 0.94 : slide, 0, turn, 0);
    }
  }
  p.buildInto(out);
  return out;
}

const dusts = new Map<number, THREE.MeshStandardMaterial>();
function dustOf(color: number): THREE.MeshStandardMaterial {
  let mat = dusts.get(color);
  if (!mat) dusts.set(color, (mat = groundMaterial('grit', { color: new THREE.Color(color).multiplyScalar(0.85) })));
  return mat;
}

const burnt = new Map<number, THREE.MeshStandardMaterial>();
/** What's left of something painted this colour after a fire. */
function charred(color: number): THREE.MeshStandardMaterial {
  let mat = burnt.get(color);
  if (!mat) burnt.set(color, (mat = ironwork(new THREE.Color(color).lerp(new THREE.Color(0x2a2623), 0.55).getHex(), 0.9)));
  return mat;
}
