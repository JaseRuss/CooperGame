import * as THREE from 'three';
import type { Lens } from './Lens';
import { TOY_NOISE } from './shader';

/** The wind that smoke leans on. */
export const WIND = new THREE.Vector3(1.3, 0, 0.5);

/** What a speck in the air is: a puff (smoke, dust, spray, fire), a streak (a spark), or foam lying flat on water. */
export type SpeckKind = 'puff' | 'streak' | 'foam';

export interface Speck {
  kind: SpeckKind;
  at: THREE.Vector3;
  /** Metres from its middle to its edge (a streak's half-width). */
  size: number;
  color: THREE.Color;
  opacity: number;
  /** How much of it's on fire: 1 is white hot, and below about 0.1 it's gone out. */
  heat: number;
  /** 0 for a soft, full puff, up to 1 for one that's been torn to shreds. */
  torn: number;
  /** Any number: no two puffs should have the same. */
  seed: number;
  turn: number;
  /** Which way a streak's going, as long as it is. */
  along: THREE.Vector3;
}

/** The depth of the solid things behind, so a puff melts into the ground rather than being cut by it. Set by the Atmosphere. */
const behind: Record<string, THREE.IUniform> = {
  puffDepth: { value: null },
  puffSize: { value: new THREE.Vector2(1, 1) },
  puffEye: { value: new THREE.Vector4(1, 1, 0.1, 1000) },
  puffSoft: { value: 0 },
};
export function fillSmoke(lens: Lens): void {
  behind.puffDepth = lens.grabbed.depth;
  behind.puffSize = lens.grabbed.size;
  behind.puffEye = lens.grabbed.eye;
  behind.puffSoft = lens.grabbed.on;
}

/** The colour of something this hot (0 to 1), far brighter than a screen can show, so that it glows. */
export const HEAT_GLSL = /* glsl */ `
vec3 hotColour(float heat) {
  float h = clamp(heat, 0.0, 1.0);
  return vec3(5.2, 1.15 + 2.5 * h * h, 0.08 + 1.2 * h * h * h * h) * smoothstep(0.02, 0.6, h) * h;
}`;

const VERTEX_HEAD = /* glsl */ `
attribute vec4 speckAt;    // where, and how big
attribute vec4 speckTint;
attribute vec4 speckLook;  // heat, how torn, seed, turn
attribute vec4 speckRun;   // a streak's way, and the kind
varying vec2 vPuff;
varying vec4 vTint;
varying vec4 vLook;
varying float vKind;
varying float vSize;
varying float vPuffZ;
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec2 vPuff;
varying vec4 vTint;
varying vec4 vLook;
varying float vKind;
varying float vSize;
varying float vPuffZ;
uniform sampler2D puffDepth;
uniform vec2 puffSize;
uniform vec4 puffEye;
uniform float puffSoft;
${TOY_NOISE}
${HEAT_GLSL}
`;

/**
 * Everything that hangs or flies about in the air, all in one draw call: each speck is a card that
 * faces the camera, with its billows worked out in the shader, lit by the sun, the sky and any
 * flash nearby. Smoke covers what's behind it and fire adds to it, in the same drawing.
 */
export class Specks {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshStandardMaterial>;
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly run: THREE.InstancedBufferAttribute;
  private readonly order: { speck: Speck; far: number }[] = [];

  constructor(scene: THREE.Scene, readonly most = 1400) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const four = () => new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('speckAt', (this.at = four()));
    geometry.setAttribute('speckTint', (this.tint = four()));
    geometry.setAttribute('speckLook', (this.look = four()));
    geometry.setAttribute('speckRun', (this.run = four()));
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, speckMaterial());
    this.mesh.name = 'specks';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 6;
    this.mesh.raycast = () => {};
    this.mesh.userData.noSnow = true;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Shows these, furthest from `eye` first. */
  show(specks: readonly Speck[], eye: THREE.Vector3 | null): void {
    const { order } = this;
    order.length = specks.length;
    for (let i = 0; i < specks.length; i++) {
      const far = eye ? eye.distanceToSquared(specks[i].at) : 0;
      if (order[i]) {
        order[i].speck = specks[i];
        order[i].far = far;
      } else order[i] = { speck: specks[i], far };
    }
    if (eye) order.sort((a, b) => b.far - a.far);
    const from = Math.max(0, order.length - this.most);
    const n = order.length - from;
    for (let i = 0; i < n; i++) {
      const s = order[from + i].speck;
      this.at.setXYZW(i, s.at.x, s.at.y, s.at.z, s.size);
      this.tint.setXYZW(i, s.color.r, s.color.g, s.color.b, s.opacity);
      this.look.setXYZW(i, s.heat, s.torn, s.seed, s.turn);
      this.run.setXYZW(i, s.along.x, s.along.y, s.along.z, s.kind === 'puff' ? 0 : s.kind === 'streak' ? 1 : 2);
    }
    for (const a of [this.at, this.tint, this.look, this.run]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * 4);
      a.needsUpdate = n > 0;
    }
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
  }
}

function speckMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, behind);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <project_vertex>', /* glsl */ `
vPuff = position.xy;
vTint = speckTint;
vLook = speckLook;
vKind = speckRun.w;
vSize = speckAt.w;
vec4 mvPosition = viewMatrix * vec4(speckAt.xyz, 1.0);
if (speckRun.w > 1.5) {
  mvPosition = viewMatrix * vec4(speckAt.xyz + vec3(position.x, 0.0, -position.y) * speckAt.w, 1.0);
} else if (speckRun.w > 0.5) {
  // A streak lies along the way it's going, and is never thinner than a pixel or so.
  vec3 way = mat3(viewMatrix) * speckRun.xyz;
  vec3 side = normalize(cross(way, mvPosition.xyz) + vec3(1e-5, 0.0, 0.0));
  mvPosition.xyz += way * position.y * 0.5 + side * position.x * max(speckAt.w, -mvPosition.z * 0.0011);
} else {
  float c = cos(speckLook.w);
  float s = sin(speckLook.w);
  mvPosition.xy += mat2(c, s, -s, c) * position.xy * speckAt.w * 1.25;
  // A bit towards the camera, as the front of a ball of smoke would be.
  mvPosition.xyz *= 1.0 - min(0.5, 0.4 * speckAt.w / max(length(mvPosition.xyz), 0.01));
}
vPuffZ = mvPosition.z;
gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
      .replace('#include <map_fragment>', /* glsl */ `
vec3 burning = vec3(0.0);
vec3 billow = vec3(0.0, 0.0, 1.0);
float cover = 0.0;
if (vKind > 1.5) {
  // Foam: a ring that spreads and breaks up.
  float r = length(vPuff);
  float lace = toyNoise(vPuff * 7.0 + vLook.z).x * 0.6 + toyNoise(vPuff * 17.0 + vLook.z).x * 0.4;
  cover = smoothstep(0.5, 0.86, r) * smoothstep(1.0, 0.9, r) * smoothstep(0.32 + vLook.y * 0.3, 0.62 + vLook.y * 0.3, lace) * vTint.a;
  billow = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  diffuseColor.rgb = vTint.rgb;
} else if (vKind > 0.5) {
  float across = 1.0 - vPuff.x * vPuff.x;
  float tail = smoothstep(-1.0, 0.8, vPuff.y) * smoothstep(1.0, 0.85, vPuff.y);
  burning = vTint.rgb * across * across * tail * vTint.a;
  diffuseColor.rgb = vec3(0.0);
} else {
  // Three sizes of billow, turned against each other, each with its slope.
  vec2 on = vPuff * 1.25;
  float r = length(on);
  vec2 roll = on * 1.7 + vec2(vLook.z * 7.13, vLook.z * 3.71);
  vec3 a = toyNoise(roll);
  vec3 b = toyNoise(mat2(0.8, 0.6, -0.6, 0.8) * roll * 2.3 + a.yz * 0.22 + 11.0);
  vec3 d = toyNoise(mat2(0.6, 0.8, -0.8, 0.6) * roll * 5.4 + b.yz * 0.2 + 5.0);
  float lumps = a.x * 0.5 + b.x * 0.32 + d.x * 0.18;
  // Its edge is where the billows run out, and as it's torn that comes further in.
  float full = 1.0 - r - vLook.y * 0.45 + (lumps - 0.5) * (1.05 + vLook.y * 0.9);
  cover = smoothstep(0.0, 0.34 + 0.3 * vLook.y, full) * smoothstep(1.24, 0.95, r) * vTint.a;
  vec2 slope = on * 0.85 + (a.yz * 0.85 + b.yz * 0.75 + d.yz * 0.5) * -0.42;
  float c = cos(vLook.w);
  float s = sin(vLook.w);
  slope = mat2(c, s, -s, c) * slope;
  billow = normalize(vec3(slope, 0.75));
  // The hollows between the billows are dark.
  diffuseColor.rgb = vTint.rgb * mix(0.55, 1.18, smoothstep(0.25, 0.72, b.x * 0.55 + d.x * 0.45));
  if (vLook.x > 0.02) {
    // The fire shows through where the smoke's thinnest over it, which is less and less.
    float hot = vLook.x * 1.55 - (1.0 - smoothstep(0.1, 0.85, full + b.x * 0.35)) * 0.55 - (1.0 - d.x) * 0.35 * (1.3 - vLook.x);
    burning = hotColour(hot) * cover * 0.9;
    cover *= mix(1.0, 0.55, clamp(hot * 1.5, 0.0, 1.0));
  }
}
if (puffSoft > 0.5) {
  float depth = texture2D(puffDepth, gl_FragCoord.xy / puffSize).r;
  float there = puffEye.z * puffEye.w / ((puffEye.w - puffEye.z) * depth - puffEye.w);
  float soft = vKind > 1.5 ? 1.0 : vKind > 0.5 ? 1.0 : smoothstep(0.0, vSize * 0.55 + 0.05, vPuffZ - there);
  cover *= soft;
  burning *= soft;
}
// Smoke you're standing in thins out, so that it doesn't blind you.
float close = vKind > 0.5 ? 1.0 : smoothstep(0.3, 1.2 + vSize * 0.5, -vPuffZ);
cover *= close;
burning *= close;
if (cover < 0.004 && burning.r + burning.g + burning.b < 0.004) discard;
diffuseColor.a = 1.0;`)
      // Smoke's lit all through, so the light goes round it further than it would round a ball.
      .replace('#include <normal_fragment_maps>', 'normal = billow;')
      .replace('#include <opaque_fragment>', 'gl_FragColor = vec4(outgoingLight * cover + burning, cover);')
      // The haze covers as much of the picture as the smoke does.
      .replace('#include <fog_fragment>', `float filled = max(cover, 0.02);
gl_FragColor.rgb /= filled;
#include <fog_fragment>
gl_FragColor.rgb *= filled;`);
  };
  mat.customProgramCacheKey = () => 'specks';
  return mat;
}
