import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { footingAt } from './footing';
import { heightAt } from './Terrain';
import { PartBuilder } from '../utils/modelKit';
import { plastic } from '../utils/plastic';
import { timber } from '../look/aged';
import { frost } from '../look/ground';

/**
 * What the ramp's built of: planks across a timber frame, boarded in down the sides, with painted
 * edges and arrows so that you can see it coming at speed. Its top is where the wedge you ride on is.
 */
function kicker(half: number, length: number, rise: number): PartBuilder {
  const p = new PartBuilder();
  const [board, post] = [timber(0x8f6d47), timber(0x5f452b)];
  // Paint that's kept swept of snow.
  const paint = (hex: number) => {
    const mat = plastic(hex).clone();
    mat.userData = { noSnow: true };
    return mat;
  };
  const [yellow, black] = [paint(0xf2b929), paint(0x24252a)];
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const tilt = Math.atan2(rise, length);
  const slope = Math.hypot(rise, length);
  /** Something lying on the deck: `s` metres up it from the bottom, its top `up` above the wedge. */
  const lay = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, s: number, up: number, turn = 0) =>
    p.addMatrix(geo.rotateY(turn), mat, new THREE.Matrix4().makeRotationX(tilt).setPosition(x, (s / slope) * rise + up * Math.cos(tilt), length / 2 - (s / slope) * length + up * Math.sin(tilt)));

  const planks = 58;
  const pitch = slope / planks;
  for (let i = 0; i < planks; i++) {
    // No two quite the same length, or quite straight.
    const wander = Math.sin(i * 12.9) * 0.05;
    lay(box((half - 0.5) * 2 + wander, 0.07, pitch - 0.025), board, wander / 2, (i + 0.5) * pitch, -0.02 + Math.sin(i * 7.7) * 0.008);
  }
  const blocks = 12;
  for (let i = 0; i < blocks; i++) for (const side of [-1, 1]) lay(box(0.5, 0.1, slope / blocks - 0.012), i % 2 ? yellow : black, side * (half - 0.25), ((i + 0.5) * slope) / blocks, 0.01);
  for (const s of [5, 9, 13]) for (const side of [-1, 1]) lay(box(2.3, 0.02, 0.5), yellow, side * 0.8, s, 0.028, side * -0.62);
  lay(box((half - 0.5) * 2, 0.03, 0.34), yellow, 0, slope - 0.2, 0.024);

  // The sides, boarded in between posts, and going on down into the ground in case it falls away.
  const under = 1.4;
  for (const side of [-1, 1]) {
    for (let y = -under; y < rise - 0.2; y += 0.3) {
      const z1 = length / 2 - (Math.max(0, y + 0.24) / rise) * length;
      const long = z1 + length / 2;
      if (long > 0.3) p.add(box(0.06, 0.275, long), board, side * (half - 0.05), y + 0.12, -length / 2 + long / 2);
    }
    for (let z = -length / 2 + 0.1; z < length / 2 - 1; z += 2) {
      const top = ((length / 2 - z) / length) * rise - 0.08;
      p.add(box(0.14, top + under, 0.16), post, side * (half + 0.03), (top - under) / 2, z);
    }
  }
  // The back: posts with boards behind them, and braces across.
  for (let y = -under; y < rise - 0.3; y += 0.3) p.add(box(half * 2 - 0.1, 0.275, 0.06), board, 0, y + 0.12, -length / 2 + 0.06);
  for (let x = -half + 0.08; x <= half; x += (half * 2 - 0.16) / 4) p.add(box(0.18, rise + under - 0.08, 0.18), post, x, (rise - under) / 2 - 0.04, -length / 2 - 0.06);
  for (const side of [-1, 1]) {
    p.beam(new THREE.Vector3(side * 0.1, 0.1, -length / 2 - 0.12), new THREE.Vector3(side * (half - 0.1), rise - 0.35, -length / 2 - 0.12), 0.15, post);
  }
  p.add(box(half * 2, 0.2, 0.16), post, 0, rise - 0.16, -length / 2 - 0.03);
  return p;
}

/** A broad kicker with a smooth approach and a proper launch lip. */
export class MotorbikeRamp {
  constructor(world: RAPIER.World, scene: THREE.Scene, x: number, z: number, yaw: number) {
    const ground = heightAt(x, z);
    const root = new THREE.Group();
    root.position.set(x, ground, z);
    root.rotation.y = yaw;
    scene.add(root);

    // It rises from its foot at local +Z toward the launch at -Z.
    const halfWidth = 5.5;
    const length = 18;
    const rise = 3.6;
    // The lip's level, and the foot follows the ground wherever that is: you can't ride up onto one that hangs in the air.
    const foot = [-1, 1].map((side) => {
      const [across, along] = [side * halfWidth, length / 2];
      return footingAt(x + across * Math.cos(yaw) + along * Math.sin(yaw), z - across * Math.sin(yaw) + along * Math.cos(yaw)) - ground - 0.04;
    });
    /** How far that moves what's at (x, z) up or down. */
    const settle = (px: number, pz: number) => {
      const across = (px / halfWidth + 1) / 2;
      return Math.max(0, pz / length + 0.5) * (foot[0] + (foot[1] - foot[0]) * across);
    };
    for (const mesh of kicker(halfWidth, length, rise).buildInto(root)) {
      const at = mesh.geometry.attributes.position;
      for (let i = 0; i < at.count; i++) at.setY(i, at.getY(i) + settle(at.getX(i), at.getZ(i)));
      mesh.geometry.computeBoundingSphere();
      frost(mesh);
    }

    // What you ride on: the deck, in a grid as it may be twisted, with the sides and back going down into the ground.
    const [columns, rows, under] = [4, 9, 1.4];
    const verts: number[] = [];
    const index: number[] = [];
    const quad = (a: number, b: number, c: number, d: number) => index.push(a, b, c, b, d, c);
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) {
      const [px, pz] = [(c / columns) * 2 * halfWidth - halfWidth, length / 2 - (r / rows) * length];
      verts.push(px, (r / rows) * rise + settle(px, pz), pz);
    }
    const top = (r: number, c: number) => r * (columns + 1) + c;
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) quad(top(r, c), top(r, c + 1), top(r + 1, c), top(r + 1, c + 1));
    /** A wall down from two of the deck's corners. */
    const wall = (a: number, b: number) => {
      const first = verts.length / 3;
      for (const v of [a, b]) verts.push(verts[v * 3], Math.min(verts[v * 3 + 1], 0) - under, verts[v * 3 + 2]);
      quad(a, first, b, first + 1);
    };
    for (let r = 0; r < rows; r++) {
      wall(top(r, 0), top(r + 1, 0));
      wall(top(r + 1, columns), top(r, columns));
    }
    wall(top(rows, 0), top(rows, columns));

    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, ground, z).setRotation(
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    ));
    world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(index)), body);
  }
}
