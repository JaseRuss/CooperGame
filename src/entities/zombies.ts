import * as THREE from 'three';
import { CHRISTMAS } from '../core/season';
import { put, santaHat } from '../look/festive';
import { paint } from '../look/shader';
import {
  ball, bent, cast, cloth, detail, drape, headAt, leg, limb, pad, posture, SHOULDER, stand, sweep, v3,
  type Ring, type Stance, type V,
} from './armyMen';

/**
 * The zombies: army men gone off, sculpted with the same kit. Hunched over in what's left of the
 * uniform, ribs showing where the jacket has torn away, head lolling and jaw hanging, one boot
 * lost and the bare foot dragging behind, with both hands out in front for you.
 */

const X = v3(1, 0, 0);

/** The jacket hangs off a caved-in chest: height, half-width, half-depth, and how far back its middle is. */
const CHEST: [number, number, number, number][] = [
  [-0.03, 0.17, 0.122, 0], [0.05, 0.156, 0.11, 0.004], [0.12, 0.162, 0.112, 0.008], [0.22, 0.184, 0.124, 0.006],
  [0.33, 0.205, 0.134, 0.0], [0.43, 0.214, 0.132, 0.002], [0.5, 0.19, 0.112, 0.008], [0.545, 0.13, 0.09, 0.008], [0.575, 0.075, 0.075, 0],
];
const SQUARE = 2.3;

/** Where his jacket is at height y, `x` across, in front. */
function onChest(x: number, y: number, out = 0): V {
  let i = 0;
  while (i < CHEST.length - 2 && y > CHEST[i + 1][0]) i++;
  const t = THREE.MathUtils.clamp((y - CHEST[i][0]) / (CHEST[i + 1][0] - CHEST[i][0]), 0, 1);
  const [, w, d, z] = CHEST[i].map((v, k) => THREE.MathUtils.lerp(v, CHEST[i + 1][k], t));
  return v3(x, y, z - d * Math.max(0, 1 - Math.min(1, Math.abs(x) / w) ** SQUARE) ** (1 / SQUARE) - out);
}

function body(): THREE.BufferGeometry[] {
  return [
    sweep(CHEST.map(([y, w, d, z]) => [v3(0, y, z), w, d] as Ring), 14, X, [0, 0.3], SQUARE),
    // What's left of the jacket's tails.
    drape([[0.05, 0.166, 0.12, 0.002, 0], [-0.02, 0.196, 0.146, 0, 0.03], [-0.13, 0.22, 0.168, 0, 0.06], [-0.27, 0.236, 0.188, 0, 0.1]], 8, 0.62),
    sweep([[v3(0, 0.02, 0.002), 0.18, 0.134], [v3(0, 0.066, 0.004), 0.176, 0.13]], 14, X, [0, 0], SQUARE), // belt
    ...detail(() => [
      // Ribs on the left, and the torn edge of the cloth round them.
      ...[0.2, 0.245, 0.29, 0.335, 0.38].map((y, i) => sweep([[onChest(-0.03, y + 0.02, 0.002), 0.011, 0.01], [onChest(-0.09, y + 0.008, 0.007), 0.013, 0.012], [onChest(-0.145 - i * 0.004, y - 0.006, 0.006), 0.012, 0.012], [onChest(-0.17 - i * 0.004, y - 0.004, 0.002), 0.01, 0.01]], 5, v3(0, 1, 0))),
      ...[[-0.005, 0.15], [0.016, 0.2], [-0.004, 0.25], [0.02, 0.3], [0.0, 0.35], [0.014, 0.4], [-0.02, 0.44], [-0.07, 0.455], [-0.12, 0.45], [-0.16, 0.43]].map(([x, y], i, all) => {
        const [x1, y1] = all[Math.min(all.length - 1, i + 1)];
        return limb(onChest(x, y, 0.004), onChest(x1, y1, 0.004), 0.0145, 1);
      }),
      // The other pocket's still there, just about, and a couple of buttons.
      pad(0.1, 0.1, 0.024, 0.108, 0.35, onChest(0.108, 0.35).z, -0.02, -0.26, 0.14),
      pad(0.105, 0.034, 0.03, 0.106, 0.395, onChest(0.106, 0.395).z, 0.18, -0.26, 0.14),
      ...[0.14, 0.24].map((y) => ball(0.013, onChest(0.045, y, 0.004), 1, 1, 0.6, 5)),
      sweep([[v3(0.05, 0.57, -0.07), 0.05, 0.014], [v3(0.1, 0.54, -0.04), 0.05, 0.014]], 6, v3(0, 0, 1)), // half a collar
      pad(0.07, 0.1, 0.045, 0.12, 0.02, -0.125, 0.3, -0.7, 0.35), // a pouch, hanging by one hook
      pad(0.066, 0.095, 0.045, -0.165, 0.03, -0.06, 0, 1.2, -0.1),
      // His spine, through the back of it.
      ...Array.from({ length: 8 }, (_, i) => ball(0.017, v3(0.012 * Math.sin(i), 0.14 + i * 0.05, 0.12 + 0.016 * Math.sin((i / 7) * Math.PI)), 1.3, 1, 0.9, 5)),
    ]),
  ];
}

/** Bald, hollow-cheeked and slack-jawed, in the head's own space (0 is the middle of it). */
function head(): THREE.BufferGeometry[] {
  const tooth = (x: number, y: number, up: number) => pad(0.013, 0.022, 0.012, x, y, -0.108 + Math.abs(x) * 0.5, 0, 0, up * 0.12);
  return [
    sweep([[v3(0, -0.045, 0.0), 0.07, 0.092], [v3(0, 0.0, 0.004), 0.092, 0.112], [v3(0, 0.05, 0.012), 0.108, 0.13], [v3(0, 0.1, 0.018), 0.1, 0.122], [v3(0, 0.14, 0.022), 0.07, 0.088]], 12, X, [0.25, 0.4]),
    sweep([[v3(0, -0.21, 0.03), 0.05, 0.052], [v3(0, -0.05, 0.03), 0.046, 0.05]], 8, X, [0, 0]), // neck
    sweep([[v3(0, -0.04, -0.07), 0.062, 0.034], [v3(0, -0.066, -0.076), 0.054, 0.03]], 8, X, [0.2, 0.2]), // upper jaw
    // The jaw's come loose.
    sweep([[v3(0.074, -0.015, 0.012), 0.012, 0.02], [v3(0.066, -0.115, -0.018), 0.014, 0.02], [v3(0.036, -0.155, -0.076), 0.017, 0.02], [v3(0, -0.163, -0.094), 0.018, 0.022], [v3(-0.036, -0.158, -0.076), 0.017, 0.02], [v3(-0.066, -0.118, -0.018), 0.014, 0.02], [v3(-0.074, -0.015, 0.012), 0.012, 0.02]], 6, v3(0, 1, 0)),
    // One eye staring, and the other half shut.
    paint(ball(0.026, v3(0.042, 0.006, -0.094), 1, 1, 1, 8), 'red', 2.2),
    paint(ball(0.018, v3(-0.042, 0.0, -0.094), 1, 0.6, 1, 6), 'red', 1.4),
    ...detail(() => [
      sweep([[v3(-0.088, 0.03, -0.07), 0.014, 0.012], [v3(-0.045, 0.036, -0.106), 0.017, 0.016], [v3(0, 0.026, -0.114), 0.015, 0.014], [v3(0.045, 0.042, -0.106), 0.017, 0.016], [v3(0.088, 0.036, -0.07), 0.014, 0.012]], 6, v3(0, 1, 0)), // brow
      
      
      ...[-1, 1].map((s) => ball(0.026, v3(s * 0.066, -0.028, -0.07), 1, 0.7, 1.1, 6)), // cheekbones
      sweep([[v3(0, 0.0, -0.11), 0.01, 0.012], [v3(0.002, -0.026, -0.124), 0.013, 0.013]], 5), // what's left of his nose
      ...[-0.036, -0.018, 0, 0.02, 0.037].map((x) => tooth(x, -0.09, 1)),
      ...[-0.03, -0.008, 0.028].map((x) => tooth(x, -0.138, -1)),
      ball(0.03, v3(0.104, -0.005, 0.02), 0.45, 1.2, 0.9, 6), // one ear left
      // His skull's split, and there isn't much in there.
      ...[[-0.05, 0.142, 0.0], [-0.02, 0.156, 0.03], [-0.062, 0.135, 0.044], [-0.03, 0.15, 0.066]].map(([x, y, z]) => ball(0.026, v3(x, y, z), 1.2, 0.8, 1, 6)),
      ...[[-0.045, 0.02], [0.045, 0.02]].map(([x, z]) => limb(v3(x * 0.95, -0.2, z - 0.01), v3(x * 1.0, -0.05, z), 0.012, 1)), // the cords of his neck
    ]),
  ];
}

/** Bare from above the elbow, where the sleeve ends in rags, to a hand with its fingers spread and hooked. `reach` is the way the fingers point. */
function arm(shoulder: V, elbow: V, hand: V, reach: V): THREE.BufferGeometry[] {
  const side = Math.abs(hand.x - elbow.x) > 0.2 ? v3(0, 0, 1) : X;
  const torn = elbow.clone().lerp(hand, 0.3);
  const across = reach.clone().cross(v3(0, 1, 0)).normalize();
  const down = reach.clone().cross(across).normalize();
  if (down.y > 0) down.negate();
  const palm = hand.clone().addScaledVector(reach, 0.03);
  const bone = (k: number) => elbow.clone().lerp(hand, k);
  return [
    ball(0.074, shoulder, 1, 1, 1),
    cloth(shoulder, elbow, torn, 0.07, 0.058, 0.066, 0.1, 9),
    ...detail(() => [0, 1.3, 2.5, 3.9, 5.1].map((a) => {
      const off = across.clone().multiplyScalar(Math.cos(a)).addScaledVector(down, Math.sin(a));
      return limb(torn.clone().addScaledVector(off, 0.05), bone(0.42 + 0.1 * Math.sin(a * 3)).addScaledVector(off, 0.056), 0.017, 0.4); // rags
    })),
    sweep([[bone(0.15), 0.044], [bone(0.45), 0.042, 0.04], [bone(0.75), 0.031, 0.028], [bone(0.95), 0.03, 0.026]], 7, side, [0.2, 0.2]),
    sweep([[hand.clone().addScaledVector(reach, -0.02), 0.032, 0.026], [palm, 0.045, 0.022], [palm.clone().addScaledVector(reach, 0.03), 0.042, 0.019]], 7, across, [0.4, 0.3]),
    ...[-1.5, -0.5, 0.5, 1.5].flatMap((k) => {
      const root = palm.clone().addScaledVector(reach, 0.035).addScaledVector(across, k * 0.024);
      const joint = root.clone().addScaledVector(reach, 0.052).addScaledVector(across, k * 0.013).addScaledVector(down, -0.012);
      return [limb(root, joint, 0.0135, 0.9), limb(joint, joint.clone().addScaledVector(reach, 0.036).addScaledVector(down, 0.04), 0.012, 0.55)];
    }),
    ...(() => {
      const s = hand.x > 0 ? 1 : -1;
      const inward = across.clone().multiplyScalar(across.x * s > 0 ? -1 : 1);
      const joint = palm.clone().addScaledVector(inward, 0.068).addScaledVector(reach, 0.012);
      return [limb(palm.clone().addScaledVector(inward, 0.03), joint, 0.015, 0.9), limb(joint, joint.clone().addScaledVector(reach, 0.045).addScaledVector(down, 0.02), 0.013, 0.6)];
    })(),
  ];
}

/** The leg that drags: trousers torn off at the knee, a bare shin, and a bare foot with its toes trailing. */
function bareLeg(hip: V, knee: V, ankle: V): THREE.BufferGeometry[] {
  const shin = (k: number) => ankle.clone().lerp(knee, k);
  const foot = (x: number, y: number, z: number) => v3(x, y, z).applyAxisAngle(X, -0.55).add(ankle);
  return [
    cloth(hip, knee, shin(0.72), 0.112, 0.082, 0.09, 0.09, 8),
    ...detail(() => [0.3, 1.5, 2.6, 3.8, 5.2].map((a) => {
      const off = v3(Math.cos(a), 0, Math.sin(a));
      return limb(shin(0.76).addScaledVector(off, 0.07), shin(0.56 + 0.07 * Math.sin(a * 2)).addScaledVector(off, 0.074), 0.021, 0.4);
    })),
    sweep([[shin(0.85), 0.055], [shin(0.55), 0.05, 0.054], [shin(0.25), 0.036, 0.04], [shin(0.0), 0.038, 0.042]], 8, X, [0.2, 0.4]),
    ball(0.045, ankle.clone().add(v3(0, -0.02, 0.03)), 1, 1, 1.1, 7),
    sweep([[foot(0, -0.02, 0.02), 0.036, 0.034], [foot(0, -0.045, -0.06), 0.044, 0.03], [foot(0, -0.062, -0.13), 0.052, 0.02]], 8, X, [0.4, 0.4]),
    ...detail(() => [-0.038, -0.018, 0.002, 0.021, 0.039].map((x, i) => limb(foot(x, -0.064, -0.14), foot(x * 1.2, -0.074, -0.178 + Math.abs(i - 3) * 0.006), 0.0125, 0.8))),
  ];
}

/** A zombie on his stand, shambling at you with his arms out. `lurch` leans him right over, with one hand clawing up high. */
export function zombieFigure(lurch: boolean): THREE.BufferGeometry {
  const hips = v3(0, 0.9, 0);
  const stance: Stance = { hips, lean: lurch ? 0.56 : 0.3, twist: lurch ? -0.3 : 0.16, tilt: lurch ? 0.12 : -0.34, look: lurch ? -0.15 : 0.2 };
  const pose = posture(stance);
  const R = pose(SHOULDER);
  const L = pose(v3(-SHOULDER.x, SHOULDER.y - 0.02, SHOULDER.z));
  const v = (x: number, y: number, z: number) => v3(x, hips.y + y, z);
  const at = headAt(stance);
  const skull = head().map((g) => g.rotateX(lurch ? 0.16 : 0.05).applyMatrix4(at));
  return cast([
    stand(0.31, 0.52, 0.05),
    ...leg(v3(-0.095, 0.85, -0.01), v3(-0.14, 0.51, -0.16), v3(-0.13, 0.13, -0.2), 0.12),
    ...bareLeg(v3(0.095, 0.85, 0.02), v3(0.13, 0.47, 0.16), v3(0.15, 0.17, 0.43)),
    ...bent(body(), pose),
    ...skull,
    ...(lurch
      ? [...arm(R, v(0.33, 0.62, -0.36), v(0.24, 0.86, -0.58), v3(-0.05, 0.5, -0.86).normalize()), ...arm(L, v(-0.33, 0.2, -0.36), v(-0.22, 0.14, -0.62), v3(0.1, -0.1, -1).normalize())]
      : [...arm(R, v(0.27, 0.36, -0.32), v(0.2, 0.44, -0.58), v3(-0.04, 0.06, -1).normalize()), ...arm(L, v(-0.29, 0.42, -0.34), v(-0.19, 0.56, -0.58), v3(0.05, 0.16, -1).normalize())]),
    // At Christmas they're elves, gone wrong.
    ...(CHRISTMAS ? put(santaHat(0.13, 'green', 'red'), 0, 0.1, 0.02, 0.5).map((g) => g.applyMatrix4(at)) : []),
  ], stance);
}
