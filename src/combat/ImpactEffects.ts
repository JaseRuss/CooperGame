import * as THREE from 'three';
import { Scorch } from './Scorch';
import { Specks, WIND, type Speck, type SpeckKind } from '../look/smoke';
import { viewer } from '../look/viewers';

interface Particle extends Speck {
  velocity: THREE.Vector3;
  age: number;
  life: number;
  from: number;
  to: number;
  /** How solid it is at its strongest. */
  strength: number;
  /** The share of its life it takes to appear. */
  rise: number;
  /** How hot it starts, and how many seconds it takes to burn out. */
  hot: number;
  burn: number;
  ragged: [number, number];
  spin: number;
  gravity: number;
  drag: number;
  colors: [THREE.Color, THREE.Color];
  /** How long a streak is for each metre a second it's going. */
  streak: number;
}

interface Spray {
  kind?: SpeckKind;
  at: THREE.Vector3;
  velocity?: THREE.Vector3;
  life: number;
  from: number;
  to: number;
  opacity?: number;
  rise?: number;
  hot?: number;
  burn?: number;
  ragged?: [number, number];
  gravity?: number;
  drag?: number;
  color: THREE.ColorRepresentation;
  fade?: THREE.ColorRepresentation;
  streak?: number;
  delay?: number;
}

interface Paper {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
  life: number;
}

interface Flash {
  light: THREE.PointLight;
  age: number;
  life: number;
  peak: number;
}

const CONFETTI = new THREE.PlaneGeometry(0.35, 0.25);
const LIGHT_POOL_SIZE = 4;

interface SmokeSource {
  position: THREE.Vector3;
  radius: number;
  timeLeft: number;
  duration: number;
  accumulator: number;
}

const MAX_SMOKE_SOURCES = 24;
const SMOKE_PUFFS_PER_SEC = 3;

const UP = new THREE.Vector3(0, 1, 0);
/** A spark's own light: far brighter than white. */
const SPARK = new THREE.Color(11, 5.2, 1.5);

/**
 * Cosmetic explosions: fire that rolls up into smoke, sparks, flung earth, dust along the ground
 * and a flash of light. They're all `Specks`, drawn together; nothing here touches the physics.
 * Point lights are pooled because adding/removing lights forces shader recompiles.
 */
export class ImpactEffects {
  private readonly particles: Particle[] = [];
  private readonly flashes: Flash[] = [];
  private readonly smokeSources: SmokeSource[] = [];
  private readonly papers: Paper[] = [];
  private readonly specks: Specks;
  private readonly scorch: Scorch;
  private readonly shown: Speck[] = [];

  /** The colours of the earth that's thrown up: damp and dark, and the dust it dries to. */
  private readonly soil: THREE.Color;
  private readonly dust: THREE.Color;

  /** `ground` is how high the ground is, so that only what goes off near it throws it up; `soil` is what it's made of. */
  constructor(private readonly scene: THREE.Scene, private readonly ground: (x: number, z: number) => number = () => 0, soil: THREE.ColorRepresentation = 0x4a3c2b) {
    this.soil = new THREE.Color(soil);
    this.dust = this.soil.clone().lerp(new THREE.Color(0xb0a690), 0.45);
    for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
      const light = new THREE.PointLight(0xffa040, 0, 60, 2);
      scene.add(light);
      this.flashes.push({ light, age: 1, life: 1, peak: 0 });
    }
    this.specks = new Specks(scene);
    this.scorch = new Scorch(scene, ground);
  }

  /** Keeps a column of dark smoke rising from `position` for `duration` seconds. */
  addSmokeSource(position: THREE.Vector3, radius: number, duration = 60): void {
    if (this.smokeSources.length >= MAX_SMOKE_SOURCES) this.smokeSources.shift();
    this.smokeSources.push({ position: position.clone(), radius, timeLeft: duration, duration, accumulator: 0 });
  }

  /** One puff of dark smoke, e.g. from a factory chimney. */
  chimneyPuff(point: THREE.Vector3, radius: number): void {
    this.emitSmokePuff({ position: point, radius, timeLeft: 1, duration: 1, accumulator: 0 });
  }

  private emitSmokePuff(source: SmokeSource): void {
    const strength = source.timeLeft / source.duration; // thins out as the fire dies down
    const offset = randomInSphere(source.radius);
    offset.y = Math.abs(offset.y) * 0.3;
    const shade = 0.018 + Math.random() * 0.02;
    this.spray({
      at: source.position.clone().add(offset),
      velocity: new THREE.Vector3((Math.random() - 0.5) * 1.2, 4.2 + Math.random() * 2, (Math.random() - 0.5) * 1.2).add(WIND),
      life: 4.8 + Math.random() * 2.4,
      from: 0.7 + Math.random() * 0.5,
      to: 4 + Math.random() * 2.6,
      opacity: 0.35 + 0.45 * strength,
      rise: 0.08,
      ragged: [0.1, 0.85],
      drag: 0.16,
      color: new THREE.Color(shade, shade * 0.95, shade * 0.9),
      fade: new THREE.Color(shade + 0.09, shade + 0.09, shade + 0.095),
    });
  }

  /** Full explosion at `point`; `size` 1 = shell impact, ~2.5 = tank destroyed. */
  explode(point: THREE.Vector3, size = 1): void {
    this.flash(point, 1300 * size, 0.22);
    const slow = 0.75 + size * 0.25; // big blasts burn longer

    // The flash itself, there and gone.
    this.spray({ at: point.clone(), life: 0.09 * slow, from: 1.1 * size, to: 2.2 * size, opacity: 0.6, hot: 1.25, burn: 0.3, color: 0x402010 });

    // The fireball: billows that burst outward, stop dead in the air, and roll up as they go out.
    const billows = Math.round(7 + size * 3);
    for (let i = 0; i < billows; i++) {
      const way = randomInSphere(1);
      way.y = Math.abs(way.y) * 0.9 + 0.1;
      const shade = 0.02 + Math.random() * 0.025;
      this.spray({
        at: point.clone().addScaledVector(way, 0.35 * size),
        velocity: way.clone().multiplyScalar((7 + Math.random() * 6) * size).addScaledVector(UP, 1.8 * Math.sqrt(size)),
        life: (0.9 + Math.random() * 0.9) * slow,
        from: (0.35 + Math.random() * 0.25) * size,
        to: (1.15 + Math.random() * 0.75) * size,
        opacity: 0.92,
        rise: 0.01,
        hot: 1.05 - Math.random() * 0.2,
        burn: (0.28 + Math.random() * 0.24) * slow,
        ragged: [0, 0.95],
        drag: 5,
        gravity: 1.4,
        color: new THREE.Color(shade * 1.15, shade, shade * 0.85),
        fade: new THREE.Color(shade + 0.08, shade + 0.075, shade + 0.07),
      });
    }
    // The smoke that's left, climbing and drifting off.
    const smoke = Math.round(3 + size * 2);
    for (let i = 0; i < smoke; i++) {
      const offset = randomInSphere(1.1 * size);
      offset.y = Math.abs(offset.y) + 0.4 * size;
      const shade = 0.035 + Math.random() * 0.04;
      this.spray({
        at: point.clone().add(offset),
        velocity: new THREE.Vector3(offset.x * 0.7, 2.2 + Math.random() * 2, offset.z * 0.7).addScaledVector(WIND, 0.7),
        life: 3 + Math.random() * 2.4,
        from: 0.8 * size,
        to: (2.4 + Math.random() * 1.2) * size,
        opacity: 0.55,
        rise: 0.18,
        ragged: [0.15, 1],
        drag: 0.8,
        color: new THREE.Color(shade * 1.05, shade, shade * 0.93),
        fade: new THREE.Color(shade + 0.09, shade + 0.09, shade + 0.09),
        delay: 0.1,
      });
    }
    const ground = this.ground(point.x, point.z);
    const near = 1 - THREE.MathUtils.smoothstep(point.y - ground, 0.8 * size, 2.4 * size + 0.6);
    if (near > 0.4) this.scorch.mark(point, size * 2.3 * (0.8 + Math.random() * 0.4));
    if (near > 0.1) this.earth(new THREE.Vector3(point.x, Math.max(point.y - 0.5 * size, ground), point.z), size * (0.55 + 0.45 * near));
    // Dust driven out low along the ground.
    const dust = near > 0.1 ? Math.round(6 + size * 3) : 0;
    for (let i = 0; i < dust; i++) {
      const a = ((i + Math.random()) / dust) * Math.PI * 2;
      const way = new THREE.Vector3(Math.cos(a), 0.05, Math.sin(a));
      this.spray({
        at: point.clone().addScaledVector(way, 0.5 * size).addScaledVector(UP, 0.15 * size),
        velocity: way.multiplyScalar((11 + Math.random() * 6) * Math.sqrt(size)),
        life: (0.8 + Math.random() * 0.6) * slow,
        from: 0.3 * size,
        to: (1.0 + Math.random() * 0.5) * size,
        opacity: 0.3,
        rise: 0.05,
        ragged: [0.2, 1],
        drag: 4.5,
        color: this.dust,
        fade: this.dust,
      });
    }
    // Sparks, bright for a moment and falling.
    for (let i = 0; i < Math.round(16 * size); i++) {
      const way = randomInSphere(1).normalize();
      way.y = Math.abs(way.y) * 0.9 + 0.15;
      this.spark(point, way.multiplyScalar((12 + Math.random() * 20) * Math.sqrt(size)), 0.35 + Math.random() * 0.55, 0.022 * Math.sqrt(size));
    }
  }

  /** Earth going up: plumes of it, thick at the foot and thrown to bits at the top, that fall back as a curtain of dust and clods. */
  private earth(point: THREE.Vector3, size: number): void {
    const root = Math.sqrt(size);
    const plumes = 4 + Math.round(size * 2);
    for (let i = 0; i < plumes; i++) {
      const a = ((i + Math.random() * 0.8) / plumes) * Math.PI * 2;
      const lean = i === 0 ? 0.05 : 0.16 + Math.random() * 0.3;
      const way = new THREE.Vector3(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize();
      const speed = (i === 0 ? 19 : 12 + Math.random() * 6) * root;
      for (let k = 0; k < 5; k++) {
        const t = (k + Math.random() * 0.5) / 5;
        this.spray({
          at: point.clone().addScaledVector(way, 0.25 * size),
          velocity: way.clone().multiplyScalar(speed * (0.28 + 0.72 * t)).add(randomInSphere(0.7 * root)),
          life: (0.95 + 0.5 * t + Math.random() * 0.35) * (0.7 + 0.3 * size),
          from: (0.36 - 0.18 * t) * size,
          to: (1.05 - 0.25 * t) * size,
          opacity: 0.9 - 0.25 * t,
          rise: 0.03,
          ragged: [0.3 + 0.3 * t, 1.15],
          gravity: -14,
          drag: 0.75,
          color: this.soil,
          fade: this.dust,
          delay: 0.02,
        });
      }
    }
    for (let i = 0; i < Math.round(17 * size); i++) {
      const way = randomInSphere(1).normalize();
      way.y = Math.abs(way.y) + 0.9;
      const big = (0.025 + Math.random() ** 3 * 0.12) * root;
      this.spray({ at: point.clone(), velocity: way.multiplyScalar((4 + Math.random() * 8) * root), life: 1.1 + Math.random() * 0.8, from: big, to: big, opacity: 1, ragged: [0.1, 0.1], gravity: -17, drag: 0.15, color: this.soil.clone().multiplyScalar(0.45 + Math.random() * 0.4) });
    }
  }

  private spark(at: THREE.Vector3, velocity: THREE.Vector3, life: number, size = 0.02, color: THREE.Color = SPARK): void {
    this.spray({ kind: 'streak', at: at.clone(), velocity, life, from: size, to: size * 0.4, gravity: -16, drag: 1.4, color, fade: color.clone().multiply(new THREE.Color(0.7, 0.28, 0.1)), streak: 0.045 });
  }

  /** Water plume: a column of white droplets and a spreading ring. `size` 1 = shell, ~0.3 = bullet/wake. */
  splash(point: THREE.Vector3, size = 1): void {
    // The column, then the crown that falls away round it.
    const drops = Math.round(7 + size * 13);
    for (let i = 0; i < drops; i++) {
      const tall = i % 2;
      const way = randomInSphere(1).multiplyScalar(tall ? 0.35 : 1);
      way.y = tall ? 2 + Math.random() * 1.5 : 1 + Math.random();
      this.spray({
        at: point.clone().addScaledVector(randomInSphere(1), 0.25 * size),
        velocity: way.multiplyScalar((3.6 + Math.random() * 3.4) * Math.sqrt(size)),
        life: 0.75 + Math.random() * 0.5,
        from: 0.22 * size + 0.05,
        to: 0.75 * size + 0.12,
        opacity: 0.6,
        rise: 0.03,
        ragged: [0.45, 1.3],
        gravity: -14,
        drag: 0.5,
        color: 0xe4edf0,
        fade: 0xc9d6da,
      });
    }
    for (let i = 0; i < Math.round(8 * size + 3); i++) {
      const way = randomInSphere(1);
      way.y = 1 + Math.random() * 1.6;
      const big = (0.02 + Math.random() * 0.04) * Math.sqrt(size);
      this.spray({ at: point.clone(), velocity: way.multiplyScalar((4 + Math.random() * 5) * Math.sqrt(size)), life: 0.8 + Math.random() * 0.4, from: big, to: big, opacity: 0.85, gravity: -18, color: 0xeef4f6 });
    }
    for (const lag of size > 0.5 ? [0, 0.16] : [0]) {
      this.spray({ kind: 'foam', at: point.clone().addScaledVector(UP, 0.08), life: 1.5, from: 0.35 * size, to: (3.4 - lag * 6) * size + 0.5, opacity: 0.8, rise: 0.02, ragged: [0, 1], color: 0xe6eef0, delay: lag });
    }
  }

  /** Rocket exhaust: a puff of white-grey smoke with a flicker of flame. */
  trailPuff(point: THREE.Vector3, rise = 0): void {
    const shade = 0.42 + Math.random() * 0.12;
    this.spray({
      at: point.clone().add(randomInSphere(0.15)),
      velocity: randomInSphere(0.6).setY(0.5 + rise).addScaledVector(WIND, 0.3),
      life: 1.6 + Math.random() * 0.8,
      from: 0.2,
      to: 1.2 + Math.random() * 0.6,
      opacity: 0.5,
      rise: 0.03,
      hot: 0.85,
      burn: 0.1,
      ragged: [0, 1],
      drag: 1.5,
      color: new THREE.Color(shade, shade * 0.98, shade * 0.95),
      fade: new THREE.Color(shade * 0.9, shade * 0.9, shade * 0.9),
    });
  }

  /** A short, low dirt puff kicked up behind a fast bike. */
  bikeDust(point: THREE.Vector3, strength: number, trailDirection: THREE.Vector3): void {
    const drift = trailDirection.clone().setY(0).normalize().multiplyScalar(0.2 + Math.random() * 0.7)
      .add(new THREE.Vector3((Math.random() - 0.5) * 0.45, 0.7 + strength * 0.35, (Math.random() - 0.5) * 0.45));
    this.spray({
      at: point.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.35, 0.12, (Math.random() - 0.5) * 0.25)),
      velocity: drift,
      life: 0.7 + Math.random() * 0.5,
      from: 0.14 + strength * 0.08,
      to: 0.65 + strength * 0.45,
      opacity: 0.24 + strength * 0.1,
      ragged: [0.1, 1],
      drag: 2.4,
      color: this.dust,
      fade: this.dust,
    });
  }

  /** A firework burst: a ring of bright stars and a shower of tumbling confetti. */
  confetti(point: THREE.Vector3): void {
    this.flash(point, 4000, 0.3);
    const colors = [0xff4d6d, 0xffd24a, 0x4dd2ff, 0x9be27a, 0xc77dff, 0xff8a3d];
    for (let i = 0; i < 46; i++) {
      const way = randomInSphere(1).normalize();
      this.spark(point, way.multiplyScalar(24 + Math.random() * 10), 0.9 + Math.random() * 0.5, 0.045, new THREE.Color(colors[i % colors.length]).multiplyScalar(7));
    }
    for (let i = 0; i < 70; i++) {
      const mesh = new THREE.Mesh(CONFETTI, paper(colors[Math.floor(Math.random() * colors.length)]));
      mesh.position.copy(point).add(randomInSphere(1.5));
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
      this.scene.add(mesh);
      this.papers.push({ mesh, velocity: randomInSphere(1).normalize().multiplyScalar(6 + Math.random() * 14), spin: randomInSphere(9), age: 0, life: 2.5 + Math.random() * 1.5 });
    }
  }

  /**
   * A magic-trick cloud: thick white smoke billows round a vehicle so it can be swapped for
   * another unseen (tank to jeep and back), with a pop of sparkles. `size` 1 covers a tank.
   */
  changePuff(point: THREE.Vector3, size = 1): void {
    this.flash(point, 900, 0.25);
    for (let i = 0; i < 34; i++) {
      const offset = randomInSphere(2.6 * size);
      offset.y = Math.abs(offset.y) * 0.8 + 0.4;
      const white = 0.7 + Math.random() * 0.12;
      this.spray({
        at: point.clone().add(offset),
        velocity: new THREE.Vector3(offset.x * 1.6, 1.2 + Math.random() * 1.5, offset.z * 1.6),
        life: 1.7 + Math.random() * 0.9,
        from: (1.5 + Math.random() * 0.6) * size,
        to: (3.4 + Math.random() * 1.4) * size,
        opacity: 1,
        rise: 0.02,
        ragged: [-0.4, 0.9],
        drag: 2.2,
        color: new THREE.Color(white, white, white),
        fade: new THREE.Color(white, white, white),
      });
    }
    for (let i = 0; i < 20; i++) {
      const way = randomInSphere(1).normalize();
      way.y = Math.abs(way.y) + 0.3;
      this.spark(point.clone().addScaledVector(UP, 1.5), way.multiplyScalar(12 + Math.random() * 6), 0.5 + Math.random() * 0.3, 0.03, new THREE.Color(5, 9, 12));
    }
  }

  /** A flak shell bursting in the sky: a quick orange flash, a few sparks and a lingering puff of black smoke. */
  flakBurst(point: THREE.Vector3): void {
    for (let i = 0; i < 9; i++) this.spark(point, randomInSphere(1).normalize().multiplyScalar(16 + Math.random() * 14), 0.3 + Math.random() * 0.25);
    for (let i = 0; i < 6; i++) {
      const shade = 0.012 + Math.random() * 0.02;
      const way = randomInSphere(1);
      this.spray({
        at: point.clone().addScaledVector(way, 0.4),
        velocity: way.clone().multiplyScalar(7),
        life: 2.2 + Math.random() * 1.4,
        from: 0.45,
        to: 1.5 + Math.random() * 0.7,
        opacity: 0.85,
        rise: 0.01,
        hot: 1.1,
        burn: 0.16,
        ragged: [0, 0.95],
        drag: 4,
        color: new THREE.Color(shade, shade, shade),
        fade: new THREE.Color(shade + 0.06, shade + 0.06, shade + 0.06),
      });
    }
  }

  /** A thin, short-lived smoke wisp: the trail of the little AA missiles. */
  wispPuff(point: THREE.Vector3): void {
    const shade = 0.55 + Math.random() * 0.1;
    this.spray({ at: point.clone().add(randomInSphere(0.08)), velocity: randomInSphere(0.4).setY(0.4), life: 0.9 + Math.random() * 0.5, from: 0.13, to: 0.7, opacity: 0.4, ragged: [0, 1], drag: 1.5, color: new THREE.Color(shade, shade, shade) });
  }

  /** Dust rolling out along the ground from under something that's just landed, or pulled up. */
  landing(point: THREE.Vector3, size = 1): void {
    const n = Math.round(10 + size * 10);
    for (let i = 0; i < n; i++) {
      const a = ((i + Math.random()) / n) * Math.PI * 2;
      const way = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      this.spray({
        at: point.clone().addScaledVector(way, 0.8 * size).addScaledVector(UP, 0.15),
        velocity: way.multiplyScalar((2.5 + Math.random() * 3) * size).setY(0.5 + Math.random() * 0.9),
        life: 1 + Math.random() * 0.8,
        from: 0.3 * size,
        to: (1.3 + Math.random() * 0.9) * size,
        opacity: 0.4,
        rise: 0.05,
        ragged: [0.1, 1.1],
        drag: 2.2,
        color: this.dust,
        fade: this.dust,
      });
    }
  }

  /** Little dust kick where a bullet lands. */
  dustPuff(point: THREE.Vector3): void {
    for (let i = 0; i < 3; i++) {
      this.spray({
        at: point.clone(),
        velocity: randomInSphere(1.1).setY(1 + Math.random() * 2.2),
        life: 0.55 + Math.random() * 0.4,
        from: 0.07,
        to: 0.35 + Math.random() * 0.35,
        opacity: 0.45,
        rise: 0.02,
        ragged: [0.1, 1.1],
        drag: 2.6,
        color: this.dust,
        fade: this.dust,
      });
    }
    for (let i = 0; i < 4; i++) {
      const way = randomInSphere(1);
      way.y = Math.abs(way.y) + 0.5;
      const big = 0.012 + Math.random() * 0.022;
      this.spray({ at: point.clone(), velocity: way.multiplyScalar(2.5 + Math.random() * 3), life: 0.6, from: big, to: big, opacity: 1, ragged: [0, 0], gravity: -14, color: this.soil });
    }
    if (Math.random() < 0.6) this.spark(point, randomInSphere(5).setY(2 + Math.random() * 4), 0.12 + Math.random() * 0.12, 0.012);
  }

  /** Small flash + puff at the gun barrel when firing. */
  /** `scale` shrinks it for small guns (a machine gun's flash is a fraction of a cannon's, with no smoke). */
  muzzleFlash(point: THREE.Vector3, direction: THREE.Vector3, scale = 1): void {
    this.flash(point, 600 * scale, 0.08);
    // A tongue of fire out of the barrel, thinner the further it goes.
    for (let i = 0; i < 3; i++) {
      this.spray({
        at: point.clone().addScaledVector(direction, (0.1 + i * 0.42) * scale),
        velocity: direction.clone().multiplyScalar(5 + i * 3),
        life: 0.07 + 0.02 * i,
        from: (0.34 - i * 0.07) * scale,
        to: (0.62 - i * 0.13) * scale,
        opacity: 0.4,
        rise: 0.001,
        hot: 1.2 - i * 0.12,
        burn: 0.16,
        ragged: [0.1, 0.5],
        color: 0x3a2412,
      });
    }
    for (let i = 0; i < (scale < 0.5 ? 1 : 7); i++) this.spark(point, direction.clone().multiplyScalar(9 + Math.random() * 14).add(randomInSphere(4)), 0.08 + Math.random() * 0.14, 0.01 + 0.008 * scale);
    if (scale < 0.5) return;
    for (let i = 0; i < 5; i++) {
      this.spray({
        at: point.clone().addScaledVector(direction, 0.3 + i * 0.25),
        velocity: direction.clone().multiplyScalar(2 + Math.random() * 6).add(randomInSphere(0.8)).addScaledVector(UP, 0.7),
        life: 1 + Math.random() * 0.7,
        from: 0.28,
        to: 1.1 + Math.random() * 0.6,
        opacity: 0.32,
        rise: 0.06,
        ragged: [0.1, 1],
        drag: 2.6,
        color: 0x8a8782,
        fade: 0x9c9a96,
      });
    }
  }

  private flash(point: THREE.Vector3, peak: number, life: number): void {
    // Reuse whichever pooled light is closest to finished.
    let best = this.flashes[0];
    for (const f of this.flashes) if (f.age / f.life > best.age / best.life) best = f;
    best.light.position.copy(point).add(new THREE.Vector3(0, 1.5, 0));
    best.age = 0;
    best.life = life;
    best.peak = peak;
  }

  private spray(s: Spray): void {
    const color = new THREE.Color(s.color);
    this.particles.push({
      kind: s.kind ?? 'puff',
      at: s.at,
      size: s.from,
      color: color.clone(),
      colors: [color, s.fade === undefined ? color : new THREE.Color(s.fade)],
      opacity: 0,
      strength: s.opacity ?? 1,
      rise: s.rise ?? 0.04,
      heat: s.hot ?? 0,
      hot: s.hot ?? 0,
      burn: s.burn ?? 1,
      torn: 0,
      ragged: s.ragged ?? [0, 0.6],
      seed: Math.random() * 40,
      turn: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 1.3,
      along: new THREE.Vector3(),
      streak: s.streak ?? 0,
      velocity: s.velocity ?? new THREE.Vector3(),
      gravity: s.gravity ?? 0,
      drag: s.drag ?? 0,
      age: -(s.delay ?? 0),
      life: s.life,
      from: s.from,
      to: s.to,
    });
  }

  update(dt: number): void {
    for (let i = this.smokeSources.length - 1; i >= 0; i--) {
      const s = this.smokeSources[i];
      s.timeLeft -= dt;
      if (s.timeLeft <= 0) {
        this.smokeSources.splice(i, 1);
        continue;
      }
      s.accumulator += dt * SMOKE_PUFFS_PER_SEC;
      while (s.accumulator >= 1) {
        s.accumulator -= 1;
        this.emitSmokePuff(s);
      }
    }

    for (const f of this.flashes) {
      f.age += dt;
      const t = Math.min(1, f.age / f.life);
      f.light.intensity = f.peak * (1 - t) * (1 - t);
    }

    const { shown, particles } = this;
    shown.length = 0;
    let kept = 0;
    for (const p of particles) {
      p.age += dt;
      if (p.age >= p.life) continue;
      particles[kept++] = p;
      if (p.age < 0) continue;
      const t = p.age / p.life;
      p.velocity.y += p.gravity * dt;
      p.velocity.multiplyScalar(Math.exp(-p.drag * dt));
      p.at.addScaledVector(p.velocity, dt);
      p.size = p.from + (p.to - p.from) * (1 - (1 - t) * (1 - t));
      p.opacity = p.strength * THREE.MathUtils.smoothstep(t, 0, p.rise) * (1 - THREE.MathUtils.smoothstep(t, 0.45, 1));
      p.heat = p.hot ? Math.max(0, p.hot * (1 - p.age / p.burn)) : 0;
      p.torn = p.ragged[0] + (p.ragged[1] - p.ragged[0]) * t;
      p.turn += p.spin * dt * (1 - t);
      p.color.copy(p.colors[0]).lerp(p.colors[1], t);
      if (p.streak) p.along.copy(p.velocity).multiplyScalar(p.streak);
      shown.push(p);
    }
    particles.length = kept;
    this.specks.show(shown, viewer());

    for (let i = this.papers.length - 1; i >= 0; i--) {
      const p = this.papers[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.scene.remove(p.mesh);
        this.papers.splice(i, 1);
        continue;
      }
      // It flutters down rather than falling.
      p.velocity.y -= 7 * dt;
      p.velocity.multiplyScalar(Math.exp(-1.8 * dt));
      p.mesh.position.addScaledVector(p.velocity, dt);
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.scale.setScalar(Math.min(1, (p.life - p.age) * 3));
    }
  }
}

const papers = new Map<number, THREE.MeshStandardMaterial>();
/** Coloured paper (shared, so not to be disposed of). */
function paper(color: number): THREE.MeshStandardMaterial {
  let mat = papers.get(color);
  if (!mat) papers.set(color, (mat = new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide })));
  return mat;
}

function randomInSphere(radius: number): THREE.Vector3 {
  const v = new THREE.Vector3();
  do {
    v.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
  } while (v.lengthSq() > 1);
  return v.multiplyScalar(radius);
}
