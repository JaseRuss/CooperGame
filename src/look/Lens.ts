import * as THREE from 'three';
import type { GraphicsQuality } from '../core/Settings';
import { FILM_GLSL, film } from './film';

/** Which steps each graphics setting takes. Low takes none: it draws straight to the screen. */
const STEPS: Record<Exclude<GraphicsQuality, 'low'>, { samples: number; slices: number; steps: number; bloom: number }> = {
  // (One slice would stripe any ground seen at a low angle.)
  balanced: { samples: 2, slices: 2, steps: 3, bloom: 5 },
  high: { samples: 4, slices: 2, steps: 4, bloom: 6 },
};

/** On a slow machine the picture is drawn at fewer pixels and enlarged: these are the sizes it can drop to. */
const SCALES = [1, 0.85, 0.72, 0.6];
/** Frames slower than this (ms, on average) are too slow, and slower than PAUSE is a hitch or a hidden tab, not the graphics. */
const SLOW = 24;
const PAUSE = 250;

const TRIANGLE = new THREE.BufferGeometry();
TRIANGLE.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));

const FULLSCREEN = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Finds where in the view a pixel is from its depth. `eye` is (1 / P00, 1 / P11, near, far). */
const DEPTH_GLSL = /* glsl */ `
uniform sampler2D depthMap;
uniform vec4 eye;
float viewZ(float depth) { return eye.z * eye.w / ((eye.w - eye.z) * depth - eye.w); }
vec3 viewAt(vec2 uv) {
  float z = viewZ(texture2D(depthMap, uv).r);
  return vec3((uv * 2.0 - 1.0) * eye.xy * -z, z);
}
float gradientNoise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

function pass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more: THREE.ShaderMaterialParameters = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ vertexShader: FULLSCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, fog: false, ...more });
}

/** Everything one size of view needs to be drawn into. */
interface Plates {
  width: number;
  height: number;
  /** The picture as it's being drawn. */
  main: THREE.WebGLRenderTarget;
  /** A copy of the solid things, colour and depth, that the shading, water and mist read back. */
  grab: THREE.WebGLRenderTarget;
  shade: THREE.WebGLRenderTarget;
  shade2: THREE.WebGLRenderTarget;
  bloom: THREE.WebGLRenderTarget[];
  print: THREE.WebGLRenderTarget;
  used: number;
}

/**
 * Draws the scene the way a camera would see it: into a picture with far more range than a screen
 * has, with soft shading in the corners and under things, sunlight caught in the air, a glow
 * round whatever is too bright, and then "developed" for the screen (see film.ts).
 *
 * It draws wherever the renderer's viewport is, so a split screen just calls it twice.
 *
 * Partway through three's own drawing, between the solid things and the see-through ones, it
 * copies what's there (`grabbed`). The shading is laid on then, so smoke and glass go over it, and
 * water can read back what's behind it and beside it.
 */
export class Lens {
  /** The copy of the solid things that water reads: null on Low. */
  readonly grabbed = {
    color: { value: null as THREE.Texture | null },
    depth: { value: null as THREE.Texture | null },
    /** The size of the picture in pixels, and (1 / P00, 1 / P11, near, far) for reading the depth. */
    size: { value: new THREE.Vector2(1, 1) },
    eye: { value: new THREE.Vector4(1, 1, 0.1, 1000) },
    on: { value: 0 },
  };
  /** Turned off for screenshots, so the picture stays at its full size. */
  adaptive = true;
  /** Set by Atmosphere: where the sun is, how strong its glow in the haze is, and the haze. */
  readonly air = { sun: new THREE.Vector3(0, 1, 0), glow: new THREE.Color(0), near: 1e6, far: 2e6, contact: 1, strength: 1 };
  exposure = 1;
  vignette = 0.22;
  bloom = 1;

  private quality: GraphicsQuality = 'low';
  private readonly plates = new Map<string, Plates>();
  private current: Plates | null = null;
  private frame = 0;
  /** Whether the colour's been copied for this view yet. */
  private copied = false;
  private step = 0;
  private lastFrame = 0;
  private slow = 0;
  private count = 0;
  private before = 0;
  private cooldown = 90;
  private settled = false;

  private readonly quad = new THREE.Mesh(TRIANGLE);
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly viewport = new THREE.Vector4();
  private readonly screen = new THREE.Vector4();

  private readonly shadeUniforms;
  private readonly shadeMaterial: THREE.ShaderMaterial;
  private readonly blurMaterial: THREE.ShaderMaterial;
  private readonly airMaterial: THREE.ShaderMaterial;
  private readonly downMaterial: THREE.ShaderMaterial;
  private readonly upMaterial: THREE.ShaderMaterial;
  private readonly printMaterial: THREE.ShaderMaterial;
  private readonly finishMaterial: THREE.ShaderMaterial;
  /** The sheet the shading is laid on with: the first of the see-through things in each scene. */
  private readonly sheets = new Map<THREE.Object3D, THREE.Mesh>();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const { grabbed } = this;
    this.shadeUniforms = {
      depthMap: grabbed.depth,
      eye: grabbed.eye,
      texel: { value: new THREE.Vector2() },
      sun: { value: new THREE.Vector3() },
      contact: { value: 1 },
    };
    this.shadeMaterial = pass(SHADE, this.shadeUniforms, { defines: { SLICES: 2, STEPS: 4 } });
    this.blurMaterial = pass(BLUR, { depthMap: grabbed.depth, eye: grabbed.eye, map: { value: null }, along: { value: new THREE.Vector2() } });
    this.airMaterial = pass(
      AIR,
      {
        depthMap: grabbed.depth,
        eye: grabbed.eye,
        shadeMap: { value: null },
        shadeSize: { value: new THREE.Vector2() },
        sun: { value: new THREE.Vector3() },
        glow: { value: new THREE.Color() },
        haze: { value: new THREE.Vector2() },
        strength: { value: 1 },
      },
      { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor },
    );
    this.downMaterial = pass(DOWN, { map: { value: null }, texel: { value: new THREE.Vector2() }, first: { value: 0 }, exposure: { value: 1 } });
    this.upMaterial = pass(UP, { map: { value: null }, texel: { value: new THREE.Vector2() }, amount: { value: 1 } }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.printMaterial = pass(PRINT, { map: { value: null }, bloomMap: { value: null }, bloom: { value: 0 }, exposure: { value: 1 }, vignette: { value: 0 }, film: { value: film } });
    this.finishMaterial = pass(FINISH, { map: { value: null }, texel: { value: new THREE.Vector2() }, seed: { value: 0 }, sharpen: { value: 0.35 } });
    this.quad.frustumCulled = false;
  }

  get on(): boolean {
    return this.quality !== 'low';
  }

  setQuality(quality: GraphicsQuality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    for (const p of this.plates.values()) this.dispose(p);
    this.plates.clear();
    this.step = 0;
    this.settled = false;
    if (quality !== 'low') {
      const { slices, steps } = STEPS[quality];
      this.shadeMaterial.defines = { SLICES: slices, STEPS: steps };
      this.shadeMaterial.needsUpdate = true;
    }
    this.grabbed.on.value = quality === 'low' ? 0 : 1;
    for (const sheet of this.sheets.values()) sheet.visible = this.on;
  }

  /** Call once a frame, before the views are drawn. */
  tick(now: number): void {
    this.frame++;
    this.adapt(now);
    for (const [key, p] of this.plates) {
      if (this.frame - p.used < 30) continue;
      this.dispose(p);
      this.plates.delete(key);
    }
  }

  /** Draws a view of the scene wherever the renderer's viewport is. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const { renderer } = this;
    if (this.quality === 'low') {
      renderer.render(scene, camera);
      return;
    }
    renderer.getViewport(this.viewport);
    renderer.getCurrentViewport(this.screen);
    const scale = SCALES[this.step];
    const plates = this.platesFor(Math.max(8, Math.round(this.screen.z * scale)), Math.max(8, Math.round(this.screen.w * scale)));
    this.current = plates;
    this.copied = false;
    this.sheetFor(scene);
    const e = camera.projectionMatrix.elements;
    this.grabbed.eye.value.set(1 / e[0], 1 / e[5], camera.near, camera.far);
    this.grabbed.size.value.set(plates.width, plates.height);

    renderer.setRenderTarget(plates.main);
    renderer.render(scene, camera);

    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    this.glow(plates);
    const print = this.printMaterial.uniforms;
    print.map.value = plates.main.texture;
    print.bloomMap.value = plates.bloom[0].texture;
    print.bloom.value = this.bloom;
    print.exposure.value = this.exposure;
    print.vignette.value = this.vignette;
    this.draw(this.printMaterial, plates.print);
    const finish = this.finishMaterial.uniforms;
    finish.map.value = plates.print.texture;
    finish.texel.value.set(1 / plates.width, 1 / plates.height);
    finish.seed.value = (this.frame * 0.61803) % 1;
    finish.sharpen.value = 0.3 + 0.5 * (1 - scale);
    this.draw(this.finishMaterial, null);
    renderer.autoClear = autoClear;
    this.current = null;
  }

  /**
   * Copies what's been drawn so far, so that a material can read it while it's drawn. Water calls
   * this just before it's drawn; the depth has been copied already.
   */
  grab(): void {
    if (!this.current || this.copied) return;
    this.copied = true;
    this.copy(this.current, false);
  }

  private copy(p: Plates, depth: boolean): void {
    const { renderer } = this;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const main = renderer.properties.get(p.main) as { __webglMultisampledFramebuffer?: WebGLFramebuffer; __webglFramebuffer: WebGLFramebuffer };
    if (!(renderer.properties.get(p.grab) as { __webglFramebuffer?: WebGLFramebuffer }).__webglFramebuffer) renderer.initRenderTarget(p.grab);
    const grab = renderer.properties.get(p.grab) as { __webglFramebuffer: WebGLFramebuffer };
    const from = p.main.samples > 0 && main.__webglMultisampledFramebuffer ? main.__webglMultisampledFramebuffer : main.__webglFramebuffer;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, grab.__webglFramebuffer);
    gl.blitFramebuffer(0, 0, p.width, p.height, 0, 0, p.width, p.height, depth ? gl.DEPTH_BUFFER_BIT : gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, from);
  }

  /** The sheet lies between the solid things and the see-through ones: works out the shading, and lays it on. */
  private sheetFor(scene: THREE.Object3D): void {
    if (this.sheets.has(scene)) return;
    const sheet = new THREE.Mesh(TRIANGLE, this.airMaterial);
    sheet.name = 'lens';
    sheet.frustumCulled = false;
    sheet.renderOrder = -1e6;
    sheet.raycast = () => {};
    sheet.userData.noSnow = true;
    sheet.onBeforeRender = (renderer, _scene, camera) => this.shade(renderer as THREE.WebGLRenderer, camera as THREE.PerspectiveCamera);
    scene.add(sheet);
    this.sheets.set(scene, sheet);
  }

  private shade(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void {
    const p = this.current;
    if (!p) return;
    this.copy(p, true);
    this.grabbed.depth.value = p.grab.depthTexture;
    this.grabbed.color.value = p.grab.texture;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    const sun = this.shadeUniforms.sun.value.copy(this.air.sun).transformDirection(camera.matrixWorldInverse);
    this.shadeUniforms.texel.value.set(1 / p.shade.width, 1 / p.shade.height);
    this.shadeUniforms.contact.value = this.air.contact;
    this.draw(this.shadeMaterial, p.shade);
    const blur = this.blurMaterial.uniforms;
    blur.map.value = p.shade.texture;
    blur.along.value.set(1 / p.shade.width, 0);
    this.draw(this.blurMaterial, p.shade2);
    blur.map.value = p.shade2.texture;
    blur.along.value.set(0, 1 / p.shade.height);
    this.draw(this.blurMaterial, p.shade);
    renderer.setRenderTarget(p.main);
    renderer.autoClear = autoClear;
    const air = this.airMaterial.uniforms;
    air.shadeMap.value = p.shade.texture;
    air.shadeSize.value.set(p.shade.width, p.shade.height);
    air.sun.value.copy(sun);
    air.glow.value.copy(this.air.glow);
    air.haze.value.set(this.air.near, this.air.far);
    air.strength.value = this.air.strength;
    this.airMaterial.uniformsNeedUpdate = true;
  }

  private glow(p: Plates): void {
    const down = this.downMaterial.uniforms;
    let from: THREE.WebGLRenderTarget = p.main;
    down.exposure.value = this.exposure;
    p.bloom.forEach((to, i) => {
      down.map.value = from.texture;
      down.texel.value.set(1 / from.width, 1 / from.height);
      down.first.value = i === 0 ? 1 : 0;
      this.draw(this.downMaterial, to);
      from = to;
    });
    const up = this.upMaterial.uniforms;
    for (let i = p.bloom.length - 1; i > 0; i--) {
      const small = p.bloom[i];
      up.map.value = small.texture;
      up.texel.value.set(1 / small.width, 1 / small.height);
      up.amount.value = 0.85;
      this.draw(this.upMaterial, p.bloom[i - 1]);
    }
  }

  private draw(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.renderer.setRenderTarget(to);
    this.quad.material = material;
    this.renderer.render(this.quad, this.flat);
  }

  private platesFor(width: number, height: number): Plates {
    const key = `${width}x${height}`;
    let p = this.plates.get(key);
    if (!p) {
      const { samples, bloom } = STEPS[this.quality as 'high'];
      const half = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
      const w2 = Math.ceil(width / 2);
      const h2 = Math.ceil(height / 2);
      const shade = { format: THREE.RGFormat, type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } as const;
      const depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
      p = {
        width,
        height,
        main: new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples, resolveDepthBuffer: false }),
        grab: new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthTexture, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }),
        shade: new THREE.WebGLRenderTarget(w2, h2, shade),
        shade2: new THREE.WebGLRenderTarget(w2, h2, shade),
        bloom: Array.from({ length: bloom }, (_, i) => new THREE.WebGLRenderTarget(Math.max(2, width >> (i + 1)), Math.max(2, height >> (i + 1)), half)),
        print: new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }),
        used: 0,
      };
      this.plates.set(key, p);
    }
    p.used = this.frame;
    return p;
  }

  private dispose(p: Plates): void {
    for (const t of [p.main, p.grab, p.shade, p.shade2, p.print, ...p.bloom]) {
      t.depthTexture?.dispose();
      t.dispose();
    }
  }

  /**
   * Draws at fewer pixels when the frames come too slowly. If that didn't make them any faster,
   * it isn't the drawing that's slow, and it goes back.
   */
  private adapt(now: number): void {
    const ms = now - this.lastFrame;
    this.lastFrame = now;
    if (!this.adaptive || this.settled || !this.on || ms > PAUSE || ms <= 0) return;
    if (this.cooldown > 0) {
      this.cooldown--;
      return;
    }
    this.slow += ms;
    if (++this.count < 60) return;
    const mean = this.slow / this.count;
    this.slow = this.count = 0;
    if (this.before && mean > this.before * 0.93) {
      this.step--;
      this.settled = true;
      return;
    }
    this.before = 0;
    if (mean < SLOW) return;
    if (this.step >= SCALES.length - 1) return;
    this.before = mean;
    this.step++;
    this.cooldown = 30;
  }
}

/**
 * How shut in each point is (r), from the depth alone: ground-truth ambient occlusion, after
 * Jimenez. And whether something small and near is between it and the sun (g), which is what sits
 * a boot, a wheel or a blade of grass on the ground where the shadow map is too coarse to.
 */
const SHADE = /* glsl */ `
${DEPTH_GLSL}
uniform vec2 texel;
uniform vec3 sun;
uniform float contact;
varying vec2 vUv;
const float PI = 3.14159265;
const float REACH = 1.7;

vec3 normalAt(vec3 p, vec2 uv) {
  vec3 r = viewAt(uv + vec2(texel.x, 0.0)) - p;
  vec3 l = p - viewAt(uv - vec2(texel.x, 0.0));
  vec3 u = viewAt(uv + vec2(0.0, texel.y)) - p;
  vec3 d = p - viewAt(uv - vec2(0.0, texel.y));
  vec3 sharp = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  // Something only a few centimetres high, a long way off, is a pixel tall and all front: on its own that'd
  // be a wall, so if what's round it is level (near enough, for the distance) it's taken as part of that.
  vec2 wide = texel * 3.0;
  vec3 r3 = viewAt(uv + vec2(wide.x, 0.0)) - p;
  vec3 l3 = viewAt(uv - vec2(wide.x, 0.0)) - p;
  vec3 u3 = viewAt(uv + vec2(0.0, wide.y)) - p;
  vec3 d3 = viewAt(uv - vec2(0.0, wide.y)) - p;
  vec3 broad = normalize(cross(r3 - l3, u3 - d3));
  float off = max(max(abs(dot(r3, broad)), abs(dot(l3, broad))), max(abs(dot(u3, broad)), abs(dot(d3, broad))));
  return off < 0.008 - p.z * 0.005 ? broad : sharp;
}

void main() {
  float depth = texture2D(depthMap, vUv).r;
  if (depth >= 1.0) { gl_FragColor = vec4(1.0); return; }
  vec3 p = viewAt(vUv);
  float far = -p.z;
  if (far > 260.0) { gl_FragColor = vec4(1.0); return; }
  vec3 n = normalAt(p, vUv);
  vec3 v = normalize(-p);
  p += n * far * 0.0012;
  float spin = gradientNoise(gl_FragCoord.xy);
  float jitter = gradientNoise(gl_FragCoord.yx + 17.0);

  // The nearer it is, the more of the picture the same metre and a bit covers.
  float reach = REACH + far * 0.02;
  vec2 radius = min(vec2(reach) / (eye.xy * far) * 0.5, vec2(0.16));
  float open = 0.0;
  float lip = 0.006 + far * 0.0034;
  for (int s = 0; s < SLICES; s++) {
    float phi = (float(s) + spin) * PI / float(SLICES);
    vec2 way = vec2(cos(phi), sin(phi));
    vec3 along = vec3(way, 0.0);
    vec3 flatWay = along - dot(along, v) * v;
    vec3 axis = normalize(cross(along, v));
    vec3 pn = n - axis * dot(n, axis);
    float len = length(pn) + 1e-5;
    float cosN = clamp(dot(pn, v) / len, 0.0, 1.0);
    float bend = sign(dot(flatWay, pn)) * acos(cosN);
    for (int k = 0; k < 2; k++) {
      float side = float(k) * 2.0 - 1.0;
      float low = cos(bend + side * PI * 0.5);
      float horizon = low;
      for (int i = 0; i < STEPS; i++) {
        float t = (float(i) + jitter + 0.1) / float(STEPS);
        t *= t;
        vec3 there = viewAt(vUv + side * way * (radius * t + texel * 1.2)) - p;
        // (A step too small to make out at this distance shades nothing: seen almost edge on, it'd draw a black line.)
        there -= n * clamp(dot(there, n), 0.0, lip);
        float d2 = dot(there, there);
        float w = clamp(1.0 - d2 / (reach * reach), 0.0, 1.0);
        horizon = max(horizon, mix(low, dot(there, v) / sqrt(d2 + 1e-6), w));
      }
      float h = bend + clamp(side * acos(clamp(horizon, -1.0, 1.0)) - bend, -PI * 0.5, PI * 0.5);
      open += len * (cosN + 2.0 * h * sin(bend) - cos(2.0 * h - bend)) * 0.25;
    }
  }
  open = clamp(open / float(SLICES), 0.0, 1.0);

  float lit = 1.0;
  if (contact > 0.0 && far < 90.0 && dot(n, sun) > 0.0) {
    float way = 0.28 + far * 0.012;
    for (int i = 0; i < 8; i++) {
      vec3 q = p + n * 0.01 * far * 0.1 + sun * way * (float(i) + jitter + 0.35) / 8.0;
      vec2 uv = q.xy / (eye.xy * -q.z) * 0.5 + 0.5;
      float gap = viewZ(texture2D(depthMap, uv).r) - q.z;
      if (gap > 0.012 + far * 0.0012 && gap < 0.22 + far * 0.006) { lit = float(i) / 9.0 * 0.6; break; }
    }
    lit = mix(lit, 1.0, max(smoothstep(50.0, 90.0, far), 1.0 - contact));
  }
  gl_FragColor = vec4(mix(open, 1.0, smoothstep(170.0, 260.0, far)), lit, 0.0, 1.0);
}`;

/** Smooths the speckle out of the shading without smearing it across edges. */
const BLUR = /* glsl */ `
${DEPTH_GLSL}
uniform sampler2D map;
uniform vec2 along;
varying vec2 vUv;
void main() {
  float z = viewZ(texture2D(depthMap, vUv).r);
  vec2 total = texture2D(map, vUv).rg;
  float weight = 1.0;
  for (int i = -3; i <= 3; i++) {
    if (i == 0) continue;
    vec2 uv = vUv + along * float(i);
    float w = exp(-0.13 * float(i * i)) * max(0.0, 1.0 - abs(viewZ(texture2D(depthMap, uv).r) - z) / (0.06 - z * 0.018));
    total += texture2D(map, uv).rg * w;
    weight += w;
  }
  gl_FragColor = vec4(total / weight, 0.0, 1.0);
}`;

/** Lays the shading on the solid things, and the sun's glow in the haze: what's drawn = glow + what's there x shading. */
const AIR = /* glsl */ `
${DEPTH_GLSL}
uniform sampler2D shadeMap;
uniform vec2 shadeSize;
uniform vec3 sun;
uniform vec3 glow;
uniform vec2 haze;
uniform float strength;
varying vec2 vUv;
void main() {
  float depth = texture2D(depthMap, vUv).r;
  vec3 p = viewAt(vUv);
  float fogged = depth >= 1.0 ? 1.0 : smoothstep(haze.x, haze.y, -p.z);
  vec2 shade = vec2(1.0);
  if (depth < 1.0) {
    // The shading was worked out at half the size: take the ones nearby that are on the same surface.
    vec2 at = vUv * shadeSize - 0.5;
    vec2 base = floor(at);
    vec2 f = at - base;
    vec2 sum = vec2(0.0);
    float weight = 1e-4;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(float(i & 1), float(i >> 1));
      vec2 uv = (base + o + 0.5) / shadeSize;
      float near = 1.0 / (0.02 + abs(viewZ(texture2D(depthMap, uv).r) - p.z) / (0.02 - p.z * 0.01));
      vec2 m = mix(1.0 - f, f, o);
      float w = (m.x * m.y + 0.02) * near;
      sum += texture2D(shadeMap, uv).rg * w;
      weight += w;
    }
    shade = sum / weight;
  }
  // (However shut in it is, some light finds its way by bouncing about in there: without it, leaves went black.)
  float open = mix(1.0, 0.24 + 0.76 * pow(shade.x, 1.35), strength) * mix(0.62, 1.0, shade.y);
  float toSun = max(dot(normalize(p), sun), 0.0);
  float ring = pow(toSun, 6.0) * 0.35 + pow(toSun, 40.0) * 0.5;
  gl_FragColor = vec4(glow * ring * fogged * fogged, mix(open, 1.0, fogged));
}`;

/** Halves the picture (13 taps, after Jimenez), keeping only what's bright the first time. */
const DOWN = /* glsl */ `
uniform sampler2D map;
uniform vec2 texel;
uniform float first;
uniform float exposure;
varying vec2 vUv;
vec3 tap(float x, float y) { return min(texture2D(map, vUv + texel * vec2(x, y)).rgb, vec3(60.0)); }
/** Weighs a group down by its brightness, so that one hot pixel doesn't flash. */
vec3 calm(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b)) * exposure * first); }
void main() {
  vec3 mid = calm((tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0)) * 0.25) * 0.5;
  vec3 c = tap(0.0, 0.0);
  vec3 n = tap(0.0, 2.0); vec3 s = tap(0.0, -2.0); vec3 e = tap(2.0, 0.0); vec3 w = tap(-2.0, 0.0);
  mid += calm((tap(-2.0, 2.0) + n + w + c) * 0.25) * 0.125;
  mid += calm((tap(2.0, 2.0) + n + e + c) * 0.25) * 0.125;
  mid += calm((tap(-2.0, -2.0) + s + w + c) * 0.25) * 0.125;
  mid += calm((tap(2.0, -2.0) + s + e + c) * 0.25) * 0.125;
  if (first > 0.5) {
    float top = max(mid.r, max(mid.g, mid.b));
    mid /= max(1.0 - top * exposure, 0.02); // undo the weighing
    top = max(mid.r, max(mid.g, mid.b)) * exposure;
    mid *= smoothstep(0.7, 2.2, top) * 0.9 + 0.035;
  }
  gl_FragColor = vec4(mid, 1.0);
}`;

const UP = /* glsl */ `
uniform sampler2D map;
uniform vec2 texel;
uniform float amount;
varying vec2 vUv;
vec3 tap(float x, float y) { return texture2D(map, vUv + texel * vec2(x, y)).rgb; }
void main() {
  vec3 c = tap(0.0, 0.0) * 4.0;
  c += (tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0) + tap(0.0, 1.0)) * 2.0;
  c += tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0);
  gl_FragColor = vec4(c / 16.0 * amount, 1.0);
}`;

const PRINT = /* glsl */ `
uniform sampler2D map;
uniform sampler2D bloomMap;
uniform float bloom;
uniform float exposure;
uniform float vignette;
varying vec2 vUv;
${FILM_GLSL}
uniform Film film;
void main() {
  vec3 light = texture2D(map, vUv).rgb + texture2D(bloomMap, vUv).rgb * 0.22 * bloom;
  vec2 d = vUv - 0.5;
  light *= exposure * (1.0 - vignette * smoothstep(0.12, 0.62, dot(d, d) * 1.6));
  vec3 c = develop(light, film);
  gl_FragColor = vec4(c, dot(c, vec3(0.299, 0.587, 0.114)));
}`;

/** Smooths what jagged edges are left (after Lottes' FXAA), then sharpens a touch, with a breath of grain so fades don't band. */
const FINISH = /* glsl */ `
uniform sampler2D map;
uniform vec2 texel;
uniform float seed;
uniform float sharpen;
varying vec2 vUv;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float lum(vec2 o) { return texture2D(map, vUv + o * texel).a; }
void main() {
  vec4 here = texture2D(map, vUv);
  float n = lum(vec2(0.0, 1.0)); float s = lum(vec2(0.0, -1.0)); float e = lum(vec2(1.0, 0.0)); float w = lum(vec2(-1.0, 0.0));
  float low = min(here.a, min(min(n, s), min(e, w)));
  float high = max(here.a, max(max(n, s), max(e, w)));
  float range = high - low;
  vec3 c = here.rgb;
  if (range > max(0.045, high * 0.11)) {
    float ne = lum(vec2(1.0, 1.0)); float nw = lum(vec2(-1.0, 1.0)); float se = lum(vec2(1.0, -1.0)); float sw = lum(vec2(-1.0, -1.0));
    float across = abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * here.a) + abs(sw + se - 2.0 * s);
    float down = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * here.a) + abs(ne + se - 2.0 * e);
    bool level = down >= across; // the edge runs along x
    float a = level ? s : w;
    float b = level ? n : e;
    float ga = abs(a - here.a);
    float gb = abs(b - here.a);
    vec2 stepAcross = level ? vec2(0.0, texel.y) : vec2(texel.x, 0.0);
    float mean = 0.5 * ((ga >= gb ? a : b) + here.a);
    if (ga >= gb) stepAcross = -stepAcross;
    float steep = max(ga, gb) * 0.25;
    vec2 run = level ? vec2(texel.x, 0.0) : vec2(0.0, texel.y);
    vec2 at = vUv + stepAcross * 0.5;
    vec2 p1 = at; vec2 p2 = at;
    float d1 = 0.0; float d2 = 0.0;
    bool end1 = false; bool end2 = false;
    for (int i = 0; i < 8; i++) {
      float far = i < 3 ? 1.0 : i < 6 ? 2.0 : 4.0;
      if (!end1) { p1 -= run * far; d1 = texture2D(map, p1).a - mean; end1 = abs(d1) >= steep; }
      if (!end2) { p2 += run * far; d2 = texture2D(map, p2).a - mean; end2 = abs(d2) >= steep; }
      if (end1 && end2) break;
    }
    float l1 = level ? vUv.x - p1.x : vUv.y - p1.y;
    float l2 = level ? p2.x - vUv.x : p2.y - vUv.y;
    bool first = l1 < l2;
    float edge = 0.5 - min(l1, l2) / (l1 + l2);
    bool right = ((here.a - mean) < 0.0) != ((first ? d1 : d2) < 0.0);
    float blur = clamp(abs((2.0 * (n + s + e + w) + ne + nw + se + sw) / 12.0 - here.a) / range, 0.0, 1.0);
    blur = blur * blur * (3.0 - 2.0 * blur);
    c = texture2D(map, vUv + stepAcross * max(right ? edge : 0.0, blur * blur * 0.6)).rgb;
  } else {
    vec3 around = texture2D(map, vUv + vec2(0.0, texel.y)).rgb + texture2D(map, vUv - vec2(0.0, texel.y)).rgb + texture2D(map, vUv + vec2(texel.x, 0.0)).rgb + texture2D(map, vUv - vec2(texel.x, 0.0)).rgb;
    c = clamp(c + (c - around * 0.25) * sharpen, 0.0, 1.0);
  }
  float grain = hash(gl_FragCoord.xy + seed * 917.0) - 0.5;
  gl_FragColor = vec4(c + grain * mix(0.016, 0.006, here.a), 1.0);
}`;
