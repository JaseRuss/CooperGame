import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PartBuilder } from '../utils/modelKit';
import { beamMaterial } from '../look/lights';
import { plastic } from '../utils/plastic';
import { ironwork, masonry, windowGlass } from '../look/aged';
import { frost } from '../look/ground';
import { shining } from '../look/lights';

const HEIGHT = 20;

/**
 * The lighthouse in the corner of the island, as at Alcatraz: a white tower on a stone base with
 * a gallery and a glazed lantern, whose two beams sweep slowly round over the sea all night
 * (pure scenery: the beams don't see anything). They fade out as the day comes up.
 */
export class Lighthouse {
  readonly group = new THREE.Group();
  private readonly beams = new THREE.Group();
  private readonly materials: THREE.MeshBasicMaterial[] = [];
  private readonly lantern: THREE.Mesh;
  private lite = false;

  constructor(world: RAPIER.World, x: number, z: number) {
    this.group.position.set(x, 0, z);
    const b = new PartBuilder();
    const stone = masonry(0xb0a898, 0.6);
    const white = masonry(0xeeeae0, 0.12);
    const trim = masonry(0xc9c4b6, 0.3);
    const black = ironwork(0x26282c, 0.25);
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    /** Eight flat sides, `r0` across the flats at the bottom and `r1` at the top. */
    const eight = (r0: number, r1: number, h: number, open = false) => {
      const g = new THREE.CylinderGeometry(r1 / Math.cos(Math.PI / 8), r0 / Math.cos(Math.PI / 8), h, 8, 1, open).rotateY(Math.PI / 8).toNonIndexed();
      g.computeVertexNormals();
      return g;
    };
    const glass = windowGlass();
    /** A tall window with a sill, a hood and a bar down the middle, on the side facing `a`, `out` from the middle. */
    const window = (a: number, out: number, y: number, w: number, h: number) => {
      const put = (geo: THREE.BufferGeometry, mat: THREE.Material, up: number, forward: number) =>
        b.addMatrix(geo, mat, new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeTranslation(0, y + up, out + forward)));
      put(box(w, h, 0.06), glass, 0, 0);
      for (const s of [-1, 1]) put(box(0.1, h + 0.1, 0.16).translate((s * (w + 0.08)) / 2, 0, 0), trim, 0, 0.02);
      put(box(w + 0.34, 0.12, 0.3), trim, -h / 2 - 0.05, 0.06);
      put(box(w + 0.3, 0.16, 0.24), trim, h / 2 + 0.07, 0.04);
      put(box(0.04, h, 0.05), white, 0, 0.04);
      for (const k of [-1, 1]) put(box(w, 0.04, 0.05), white, (k * h) / 6, 0.04);
    };
    // The keeper's rooms round its foot.
    b.add(box(6, 3, 6), stone, 0, 1.5, 0);
    b.add(box(6.2, 0.5, 6.2), trim, 0, 0.2, 0);
    b.add(box(6.5, 0.16, 6.5), trim, 0, 3.02, 0);
    for (const s of [-1, 1]) {
      b.add(box(6.5, 0.5, 0.25), trim, 0, 3.3, s * 3.12);
      b.add(box(0.25, 0.5, 6.5), trim, s * 3.12, 3.3, 0);
    }
    b.add(box(6.1, 0.05, 6.1), masonry(0x77746c, 0.5), 0, 3.12, 0);
    for (let side = 0; side < 4; side++) for (const x of side === 0 ? [-1.9, 1.9] : [-1.6, 1.6]) {
      const a = (side * Math.PI) / 2;
      const g = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeTranslation(x, 1.6, 3.0));
      const put = (geo: THREE.BufferGeometry, mat: THREE.Material, up: number, forward: number) => b.addMatrix(geo, mat, g.clone().multiply(new THREE.Matrix4().makeTranslation(0, up, forward)));
      put(box(0.8, 1.3, 0.06), glass, 0, 0);
      put(box(1.1, 0.12, 0.26), trim, -0.7, 0.05);
      put(box(1.1, 0.18, 0.2), trim, 0.72, 0.04);
      for (const k of [-1, 1]) put(box(0.08, 1.3, 0.12).translate(k * 0.42, 0, 0), trim, 0, 0.02);
      put(box(0.8, 0.05, 0.08), white, 0, 0.03);
      put(box(0.05, 1.3, 0.08), white, 0, 0.03);
    }
    // Its door, up two steps.
    b.add(box(1.1, 2.1, 0.1), plastic(0x2e5a3c), 0, 1.3, 3.02);
    for (const s of [-1, 1]) b.add(box(0.16, 2.3, 0.2), trim, s * 0.63, 1.35, 3.03);
    b.add(box(1.7, 0.22, 0.34), trim, 0, 2.52, 3.08);
    b.add(box(1.8, 0.24, 0.9), stone, 0, 0.12, 3.5);
    b.add(box(1.5, 0.24, 0.5), stone, 0, 0.3, 3.3);
    // The tower: eight-sided, tapering, with a band at each floor and a window up every other one.
    const foot = 3;
    const wide = (y: number) => 2.15 - ((y - foot) / (HEIGHT - foot)) * 0.75;
    b.add(eight(wide(foot), wide(HEIGHT - 0.9), HEIGHT - 0.9 - foot), white, 0, (foot + HEIGHT - 0.9) / 2, 0);
    b.add(eight(wide(foot) + 0.16, wide(foot) + 0.1, 0.7), trim, 0, foot + 0.35, 0);
    for (const [i, y] of [7, 11, 15].entries()) {
      b.add(eight(wide(y) + 0.07, wide(y) + 0.07, 0.22), trim, 0, y + 1.6, 0);
      for (const k of [0, 1, 2, 3]) window((k * Math.PI) / 2 + (i % 2) * (Math.PI / 4), wide(y) - 0.0, y, 0.5, 1.5);
    }
    // The gallery on its brackets, with a rail.
    b.add(eight(wide(HEIGHT) + 0.05, 2.35, 0.75), trim, 0, HEIGHT - 0.52, 0);
    b.add(new THREE.CylinderGeometry(2.75, 2.75, 0.16, 32), black, 0, HEIGHT + 0.0, 0);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const [x, z] = [Math.cos(a), Math.sin(a)];
      b.beam(new THREE.Vector3(x * 1.55, HEIGHT - 0.75, z * 1.55), new THREE.Vector3(x * 2.6, HEIGHT - 0.08, z * 2.6), 0.07, black);
      b.add(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 6), black, x * 2.64, HEIGHT + 0.6, z * 2.64);
      b.add(new THREE.SphereGeometry(0.055, 8, 6), black, x * 2.64, HEIGHT + 1.18, z * 2.64);
    }
    for (const y of [0.4, 0.75, 1.12]) b.add(new THREE.TorusGeometry(2.64, y > 1 ? 0.035 : 0.02, 6, 48), black, 0, HEIGHT + y, 0, Math.PI / 2, 0, 0);
    // The lantern room: a low wall, bars between its panes, and a ribbed dome with a ventilator and a rod on top.
    b.add(new THREE.CylinderGeometry(1.6, 1.6, 1.0, 24), black, 0, HEIGHT + 0.58, 0);
    b.add(new THREE.CylinderGeometry(1.68, 1.68, 0.1, 24), black, 0, HEIGHT + 1.1, 0);
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * Math.PI * 2;
      b.add(box(0.07, 2.25, 0.07), black, Math.cos(a) * 1.54, HEIGHT + 2.25, Math.sin(a) * 1.54, 0, -a, 0);
    }
    b.add(new THREE.TorusGeometry(1.54, 0.035, 6, 32), black, 0, HEIGHT + 2.3, 0, Math.PI / 2, 0, 0);
    b.add(new THREE.CylinderGeometry(1.8, 1.8, 0.14, 24), black, 0, HEIGHT + 3.42, 0);
    b.add(new THREE.SphereGeometry(1.66, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.66, 1), black, 0, HEIGHT + 3.48, 0);
    for (let i = 0; i < 8; i++) b.add(new THREE.TorusGeometry(1.67, 0.03, 5, 12, Math.PI / 2).scale(1, 0.665, 1), black, 0, HEIGHT + 3.48, 0, 0, (i / 8) * Math.PI * 2, 0);
    b.add(new THREE.CylinderGeometry(0.2, 0.26, 0.3, 12), black, 0, HEIGHT + 4.65, 0);
    b.add(new THREE.SphereGeometry(0.27, 14, 10), black, 0, HEIGHT + 4.95, 0);
    b.add(new THREE.CylinderGeometry(0.015, 0.03, 1.5, 6), black, 0, HEIGHT + 5.8, 0);
    for (const mesh of b.buildInto(this.group)) frost(mesh);
    this.lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2.2, 12), shining(0xfff0b0));
    this.lantern.position.y = HEIGHT + 2.3;
    this.group.add(this.lantern);
    world.createCollider(RAPIER.ColliderDesc.cuboid(3, HEIGHT / 2, 3).setTranslation(x, HEIGHT / 2, z), world.createRigidBody(RAPIER.RigidBodyDesc.fixed()));
    // Two long soft beams out from the lantern, opposite each other.
    const beam = new THREE.CylinderGeometry(0.5, 17, 1, 40, 20, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2).scale(1, 1, 320);
    for (const dir of [0, Math.PI]) {
      const m = beamMaterial(0xfff4d0, 0.05, 0);
      const mesh = new THREE.Mesh(beam, m);
      mesh.rotation.y = dir;
      mesh.frustumCulled = false;
      this.beams.add(mesh);
      this.materials.push(m);
    }
    this.beams.position.y = HEIGHT + 2.3;
    this.group.add(this.beams);
  }

  /** Low graphics: no sweeping beams. */
  setLite(lite: boolean): void {
    this.lite = lite;
  }

  /** `day` is how far the dawn has got (0 night, 1 morning). */
  update(dt: number, day: number): void {
    this.beams.rotation.y += dt * 0.35;
    const on = 1 - THREE.MathUtils.smoothstep(day, 0.25, 0.8);
    for (const m of this.materials) m.opacity = 0.026 * on;
    this.beams.visible = on > 0.01 && !this.lite;
    (this.lantern.material as THREE.MeshBasicMaterial).color.set(on > 0.3 ? 0xfff0b0 : 0xb8b4a0).multiplyScalar(1 + 5 * on);
  }
}
