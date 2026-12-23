import * as THREE from 'three';
import { bulbs, festiveMesh, put, reindeer, sleigh, v3, type Parts } from './festive';
import { paint } from './shader';

const SPEED = 38;
/** How high above the player he flies. */
const HEIGHT = 62;
/** How far each side of the player a pass starts and ends. */
const REACH = 420;
/** Seconds before he first appears, and between one pass and the next. */
const FIRST = 7;
const REST = 24;

/**
 * Father Christmas, crossing the sky now and then behind nine reindeer, while `skies` has anyone
 * for him to fly over (he takes them in turn, for a split screen). If it's emptied half way across,
 * he finishes the pass. He's only scenery: too high up to hit, and nothing in the game knows he's there.
 */
export class SantaFlight {
  private readonly group = new THREE.Group();
  private readonly from = new THREE.Vector3();
  private readonly along = new THREE.Vector3(1, 0, 0);
  private t = -FIRST;
  private passes = 0;
  private last = 0;

  constructor(scene: THREE.Scene, private readonly skies: () => THREE.Vector3[]) {
    const parts: Parts = sleigh();
    const line = (a: THREE.Vector3, b: THREE.Vector3) => {
      const g = new THREE.CylinderGeometry(0.03, 0.03, a.distanceTo(b), 4);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), b.clone().sub(a).normalize()));
      parts.push(paint(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), 'gold', 0.4));
    };
    for (let row = 0; row < 4; row++) {
      for (const s of [-1, 1]) {
        const z = -5 - row * 3.5;
        parts.push(...put(reindeer(false, true), s * 0.9, row * 0.45 - 0.2, z, 0, 1, 0.08));
        line(v3(s * 0.55, 1.35 + row * 0.45, z), v3(s * 0.55, row ? 1.35 + (row - 1) * 0.45 : 1.3, z + 3.5));
      }
    }
    parts.push(...put(reindeer(true, true), 0, 1.7, -19, 0, 1.05, 0.08));
    // A trail of stars behind.
    parts.push(...bulbs(Array.from({ length: 34 }, (_, i) => v3(Math.sin(i * 2.4) * (0.4 + i * 0.05), 1 - i * 0.09 + Math.cos(i * 3.1) * (0.3 + i * 0.03), 3 + i * 0.75)), 0.09, ['gold', 'white']));
    this.group.add(festiveMesh(parts, false));
    this.group.scale.setScalar(1.5);
    this.group.visible = false;
    this.group.name = 'santa';
    scene.add(this.group);
  }

  update(time: number): void {
    const dt = Math.min(0.1, Math.max(0, time - this.last));
    this.last = time;
    const skies = this.skies();
    if (!skies.length && !this.group.visible) {
      this.t = -FIRST;
      return;
    }
    this.t += dt;
    if (this.t < 0) return;
    if (!this.group.visible) {
      // A new line across the sky, passing a little to one side of overhead so it can be seen without looking straight up.
      const yaw = Math.random() * Math.PI * 2;
      this.along.set(Math.cos(yaw), 0, Math.sin(yaw));
      const off = (Math.random() < 0.5 ? -1 : 1) * (70 + Math.random() * 50);
      this.from.copy(skies[this.passes++ % skies.length]).addScaledVector(this.along, -REACH).add(v3(-this.along.z * off, HEIGHT, this.along.x * off));
      this.group.visible = true;
    }
    const d = this.t * SPEED;
    if (d > REACH * 2) {
      this.group.visible = false;
      this.t = -REST;
      return;
    }
    this.group.position.copy(this.from).addScaledVector(this.along, d);
    this.group.position.y += Math.sin(this.t * 0.8) * 3;
    this.group.rotation.set(Math.cos(this.t * 0.8) * 0.06, Math.atan2(-this.along.x, -this.along.z), Math.sin(this.t * 0.5) * 0.06, 'YXZ');
    this.group.updateMatrixWorld();
  }
}
