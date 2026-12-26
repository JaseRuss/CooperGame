import * as THREE from 'three';
import { mulberry32 } from '../utils/rng';

let skids: THREE.MeshBasicMaterial | null = null;
/** Rubber left where wheels touch down: hundreds of black streaks one over another, thickest down two lanes. */
export function skidMarks(): THREE.MeshBasicMaterial {
  if (skids) return skids;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const rng = mulberry32(27);
  for (let i = 0; i < 420; i++) {
    const long = 90 + rng() * 330;
    const x = 512 + (rng() + rng() - 1) * 420 - long / 2;
    const y = 64 + (rng() < 0.5 ? -1 : 1) * 19 + (rng() + rng() - 1) * 30;
    const fade = ctx.createLinearGradient(x, 0, x + long, 0);
    fade.addColorStop(0, 'rgba(12,12,13,0)');
    fade.addColorStop(0.25 + rng() * 0.4, `rgba(12,12,13,${0.06 + rng() * 0.16})`);
    fade.addColorStop(1, 'rgba(12,12,13,0)');
    ctx.fillStyle = fade;
    ctx.fillRect(x, y, long, 1 + rng() * 2.5);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  skids = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -0.9, polygonOffsetUnits: -6 });
  return skids;
}
