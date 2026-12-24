import * as THREE from 'three';
import { createFigureMesh } from '../entities/Soldier';
import { headOf, helmetCover, wear } from '../entities/armyMen';
import { plastic, shade } from '../utils/plastic';
import { CHRISTMAS } from '../core/season';
import type { Man } from './Troops';
import { FRONT, heightAt, ladders, route, wallAt, walkLength, zoneOf, type Ladder, type Spot } from './Plan';

/** An officer's peaked cap with a bright red band, so he stands out in a scope. (Measured from the middle of his head: he's bare-headed underneath.) */
export function officerCap(color: number): THREE.Group {
  const g = new THREE.Group();
  const cloth = plastic(shade(color, 0.55));
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.135, 0.085, 16).scale(1, 1, 1.08), cloth);
  crown.position.set(0, 0.165, 0.004);
  crown.rotation.x = -0.09; // higher at the front
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.134, 0.127, 0.075, 16).scale(1, 1, 1.12), plastic(0xd8261c));
  band.position.set(0, 0.095, 0.01);
  const peak = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.14, 0.018, 12, 1, false, Math.PI * 0.62, Math.PI * 0.76), plastic(0x1c1c1c));
  peak.position.set(0, 0.058, -0.055);
  peak.rotation.x = 0.3;
  const badge = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 4), plastic(0xf2c84a));
  badge.position.set(0, 0.105, -0.145);
  g.add(crown, band, peak, badge);
  for (const m of [crown, band, peak]) m.castShadow = true;
  return g;
}

/** A medic's white helmet cover with red crosses front and back (measured from the middle of his head). */
export function medicHelmet(): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(helmetCover(), plastic(0xf2f0ea)));
  const red = plastic(0xd02a22);
  const out = CHRISTMAS ? 0.262 : 0.21; // at Christmas, on the fur of his Santa hat
  for (const z of [-out, out + 0.012]) {
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.035, 0.02), red);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.12, 0.02), red);
    a.position.set(0, 0.075, z);
    b.position.set(0, 0.075, z);
    g.add(a, b);
  }
  return g;
}

/** One of our wounded a medic is seeing to: on his way out to him, bringing him in, or patching him up. */
export interface Rescue {
  man: Man;
  stage: 'fetch' | 'carry' | 'treat';
  /** Seconds since this stage began. */
  since: number;
}

/** Down in our trenches or on our own ground behind them, not out over the parapet (even if he's lying right on the edge of it). */
const behindOurs = (p: { x: number; z: number }): boolean => zoneOf(p.x, p.z) <= 1 && (p.z > FRONT + 4 || wallAt(p.x, p.z) < 0);
/** How far it is to walk, or a guess if a man's fallen somewhere awkward (up against the wire, say). */
const walk = (a: Spot, b: Spot): number => {
  const d = walkLength(a.x, a.z, b.x, b.z);
  return Number.isFinite(d) ? d : apart(a, b) * 2;
};
const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * One of our medics: nobody shoots a medic, so he has no collider at all. He walks where he's
 * sent, kneels to patch someone up, carries the wounded in over his shoulders, and otherwise
 * potters about his post.
 */
export class Medic {
  readonly root = new THREE.Group();
  readonly pos = new THREE.Vector3();
  yaw = 0;
  /** Where he's going, and who he's going to patch up when he gets there (null to just stand). */
  goal: THREE.Vector3 | null = null;
  kneeling = 0;
  /** Whoever he's rescuing. */
  rescue: Rescue | null = null;
  private readonly figure: THREE.Mesh;
  private readonly kneel: THREE.BufferGeometry;
  private readonly stand: THREE.BufferGeometry;
  private readonly helmet: THREE.Group;
  private hop = Math.random() * 5;
  /** The next corner on the way to `goal`, and the ladder he's making for: he sticks to each till he gets there, or he'd dither between two just as good. */
  private corner: { at: Spot; goal: Spot } | null = null;
  private ladder: { by: Ladder; to: Spot } | null = null;

  constructor(color: number, x: number, z: number, readonly home: THREE.Vector3, readonly span: number) {
    this.figure = createFigureMesh(0, color);
    this.stand = this.figure.geometry;
    this.kneel = createFigureMesh(1, color).geometry;
    this.helmet = medicHelmet();
    this.figure.add(this.helmet);
    this.root.add(this.figure);
    this.pos.set(x, heightAt(x, z), z);
    this.root.position.copy(this.pos);
  }

  /** Puts him down somewhere else, with wherever he was going forgotten. */
  place(at: Spot): void {
    this.pos.set(at.x, heightAt(at.x, at.z), at.z);
    this.goal = null;
    this.corner = null;
    this.ladder = null;
  }

  /** Makes for `to`, by way of a ladder if it's over the other side of our parapet; returns true once he's there. */
  travel(to: THREE.Vector3, dt: number, speed: number): boolean {
    const inside = behindOurs(this.pos);
    if (inside === behindOurs(to)) {
      this.goal = to;
      return this.update(dt, speed);
    }
    const foot = (l: Ladder) => ({ x: l.x - 0.3, z: l.z + 0.9 });
    const ends = (l: Ladder): [near: Spot, far: Spot] => (inside ? [foot(l), l.top] : [l.top, foot(l)]);
    if (!this.ladder || apart(this.ladder.to, to) > 0.5) {
      const way = (l: Ladder) => {
        const [near, far] = ends(l);
        return walk(this.pos, near) + walk(far, to);
      };
      const ways = ladders.map((l) => ({ l, d: way(l) }));
      this.ladder = { by: ways.reduce((a, b) => (b.d < a.d ? b : a)).l, to: { x: to.x, z: to.z } };
    }
    const [near, far] = ends(this.ladder.by);
    this.goal = new THREE.Vector3(near.x, 0, near.z);
    if (this.update(dt, speed)) this.place(far);
    return false;
  }

  /** Hoists his man across his shoulders. */
  shoulder(): void {
    const yaw = this.yaw + Math.PI / 2;
    // His feet stick out one side and his head the other.
    this.rescue?.man.t.layAt({ x: this.pos.x + Math.sin(yaw) * 0.9, y: this.pos.y + this.figure.position.y + 1.5, z: this.pos.z + Math.cos(yaw) * 0.9 }, yaw);
  }

  /** Lays his man down along the trench in front of him. */
  layDown(): void {
    if (!this.rescue) return;
    const { x, z } = this.pos;
    this.rescue.man.t.layAt({ x: x + 0.9, y: heightAt(x + 0.9, z), z: z - 0.5 }, Math.PI / 2);
    this.yaw = 0;
  }

  /** Walks toward the goal; returns true once he's there. */
  update(dt: number, speed = 3): boolean {
    let there = true;
    if (this.goal && this.kneeling <= 0) {
      if (Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z) > 0.9) {
        // Round the corners of the trench.
        if (!this.corner || apart(this.corner.goal, this.goal) > 0.3 || apart(this.corner.at, this.pos) < 0.05) {
          this.corner = { at: route(this.pos.x, this.pos.z, this.goal.x, this.goal.z), goal: { x: this.goal.x, z: this.goal.z } };
        }
        const next = this.corner.at;
        const dx = next.x - this.pos.x;
        const dz = next.z - this.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        there = false;
        const step = Math.min(d, speed * dt);
        this.pos.x += (dx / d) * step;
        this.pos.z += (dz / d) * step;
        this.yaw = Math.atan2(-dx, -dz);
        this.hop += dt * 9;
      }
    }
    this.kneeling = Math.max(0, this.kneeling - dt);
    const kneel = this.kneeling > 0;
    this.figure.geometry = kneel ? this.kneel : this.stand;
    wear(this.helmet, headOf(this.figure.geometry));
    this.pos.y = heightAt(this.pos.x, this.pos.z);
    this.root.position.copy(this.pos);
    this.figure.position.y = !there && !kneel ? Math.abs(Math.sin(this.hop)) * 0.14 : 0;
    this.figure.rotation.y = this.yaw;
    return there;
  }
}

/** A soldier lying on his back (scenery, or the fallen man by the gap with his gas mask). */
export function fallenFigure(color: number, x: number, z: number, yaw: number): THREE.Mesh {
  const m = createFigureMesh(0, color);
  m.rotation.set(-Math.PI / 2, yaw, 0, 'YXZ');
  m.position.set(x, heightAt(x, z) + 0.12, z);
  return m;
}
