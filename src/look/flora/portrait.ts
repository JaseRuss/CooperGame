import * as THREE from 'three';
import { CHRISTMAS } from '../../core/season';
import { snowy } from '../shader';
import { barkTextures } from './bark';
import { leafSheet } from './leaves';
import { LEAVES_BY_NIGHT, plantView, THROUGH_LEAVES, type PlantUniforms } from './plantMaterial';

/** Pictures of a plant from all round it, and from two heights: level with it, and looking down. */
const ROUND = 8;
const PITCHES = [4, 38].map((d) => (d * Math.PI) / 180);
const CELL_W = 160;

export interface Portrait {
  map: THREE.Texture;
  normal: THREE.Texture;
  /** Half the width of a picture, its height, and how far below the ground it starts, in the plant's own units. */
  frame: THREE.Vector3;
}

/**
 * Photographs a plant from every side: its colour, and which way each bit of it faces, so that a
 * flat picture of it can still be lit by the sun. Trees more than a hundred metres off are these.
 */
export function takePortrait(renderer: THREE.WebGLRenderer, geometry: THREE.BufferGeometry, height: number): Portrait {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox as THREE.Box3;
  let half = 0;
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) half = Math.max(half, Math.hypot(pos.getX(i), pos.getZ(i)));
  half *= 1.03;
  const below = height * 0.12;
  const tall = box.max.y * 1.04 + below;
  const cellH = Math.min(512, Math.round((CELL_W * tall) / (half * 2)));
  const w = CELL_W * ROUND;
  const h = cellH * PITCHES.length;

  const bark = barkTextures();
  const shoot = (facing: boolean): THREE.WebGLRenderTarget => {
    const target = new THREE.WebGLRenderTarget(w, h, {
      samples: 4,
      depthBuffer: true,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      anisotropy: 2,
    });
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexColors: true,
      uniforms: { sheet: { value: leafSheet().map }, barkMap: { value: bark.map }, facing: { value: facing } },
      vertexShader: 'attribute vec4 plant; varying vec2 vAt; varying vec3 vNor; varying vec3 vCol; varying float vBark; void main() { vAt = uv; vNor = normal; vCol = color; vBark = plant.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D sheet;
        uniform sampler2DArray barkMap;
        uniform bool facing;
        varying vec2 vAt; varying vec3 vNor; varying vec3 vCol; varying float vBark;
        void main() {
          vec4 c = vBark > 0.5 ? vec4(texture(barkMap, vec3(vAt, floor(vBark - 0.5))).rgb, 1.0) : texture2D(sheet, vAt);
          if (c.a < 0.35) discard;
          // The square root keeps the dark ones from going blocky: the picture's only eight bits deep.
          gl_FragColor = facing ? vec4(normalize(vNor) * 0.5 + 0.5, 1.0) : vec4(sqrt(c.rgb * vCol), 1.0);
        }`,
    });
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    const cam = new THREE.OrthographicCamera(-half, half, tall / 2, -tall / 2, 0.01, 40 * height);
    const old = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    const clear = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    // Whatever's empty is nothing at all: divide by how much there is, and an edge is never tinged with it.
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    const middle = tall / 2 - below;
    PITCHES.forEach((pitch, row) => {
      for (let k = 0; k < ROUND; k++) {
        const a = (k / ROUND) * Math.PI * 2;
        const back = 20 * height;
        cam.position.set(Math.sin(a) * Math.cos(pitch) * back, middle + Math.sin(pitch) * back, Math.cos(a) * Math.cos(pitch) * back);
        cam.lookAt(0, middle, 0);
        target.viewport.set(k * CELL_W, row * cellH, CELL_W, cellH);
        target.scissor.copy(target.viewport);
        target.scissorTest = true;
        renderer.setRenderTarget(target);
        renderer.render(scene, cam);
      }
    });
    target.viewport.set(0, 0, w, h);
    target.scissorTest = false;
    renderer.setRenderTarget(old);
    renderer.setClearColor(clear, alpha);
    renderer.autoClear = autoClear;
    mat.dispose();
    return target;
  };
  return { map: shoot(false).texture, normal: shoot(true).texture, frame: new THREE.Vector3(half, tall, below) };
}

/** A card that turns to face whoever's looking. */
export function portraitCard(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** Draws the pictures: whichever two are nearest to the side it's seen from, mixed, and lit where they stand. */
export function portraitMaterial(portrait: Portrait, uniforms: PlantUniforms, snow = 0.9): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, map: portrait.map, alphaTest: 0.4, alphaToCoverage: true });
  const size = portrait.map.image as { width: number; height: number };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      plantZoom: plantView.zoom,
      plantFade: uniforms.fade,
      portraitNormal: { value: portrait.normal },
      portraitFrame: { value: portrait.frame },
      portraitSize: { value: new THREE.Vector2(size.width, size.height) },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float plantZoom;
uniform vec4 plantFade;
uniform vec3 portraitFrame;
varying vec2 vPlantFade;
varying vec4 vPortraitA; // two pictures' corners
varying vec3 vPortrait;  // place in the picture, and how much of the second
varying mat3 vTurn;`)
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = vec3(0.0, 1.0, 0.0);
vec3 plantRoot = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
vec3 toEye = cameraPosition - plantRoot;
mat3 plantTurn = mat3(instanceMatrix);
float plantSize = length(plantTurn[1]);
plantTurn /= plantSize;
vTurn = mat3(viewMatrix) * mat3(modelMatrix) * plantTurn;`)
      .replace('#include <begin_vertex>', `
vec3 seenFrom = transpose(plantTurn) * toEye;
vec3 flatEye = normalize(vec3(seenFrom.x, 0.0, seenFrom.z));
float side = atan(flatEye.x, flatEye.z) / 6.2831853 * ${ROUND}.0;
float first = floor(side);
float row = step(${Math.tan((21 * Math.PI) / 180).toFixed(3)}, seenFrom.y / max(length(seenFrom.xz), 0.01));
vec2 corner = vec2(uv.x / ${ROUND}.0, (uv.y + row) / ${PITCHES.length}.0);
vPortraitA = vec4(corner + vec2(mod(first, ${ROUND}.0) / ${ROUND}.0, 0.0), corner + vec2(mod(first + 1.0, ${ROUND}.0) / ${ROUND}.0, 0.0));
vPortrait = vec3(uv, smoothstep(0.25, 0.75, side - first));
vec3 across = normalize(cross(vec3(0.0, 1.0, 0.0), flatEye));
// Seen from above, the picture leans back to face you.
vec3 upright = row > 0.5 ? normalize(vec3(0.0, 1.0, 0.0) * ${Math.cos(PITCHES[1]).toFixed(4)} - flatEye * ${Math.sin(PITCHES[1]).toFixed(4)}) : vec3(0.0, 1.0, 0.0);
vec3 middle = vec3(0.0, portraitFrame.y * 0.5 - portraitFrame.z, 0.0);
vec3 transformed = middle + across * position.x * portraitFrame.x + upright * (position.y - 0.5) * portraitFrame.y;
{
  float plantFar = length(toEye.xz) * plantZoom;
  vPlantFade = vec2(smoothstep(plantFade.x, plantFade.y, plantFar), smoothstep(plantFade.z, plantFade.w, plantFar));
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D portraitNormal;
uniform vec2 portraitSize;
varying vec2 vPlantFade;
varying vec4 vPortraitA;
varying vec3 vPortrait;
varying mat3 vTurn;
float patchHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float patches(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(patchHash(i), patchHash(i + vec2(1, 0)), f.x), mix(patchHash(i + vec2(0, 1)), patchHash(i + vec2(1, 1)), f.x), f.y);
}`)
      .replace('#include <map_fragment>', `
vec4 one = texture2D(map, vPortraitA.xy);
vec4 two = texture2D(map, vPortraitA.zw);
vec4 seen = mix(one, two, vPortrait.z);
vec3 leafy = seen.rgb / max(seen.a, 0.02);
diffuseColor.rgb *= leafy * leafy;
vec2 px = vPortraitA.xy * portraitSize;
float level = max(0.0, 0.5 * log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px)))));
diffuseColor.a = clamp(seen.a * (1.0 + level * 0.22), 0.0, 1.0);
if (vPlantFade.x < 1.0 || vPlantFade.y > 0.0) {
  // It fills in (and thins out) a clump at a time.
  float turn = smoothstep(0.15, 0.85, patches(vPortrait.xy * 23.0) * 0.7 + patches(vPortrait.yx * 51.0) * 0.3);
  diffuseColor.a *= smoothstep(0.0, 0.25, vPlantFade.x * 1.25 - turn) * (1.0 - smoothstep(0.0, 0.25, vPlantFade.y * 1.25 - turn));
}`)
      .replace('#include <normal_fragment_begin>', `vec4 facing4 = mix(texture2D(portraitNormal, vPortraitA.xy), texture2D(portraitNormal, vPortraitA.zw), vPortrait.z);
vec3 faced = facing4.xyz / max(facing4.a, 0.02) * 2.0 - 1.0;
vec3 normal = normalize(vTurn * faced);
vec3 nonPerturbedNormal = normal;`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
${THROUGH_LEAVES('0.8')}`)
      .replace('#include <lights_physical_fragment>', `${LEAVES_BY_NIGHT('true')}
#include <lights_physical_fragment>
material.specularF90 = 0.12;`);
  };
  mat.customProgramCacheKey = () => 'portrait';
  return CHRISTMAS ? snowy(mat, snow, 0.34, undefined, true) : mat;
}
