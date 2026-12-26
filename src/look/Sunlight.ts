import * as THREE from 'three';
import type { GraphicsQuality } from '../core/Settings';

/** How far the two shadow maps reach from the middle of the view, in metres. */
export interface ShadowReach {
  /** Sharp shadows round the player. */
  near: number;
  /** Softer ones for the rest of what can be seen. */
  far: number;
}

/** The far map is drawn once in this many frames: what's out there hardly moves. */
const FAR_EVERY: Record<GraphicsQuality, number> = { low: 1, balanced: 6, high: 3 };
const FAR_SIZE: Record<GraphicsQuality, number> = { low: 512, balanced: 1024, high: 2048 };

let installed = false;
/**
 * Two lights that cast shadows, one after the other, are one sun to every material: the first
 * has the sharp shadow map and the second the wide one. And shadows get a smooth edge (a 5 x 5
 * tent, after Castaño) in place of three's speckled one, which needs an anti-aliasing we don't have.
 */
function install(): void {
  if (installed) return;
  installed = true;
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
  const pars = chunk.shadowmap_pars_fragment;
  const at = pars.indexOf('float getShadow( sampler2DShadow');
  const body = pars.indexOf('vec2 texelSize = vec2( 1.0 ) / shadowMapSize;', at);
  const end = pars.indexOf('* 0.2;', body) + '* 0.2;'.length;
  if (at < 0 || body < 0 || end < body) throw new Error('three.js has changed its shadow shader: see Sunlight.ts');
  chunk.shadowmap_pars_fragment = `${pars.slice(0, body)}
        vec2 toyAt = shadowCoord.xy * shadowMapSize + 0.5;
        vec2 toyCell = floor( toyAt );
        vec2 toyIn = toyAt - toyCell;
        vec2 toyBase = ( toyCell - 1.0 ) / shadowMapSize;
        vec3 toyWx = vec3( 4.0 - 3.0 * toyIn.x, 7.0, 1.0 + 3.0 * toyIn.x );
        vec3 toyWy = vec3( 4.0 - 3.0 * toyIn.y, 7.0, 1.0 + 3.0 * toyIn.y );
        vec3 toyU = ( vec3( ( 3.0 - 2.0 * toyIn.x ) / toyWx.x - 2.0, ( 3.0 + toyIn.x ) / 7.0, toyIn.x / toyWx.z + 2.0 ) ) / shadowMapSize.x + toyBase.x + 0.5 / shadowMapSize.x;
        vec3 toyV = ( vec3( ( 3.0 - 2.0 * toyIn.y ) / toyWy.x - 2.0, ( 3.0 + toyIn.y ) / 7.0, toyIn.y / toyWy.z + 2.0 ) ) / shadowMapSize.y + toyBase.y + 0.5 / shadowMapSize.y;
        shadow = 0.0;
        #define TOY_TAP( i, j ) shadow += toyWx[ i ] * toyWy[ j ] * texture( shadowMap, vec3( toyU[ i ], toyV[ j ], shadowCoord.z ) );
        TOY_TAP( 0, 0 ) TOY_TAP( 1, 0 ) TOY_TAP( 2, 0 )
        TOY_TAP( 0, 1 ) TOY_TAP( 1, 1 ) TOY_TAP( 2, 1 )
        TOY_TAP( 0, 2 ) TOY_TAP( 1, 2 ) TOY_TAP( 2, 2 )
        shadow /= 144.0;
${pars.slice(end)}
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2
  /** The sun's two shadow maps as one: the sharp one, fading into the wide one at its edge. */
  float toySunShadow() {
    vec2 a = abs( vDirectionalShadowCoord[ 0 ].xy - 0.5 ) * 2.0;
    vec2 b = abs( vDirectionalShadowCoord[ 1 ].xy - 0.5 ) * 2.0;
    float out0 = smoothstep( 0.86, 0.97, max( a.x, a.y ) );
    float out1 = smoothstep( 0.88, 0.98, max( b.x, b.y ) );
    float shadow = 1.0;
    if ( out0 > 0.0 && out1 < 1.0 ) shadow = mix( getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, 1.0, directionalLightShadows[ 1 ].shadowBias, 1.0, vDirectionalShadowCoord[ 1 ] ), 1.0, out1 );
    if ( out0 < 1.0 ) shadow = mix( getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, 1.0, directionalLightShadows[ 0 ].shadowBias, 1.0, vDirectionalShadowCoord[ 0 ] ), shadow, out0 );
    return shadow;
  }
#endif
`;
  const lights = chunk.lights_fragment_begin;
  const from = lights.indexOf('getDirectionalLightInfo( directionalLight, directLight );');
  const ifAt = lights.indexOf('#if defined( USE_SHADOWMAP )', from);
  const re = lights.indexOf('RE_Direct( directLight', ifAt);
  const reEnd = lights.indexOf(';', re) + 1;
  if (from < 0 || ifAt < 0 || re < 0) throw new Error('three.js has changed its lighting shader: see Sunlight.ts');
  chunk.lights_fragment_begin = `${lights.slice(0, ifAt)}
    #if NUM_DIR_LIGHT_SHADOWS == 2 && UNROLLED_LOOP_INDEX == 1
      // The sun's wide shadow map: the light itself has been counted already.
    #else
      #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2 && UNROLLED_LOOP_INDEX == 0
        directLight.color *= receiveShadow ? toySunShadow() : 1.0;
      #else
        ${lights.slice(ifAt, re)}
      #endif
      #if defined( TOY_REGOLITH ) && UNROLLED_LOOP_INDEX == 0
        directLight.color *= toySunlit;
      #endif
      ${lights.slice(re, reEnd)}
    #endif
${lights.slice(reEnd)}`;
}

/** One view's wide shadow map: each half of a split screen has its own, or it'd have to be drawn twice a frame. */
interface Wide {
  shadow: THREE.DirectionalLightShadow;
  at: THREE.Vector3;
  dir: THREE.Vector3;
  age: number;
}

/**
 * Gives a level's sun shadows all the way out: a sharp map round whoever's looking, and a wide
 * one that's brought up to date every few frames. The level moves its sun as it likes; only the
 * direction it shines from matters here.
 */
export class Sunlight {
  private readonly wideSun: THREE.DirectionalLight;
  private readonly wides = new Map<THREE.Camera, Wide>();
  private quality: GraphicsQuality = 'high';
  private readonly dir = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    private readonly sun: THREE.DirectionalLight,
    readonly reach: ShadowReach,
  ) {
    install();
    this.wideSun = new THREE.DirectionalLight(sun.color, 1);
    this.wideSun.name = 'sun (wide shadows)';
    this.wideSun.castShadow = true;
    // Straight after the sun in the scene, so it's the second light that casts a shadow.
    scene.add(this.wideSun, this.wideSun.target);
    this.frame(sun.shadow, reach.near);
  }

  private frame(shadow: THREE.DirectionalLightShadow, half: number): void {
    const cam = shadow.camera;
    cam.left = cam.bottom = -half;
    cam.right = cam.top = half;
    cam.near = 1;
    cam.far = this.depth * 2;
    cam.userData.wide = half === this.reach.far; // plants are simpler in the wide one (see Grove)
    cam.updateProjectionMatrix();
    shadow.radius = 1;
  }

  /** How far back the light stands: far enough for the tallest thing that could throw a shadow in. */
  private get depth(): number {
    return Math.max(160, this.reach.far * 0.9);
  }

  setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    this.wideSun.visible = quality !== 'low';
    for (const w of this.wides.values()) {
      const size = FAR_SIZE[quality];
      if (w.shadow.mapSize.x === size) continue;
      w.shadow.map?.dispose();
      w.shadow.map = null;
      w.shadow.mapSize.set(size, size);
      w.age = 1e6;
    }
  }

  /** Points both shadow maps at what this camera sees. Call it just before drawing. */
  aim(camera: THREE.PerspectiveCamera): void {
    const { sun, reach } = this;
    this.dir.copy(sun.position).sub(sun.target.position);
    if (this.dir.lengthSq() < 1e-6) this.dir.set(0.4, 0.8, 0.3);
    this.dir.normalize();
    camera.updateMatrixWorld();
    camera.getWorldDirection(this.ahead);
    this.ahead.y *= 0.4;
    this.at.setFromMatrixPosition(camera.matrixWorld);
    const eye = this.at.clone();
    this.place(sun, eye, reach.near, sun.shadow.mapSize.x, this.at.copy(eye).addScaledVector(this.ahead, reach.near * 0.62));
    if (this.quality === 'low') return;

    let wide = this.wides.get(camera);
    if (!wide) {
      const shadow = new THREE.DirectionalLight().shadow;
      shadow.autoUpdate = false;
      shadow.mapSize.setScalar(FAR_SIZE[this.quality]);
      this.frame(shadow, reach.far);
      wide = { shadow, at: new THREE.Vector3(Infinity, 0, 0), dir: new THREE.Vector3(), age: 1e6 };
      this.wides.set(camera, wide);
    }
    this.wideSun.shadow = wide.shadow;
    this.wideSun.color.copy(sun.color);
    this.wideSun.intensity = sun.intensity;
    const center = eye.clone().addScaledVector(this.ahead, reach.far * 0.55);
    if (++wide.age >= FAR_EVERY[this.quality] || wide.at.distanceTo(center) > reach.far * 0.25 || wide.dir.dot(this.dir) < 0.99999) {
      wide.age = 0;
      wide.at.copy(center);
      wide.dir.copy(this.dir);
      wide.shadow.needsUpdate = true;
    }
    this.place(this.wideSun, eye, reach.far, wide.shadow.mapSize.x, wide.at);
    // The slopes of a wide map's steps are bigger, so it needs a bigger nudge to keep off its own surface.
    this.bias(wide.shadow, reach.far);
    this.bias(sun.shadow, reach.near);
  }

  private bias(shadow: THREE.DirectionalLightShadow, half: number): void {
    const texel = (half * 2) / shadow.mapSize.x;
    shadow.normalBias = texel * 1.6;
    shadow.bias = -(texel * 0.9 + 0.004) / (this.depth * 2);
  }

  /** Stands a light over a spot, moved in whole steps of its map so the edges of shadows don't crawl as you walk. */
  private place(light: THREE.DirectionalLight, _eye: THREE.Vector3, half: number, size: number, at: THREE.Vector3): void {
    // The same axes that three.js will look along.
    this.basis.lookAt(this.dir, new THREE.Vector3(), light.shadow.camera.up);
    this.right.setFromMatrixColumn(this.basis, 0);
    this.up.setFromMatrixColumn(this.basis, 1);
    const texel = (half * 2) / size;
    const x = at.dot(this.right);
    const y = at.dot(this.up);
    const target = light.target.position.copy(at);
    target.addScaledVector(this.right, Math.round(x / texel) * texel - x);
    target.addScaledVector(this.up, Math.round(y / texel) * texel - y);
    light.position.copy(target).addScaledVector(this.dir, this.depth);
    light.updateMatrixWorld();
    light.target.updateMatrixWorld();
  }
}
