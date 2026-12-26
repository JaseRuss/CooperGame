import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { JUNGLE } from '../core/config';
import { CHRISTMAS } from '../core/season';
import { snowModel, stringLights, trimmings } from '../look/dressModels';
import { glaze } from '../look/windows';
import { plantTemplate } from '../look/flora/Grove';
import { brickChimney, fuelTank, securityFence, shippingContainer, waterTower } from './yard';
import { JUNGLE_TREES, UNDERGROWTH, WOODLAND, type Species } from '../look/flora/species';

/**
 * CC0 models in public/models/<dir>. The Kenney city kits keep their own Textures/colormap.png;
 * the huts (Quaternius) use plain colours and are only loaded on the jungle mission.
 */
export type AssetGroup = 'house' | 'tree' | 'commercial' | 'industrial' | 'prop' | 'car' | 'jungleTree' | 'undergrowth' | 'hut' | 'bigHut';

const JUNGLE_GROUPS: AssetGroup[] = ['jungleTree', 'undergrowth', 'hut', 'bigHut'];
/** Trees and plants aren't files: they're grown as the game loads (see src/look/flora). */
type PlantGroup = 'tree' | 'jungleTree' | 'undergrowth';
const PLANTS: Record<PlantGroup, Species[]> = { tree: WOODLAND, jungleTree: JUNGLE_TREES, undergrowth: UNDERGROWTH };
const isPlant = (group: AssetGroup): group is PlantGroup => group in PLANTS;

/** Models built here that go with a kit's. */
const BUILT: Partial<Record<AssetGroup, Record<string, () => THREE.Object3D>>> = {
  industrial: {
    'chimney-large': brickChimney,
    'detail-tank-large': fuelTank,
    'water-tower': waterTower,
    'shipping-container-a': () => shippingContainer(0x7d3020, 0),
    'shipping-container-b': () => shippingContainer(0x2b4a6b, 1),
    'shipping-container-c': () => shippingContainer(0x47603f, 2),
  },
  prop: { 'security-fence': securityFence },
};

const letters = (s: string) => s.split('');
const BUILD_SHA = import.meta.env.VITE_BUILD_SHA as string | undefined;

/** Give stable public model/texture paths a deploy-specific URL for CDN cache busting. */
export function versionAssetURL(url: string): string {
  if (!BUILD_SHA || BUILD_SHA === 'local' || url.startsWith('data:') || url.startsWith('blob:')) return url;
  const resolved = new URL(url, window.location.href);
  if (resolved.origin !== window.location.origin) return url;
  resolved.searchParams.set('v', BUILD_SHA);
  return resolved.href;
}

const MANIFEST: Record<Exclude<AssetGroup, PlantGroup>, { dir: string; names: string[] }> = {
  house: { dir: 'buildings', names: letters('abcdefghijklmnopqrstu').map((l) => `building-type-${l}`) },
  commercial: {
    dir: 'commercial',
    names: [
      ...letters('abcdefghijklmn').map((l) => `building-${l}`),
      'building-skyscraper-a',
      'building-skyscraper-b',
      'building-skyscraper-c',
      'detail-awning',
      'detail-awning-wide',
      'detail-parasol-a',
      'detail-parasol-b',
    ],
  },
  industrial: {
    dir: 'industrial',
    names: [
      ...letters('abcdefghijklmnopqrst').map((l) => `building-${l}`),
    ],
  },
  prop: {
    dir: 'roads',
    names: [
      'light-square',
      'light-square-double',
      'light-curved',
      'traffic-light',
      'road-sign-stop',
      'road-sign-warning',
      'construction-barrier',
      'construction-cone',
      'construction-light',
      'dumpster',
      'sign-highway',
    ],
  },
  car: {
    dir: 'cars',
    names: [
      'sedan',
      'sedan-sports',
      'hatchback-sports',
      'suv',
      'suv-luxury',
      'taxi',
      'police',
      'ambulance',
      'van',
      'delivery',
      'truck',
      'firetruck',
      'garbage-truck',
    ],
  },
  hut: { dir: 'huts', names: ['hut-open', 'hut-open-long', 'shack-open', 'shack-porch', 'hut-walled', 'huts-pair'] },
  bigHut: { dir: 'huts', names: ['storage-hut', 'storage-shed'] },
};

function enableShadows(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

/**
 * Makes the plain-colour (non-Kenney-city) models matte.
 * Their files leave metalness unset, which glTF reads as fully metallic: with no environment map
 * that renders nearly black. The materials belong to this one loaded template and every copy
 * shares them, so they're changed in place: nothing is cloned, and each mesh keeps its single,
 * non-array material.
 */
function prepareMaterials(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const materials: THREE.Material[] = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of materials) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      mat.metalness = 0;
    }
  });
}

/** Christmas: snow on everything, and lights round the houses and shops. */
function dressForChristmas(group: AssetGroup, name: string, model: THREE.Object3D): void {
  if (group === 'house') stringLights(model);
  else if (group === 'commercial' && name.startsWith('building')) stringLights(model, name.includes('skyscraper'));
  snowModel(model);
}

/** A plant for the game to measure and place. At Christmas some kinds have baubles, which each of them carries. */
export function grown(species: Species): THREE.Object3D {
  const template = plantTemplate(species);
  if (CHRISTMAS && species.trim) template.userData.trimmings = trimmings(species.build('mid'), species.height, 13, species.trim, species.name.length);
  return template;
}

/** Loads and caches every GLB model used to populate the world. */
export class AssetLibrary {
  private readonly models = new Map<string, THREE.Object3D>();

  /** `only`: load just these groups (the on-foot jungle needs the trees and huts, not the city). */
  async load(onProgress?: (loaded: number, total: number) => void, only?: AssetGroup[]): Promise<void> {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(versionAssetURL);
    const loader = new GLTFLoader(manager);
    const wanted = only ?? ([...Object.keys(MANIFEST), 'tree', ...(JUNGLE ? ['jungleTree', 'undergrowth'] : [])] as AssetGroup[]).filter((g) => JUNGLE || !JUNGLE_GROUPS.includes(g));
    for (const group of wanted) if (isPlant(group)) for (const species of PLANTS[group]) this.models.set(`${group}/${species.name}`, grown(species));
    const jobs = wanted.filter((g): g is Exclude<AssetGroup, PlantGroup> => !isPlant(g)).flatMap((group) =>
      MANIFEST[group].names.map((name) => ({ group, name, url: `${import.meta.env.BASE_URL}models/${MANIFEST[group].dir}/${name}.glb` })),
    );
    for (const group of wanted) {
      for (const [name, build] of Object.entries(BUILT[group] ?? {})) {
        const model = build();
        enableShadows(model);
        if (CHRISTMAS) snowModel(model);
        this.models.set(`${group}/${name}`, model);
      }
    }
    let loaded = 0;
    const total = jobs.length;

    const requests = jobs.map((job) => new Promise<void>((resolve, reject) => {
      loader.load(job.url, (gltf) => {
        enableShadows(gltf.scene);
        if (JUNGLE_GROUPS.includes(job.group)) prepareMaterials(gltf.scene);
        glaze(gltf.scene, job.group);
        if (CHRISTMAS) dressForChristmas(job.group, job.name, gltf.scene);
        this.models.set(`${job.group}/${job.name}`, gltf.scene);
        loaded += 1;
        onProgress?.(loaded, total);
        resolve();
      }, undefined, reject);
    }));

    await Promise.all(requests);
  }

  names(group: AssetGroup): string[] {
    return isPlant(group) ? PLANTS[group].map((s) => s.name) : MANIFEST[group].names;
  }

  /** The shared source model (don't add it to the scene; use clone or instancing). */
  template(group: AssetGroup, name: string): THREE.Object3D {
    const src = this.models.get(`${group}/${name}`);
    if (!src) throw new Error(`Unknown asset: ${group}/${name}`);
    return src;
  }

  clone(group: AssetGroup, name: string): THREE.Object3D {
    return this.template(group, name).clone(true);
  }

  random(group: AssetGroup, rng: () => number, filter?: (name: string) => boolean): string {
    const pool = filter ? this.names(group).filter(filter) : this.names(group);
    return pool[Math.floor(rng() * pool.length)];
  }
}
