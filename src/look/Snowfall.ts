import * as THREE from 'three';
import type { GraphicsQuality } from '../core/Settings';
import { glare } from './film';
import { lookTime } from './shader';

interface Shelter {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  top: number;
  yaw: number;
}

const WHITE = new THREE.Color(1, 1, 1);
const smooth = (b: number): number => THREE.MathUtils.smoothstep(b, 0.45, 0.9);
const shelters: Shelter[] = [];
/** The nearest few shelters are checked for every flake. */
const MAX_SHELTERS = 6;

/** Keeps the snow out from under a roof: a box from the ground up to `top`, turned by `yaw`. */
export function addShelter(x: number, z: number, halfX: number, halfZ: number, top: number, yaw = 0): void {
  shelters.push({ x, z, halfX, halfZ, top, yaw });
}

const COUNT: Record<GraphicsQuality, number> = { low: 1400, balanced: 4200, high: 7000 };

/**
 * Falling snow. The flakes live in boxes of air that travel with whichever camera is drawing and
 * wrap round at the edges, all worked out in the vertex shader, so it's one draw call with
 * nothing to update, and it falls around both players on a split screen.
 */
export class Snowfall {
  readonly points: THREE.Points;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly boxes = Array.from({ length: MAX_SHELTERS }, () => new THREE.Vector4());
  private readonly turns = Array.from({ length: MAX_SHELTERS }, () => new THREE.Vector3());
  private readonly material: THREE.ShaderMaterial;
  private readonly viewport = new THREE.Vector4();
  private readonly eye = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene) {
    const n = COUNT.high;
    const seed = new Float32Array(n * 3);
    const kind = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      seed.set([Math.random(), Math.random(), Math.random()], i * 3);
      kind.set([i % 5 < 3 ? 0 : 1, Math.random()], i * 2);
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(seed, 3));
    this.geometry.setAttribute('kind', new THREE.BufferAttribute(kind, 2));
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        time: lookTime,
        pixels: { value: 360 },
        light: { value: new THREE.Color(1, 1, 1) },
        boxes: { value: this.boxes },
        turns: { value: this.turns },
      },
      vertexShader: /* glsl */ `
        uniform float time;
        uniform float pixels;
        uniform vec4 boxes[${MAX_SHELTERS}];
        uniform vec3 turns[${MAX_SHELTERS}];
        attribute vec2 kind; // near or far flakes, and a random number each
        varying float vShow;
        void main() {
          vec3 room = mix(vec3(26.0, 18.0, 26.0), vec3(110.0, 60.0, 110.0), kind.x);
          float r = kind.y;
          vec3 drift = vec3(time * 0.9, -time * mix(1.5, 2.6, r) * mix(1.0, 1.5, kind.x), time * 0.45);
          drift.x += sin(time * 0.9 + r * 40.0) * 0.45;
          drift.z += cos(time * 0.7 + r * 57.0) * 0.45;
          vec3 at = cameraPosition + (fract(position + (drift - cameraPosition) / room) - 0.5) * room;
          vec4 view = viewMatrix * vec4(at, 1.0);
          gl_Position = projectionMatrix * view;
          float away = -view.z;
          float size = mix(0.035, 0.075, r) * mix(1.0, 2.6, kind.x);
          float px = size * projectionMatrix[1][1] * pixels / max(away, 0.1);
          gl_PointSize = clamp(px, 1.5, 22.0) * 1.35;
          // Fades in at the edges of its box, out right in front of the lens, and with size when it's under a pixel or two.
          float edge = 1.0 - smoothstep(0.36, 0.5, length((at - cameraPosition) / room));
          vShow = edge * smoothstep(0.5, 1.8, away) * clamp(px / 1.5, 0.25, 1.0) * mix(1.0, 0.45, smoothstep(5.0, 20.0, px));
          for (int i = 0; i < ${MAX_SHELTERS}; i++) {
            vec2 d = at.xz - boxes[i].xy;
            d = vec2(d.x * turns[i].x - d.y * turns[i].y, d.x * turns[i].y + d.y * turns[i].x);
            if (abs(d.x) < boxes[i].z && abs(d.y) < boxes[i].w && at.y < turns[i].z) vShow = 0.0;
          }
          if (vShow <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 light;
        varying float vShow;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          // Soft all the way across, and the nearer (and more out of focus) it is, the thinner.
          float a = (exp(-d * d * 2.6) - 0.074) * vShow;
          if (a < 0.02) discard;
          gl_FragColor = vec4(vec3(0.95, 0.97, 1.0) * light, a);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'snowfall';
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.onBeforeRender = (renderer, _scene, camera) => this.prepare(renderer, camera);
    scene.add(this.points);
  }

  setQuality(quality: GraphicsQuality): void {
    this.geometry.setDrawRange(0, COUNT[quality]);
  }

  private prepare(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    const u = this.material.uniforms;
    u.pixels.value = renderer.getCurrentViewport(this.viewport).w / 2;
    // The flakes are only as bright as the evening.
    const c = this.scene.fog?.color;
    const bright = c ? Math.min(1, 0.4 + (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) * 1.6) : 1;
    const light = (u.light.value as THREE.Color).setScalar(1);
    if (c) light.copy(c).multiplyScalar(1 / Math.max(c.r, c.g, c.b, 0.001)).lerp(WHITE, 0.35 + 0.65 * smooth(bright));
    light.multiplyScalar(bright * glare.value);
    camera.getWorldPosition(this.eye);
    const { x, z } = this.eye;
    const near = shelters.filter((s) => Math.hypot(s.x - x, s.z - z) < 90 + Math.max(s.halfX, s.halfZ));
    if (near.length > MAX_SHELTERS) near.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    for (let i = 0; i < MAX_SHELTERS; i++) {
      const s = near[i];
      if (s) {
        this.boxes[i].set(s.x, s.z, s.halfX, s.halfZ);
        this.turns[i].set(Math.cos(s.yaw), Math.sin(s.yaw), s.top);
      } else {
        this.boxes[i].set(0, 0, -1, -1);
      }
    }
    this.material.uniformsNeedUpdate = true;
  }
}
