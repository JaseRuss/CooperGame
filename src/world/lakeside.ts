import * as THREE from 'three';
import { groveIn } from '../look/flora/Grove';
import { HEDGEROW } from '../look/flora/species';
import { frost, shoreMaterial } from '../look/ground';
import { rockGeometry, stoneMaterial } from '../look/rock';
import { placement } from '../utils/instancing';
import { PartBuilder } from '../utils/modelKit';
import { mulberry32 } from '../utils/rng';
import { underfoot } from './footing';
import { lakeReach, type Lake } from './Landmarks';
import { heightAt, surfaceHeightAt } from './Terrain';

/** How far in and out from a lake's rim its bank is built, in metres. */
const REACH = 9;
/** About how wide the bare earth along the water is. */
const BARE = 2.4;
const RINGS = 18;

/**
 * The banks of a lake: a strip of earth along the water's edge, running out raggedly into the
 * grass, with beds of reeds and a few stones. The ground's own triangles are nearly 12 m wide, so
 * without this the water meets them in long straight lines. It's only for show: what's driven on
 * is the ground underneath, which is never more than a track's depth below it. Returns the shape
 * of the water that goes with it, which is at `level`.
 */
export function buildLakeside(scene: THREE.Scene, lake: Lake, level: number): THREE.BufferGeometry {
  const { cx, cz, radius } = lake;
  const rng = mulberry32(Math.floor(cx * 7 + cz * 13) >>> 0);
  const turns = [0, 1, 2, 3].map(() => rng() * 6.3);
  // How the edge wanders in and out, going round, besides the lake's own bays.
  const wander = (a: number) => (Math.sin(a * 13 + turns[0]) + Math.sin(a * 21 + turns[1]) * 0.8 + Math.sin(a * 37 + turns[2]) * 0.5 + Math.sin(a * 71 + turns[3]) * 0.3) / 2.6;
  // And how wide the bare earth is: trodden down to the water in places, and grass to the edge in others.
  const width = (a: number) => 0.24 + 1.45 * Math.max(0, 0.5 + 0.35 * Math.sin(a * 5 + turns[2]) + 0.4 * Math.sin(a * 11 + turns[0])) ** 1.6;
  const smooth = THREE.MathUtils.smoothstep;
  const bankAt = (a: number, d: number, reach: number) => {
    const x = cx + Math.cos(a) * d;
    const z = cz + Math.sin(a) * d;
    const off = d - reach;
    const ground = surfaceHeightAt(x, z);
    const within = off < 0 ? smooth(off, -REACH, -REACH + 4) : 1 - smooth(off, REACH - 4, REACH);
    const bank = Math.max(heightAt(x, z) + 0.15 + 0.2 * wander(a) * (1 - smooth(Math.abs(off + 1.5), 0, 5)), ground + 0.035);
    return ground - 0.06 + (bank - ground + 0.06) * within;
  };

  const around = Math.round((radius * Math.PI * 2) / 1.6);
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const edge: number[] = [];
  for (let i = 0; i <= around; i++) {
    const a = ((i % around) / around) * Math.PI * 2;
    const reach = lakeReach(lake, a);
    // Where the water comes to along here.
    let [low, high] = [reach - 7, reach + 3];
    for (let k = 0; k < 14; k++) {
      const mid = (low + high) / 2;
      if (bankAt(a, mid, reach) < level) low = mid;
      else high = mid;
    }
    edge.push(low);
    // Up out of the water it comes down onto the ground again, so that its far edge has nothing under it.
    const settle = Math.min(1.6, BARE * width(a) * 0.75);
    const height = (d: number) => {
      const y = bankAt(a, d, reach);
      const flush = surfaceHeightAt(cx + Math.cos(a) * d, cz + Math.sin(a) * d) + 0.03;
      return y > flush ? flush + (y - flush) * (1 - smooth(d - low, 0.15, 0.15 + settle)) : y;
    };
    for (let j = 0; j <= RINGS; j++) {
      // Closer together by the water.
      const t = (j / RINGS) * 2 - 1;
      const d = reach - 2 + (REACH - 0.2 + (t < 0 ? -1.8 : 1.8)) * Math.sign(t) * Math.abs(t) ** 1.5;
      pos.push(Math.cos(a) * d, height(d) - level, Math.sin(a) * d);
      uv.push((d - low) / (d > low ? width(a) : 1), (i / around) * radius * Math.PI * 2);
      if (i < around && j < RINGS) {
        const at = i * (RINGS + 1) + j;
        index.push(at, at + RINGS + 1, at + 1, at + 1, at + RINGS + 1, at + RINGS + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const bank = new THREE.Mesh(g, shoreMaterial(BARE, { color: 0x6b5f49 }));
  bank.position.set(cx, level, cz);
  bank.receiveShadow = true;
  scene.add(underfoot(bank));

  const edgeAt = (a: number) => edge[Math.round(((((a / Math.PI / 2) % 1) + 1) % 1) * around)];
  const reeds = HEDGEROW.find((s) => s.name === 'reeds');
  for (let i = 0; reeds && i < radius * 9; i++) {
    const a = rng() * Math.PI * 2;
    // In beds, with open water's edge between them.
    const thick = Math.sin(a * 3 + turns[1]) + Math.sin(a * 8 + turns[2]) * 0.8 - 0.55;
    if (thick < 0) continue;
    const d = edgeAt(a) + 0.4 - rng() ** 1.6 * (1.5 + thick * 5);
    groveIn(scene, reeds).plant(placement(cx + Math.cos(a) * d, bankAt(a, d, lakeReach(lake, a)) - 0.05, cz + Math.sin(a) * d, rng() * Math.PI * 2, 1.4 + rng() * 1.1));
  }

  const stones = new PartBuilder();
  const grey = [stoneMaterial(0x85827a, 0.4), stoneMaterial(0x716f69, 0.55)];
  for (let heap = 0; heap < 6; heap++) {
    const a = rng() * Math.PI * 2;
    for (let i = 0; i < 6; i++) {
      const b = a + (rng() - 0.5) * (9 / radius);
      const d = edgeAt(b) + (rng() - 0.45) * 2.6;
      const size = 0.16 + rng() ** 3 * 0.75;
      stones.add(rockGeometry(1 + Math.floor(rng() * 40), false), grey[i % 2], cx + Math.cos(b) * d, bankAt(b, d, lakeReach(lake, b)) + size * 0.1, cz + Math.sin(b) * d, 0, rng() * 6.3, 0, size * (1 + rng() * 0.6), size * 0.7, size);
    }
  }
  const heaps = new THREE.Group();
  stones.buildInto(heaps, true, true);
  frost(heaps);
  scene.add(heaps);

  // The water stops just under the bank, so that it can't be seen in the dips of the ground beyond.
  const water = new THREE.CircleGeometry(1, around).rotateX(-Math.PI / 2);
  const at = water.attributes.position;
  for (let i = 1; i < at.count; i++) {
    const k = (i - 1) % around;
    const a = (k / around) * Math.PI * 2;
    at.setXYZ(i, Math.cos(a) * (edge[k] + 0.35), 0, Math.sin(a) * (edge[k] + 0.35));
  }
  water.setIndex(Array.from({ length: around }, (_, i) => [0, ((i + 1) % around) + 1, i + 1]).flat());
  water.computeBoundingSphere();
  return water;
}
