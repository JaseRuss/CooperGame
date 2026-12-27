import * as THREE from 'three';
import { CHRISTMAS } from '../core/season';
import { mulberry32 } from '../utils/rng';
import { glare, nightfall } from './film';
import { sharedSky, SKY_GLSL } from './skyColor';

/**
 * A shaft of light through hazy air. For an open cylinder or cone whose `uv.y` runs from 1 at the
 * lamp to 0 at the far end (as three's do): it's brightest through the middle, where you're
 * looking through most of it, melts away at the edges, and thins out along its length as it spreads.
 * `reach` is how much is left at the end. A cone needs rings along it as well as sides, or the light's in stripes. A `marker` isn't a real light, so it's no brighter at night.
 */
export function beamMaterial(color: THREE.ColorRepresentation, opacity: number, reach = 0.25, marker = false): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true, fog: false });
  mat.defines = { BEAM_REACH: reach.toFixed(3), ...(marker ? { BEAM_MARKER: '' } : {}) };
  const dimmed = marker ? glare : { value: 1 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.beamDim = dimmed;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBeamNormal;\nvarying vec3 vBeamView;\nvarying float vBeam;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvBeamNormal = normalMatrix * normal;\nvBeamView = mvPosition.xyz;\nvBeam = 1.0 - uv.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBeamNormal;\nvarying vec3 vBeamView;\nvarying float vBeam;\nuniform float beamDim;')
      .replace('#include <opaque_fragment>', `float square = abs(dot(normalize(vBeamNormal), normalize(vBeamView)));
#ifdef BEAM_MARKER
  // Only a hint of colour in the air: you should see what's behind it.
  diffuseColor.a *= beamDim * square * square * square * 0.95 * pow(clamp(1.0 - vBeam, 0.0, 1.0), 1.6) * smoothstep(0.0, 0.03, vBeam);
#else
  diffuseColor.a *= beamDim * square * square * (0.4 + 0.6 * square) * 1.9 * mix(1.0, BEAM_REACH, sqrt(clamp(vBeam, 0.0, 1.0))) * smoothstep(1.0, 0.86, vBeam + 0.1 * (1.0 - BEAM_REACH));
#endif
// Right up against the glass it fades out rather than filling the picture.
diffuseColor.a *= smoothstep(0.0, 6.0, length(vBeamView));
#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => (marker ? 'beam-marker' : 'beam');
  return mat;
}

/** A bubble of air pushed out by a blast: clear to look through, and bright round its edge, where you see it edge-on. */
export function blastWave(color: THREE.ColorRepresentation): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color, opacity: 0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true, fog: false });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.beamDim = glare;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBeamNormal;\nvarying vec3 vBeamView;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvBeamNormal = normalMatrix * normal;\nvBeamView = mvPosition.xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBeamNormal;\nvarying vec3 vBeamView;\nuniform float beamDim;')
      .replace('#include <opaque_fragment>', `float edge = 1.0 - abs(dot(normalize(vBeamNormal), normalize(vBeamView)));
diffuseColor.a *= beamDim * (0.06 + 1.6 * edge * edge * edge * smoothstep(1.0, 0.93, edge));
#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'blast-wave';
  return mat;
}

/** Something that shines, like a bulb: `strength` times as bright as white paper, so that it glows in the picture. */
export function shining(color: THREE.ColorRepresentation, strength = 3): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength) });
}

/** Makes a mesh a lamp that's lit after dark, and by day is only its coloured glass. */
export function litByNight(mesh: THREE.Mesh, color: THREE.ColorRepresentation, strength = 3): void {
  const glass = new THREE.MeshStandardMaterial({ color, emissive: color, roughness: 0.18 });
  mesh.material = glass;
  mesh.onBeforeRender = () => { glass.emissiveIntensity = 0.12 + strength * nightfall.dark; };
}

let halo: THREE.CanvasTexture | undefined;

/** The glow round a small bright lamp, `size` metres across: a hot middle that falls away like real glare, with no edge to it. */
export function lampGlow(size: number, color: THREE.ColorRepresentation, strength = 1): THREE.Sprite {
  if (!halo) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (let i = 0; i <= 16; i++) {
      const r = i / 16;
      g.addColorStop(r, `rgba(255,255,255,${((1 - r) ** 2 * (0.06 + 0.94 / (1 + 90 * r * r))).toFixed(4)})`);
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    halo = new THREE.CanvasTexture(c);
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: new THREE.Color(color).multiplyScalar(strength), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sprite.scale.setScalar(size);
  return sprite;
}

/** A column of light standing on the ground to mark something, brightest at the foot. Its foot is at y 0. */
export function lightColumn(radius: number, height: number, color: THREE.ColorRepresentation, opacity: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const geometry = new THREE.CylinderGeometry(radius, radius, height, 20, 1, true).translate(0, height / 2, 0);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  return new THREE.Mesh(geometry, beamMaterial(color, opacity, 0.12, true));
}

/** The pool of light a beam makes where it lands, on a circle: soft at the rim, with a hot middle. */
export function poolMaterial(color: THREE.ColorRepresentation, opacity: number): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPool;').replace('#include <project_vertex>', '#include <project_vertex>\nvPool = uv * 2.0 - 1.0;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPool;')
      .replace('#include <opaque_fragment>', 'float rim = length(vPool);\ndiffuseColor.a *= smoothstep(1.0, 0.72, rim) * (0.62 + 0.38 * smoothstep(0.8, 0.0, rim));\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'pool';
  return mat;
}

const BEHIND_CLOUDS = /* glsl */ `
float clearOfCloud(vec3 ray) {
  float clear = 1.0 - hillsAlong(ray).a;
  if (cloudy < 0.5) return clear;
  float low = smoothstep(0.012, 0.075, ray.y);
  return clear - clear * textureLod(cloudMap, panoramaAt(ray), 0.0).a * low;
}`;

/** A sky full of stars, on a dome of this radius: a few bright ones, and a dusting of faint ones, thickest along the Milky Way. */
export function starField(count: number, radius: number): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const rng = mulberry32(8128);
  const at = new Float32Array(count * 3);
  const look = new Float32Array(count * 4);
  const pole = new THREE.Vector3(0.62, 0.35, -0.7).normalize();
  const dir = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    do {
      dir.set(rng() * 2 - 1, rng() * 1.04 - 0.02, rng() * 2 - 1);
    } while (dir.lengthSq() > 1 || dir.lengthSq() < 0.01 || (dir.normalize(), i % 5 < 2 && Math.abs(dir.dot(pole)) > 0.05 + rng() * 0.22));
    at.set([dir.x * radius, dir.y * radius, dir.z * radius], i * 3);
    // Each step fainter there are about three times as many.
    const bright = Math.min(1, 0.05 / (0.05 + rng()) ** 1.02);
    const warm = rng();
    look.set([1 - 0.22 * (1 - warm) ** 3, 0.93 - 0.08 * Math.abs(warm - 0.5), 1 - 0.35 * warm ** 4, bright], i * 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(at, 3));
  geometry.setAttribute('look', new THREE.BufferAttribute(look, 4));
  const stars = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: { ...sharedSky(), shown: { value: 1 }, tall: { value: 720 }, now: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 look; uniform float tall; uniform float now; varying vec4 vLook; varying vec3 vRay; varying float vUp;
        void main() {
          // (Always round whoever's looking, or they'd show through the clouds they ought to be behind.)
          vec4 at = vec4(cameraPosition + mat3(modelMatrix) * position, 1.0);
          vRay = normalize(at.xyz - cameraPosition);
          float twinkle = 1.0 + 0.35 * sin(now * (2.0 + look.a * 3.0) + position.x * 0.31 + position.z * 0.17) * (1.0 - vRay.y);
          // None at all below the horizon: from high up you see further down than that, out over the sea.
          vUp = smoothstep(0.004, 0.15, vRay.y);
          vLook = vec4(look.rgb, look.a * twinkle * vUp);
          gl_Position = projectionMatrix * viewMatrix * at;
          gl_PointSize = (2.0 + 2.6 * look.a) * max(tall / 1080.0, 0.75) + 0.6;
        }`,
      fragmentShader: /* glsl */ `
        uniform float shown; varying vec4 vLook; varying vec3 vRay; varying float vUp;
        ${SKY_GLSL}
        ${BEHIND_CLOUDS}
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = min(vUp * 4.0, 1.0) * exp(-r * r * 4.5) * smoothstep(1.0, 0.7, r);
          gl_FragColor = vec4(vLook.rgb * (0.05 + vLook.a * 1.1), a * shown * pow(clearOfCloud(normalize(vRay)), 2.0));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const size = new THREE.Vector4();
  stars.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(size);
    stars.material.uniforms.tall.value = size.w;
    stars.material.uniforms.now.value = performance.now() / 1000;
    stars.material.uniformsNeedUpdate = true;
  };
  stars.frustumCulled = false;
  return stars;
}

/** The moon, a few days off full: seas, craters and rays on it, and a ring of lit haze round it. `size` is across the haze. */
export function moonDisc(size: number): THREE.Sprite {
  const N = 384;
  const rng = mulberry32(1969);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const image = ctx.createImageData(N, N);
  const grid = new Float32Array(64 * 64).map(() => rng());
  const noise = (x: number, y: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const f = (t: number) => t * t * (3 - 2 * t);
    const g = (a: number, b: number) => grid[(((b % 64) + 64) % 64) * 64 + (((a % 64) + 64) % 64)];
    const u = f(x - i);
    const v = f(y - j);
    return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v;
  };
  // Where the dark seas are (across, up, radius), much as you'd see them.
  const seas = [[-0.42, 0.38, 0.34], [0.16, 0.42, 0.22], [0.36, 0.2, 0.24], [0.62, 0.3, 0.13], [-0.55, -0.02, 0.36], [-0.2, -0.32, 0.22], [0.52, -0.04, 0.2], [0.02, 0.16, 0.14]];
  const craters = Array.from({ length: 70 }, () => [rng() * 1.8 - 0.9, rng() * 1.8 - 0.9, 0.012 + rng() ** 3 * 0.07]);
  const RADIUS = 0.34; // of the picture's half width
  for (let j = 0, o = 0; j < N; j++) for (let i = 0; i < N; i++, o += 4) {
    const x = ((i + 0.5) / N * 2 - 1) / RADIUS;
    const y = (1 - ((j + 0.5) / N) * 2) / RADIUS;
    const r = Math.hypot(x, y);
    let level = 0;
    if (r < 1.03) {
      let sea = 0;
      const rough = noise(x * 5 + 20, y * 5 + 20) * 0.6 + noise(x * 13 + 7, y * 13 + 7) * 0.4 - 0.5;
      for (const [sx, sy, sr] of seas) sea = Math.max(sea, THREE.MathUtils.smoothstep(sr - Math.hypot(x - sx, y - sy) + rough * 0.18, -0.03, 0.09));
      level = 0.82 - sea * 0.36 + (noise(x * 24 + 3, y * 24 + 3) - 0.5) * 0.12 + rough * 0.1;
      for (const [cx, cy, cr] of craters) {
        const d = Math.hypot(x - cx, y - cy) / cr;
        if (d < 1.3) level += (d < 0.85 ? -0.05 : 0.1 * (1.3 - d)) * (1 - sea * 0.6);
      }
      // The young crater in the south, and its rays.
      const tx = x + 0.12;
      const ty = y + 0.68;
      const td = Math.hypot(tx, ty);
      level += 0.16 * Math.exp(-td * 2.2) * (0.35 + 0.65 * noise(Math.atan2(ty, tx) * 5 + 30, 4)) + (td < 0.05 ? 0.1 : 0);
      const z = Math.sqrt(Math.max(0, 1 - r * r));
      level *= THREE.MathUtils.smoothstep(x * -0.5 + z * 0.86 + 0.1, 0, 0.35) * (0.8 + 0.2 * z);
      level *= THREE.MathUtils.smoothstep(1.02 - r, 0, 0.025);
    }
    const halo = 0.2 * Math.exp(-Math.max(0, r - 1) * 2.6) * THREE.MathUtils.smoothstep(1 / RADIUS - r, 0, 1.2);
    const c = Math.min(1, Math.max(0, level) + halo * (level > 0.05 ? 0.2 : 1));
    image.data.set([c * 250, c * 252, c * 255, 255], o);
  }
  ctx.putImageData(image, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map, color: new THREE.Color(1.35, 1.35, CHRISTMAS ? 1.4 : 1.35), fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sharedSky());
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRay;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vRay;\n${SKY_GLSL}\n${BEHIND_CLOUDS}`)
      .replace('#include <opaque_fragment>', 'diffuseColor.a *= clearOfCloud(normalize(vRay));\n#include <opaque_fragment>');
  };
  const moon = new THREE.Sprite(mat);
  moon.scale.setScalar(size);
  // It hangs round whoever's looking. (Two players can be half a mile apart, and one's moon would be off to
  // the side of the glow in the sky, and of where its shadows come from.)
  const from = new THREE.Vector3();
  const middle = new THREE.Vector3();
  moon.frustumCulled = false;
  moon.onBeforeRender = (_renderer, _scene, camera) => {
    from.copy(moon.position);
    if (moon.parent) from.applyMatrix4(moon.parent.matrixWorld).sub(middle.setFromMatrixPosition(moon.parent.matrixWorld));
    moon.matrixWorld.setPosition(from.add(middle.setFromMatrixPosition(camera.matrixWorld)));
  };
  return moon;
}

/** A unit square, whose `uv` says which corner is which. */
function square(corner: (x: number, y: number) => number[]): THREE.BufferGeometry {
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(([x, y]) => corner(x, y)), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(corners.flat(), 2));
  geometry.setIndex([0, 2, 1, 0, 3, 2]);
  return geometry;
}

/** Standing up straight, and how dark it is: lamps come on one by one at dusk, and go out for good if they're knocked over. */
const LAMP_VERTEX = /* glsl */ `
struct Night { float dark; };
uniform Night night;
uniform float size;
varying vec2 vAt;
varying float vOn;
varying float vFar;
void main() {
  vAt = uv;
  #ifdef USE_INSTANCING
    mat4 stands = modelMatrix * instanceMatrix;
  #else
    mat4 stands = modelMatrix;
  #endif
  float tall = length(stands[1].xyz);
  float late = fract(stands[3].x * 0.137 + stands[3].z * 0.071) * 0.12;
  vOn = smoothstep(0.32 + late, 0.36 + late, night.dark) * smoothstep(0.97, 0.995, stands[1].y / tall);
  vec4 seen = viewMatrix * stands * vec4(position, 1.0);
  vFar = -seen.z;
  #ifdef FACES_YOU
    seen.xy += uv * tall * size;
    seen.xyz *= 1.0 - min(0.4 / max(vFar, 0.5), 0.5); // nearer, clear of the lamp's own casing
  #endif
  gl_Position = vOn < 0.001 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * seen;
}`;

/** Light falling out of a lit window or a row of them onto the ground, `wide` along X and reaching `far` from z 0. It's at y 0. */
export function windowLight(wide: number, far: number, color: THREE.ColorRepresentation, strength: number): THREE.Mesh {
  const spill = lightPool(new THREE.Vector3(), 1, color, { value: strength * (CHRISTMAS ? 0.5 : 1) }); // (snow's bright enough already)
  spill.scale.set(wide * 0.62, 1, far);
  return spill;
}

/**
 * The pool of light a lamp throws on the ground under it once it's dark, for a lamp at `lamp` over the
 * origin. `reach` is how far the light gets, and `strength` how much brighter it makes the ground
 * right below: that's a uniform, so that it can be changed.
 */
export function lightPool(lamp: THREE.Vector3, reach: number, color: THREE.ColorRepresentation, strength = { value: 22 }): THREE.Mesh {
  // It makes whatever it falls on brighter, in its own colours, as light does.
  const pool = new THREE.Mesh(
    square((x, y) => [lamp.x + x * reach, 0.017, lamp.z + y * reach]),
    new THREE.ShaderMaterial({
      uniforms: { night: { value: nightfall }, color: { value: new THREE.Color(color) }, size: { value: 0 }, strength },
      vertexShader: LAMP_VERTEX,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float strength;
      varying vec2 vAt;
      varying float vOn;
      void main() {
        float d = length(vAt);
        vec3 light = color * vOn * strength / pow(1.0 + 5.5 * d * d, 1.5) * (1.0 - smoothstep(0.5, 1.0, d));
        #ifdef TONE_MAPPING
          // On Low it's drawn straight to the screen, where nothing can be more than doubled: keep within that, or
          // each colour in it would stop short at a different place, in rings.
          float most = max(light.r, max(light.g, light.b));
          light = mix(light / max(most, 0.001), vec3(1.0), 0.15) * (1.0 - exp(-most));
        #endif
        gl_FragColor = vec4(light, 1.0);
      }`,
    }),
  );
  pool.renderOrder = 1;
  pool.userData.noShadow = true;
  pool.geometry.boundingSphere = new THREE.Sphere(lamp.clone().multiplyScalar(0.5), reach * 1.5);
  return pool;
}

/**
 * What a street lamp gives off once it's dark: a pool of light on the road under it, and the lit
 * lamp with the glow round it. To be put on a lamp post (and instanced along with it) whose foot is
 * at the origin; `lamp` is where the lamp is, and `reach` how far the light gets, both in the lamp
 * post's own units.
 */
export function streetLight(lamp: THREE.Vector3, reach: number, color: THREE.ColorRepresentation = 0xffbf78): THREE.Group {
  const glow = new THREE.Mesh(
    square(() => lamp.toArray()),
    new THREE.ShaderMaterial({
      uniforms: { night: { value: nightfall }, glare, color: { value: new THREE.Color(color) }, size: { value: reach * 0.16 } },
      vertexShader: LAMP_VERTEX,
      transparent: true,
      depthWrite: false,
      defines: { FACES_YOU: '' },
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: THREE.AdditiveBlending,
      fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float glare;
      varying vec2 vAt;
      varying float vOn;
      varying float vFar;
      void main() {
        float d = length(vAt);
        // From far off it's still a point of light, so the middle grows to stay about a pixel across.
        float core = 0.07 + vFar * 0.0011;
        float light = 6.0 * (1.0 - smoothstep(core * 0.55, core, d)) + 0.9 * exp(-d * 9.0) + 0.17 * exp(-d * 3.2);
        gl_FragColor = vec4(mix(color, vec3(1.0, 0.93, 0.8), 1.0 - smoothstep(0.0, core, d)) * light * vOn * glare * (1.0 - smoothstep(0.75, 1.0, d)), 1.0);
      }`,
    }),
  );
  glow.renderOrder = 4;
  glow.userData.noShadow = true;
  glow.geometry.boundingSphere = new THREE.Sphere(lamp.clone().multiplyScalar(0.5), reach * 1.5);
  const out = new THREE.Group();
  out.add(lightPool(lamp, reach, color), glow);
  return out;
}
