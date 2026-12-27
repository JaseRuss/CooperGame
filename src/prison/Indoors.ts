import * as THREE from 'three';

/**
 * The light inside the prison's buildings, and the paint on their walls.
 *
 * The lamps on the ceilings aren't real lights: there are dozens, and three would work out every
 * one for every pixel of the island. Instead each pixel that's indoors works out its own light from
 * the rows of lamps in its building, which are known here, so it costs nothing out of doors. The
 * moon, the sky and the floodlights outside are left out in there: they'd shine through the walls.
 * It works for everything made of three's standard materials, the soldiers included, and on every
 * quality setting.
 */

/** A row of ceiling lamps along x: the first one, how far apart, and how many. */
export interface LampRow { x: number; step: number; count: number; y: number; z: number }

export interface IndoorPlan {
  /** Cell Block A's hall, the block of cells down the middle of it, and the pipe chase up the middle of that. */
  hall: { minX: number; maxX: number; minZ: number; maxZ: number; top: number };
  block: { minX: number; maxX: number; front: number; rowBack: number; pipe0: number; pipe1: number; backBack: number; back: number };
  front: LampRow;
  rear: LampRow;
  aisles: LampRow[];
  chase: LampRow;
  /** Cell Block B: `corridor` is the line of its bars. */
  blockB: { minX: number; maxX: number; minZ: number; maxZ: number; corridor: number; top: number; lamps: LampRow };
  barracks: { minX: number; maxX: number; minZ: number; maxZ: number; top: number; lamps: LampRow };
  cell: { width: number; height: number; /** How far in from the bars the bulb hangs. */ bulb: number };
  /** Which of Block A's front cells have their bulb on. */
  lit: number[];
}

const f = (n: number) => n.toFixed(3);
const v3 = (x: number, y: number, z: number) => `vec3(${f(x)}, ${f(y)}, ${f(z)})`;
/** Whether `at` is in a room. (A few centimetres of the walls count too, or a dot of the dark shows here and there where two meet.) */
const within = (r: { minX: number; maxX: number; minZ: number; maxZ: number; top: number }) => `roomIn(at, ${v3(r.minX - 0.12, -0.5, r.minZ - 0.12)}, ${v3(r.maxX + 0.12, r.top + 0.12, r.maxZ + 0.12)})`;
const row = (r: LampRow, power: number, block: boolean, shaded = true) => `
    for (int i = 0; i < ${r.count}; i++) {
      vec3 lamp = vec3(${f(r.x)} + float(i) * ${f(r.step)}, ${f(r.y)}, ${f(r.z)});
      roomLamp(at, n, lamp, ${f(power)}${block ? ' * roomClear(at.xz, lamp.xz)' : ''}, ${shaded ? '1.0' : '0.0'});
    }`;

let installed = false;
/** Called before anything's drawn, and only on this level (each level is a page of its own). */
export function lightIndoors(p: IndoorPlan): void {
  if (installed) return;
  installed = true;
  const { hall, block, blockB, barracks, cell } = p;
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
  chunk.lights_physical_pars_fragment += `
#ifdef STANDARD
  vec3 roomLit;       // light arriving straight from the lamps
  vec3 roomShine;     // and what a shiny surface shows of them
  vec3 roomView;
  float roomGloss;
  bool roomIn(vec3 at, vec3 lo, vec3 hi) { return all(greaterThan(at, lo)) && all(lessThan(at, hi)); }
  /** Adds a lamp: a bare bulb, or (if shaded) a pair of tubes under a shade, that throws its light downwards. */
  void roomLamp(vec3 at, vec3 n, vec3 lamp, float power, float shaded) {
    vec3 to = lamp - at;
    float d2 = dot(to, to) + 0.15 + shaded * 0.9;
    vec3 l = to / sqrt(d2);
    float e = power * max(dot(n, l), 0.0) / d2 * mix(1.0, mix(0.05, 1.0, smoothstep(0.0, 0.75, l.y)), shaded);
    roomLit += e;
    float up = max(dot(n, normalize(l + roomView)), 0.0);
    roomShine += e * 0.04 * (roomGloss + 2.0) * 0.125 * pow(up, roomGloss);
  }
  /** How much of the way between two spots is clear of the block of cells in the middle of the hall. */
  float roomClear(vec2 a, vec2 b) {
    vec2 way = b - a;
    way += vec2(lessThan(abs(way), vec2(0.001))) * 0.001;
    vec2 t0 = (vec2(${f(block.minX - 0.3)}, ${f(block.front)}) - a) / way;
    vec2 t1 = (vec2(${f(block.maxX + 0.3)}, ${f(block.back)}) - a) / way;
    vec2 near = min(t0, t1);
    vec2 past = max(t0, t1);
    float through = min(min(past.x, past.y), 1.0) - max(max(near.x, near.y), 0.0);
    return 1.0 - smoothstep(0.0, 0.9, through * length(way));
  }
#endif
`;
  chunk.lights_fragment_end += `
#if defined( STANDARD ) && defined( RE_IndirectDiffuse )
{
  vec3 n = normalize(geometryNormal * mat3(viewMatrix));
  vec3 real = cameraPosition - vViewPosition * mat3(viewMatrix);
  // (A little way out from the surface, so that a wall isn't half inside itself.)
  vec3 at = real + n * 0.04;
  bool inHall = ${within(hall)};
  bool inB = ${within(blockB)};
  bool inHut = ${within(barracks)};
  if (inHall || inB || inHut) {
    roomLit = vec3(0.0);
    roomShine = vec3(0.0);
    roomView = normalize(cameraPosition - real);
    #if defined( TOY_MASONRY )
      // (Every wall is square to the axes, and years of paint have filled most of the dents in them.)
      vec3 flatWay = step(vec3(0.7), abs(n)) * sign(n);
      if (dot(flatWay, flatWay) > 0.5) n = normalize(mix(n, flatWay, n.y > 0.7 ? 0.45 : 0.62));
      roomGloss = n.y > 0.7 ? 60.0 : 24.0;
    #else
      roomGloss = clamp(2.0 / pow(max(material.roughness, 0.12), 4.0) - 2.0, 2.0, 400.0);
    #endif
    const vec3 WARM = vec3(1.0, 0.8, 0.52);
    const vec3 COOL = vec3(1.0, 0.93, 0.78);
    vec3 tint = COOL;
    vec3 round = vec3(0.0); // light that's been round the walls first
    if (inHall) {
      bool across = at.x > ${f(block.minX)} && at.x < ${f(block.maxX)};
      if (across && at.z > ${f(block.pipe0 - 0.02)} && at.z < ${f(block.pipe1 + 0.02)}) {
        // The pipe chase: a bulb here and there.
        tint = WARM;
        ${row(p.chase, 11, false, false)}
        round = WARM * 0.05;
      } else if (across && at.z > ${f(block.front)} && at.z < ${f(block.back)} && at.y < ${f(cell.height + 0.02)}) {
        // A cell. What light it gets from the corridor comes in through the bars, and there isn't much of it by the back wall.
        bool front = at.z < ${f(block.pipe0)};
        float deep = front ? at.z - ${f(block.front)} : ${f(block.back)} - at.z;
        float facing = front ? -n.z : n.z;
        float which = floor((at.x - ${f(block.minX)}) / ${f(cell.width)});
        round = COOL * 0.36 * (0.62 + 0.38 * facing - 0.2 * n.y) / (1.0 + deep * deep * 0.16);
        ${front(p)}
        if (front && (${p.lit.map((i) => `abs(which - ${f(i)}) < 0.5`).join(' || ') || 'false'})) {
          tint = WARM;
          roomLamp(at, n, vec3(${f(block.minX)} + (which + 0.5) * ${f(cell.width)}, ${f(cell.height - 0.22)}, ${f(block.front + cell.bulb)}), 7.5, 0.0);
          round += WARM * (0.17 - 0.06 * n.y);
        }
      } else {
        ${row(p.front, 34, true)}
        ${row(p.rear, 34, true)}
        ${p.aisles.map((r) => row(r, 20, true)).join('')}
        round = COOL * (0.26 - 0.1 * n.y) * mix(1.0, 0.45, smoothstep(4.6, 6.6, at.y));
        // Under the galleries.
        float under = across ? smoothstep(1.3, 0.2, min(abs(at.z - ${f(block.front - 0.4)}), abs(at.z - ${f(block.back + 0.4)}))) * step(at.y, 3.62) : 0.0;
        round *= 1.0 - 0.35 * under;
      }
    } else if (inB) {
      bool cells = at.z > ${f(blockB.corridor)};
      float which = floor((at.x - ${f(blockB.minX)}) / ${f(cell.width)});
      float deep = max(at.z - ${f(blockB.corridor)}, 0.0);
      for (int i = 0; i < ${blockB.lamps.count}; i++) {
        vec3 lamp = vec3(${f(blockB.lamps.x)} + float(i) * ${f(blockB.lamps.step)}, ${f(blockB.lamps.y)}, ${f(blockB.lamps.z)});
        // Into a cell, it has to come between the walls on either side of its bars.
        float gate = 1.0;
        if (cells) {
          float x = mix(at.x, lamp.x, deep / (at.z - lamp.z)) - ${f(blockB.minX)} - which * ${f(cell.width)};
          gate = smoothstep(0.0, 0.5, x) * smoothstep(${f(cell.width)}, ${f(cell.width - 0.5)}, x);
        }
        roomLamp(at, n, lamp, 11.0 * gate, 1.0);
      }
      round = COOL * (cells ? 0.34 * (0.62 - 0.38 * n.z - 0.15 * n.y) / (1.0 + deep * deep * 0.06) : 0.25 - 0.08 * n.y);
    } else {
      tint = WARM;
      ${row(barracks.lamps, 12, false)}
      round = WARM * (0.22 - 0.07 * n.y);
    }
    roomLit = roomLit * tint + round;
    vec3 skin = material.diffuseContribution;
    #ifdef TOY_MASONRY
      if (!(inHall && at.z > ${f(block.pipe0 - 0.02)} && at.z < ${f(block.pipe1 + 0.02)} && abs(at.x) < ${f(block.maxX)})) {
        // Gloss paint, cream over green, on every wall; it's chipped, and scuffed along the bottom.
        float bare = dot(skin, vec3(0.3, 0.59, 0.11));
        vec2 on = abs(n.x) > abs(n.z) ? at.zy : at.xy;
        float px = max(fwidth(on.x), fwidth(on.y));
        // (Or the walls on either side of a cell would be chipped in just the same places.)
        on.x += 37.0 * step(0.0, n.x + n.z);
        if (abs(n.y) < 0.4) {
          float wander = toyNoise(on * 0.8).x;
          float line = at.y - 1.38;
          vec3 coat = mix(inHut ? vec3(0.17, 0.165, 0.09) : vec3(0.13, 0.215, 0.155), vec3(0.56, 0.52, 0.39), smoothstep(-px, px, line));
          coat *= 1.0 - 0.6 * smoothstep(0.03 + px, 0.03, abs(line));
          coat *= mix(1.0, clamp(bare / 0.24, 0.5, 1.3), 0.45) * (0.88 + 0.24 * wander);
          coat = mix(coat, vec3(0.05, 0.047, 0.04), 0.55 * smoothstep(0.55, 0.0, at.y + (toyNoise(on * 5.0).x - 0.5) * 0.4));
          float chip = toyNoise(on * 3.1 + 7.0).x * 0.5 + toyNoise(on * 9.0).x * 0.32 + toyNoise(on * 31.0).x * 0.18;
          float worn = 0.735 + 0.03 * step(0.0, line) - 0.075 * smoothstep(1.0, 0.1, at.y) - 0.05 * wander;
          float gone = smoothstep(worn, worn + 0.018 + px, chip);
          skin = mix(coat, skin * 0.8, gone);
          roomShine *= 1.0 - 0.9 * gone;
        } else if (n.y > 0.7) {
          // The floor's been waxed for years, and worn dull down the middle of the way.
          skin *= vec3(0.62, 0.6, 0.56) * (0.8 + 0.4 * toyNoise(at.xz * 0.7).x);
        } else {
          // (The barracks' ceiling is boards, whitewashed.)
          float board = min(fract(at.z / 0.32), 1.0 - fract(at.z / 0.32)) * 0.32;
          skin = inHut ? vec3(0.42, 0.39, 0.31) * (0.86 + 0.28 * toyHash(vec2(floor(at.z / 0.32), 4.0))) * (1.0 - 0.6 * (1.0 - smoothstep(0.004, 0.01 + px, board)) / (1.0 + px * 30.0)) : skin * 1.15;
        }
      }
    #endif
    reflectedLight.directDiffuse = skin * RECIPROCAL_PI * roomLit;
    reflectedLight.indirectDiffuse = vec3(0.0);
    reflectedLight.directSpecular = roomShine * tint * (1.0 - 0.6 * material.roughness);
    reflectedLight.indirectSpecular = roomLit * material.specularColor * 0.12;
    #ifdef USE_CLEARCOAT
      clearcoatSpecularDirect = roomShine * tint;
      clearcoatSpecularIndirect = roomLit * 0.006;
    #endif
    #ifdef USE_SHEEN
      sheenSpecularDirect = vec3(0.0);
      sheenSpecularIndirect *= 0.0;
    #endif
  }
}
#endif
`;
}

/** The corridor's lamps shine down past the edge of the gallery over the bars, onto a strip of each cell's floor. */
function front(p: IndoorPlan): string {
  const { block, cell } = p;
  const GALLERY = 0.8;
  return `
        for (int i = 0; i < ${p.front.count}; i++) {
          vec3 lamp = vec3(${f(p.front.x)} + float(i) * ${f(p.front.step)}, ${f(p.front.y)}, front ? ${f(p.front.z)} : ${f(p.rear.z)});
          float edge = front ? ${f(block.front - GALLERY)} : ${f(block.back + GALLERY)};
          float over = mix(at.y, lamp.y, (at.z - edge) / (at.z - lamp.z));
          roomLamp(at, n, lamp, 34.0 * smoothstep(${f(cell.height + 0.1)}, ${f(cell.height - 0.3)}, over), 1.0);
        }`;
}
