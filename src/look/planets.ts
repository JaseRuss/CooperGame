import * as THREE from 'three';
import { shining } from './lights';

/** Lumpy noise on a ball, and layers of it. */
const NOISE = /* glsl */ `
float hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.103, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float lumps(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float layers(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 6; i++) {
    v += a * lumps(p);
    p = p.yzx * 2.03 + 11.7;
    a *= 0.5;
  }
  return v;
}
`;

const BALL_VERTEX = /* glsl */ `
varying vec3 vOnBall;
varying vec3 vOut;
varying vec3 vSeen;
void main() {
  vOnBall = normalize(position);
  vOut = normalize(mat3(modelMatrix) * normal);
  vec4 at = modelMatrix * vec4(position, 1.0);
  vSeen = normalize(cameraPosition - at.xyz);
  gl_Position = projectionMatrix * viewMatrix * at;
}
`;

/** The coasts of the Earth, near enough: rings of [longitude, latitude]. */
const LAND: number[][][] = [
  [[-17, 15], [-16, 21], [-9, 31], [-6, 35.5], [10, 37], [11, 33], [20, 31], [32, 31], [35, 28], [37, 21], [43, 12], [51, 12], [49, 6], [41, -2], [40, -11], [35, -20], [33, -27], [27, -33.5], [18.5, -34], [15, -27], [12, -17], [13, -8], [9, -1], [9, 4], [4, 6], [-4, 5], [-8, 4.5], [-13, 9]],
  [[44, -16], [50, -13], [49, -20], [47, -25], [44, -23]],
  [[-9, 43], [-9, 37], [-2, 36.7], [0, 40], [4, 43.5], [9, 44], [12, 42], [16, 38], [18, 40], [13, 45], [20, 41], [23, 37], [26, 41], [36, 37], [35, 32], [34, 28.5], [39, 21], [43, 13], [52, 16], [59, 22], [56, 26], [50, 30], [57, 26.5], [66, 25], [72, 20], [77, 8], [80, 15], [88, 22], [94, 16], [98, 9], [103, 1.5], [101, 7], [100, 13], [105, 9], [109, 12], [106, 19], [114, 22], [121, 28], [119, 35], [122, 40], [126, 34], [129, 36], [128, 41], [135, 44], [141, 53], [138, 54], [143, 59], [156, 60], [156, 51], [163, 58], [170, 60], [179, 63], [179, 69], [160, 70], [140, 73], [113, 74], [100, 77], [80, 73], [68, 69], [55, 68.5], [44, 66], [40, 64.5], [33, 67], [41, 67], [28, 71], [18, 69], [11, 64], [5, 61], [7, 58], [11, 59], [13, 55.5], [17, 57], [17, 61], [22, 65.5], [25, 65], [21, 61], [29, 60], [22, 57], [19, 54.5], [10, 54], [8, 57], [8, 54], [4, 52], [-2, 48.5], [-4, 48], [-1, 44]],
  [[-5, 50], [1, 51], [0, 54], [-2, 57], [-5, 58.5], [-5, 55], [-3, 54], [-5, 52]],
  [[-10, 52], [-6, 52], [-6, 55], [-10, 54]],
  [[-24, 65], [-20, 63.5], [-14, 65], [-18, 66.5]],
  [[130, 31], [136, 34], [141, 36], [142, 42], [145, 43.5], [141, 45], [140, 40], [133, 35]],
  [[95, 5.5], [104, -2], [106, -6], [101, -2]],
  [[105, -6], [114, -7], [114, -8.5], [106, -7.5]],
  [[109, 1], [117, 7], [119, 5], [116, -4], [110, -3]],
  [[131, -1], [141, -3], [150, -10], [143, -8], [138, -8], [133, -4]],
  [[120, 18], [122, 18], [125, 8], [122, 11]],
  [[80, 9], [82, 7], [80, 6]],
  [[114, -22], [122, -18], [130, -12], [136, -12], [136, -16], [140, -17.5], [142, -11], [146, -19], [153, -26], [150, -37], [144, -38.5], [138, -35], [131, -31.5], [124, -33], [115, -34.5]],
  [[145, -41], [148, -41], [147, -43.5]],
  [[173, -35], [178, -38], [175, -41.5]],
  [[173, -41], [171, -45], [167, -46], [169, -43]],
  [[-168, 66], [-162, 70], [-140, 70], [-125, 71], [-110, 68], [-95, 68], [-95, 72], [-82, 70], [-81, 67], [-94, 61], [-93, 58.5], [-82, 55], [-79, 52], [-77, 57], [-77, 62], [-70, 61], [-64, 59], [-56, 52.5], [-60, 50], [-66, 50], [-64, 46.5], [-60, 46], [-70, 43.5], [-70, 41.5], [-75, 38.5], [-76, 35], [-81, 31], [-80, 26], [-83, 29.5], [-90, 29.5], [-97, 27], [-97, 22], [-94, 18], [-90, 21], [-87, 21], [-88, 16], [-83, 15], [-83, 10], [-78, 9], [-83, 8], [-92, 14.5], [-105, 20], [-112, 29.5], [-110, 23], [-117, 32.5], [-124, 40], [-124, 48], [-132, 55], [-140, 59.5], [-150, 60], [-155, 57], [-163, 55], [-158, 58.5], [-165, 61]],
  [[-80, 73], [-68, 69], [-62, 66], [-66, 63], [-73, 65], [-85, 70]],
  [[-117, 73], [-105, 73], [-103, 69], [-115, 69]],
  [[-90, 81], [-65, 82.5], [-78, 76], [-90, 77]],
  [[-85, 22], [-75, 20], [-80, 23]],
  [[-74, 19.5], [-69, 19], [-72, 18]],
  [[-78, 8], [-72, 12], [-62, 10.5], [-52, 5], [-50, 0], [-44, -2.5], [-35, -6], [-39, -14], [-41, -22], [-48, -26], [-53, -33], [-58, -38], [-65, -42], [-68, -50], [-67, -55], [-74, -52], [-74, -42], [-71, -30], [-70, -18], [-76, -14], [-81, -5], [-79, 1]],
  [[-73, 78], [-60, 82], [-32, 83.5], [-20, 80], [-22, 71], [-40, 65], [-44, 60], [-51, 64], [-54, 70]],
  [[-180, -78], [-150, -76], [-120, -74], [-100, -72.5], [-75, -73], [-60, -64], [-62, -74], [-35, -78], [-10, -71], [30, -69], [60, -67], [90, -66], [130, -66], [165, -71], [165, -78], [180, -78], [180, -90], [-180, -90]],
];
/** Inland seas. */
const LAKES: number[][][] = [
  [[28, 42], [41, 41.5], [37, 45], [31, 46]],
  [[48, 42], [51, 37], [54, 37], [53, 45], [48, 46]],
  [[-92, 47], [-84, 47], [-82, 43], [-87, 42]],
];
/** Deserts: longitude, latitude, and half as wide and as tall. */
const DRY = [[8, 23, 30, 8], [30, 24, 12, 7], [46, 23, 10, 8], [60, 34, 12, 7], [68, 42, 14, 5], [92, 41, 18, 6], [20, -23, 6, 6], [131, -25, 15, 7], [-109, 33, 8, 8], [-68, -43, 3, 9], [-69, -23, 2.5, 8], [45, 6, 5, 6], [72, 27, 5, 5]];

let map: THREE.CanvasTexture | null = null;
/** Land (r) and how dry it is (g), all round the Earth. */
function earthMap(): THREE.CanvasTexture {
  if (map) return map;
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const x = (lon: number) => ((lon + 180) / 360) * W;
  const y = (lat: number) => ((90 - lat) / 180) * H;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const fill = (rings: number[][][], style: string) => {
    ctx.fillStyle = style;
    for (const ring of rings) {
      ctx.beginPath();
      ring.forEach(([lon, lat], i) => (i ? ctx.lineTo(x(lon), y(lat)) : ctx.moveTo(x(lon), y(lat))));
      ctx.closePath();
      ctx.fill();
    }
  };
  ctx.filter = 'blur(3px)'; // (so that how near the coast is can be read off it)
  fill(LAND, '#f00');
  fill(LAKES, '#000');
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'lighter';
  for (const [lon, lat, rx, ry] of DRY) {
    ctx.save();
    ctx.translate(x(lon), y(lat));
    ctx.scale((rx / 360) * W, (ry / 180) * H);
    const g = ctx.createRadialGradient(0, 0, 0.3, 0, 0, 1.35);
    g.addColorStop(0, 'rgba(0,255,0,1)');
    g.addColorStop(1, 'rgba(0,255,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-1.4, -1.4, 2.8, 2.8);
    ctx.restore();
  }
  map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  return map;
}

/**
 * The Earth, as it looks from the Moon: real coasts under weather, lit by the sun, with a thin line
 * of blue air round it. `facing` is the way back to whoever's looking, and Africa and Europe are turned that way.
 */
export function earthGlobe(radius: number, sun: THREE.Vector3, facing: THREE.Vector3): THREE.Group {
  const group = new THREE.Group();
  const uniforms = { map: { value: earthMap() }, sun: { value: sun.clone().normalize() } };
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 72, 48),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: BALL_VERTEX,
      fragmentShader: /* glsl */ `
uniform sampler2D map;
uniform vec3 sun;
varying vec3 vOnBall;
varying vec3 vOut;
varying vec3 vSeen;
${NOISE}
void main() {
  vec3 p = normalize(vOnBall);
  float lat = asin(p.y);
  vec2 at = vec2(atan(-p.z, p.x) / 6.2831853 + 0.5, lat / 3.1415927 + 0.5);
  float ragged = layers(p * 9.0);
  vec2 jog = vec2(ragged - 0.49, layers(p.zxy * 9.0 + 5.0) - 0.49);
  vec2 there = texture2D(map, at + jog * vec2(0.022, 0.03)).rg;
  float land = smoothstep(0.4, 0.6, there.r);
  float shelf = smoothstep(0.02, 0.5, there.r);
  float cold = abs(lat) * 57.3 + (ragged - 0.5) * 22.0;
  float dry = smoothstep(0.25, 0.75, there.g + (ragged - 0.5) * 0.7);
  vec3 sea = mix(vec3(0.006, 0.016, 0.042), vec3(0.012, 0.05, 0.085), shelf * shelf);
  vec3 green = mix(vec3(0.03, 0.05, 0.02), vec3(0.09, 0.085, 0.035), smoothstep(8.0, 45.0, cold));
  green = mix(green, vec3(0.05, 0.06, 0.034), smoothstep(45.0, 60.0, cold));
  vec3 ground = mix(green, vec3(0.3, 0.21, 0.125) * (0.7 + 0.6 * ragged), dry);
  float ice = smoothstep(66.0, 76.0, cold);
  vec3 c = mix(mix(sea, ground, land), vec3(0.72, 0.76, 0.8), ice * mix(0.75, 1.0, land));
  // Weather: storms rolled up in the middle latitudes, thunderheads along the Equator, clear skies over the deserts.
  vec3 w = p * vec3(2.6, 4.2, 2.6);
  vec3 roll = vec3(layers(w + 1.7), layers(w.zxy + 8.3), layers(w.yzx + 4.1)) - 0.49;
  float puff = layers(p * vec3(3.4, 6.0, 3.4) + roll * 3.6 + vec3(2.0, 0.0, 5.0));
  float fine = layers(p * 26.0 + roll * 7.0);
  float belt = 0.09 * exp(-pow((lat * 57.3 - 5.0) / 8.0, 2.0)) - 0.09 * exp(-pow((abs(lat) * 57.3 - 24.0) / 10.0, 2.0)) + 0.08 * smoothstep(34.0, 52.0, abs(lat) * 57.3);
  // Fronts wound round the lows, one to every few thousand kilometres.
  float wound = layers(p * vec3(2.2, 3.1, 2.2) + roll * 6.5 + 11.0);
  float wisp = layers(p * 52.0 + roll * 16.0);
  float cloud = smoothstep(0.43, 0.72, puff * 0.62 + wound * 0.4 + (fine - 0.5) * 0.24 + (wisp - 0.5) * 0.16 + belt - there.g * 0.09);
  float n = dot(vOut, sun);
  vec3 away = normalize(vSeen);
  float glint = pow(max(dot(reflect(-sun, vOut), away), 0.0), 22.0) * (1.0 - land) * (1.0 - cloud) * 0.16;
  c = mix(c, vec3(0.86, 0.88, 0.9) * (0.62 + 0.5 * fine + 0.25 * wisp), cloud * 0.95);
  float day = smoothstep(-0.1, 0.42, n) * max(n, 0.1);
  float rim = 1.0 - max(dot(vOut, away), 0.0);
  c = c * day * vec3(1.0, 0.97, 0.93) + glint * day;
  // The air scatters blue over everything, more towards the edge where there's more of it.
  c += vec3(0.05, 0.13, 0.32) * (0.12 + 0.95 * pow(rim, 3.0)) * smoothstep(-0.1, 0.5, n);
  gl_FragColor = vec4(c * 2.3, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    }),
  );
  // Turned so that a place in the Sahara faces whoever's looking, with north up and a bit to one side.
  const front = facing.clone().normalize();
  const basis = (out: THREE.Vector3, up: THREE.Vector3) => {
    const right = up.clone().cross(out).normalize();
    return new THREE.Matrix4().makeBasis(right, out.clone().cross(right), out);
  };
  const lon = THREE.MathUtils.degToRad(8);
  const lat = THREE.MathUtils.degToRad(17);
  const place = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
  const up = new THREE.Vector3(0, 1, 0);
  ball.quaternion.setFromRotationMatrix(basis(front, up.clone().applyAxisAngle(front, -0.38)).multiply(basis(place, up).transpose()));
  const air = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.035, 72, 48),
    new THREE.ShaderMaterial({
      uniforms: { sun: uniforms.sun },
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: BALL_VERTEX,
      fragmentShader: /* glsl */ `
uniform vec3 sun;
varying vec3 vOut;
varying vec3 vSeen;
varying vec3 vOnBall;
void main() {
  float in0 = max(-dot(vOut, normalize(vSeen)), 0.0);
  float thick = smoothstep(0.0, 0.26, in0);
  gl_FragColor = vec4(vec3(0.16, 0.42, 1.0) * thick * thick * 1.1 * smoothstep(-0.2, 0.5, dot(vOut, sun)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    }),
  );
  air.renderOrder = -5; // behind anything else you can see through
  group.add(ball, air);
  return group;
}

/** A gas giant in pastel stripes, with rings of ice. `sun` is where its light comes from. */
export function ringedPlanet(radius: number, sun: THREE.Vector3): THREE.Group {
  const group = new THREE.Group();
  const light = { value: sun.clone().normalize() };
  group.add(new THREE.Mesh(
    new THREE.SphereGeometry(radius, 72, 48),
    new THREE.ShaderMaterial({
      uniforms: { sun: light },
      vertexShader: BALL_VERTEX,
      fragmentShader: /* glsl */ `
uniform vec3 sun;
varying vec3 vOnBall;
varying vec3 vOut;
varying vec3 vSeen;
${NOISE}
void main() {
  vec3 p = normalize(vOnBall);
  // Stripes of cloud, sheared by the winds between them.
  float curl = layers(p * vec3(3.0, 11.0, 3.0));
  float y = p.y + (curl - 0.5) * 0.09;
  float stripe = lumps(vec3(y * 9.0, 3.0, 1.0)) * 0.6 + lumps(vec3(y * 27.0, 7.0, 1.0)) * 0.4;
  float thread = layers(vec3(p.x * 4.0, y * 60.0, p.z * 4.0));
  vec3 c = mix(vec3(0.62, 0.3, 0.42), vec3(0.86, 0.66, 0.46), smoothstep(0.25, 0.55, stripe));
  c = mix(c, vec3(0.52, 0.46, 0.8), smoothstep(0.55, 0.8, stripe) * 0.8);
  c *= 0.78 + 0.44 * thread;
  float n = dot(vOut, sun);
  float edge = max(dot(vOut, normalize(vSeen)), 0.0);
  gl_FragColor = vec4(c * max(n, 0.0) * mix(0.55, 1.0, pow(edge, 0.5)) * 1.15 + c * 0.006, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    }),
  ));
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius * 1.28, radius * 2.25, 160, 1).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { sun: light, radius: { value: radius } },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      vertexShader: 'varying vec3 vAt; varying vec3 vArm; void main() { vAt = position; vArm = mat3(modelMatrix) * position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
uniform vec3 sun;
uniform float radius;
varying vec3 vAt;
varying vec3 vArm;
${NOISE}
void main() {
  float r = length(vAt.xz) / radius;
  float bands = lumps(vec3(r * 34.0, 1.0, 5.0)) * 0.55 + lumps(vec3(r * 110.0, 4.0, 2.0)) * 0.45;
  float gap = smoothstep(0.02, 0.035, abs(r - 1.86));
  float a = smoothstep(1.28, 1.36, r) * smoothstep(2.25, 2.2, r) * gap * mix(0.25, 0.95, bands) * (r < 1.55 ? 0.5 : 1.0);
  // The planet's shadow lies across it.
  float along = dot(vArm, sun);
  float off = length(vArm - sun * along) / radius;
  float lit = along > 0.0 ? 1.0 : smoothstep(0.98, 1.03, off);
  gl_FragColor = vec4(mix(vec3(0.6, 0.5, 0.44), vec3(0.86, 0.8, 0.74), bands) * mix(0.07, 0.8, lit), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    }),
  );
  ring.renderOrder = -5;
  group.add(ring);
  return group;
}

/** The sun with no air in the way: a small, blinding disc. (The lens makes the glare.) */
export function bareSun(radius: number): THREE.Mesh {
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 40), shining(0xfff4e2, 260));
  disc.material.side = THREE.DoubleSide;
  return disc;
}
