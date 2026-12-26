import * as THREE from 'three';
import { nightfall } from './film';
import { plainSkyInGlass } from './shader';

/** The inside of a shop, as seen through its window: how far it goes to either side of the middle, up and back, in metres. */
export interface ShopInside {
  half: number;
  tall: number;
  deep: number;
  /** Aisles of shelves, a counter with lit menus over it and tables in front, or a hall with rows of seats and boards of departures. */
  kind: 'shelves' | 'counter' | 'hall';
  color: number;
}

const INSIDE = /* glsl */ `
struct ShopNight { float dark; };
uniform ShopNight shopNight;
uniform vec4 shopSize; // half its width, height, depth, and 0 for shelves, 1 for a counter or 2 for a hall
uniform vec3 shopColor;
varying vec3 vShopAt;
varying vec3 vShopEye;
float shopHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
/** 1 where 'at' is within 'wide' of the middle of its cell (0 to 1 across), with an edge as soft as a pixel. */
float shopBar(float at, float wide, float soft) {
  float d = abs(fract(at) - 0.5);
  return clamp((wide * 0.5 - d) / max(soft, 0.001) + 0.5, 0.0, 1.0);
}
/** Shelves of goods: 'at' is along them and up them, in metres. */
vec3 shopGoods(vec2 at, float seed, float blur) {
  const float SHELF = 0.46;
  float row = floor(at.y / SHELF);
  float up = fract(at.y / SHELF) * SHELF;
  // A metre or so of one thing, then the next.
  float run = floor(at.x / 0.92 + shopHash(vec2(row, seed)) * 3.0);
  float what = shopHash(vec2(run, row * 7.0 + seed));
  float wide = 0.13 + 0.17 * fract(what * 17.0);
  float tall = 0.2 + 0.2 * fract(what * 31.0);
  // Packets are mostly red, yellow, white and brown, with some green and blue.
  float hue = fract(what * 53.0);
  vec3 dye = hue < 0.2 ? vec3(0.62, 0.07, 0.05) : hue < 0.36 ? vec3(0.8, 0.5, 0.08) : hue < 0.58 ? vec3(0.78, 0.74, 0.64) : hue < 0.7 ? vec3(0.36, 0.2, 0.1)
    : hue < 0.8 ? vec3(0.14, 0.34, 0.12) : hue < 0.92 ? vec3(0.08, 0.2, 0.46) : vec3(0.75, 0.26, 0.05);
  float seen = 1.0 - smoothstep(0.05, 0.16, blur);
  float item = shopBar(at.x / wide, 0.84, blur / wide);
  float label = shopBar(at.x / wide, 0.5, blur / wide) * smoothstep(0.04, 0.06, abs(up - tall * 0.45));
  vec3 thing = dye * mix(0.7, 1.0, label) * mix(0.45, 1.0, item) * (0.55 + 0.45 * up / tall);
  thing = mix(vec3(0.05), thing, 1.0 - smoothstep(tall - 0.01, tall + 0.01 + blur, up));
  vec3 lip = mix(vec3(0.8), vec3(0.95, 0.85, 0.2), step(0.7, fract(what * 91.0)));
  thing = mix(thing, lip, smoothstep(SHELF - 0.05 - blur, SHELF - 0.05, up));
  return mix(dye * 0.42 + 0.05, thing, seen);
}
/** The panels of light in the ceiling, over (x, z). */
float shopLamps(vec2 at, float soft) {
  return shopBar(at.x / 2.8, 0.44, soft / 2.8) * shopBar(at.y / 3.4, 0.2, soft / 3.4);
}
vec3 shopInside(vec3 p, vec3 d) {
  vec3 room = shopSize.xyz;
  vec3 dir = vec3(abs(d.x) < 1e-4 ? 1e-4 : d.x, abs(d.y) < 1e-4 ? 1e-4 : d.y, min(d.z, -1e-3));
  vec3 ends = (vec3(dir.x > 0.0 ? room.x : -room.x, dir.y > 0.0 ? room.y : 0.0, -room.z) - p) / dir;
  float t = max(min(ends.x, min(ends.y, ends.z)), 0.0);
  int hit = ends.y <= t ? 0 : ends.z <= t ? 1 : 2;
  bool counter = shopSize.w > 0.5;
  bool hall = shopSize.w > 1.5;
  // The shelves run away from you, so their ends come first and then, down the aisles, their sides.
  float apart = hall ? 5.0 : counter ? 3.1 : 3.4;
  float thick = counter ? 0.62 : 0.52;
  float top = hall ? 0.85 : counter ? 1.15 : 1.95;
  float near = 2.6;
  float back = room.z - (hall ? 9.0 : counter ? 5.0 : 2.4);
  vec3 dress = vec3(0.0); // along, up, and which
  float tEnd = -(near + p.z) / dir.z;
  if (tEnd < t) {
    vec3 q = p + dir * tEnd;
    float which = floor(q.x / apart + 0.5);
    float off = q.x - which * apart;
    if (abs(off) < thick && q.y < top && q.y > 0.0) { t = tEnd; hit = 3; dress = vec3(off + 0.5, q.y, which); }
    else {
      float side = sign(dir.x);
      float cell = side > 0.0 ? ceil((q.x + thick) / apart) : floor((q.x - thick) / apart);
      for (int i = 0; i < 3; i++) {
        float tSide = (cell * apart - side * thick - p.x) / dir.x;
        if (tSide >= t) break;
        vec3 s = p + dir * tSide;
        if (-s.z > back) break;
        if (s.y < top && s.y > 0.0) { t = tSide; hit = 4; dress = vec3(-s.z, s.y, cell * 2.0 + side); break; }
        cell += side;
      }
      // Down onto the top of one, from over it.
      if (dir.y < 0.0) {
        float tTop = (top - p.y) / dir.y;
        vec3 s = p + dir * tTop;
        if (tTop > tEnd && tTop < t && -s.z < back && abs(s.x - floor(s.x / apart + 0.5) * apart) < thick) { t = tTop; hit = 5; }
      }
    }
  }
  vec3 at = p + dir * t;
  float blur = t * 0.0016 + length(fwidth(p)) * 0.7;
  float soft = max(blur, 0.01);
  vec3 c;
  float lit = 0.62 + 0.38 * smoothstep(0.0, room.y, at.y);
  if (hit == 0 && dir.y > 0.0) {
    float grid = max(shopBar(at.x / 0.6 + 0.5, 0.05, soft / 0.6), shopBar(at.z / 0.6 + 0.5, 0.05, soft / 0.6)) * (1.0 - smoothstep(0.03, 0.12, blur));
    c = mix(vec3(0.5, 0.5, 0.48) * (1.0 - 0.3 * grid), vec3(2.6, 2.5, 2.3), shopLamps(at.xz, soft));
    lit = 1.0;
  } else if (hit == 0) {
    float tile = max(shopBar(at.x / 0.6 + 0.5, 0.02, soft / 0.6), shopBar(at.z / 0.6 + 0.5, 0.02, soft / 0.6)) * (1.0 - smoothstep(0.02, 0.08, blur));
    c = (hall ? vec3(0.44, 0.43, 0.41) : counter ? mix(vec3(0.6, 0.12, 0.08), vec3(0.75, 0.7, 0.6), mod(floor(at.x / 0.6) + floor(at.z / 0.6), 2.0)) : vec3(0.5, 0.49, 0.46)) * (1.0 - 0.3 * tile);
    // Polished: it has the lights in it.
    c += 0.42 * shopLamps((p + dir * t * (1.0 + room.y / max(p.y, 0.3))).xz, 0.7) * pow(1.0 - clamp(-dir.y, 0.0, 1.0), 2.0);
  } else if (hit == 1) {
    c = mix(vec3(0.62, 0.6, 0.55), shopColor, smoothstep(0.0, soft, at.y - 3.1) * smoothstep(0.0, soft, 4.3 - at.y));
    if (hall) {
      // The desks, with a board over each, and big boards of flights above them.
      vec2 desk = vec2(at.x / 4.2, at.y);
      c = mix(vec3(0.5, 0.36, 0.2) * (0.8 + 0.2 * shopBar(at.x / 0.5, 0.94, soft / 0.5)), shopColor, step(at.y, 3.2) * step(2.5, at.y));
      c = mix(c, vec3(2.0, 1.9, 1.6), shopBar(desk.x, 0.4, soft / 4.2) * smoothstep(0.0, soft, at.y - 2.65) * smoothstep(0.0, soft, 3.05 - at.y));
      c = mix(c, mix(vec3(0.7), shopColor * 0.9, shopBar(desk.x, 0.12, soft / 4.2)), step(at.y, 1.1) * shopBar(desk.x, 0.66, soft / 4.2));
      float board = shopBar(at.x / 16.0, 0.5, soft / 16.0) * smoothstep(0.0, soft, at.y - 3.9) * smoothstep(0.0, soft, 6.1 - at.y);
      float line = floor(at.y / 0.2);
      float letters = shopBar(at.y / 0.2, 0.5, soft / 0.2) * step(0.35, shopHash(vec2(floor(at.x / 0.14), line))) * step(0.12, fract(at.x / 1.9 + 0.2 * shopHash(vec2(line, 2.0))));
      c = mix(c, vec3(0.012) + vec3(2.4, 1.5, 0.35) * mix(0.3, letters, 1.0 - smoothstep(0.04, 0.12, blur)) * step(at.y, 5.9), board);
    } else if (counter) {
      // The menus, over the kitchen's hatch, and the counter.
      float board = shopBar(at.x / 3.1, 0.92, soft / 3.1) * smoothstep(0.0, soft, at.y - 2.5) * smoothstep(0.0, soft, 3.7 - at.y);
      vec2 on = vec2(fract(at.x / 3.1), at.y);
      float words = shopBar(at.y / 0.16, 0.42, soft / 0.16) * step(on.x, 0.5 + 0.3 * shopHash(vec2(floor(at.y / 0.16), floor(at.x / 3.1)))) * step(0.36, on.x);
      float dish = 1.0 - smoothstep(0.1, 0.14, length((on - vec2(0.21, 3.1)) * vec2(0.42, 0.24)));
      c = mix(c, mix(mix(vec3(0.9, 0.3, 0.1) * 1.5, vec3(2.4, 2.3, 2.0), words), vec3(2.2, 1.4, 0.5), dish), board);
      c = mix(c, vec3(0.12, 0.12, 0.13), step(at.y, 2.2) * step(1.1, at.y));
      c = mix(c, shopColor * 1.1, step(at.y, 1.1));
    } else {
      // Fridges, lit from inside, all along the back.
      vec3 fridge = shopGoods(at.xy, 3.0, blur) * 1.9 + vec3(0.08, 0.12, 0.15);
      fridge = mix(fridge, vec3(0.16), shopBar(at.x / 0.9 + 0.5, 0.08, soft / 0.9));
      c = mix(c, fridge, step(at.y, 2.3));
    }
    lit *= 0.9;
  } else if (hit == 2) {
    c = hall ? vec3(0.56, 0.54, 0.49) : counter ? mix(shopColor * 0.8, vec3(0.7, 0.66, 0.58), smoothstep(0.0, soft, at.y - 1.3)) : at.y < 2.4 ? shopGoods(vec2(-at.z, at.y), 8.0, blur) : vec3(0.6, 0.58, 0.53);
  } else if (hit == 5) {
    c = vec3(0.4, 0.38, 0.35);
  } else if (hall) {
    // Rows of seats, back to back.
    c = shopColor * (0.35 + 0.65 * smoothstep(0.3, 0.42, dress.y)) * (hit == 4 ? 0.45 + 0.55 * shopBar(dress.x / 0.62, 0.86, soft / 0.62) : 0.8);
    c = mix(c, vec3(0.05), step(dress.y, 0.34));
  } else if (counter) {
    // Benches and tables.
    c = mix(vec3(0.55, 0.05, 0.04), vec3(0.62, 0.5, 0.36), smoothstep(0.0, soft, dress.y - 0.95));
    if (hit == 4) c *= 0.55 + 0.45 * shopBar(dress.x / 1.9, 0.8, soft / 1.9);
  } else {
    c = shopGoods(dress.xy, dress.z * 5.0 + (hit == 3 ? 60.0 : 0.0), blur);
    if (hit == 3) c = mix(c, shopColor, step(top - 0.32, dress.y));
  }
  // Darker between the shelves and further from the windows.
  if (hit == 4) lit *= 0.75 + 0.25 * at.y / top;
  return c * lit * exp(at.z * 0.018);
}
`;

const cache = new Map<string, THREE.MeshPhysicalMaterial>();

/**
 * Plate glass with a shop behind it. It isn't modelled: the glass works out what you'd see from
 * where you are, so the aisles open up as you go past. It's for a flat pane facing +Z at `front`, in
 * the space of the mesh it's on, over a floor at y 0. The lights are always on: by day you only
 * half see in for the sky in the glass, as you do.
 */
export function shopGlass(shop: ShopInside, front: number): THREE.MeshPhysicalMaterial {
  const key = JSON.stringify([shop, front]);
  let mat = cache.get(key);
  if (mat) return mat;
  mat = new THREE.MeshPhysicalMaterial({ color: 0x05070a, roughness: 0.045, emissive: 0xffffff, envMapIntensity: 2.4, ior: 1.9 });
  const uniforms = {
    shopNight: { value: nightfall },
    shopSize: { value: new THREE.Vector4(shop.half, shop.tall, shop.deep, ['shelves', 'counter', 'hall'].indexOf(shop.kind)) },
    shopColor: { value: new THREE.Color(shop.color) },
    shopFront: { value: front },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float shopFront;\nvarying vec3 vShopAt;\nvarying vec3 vShopEye;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShopAt = position - vec3(0.0, 0.0, shopFront);\nvShopEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - vec3(0.0, 0.0, shopFront);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${INSIDE}`)
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance = shopInside(vShopAt, normalize(vShopAt - vShopEye)) * mix(0.24, 0.62, shopNight.dark);\n${plainSkyInGlass('1.0')}`);
  };
  mat.customProgramCacheKey = () => 'shop-glass';
  cache.set(key, mat);
  return mat;
}
