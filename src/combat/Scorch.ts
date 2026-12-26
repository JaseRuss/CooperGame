import * as THREE from 'three';

/** How many marks there are at once; after that the oldest goes. */
const MARKS = 48;
/** Corners along each side of one, so that it lies on ground that isn't flat. */
const SIDE = 8;
const EACH = SIDE * SIDE;

/**
 * The burnt patches that explosions leave on the ground: black in the middle, with soot thrown
 * outward in streaks. They darken whatever's under them, and they're all drawn together.
 */
export class Scorch {
  private readonly geometry = new THREE.BufferGeometry();
  private next = 0;

  constructor(scene: THREE.Scene, private readonly ground: (x: number, z: number) => number) {
    const index: number[] = [];
    const uv = new Float32Array(MARKS * EACH * 2);
    for (let m = 0; m < MARKS; m++) {
      for (let i = 0; i < EACH; i++) {
        const [col, row] = [i % SIDE, Math.floor(i / SIDE)];
        uv.set([(col / (SIDE - 1)) * 2 - 1, (row / (SIDE - 1)) * 2 - 1], (m * EACH + i) * 2);
        if (col === SIDE - 1 || row === SIDE - 1) continue;
        const a = m * EACH + i;
        index.push(a, a + SIDE, a + 1, a + 1, a + SIDE, a + SIDE + 1);
      }
    }
    // (All in one place to begin with, so there's nothing to draw.)
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MARKS * EACH * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geometry.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(MARKS * EACH), 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setIndex(index);
    const mesh = new THREE.Mesh(
      this.geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -6,
        blending: THREE.CustomBlending,
        blendSrc: THREE.ZeroFactor,
        blendDst: THREE.SrcColorFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
        vertexShader: /* glsl */ `
        attribute float seed;
        varying vec2 vAt;
        varying float vSeed;
        void main() {
          vAt = uv;
          vSeed = seed;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
        fragmentShader: /* glsl */ `
        varying vec2 vAt;
        varying float vSeed;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = p - i;
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
        }
        void main() {
          float r = length(vAt);
          vec2 way = vAt / max(r, 0.001);
          // Streaks: noise that only changes with which way it is from the middle.
          float streak = noise(way * 2.3 + vSeed * 9.0) * 0.45 + noise(way * 7.0 + vSeed * 31.0) * 0.35 + noise(way * 19.0 + vSeed) * 0.2;
          float patchy = noise(vAt * 5.0 + vSeed * 17.0) * 0.6 + noise(vAt * 13.0 + vSeed) * 0.4;
          float edge = 0.34 + 0.72 * streak;
          float soot = smoothstep(edge, edge * 0.25, r) * (0.62 + 0.38 * patchy) * smoothstep(1.0, 0.8, r);
          float burnt = smoothstep(0.42, 0.12, r + (patchy - 0.5) * 0.22);
          vec3 left = mix(vec3(1.0), vec3(0.3, 0.27, 0.25), soot);
          gl_FragColor = vec4(left * mix(1.0, 0.42, burnt), 1.0);
        }`,
      }),
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    scene.add(mesh);
  }

  /** Leaves one round `point`, `radius` metres out to the ends of its streaks. */
  mark(point: THREE.Vector3, radius: number): void {
    const { position, seed } = this.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const from = this.next * EACH;
    this.next = (this.next + 1) % MARKS;
    const turn = Math.random() * Math.PI * 2;
    const [c, s, which] = [Math.cos(turn) * radius, Math.sin(turn) * radius, Math.random()];
    for (let i = 0; i < EACH; i++) {
      const [u, v] = [((i % SIDE) / (SIDE - 1)) * 2 - 1, (Math.floor(i / SIDE) / (SIDE - 1)) * 2 - 1];
      const [x, z] = [point.x + u * c + v * s, point.z - u * s + v * c];
      position.setXYZ(from + i, x, this.ground(x, z) + 0.04, z);
      seed.setX(from + i, which);
    }
    position.addUpdateRange(from * 3, EACH * 3);
    seed.addUpdateRange(from, EACH);
    position.needsUpdate = seed.needsUpdate = true;
  }
}
