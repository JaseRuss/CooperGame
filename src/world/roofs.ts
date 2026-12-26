import * as THREE from 'three';
import type { PartBuilder } from '../utils/modelKit';
import { laidTiles, timber } from '../look/aged';
import { plastic } from '../utils/plastic';

/**
 * A roof of four flat slopes, `r` from the middle to a corner. (A cone with four sides has its light, and
 * its tiles, bent round the corners as if it were round.)
 */
export function pyramidRoof(r: number, h: number): THREE.BufferGeometry {
  const round = new THREE.ConeGeometry(r, h, 4).rotateY(Math.PI / 4);
  const flat = round.toNonIndexed();
  round.dispose();
  flat.computeVertexNormals();
  return flat;
}

/**
 * A pointed roof on a round tower: tiled course by course, so that every course stands out over the
 * one below, kicked out at the eaves to throw the rain clear, with boards underneath and a gilt
 * ball on top. `r` is how far the eaves reach, and (x, y, z) the middle of the bottom of it.
 */
export function spire(p: PartBuilder, color: number, r: number, height: number, x: number, y: number, z: number, look: { course?: number; ball?: number; under?: number } = {}): void {
  const { course = 0.5, ball = Math.max(0.1, r * 0.06), under = 0x5a3b24 } = look;
  // Its outline, from the eaves up: a straight slope but for the flare at the bottom.
  const outline = (t: number) => new THREE.Vector2(r * (1 - t) * 0.86 + r * 0.14 * Math.max(0, 1 - t * 4.5) ** 1.7 + 0.03, height * t);
  const line = new THREE.SplineCurve(Array.from({ length: 14 }, (_, i) => outline((i / 13) ** 1.5)));
  const length = line.getLength();
  const courses = Math.max(3, Math.round(length / course));
  const segs = Math.round(THREE.MathUtils.clamp(r * 7, 16, 40));
  const wide = course * 0.8;
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const lip = course * 0.085;
  const ring = (at: THREE.Vector2, out: number, round: number, up: number) => {
    const first = pos.length / 3;
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      pos.push(Math.cos(a) * (at.x + out), at.y - out * 0.5, Math.sin(a) * (at.x + out));
      uv.push((j / segs) * round * wide, up);
    }
    return first;
  };
  const join = (a: number, b: number) => {
    for (let j = 0; j < segs; j++) index.push(a + j, b + j, a + j + 1, a + j + 1, b + j, b + j + 1);
  };
  for (let i = 0; i < courses; i++) {
    const [low, high] = [line.getPointAt(i / courses), line.getPointAt((i + 1) / courses)];
    const round = Math.max(5, Math.round((Math.PI * (low.x + high.x)) / wide));
    // The step up from the course below, and the course itself.
    join(ring(low, 0, round, i * course), ring(low, lip, round, i * course + 0.001));
    join(ring(low, lip, round, i * course + 0.001), ring(high, 0, round, (i + 1) * course - 0.001));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  p.add(g, laidTiles(color, course), x, y, z);
  const eaves = outline(0).x;
  p.add(new THREE.CylinderGeometry(eaves - 0.02, eaves * 0.9, r * 0.05, segs), timber(under), x, y - r * 0.02, z);
  p.add(new THREE.SphereGeometry(ball, 12, 8), plastic(0xd9a520), x, y + height + ball * 0.6, z);
}
