import * as THREE from 'three';
import { lookTime, TOY_NOISE } from './shader';
import { HEAT_GLSL } from './smoke';

/**
 * Flames that stay where they are: torches, camp fires, burning houses. (Fire that's over in a
 * moment is `Specks`.) Each is a card that turns to face the camera, upright, with tongues of
 * fire climbing it and breaking off at the top. Every flame in a level shares one material.
 */
let material: THREE.ShaderMaterial | null = null;

function flameMaterial(): THREE.ShaderMaterial {
  return (material ??= new THREE.ShaderMaterial({
    uniforms: { time: lookTime },
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
varying vec2 vAt;
varying float vWhich;
varying float vTall;
void main() {
  // It keeps the size its mesh is scaled to, and turns about its own upright.
  vec3 middle = modelMatrix[3].xyz;
  float wide = length(modelMatrix[0].xyz);
  float tall = length(modelMatrix[1].xyz);
  vec3 toEye = cameraPosition - middle;
  vec2 way = normalize(toEye.xz + vec2(1e-4, 0.0));
  vec3 at = middle + vec3(way.y, 0.0, -way.x) * position.x * wide + vec3(0.0, position.y * tall, 0.0);
  vAt = uv;
  vTall = tall * uv2Size();
  vWhich = fract(middle.x * 0.37 + middle.z * 0.71 + middle.y * 0.13) * 17.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`.replace('uv2Size()', 'abs(normal.z)'),
    fragmentShader: /* glsl */ `
varying vec2 vAt;
varying float vWhich;
varying float vTall;
uniform float time;
${TOY_NOISE}
${HEAT_GLSL}
void main() {
  // Big flames move slower than little ones.
  float pace = 1.9 / sqrt(max(vTall, 0.15));
  float t = time * pace + vWhich * 3.0;
  float up = vAt.y;
  float x = (vAt.x - 0.5) * 2.0;
  // The whole flame leans and licks about more the higher it gets.
  x += (toyNoise(vec2(t * 0.55, up * 1.3 - t * 0.9 + vWhich)).x - 0.5) * 1.5 * up;
  vec2 on = vec2(x * 1.5 + vWhich, up * 2.1 - t * 1.25);
  vec3 a = toyNoise(on);
  vec3 b = toyNoise(on * 2.3 + a.yz * 0.25 + vec2(3.0, -t * 0.5));
  vec3 c = toyNoise(on * 5.1 + b.yz * 0.2 + vec2(8.0, -t * 0.9));
  float lumps = a.x * 0.5 + b.x * 0.33 + c.x * 0.17;
  // Widest a little way up, and drawn out to nothing at the top.
  float wide = 0.72 * pow(clamp(up * 5.0 + 0.35, 0.0, 1.0), 0.6) * pow(clamp(1.0 - up, 0.0, 1.0), 0.62);
  float full = (wide - abs(x)) / 0.72 + (lumps - 0.52) * (0.35 + 1.75 * up);
  float body = smoothstep(0.0, 0.3, full) * smoothstep(0.0, 0.05, up) * smoothstep(1.0, 0.86, up);
  float heat = clamp(full * 1.15 + 0.22 - up * 0.42 + (c.x - 0.5) * 0.2, 0.0, 0.95);
  vec3 fire = hotColour(heat) * body * 0.75;
  gl_FragColor = vec4(fire, body * 0.45);
  if (body < 0.004) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  }));
}

const cards = new Map<string, THREE.BufferGeometry>();

/** A flame `wide` and `tall` metres across, standing on its mesh's position (or, with `middle`, centred on it). */
export function flame(wide: number, tall: number, middle = false): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const key = `${wide}/${tall}/${middle}`;
  let geometry = cards.get(key);
  if (!geometry) {
    geometry = new THREE.PlaneGeometry(wide, tall).translate(0, middle ? 0 : tall / 2, 0);
    // (The normal carries the height: the shader wants to know how big a flame it is.)
    const normal = geometry.attributes.normal;
    for (let i = 0; i < normal.count; i++) normal.setZ(i, tall);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, middle ? 0 : tall / 2, 0), Math.hypot(wide, tall));
    cards.set(key, geometry);
  }
  const mesh = new THREE.Mesh(geometry, flameMaterial());
  mesh.renderOrder = 5;
  mesh.userData.noSnow = true;
  return mesh;
}
