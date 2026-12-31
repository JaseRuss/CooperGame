import * as THREE from 'three';
import {
  AA_AIM_PITCH, ball, bent, boot, cast, cloth, cutout, detail, drape, fist, HIPS, headAt, laid, limb, pad, posture, shape, SHOULDER, stand, sweep, v3,
  type Ring, type Stance, type V,
} from './armyMen';

/**
 * The castle's men, sculpted like the army men after the plastic knights that shared a toy box with
 * them: a flat-topped great helm with a cross on its face, mail sleeves and stockings, a surcoat
 * belted over the mail and hanging in folds to the knee, a sword at the hip and a shield slung on
 * the back. The archers have a kettle hat and hood instead, and a quiver.
 *
 * They face -Z on y 0, and each is one geometry, as the army men are. Make them with `plainly` for
 * the version to be seen from further off.
 */

const X = v3(1, 0, 0);

// ---------- mail ----------

/** A sleeve or stocking of mail: close rows of rings, so it's ribbed all the way along. */
function mail(a: V, joint: V, b: V, top: number, mid: number, end: number): THREE.BufferGeometry {
  let ribbed: THREE.BufferGeometry | undefined;
  detail(() => {
    const path = new THREE.CatmullRomCurve3([a, a.clone().lerp(joint, 0.65), joint.clone().lerp(a.clone().lerp(b, 0.5), 0.05), joint.clone().lerp(b, 0.35), b], false, 'catmullrom', 0.35);
    const bend = a.distanceTo(joint) / (a.distanceTo(joint) + joint.distanceTo(b));
    const rows = 25;
    const along = b.clone().sub(a).normalize();
    ribbed = sweep(Array.from({ length: rows + 1 }, (_, i) => {
      const t = i / rows;
      const r = t < bend ? THREE.MathUtils.lerp(top, mid, t / bend) : THREE.MathUtils.lerp(mid, end, (t - bend) / (1 - bend));
      return [path.getPoint(t), r * (i % 2 ? 1.055 : 0.955)] as Ring;
    }), 8, Math.abs(along.x) > 0.75 ? v3(0, 0, 1) : X, [0.6, 0.35]);
    return [];
  });
  return ribbed ?? cloth(a, joint, b, top, mid, end);
}

/** A leg: mail, a steel cop on the knee and a plate down the shin, over the boot. */
function mailLeg(hip: V, knee: V, ankle: V, yaw = 0, pitch = 0): THREE.BufferGeometry[] {
  const shin = (k: number) => ankle.clone().lerp(knee, k);
  const front = v3(0, 0, -1).applyAxisAngle(v3(0, 1, 0), yaw);
  return [
    mail(hip, knee, shin(-0.05), 0.112, 0.08, 0.062),
    ball(0.082, knee.clone().addScaledVector(front, 0.026), 1, 1.12, 0.8, 9),
    ...detail(() => [
      new THREE.TorusGeometry(0.084, 0.011, 4, 12).rotateX(Math.PI / 2 - 0.2).translate(knee.x, knee.y - 0.012, knee.z - 0.004),
      sweep([[shin(0.76).addScaledVector(front, 0.03), 0.05, 0.034], [shin(0.45).addScaledVector(front, 0.026), 0.058, 0.044], [shin(0.12).addScaledVector(front, 0.018), 0.05, 0.05]], 8, X, [0.2, 0.2]),
      // A strap to hold it on, and a spur.
      sweep([[shin(0.4), 0.076, 0.079], [shin(0.36), 0.075, 0.078]], 9, X, [0, 0]),
      sweep([[shin(0.02).addScaledVector(front, -0.075), 0.01], [shin(0.0).addScaledVector(front, -0.13), 0.007]], 5),
    ]),
    ...boot(ankle, yaw, pitch),
  ];
}

/** An arm in mail to the wrist, in a gauntlet with a flared cuff, its fist round something running `along`. */
function mailArm(shoulder: V, elbow: V, hand: V, along?: V): THREE.BufferGeometry[] {
  const cuff = (k: number) => hand.clone().lerp(elbow, k);
  const side = Math.abs(hand.x - elbow.x) > 0.2 ? v3(0, 0, 1) : X;
  return [
    ball(0.09, shoulder, 1, 1, 1, 9),
    mail(shoulder, elbow, cuff(0.2), 0.076, 0.063, 0.05),
    ...detail(() => [ball(0.06, elbow, 1, 1, 1, 7)]),
    sweep([[cuff(0.42), 0.068], [cuff(0.36), 0.066], [cuff(0.14), 0.045]], 9, side, [0.05, 0.1]),
    ...fist(hand, elbow, along),
  ];
}

/** An open hand on the end of an arm coming from `elbow`. */
function openHand(at: V, elbow: V): THREE.BufferGeometry[] {
  const way = at.clone().sub(elbow).normalize();
  const palm = at.clone().addScaledVector(way, 0.03);
  return [
    sweep([[at.clone().addScaledVector(way, -0.05), 0.034, 0.028], [palm, 0.048, 0.022], [palm.clone().addScaledVector(way, 0.035), 0.044, 0.018]], 7, X, [0.3, 0.3]),
    ...[-0.033, -0.011, 0.011, 0.033].map((x) => limb(palm.clone().add(v3(x, 0.02, 0)), palm.clone().addScaledVector(way, 0.13 - Math.abs(x)).add(v3(x * 1.7, 0, 0)), 0.0125)),
    limb(palm.clone().add(v3(-Math.sign(at.x) * 0.04, -0.01, 0)), palm.clone().addScaledVector(way, 0.05).add(v3(-Math.sign(at.x) * 0.085, 0, -0.01)), 0.0135),
  ];
}

// ---------- body ----------

/** The surcoat's cross-sections from the belt up: height, half-width, half-depth, and how far back its middle is. */
const CHEST: [number, number, number, number][] = [
  [0.02, 0.182, 0.132, 0], [0.07, 0.18, 0.13, 0], [0.12, 0.2, 0.145, 0], [0.22, 0.208, 0.148, 0], [0.33, 0.218, 0.152, -0.004],
  [0.42, 0.218, 0.146, -0.002], [0.49, 0.192, 0.124, 0.004], [0.545, 0.135, 0.1, 0.01], [0.58, 0.085, 0.085, 0.01],
];
const SQUARE = 2.4;

/** Where the surcoat's surface is at height y, `x` across: on the chest, or on the back. */
function onChest(x: number, y: number, back = false, out = 0): V {
  let i = 0;
  while (i < CHEST.length - 2 && y > CHEST[i + 1][0]) i++;
  const t = THREE.MathUtils.clamp((y - CHEST[i][0]) / (CHEST[i + 1][0] - CHEST[i][0]), 0, 1);
  const [, w, d, z] = CHEST[i].map((v, k) => THREE.MathUtils.lerp(v, CHEST[i + 1][k], t));
  const k = Math.max(0, 1 - Math.min(1, Math.abs(x) / w) ** SQUARE) ** (1 / SQUARE);
  return v3(x, y, z + (back ? 1 : -1) * (d * k + out));
}

const band = (points: V[], w: number, d = 0.009): THREE.BufferGeometry => sweep(points.map((p) => [p, w, d] as Ring), 6, X, [0.2, 0.2], 3);

/** Surcoat, belt, sword and the mail at his neck, in their own space: the hips at 0, square on to -Z. */
function surcoat(long: number): THREE.BufferGeometry[] {
  const hem = -0.4 * long;
  return [
    // Loose over his chest, gathered in by the belt, and falling in folds from there.
    drape([...CHEST].reverse().map(([y, w, d, z]) => [y, w, d, z, 0.034 * THREE.MathUtils.smoothstep(0.46 - y, 0, 0.3)]), 10, 0, SQUARE),
    drape([[0.045, 0.176, 0.128, 0, 0.03], [0.01, 0.198, 0.148, 0, 0.055], [hem * 0.25, 0.216, 0.174, 0, 0.085], [hem * 0.6, 0.242, 0.224, 0, 0.12], [hem, 0.262, 0.274, 0, 0.15]], 10),
    // The belt, buckled, with its end hanging down.
    sweep([[v3(0, 0.022, 0), 0.196, 0.146], [v3(0, 0.07, 0), 0.195, 0.145]], 16, X, [0, 0], SQUARE),
    ...detail(() => [
      pad(0.06, 0.062, 0.022, 0.02, 0.046, -0.15),
      band([v3(0.045, 0.03, -0.152), v3(0.062, -0.05, -0.172), v3(0.064, -0.16, -0.2)], 0.018, 0.007),
      // A cross on his chest.
      band([onChest(0, 0.16), onChest(0, 0.28), onChest(0, 0.4), onChest(0, 0.485)], 0.026),
      sweep([[onChest(-0.13, 0.37), 0.026, 0.009], [onChest(-0.06, 0.37), 0.026, 0.009], [onChest(0.06, 0.37), 0.026, 0.009], [onChest(0.13, 0.37), 0.026, 0.009]], 6, v3(0, 1, 0), [0.2, 0.2], 3),
    ]),
    // The sword: scabbard hanging back from his left hip, guard, grip and a wheel pommel.
    ...bent([
      sweep([[v3(0, 0.0, 0), 0.034, 0.016], [v3(0, -0.4, 0), 0.028, 0.014], [v3(0, -0.62, 0), 0.014, 0.01]], 7, v3(0, 0, 1), [0, 1]),
      sweep([[v3(0, 0.014, -0.11), 0.014], [v3(0, 0.022, 0), 0.019], [v3(0, 0.014, 0.11), 0.014]], 6, X),
      sweep([[v3(0, 0.03, 0), 0.017], [v3(0, 0.13, 0), 0.015]], 6),
      new THREE.CylinderGeometry(0.036, 0.036, 0.024, 10).rotateZ(Math.PI / 2).translate(0, 0.16, 0),
    ], (p) => p.clone().applyAxisAngle(X, -0.6).applyAxisAngle(v3(0, 0, 1), -0.12).add(v3(-0.235, 0.05, -0.05))),
  ];
}

/** The mail hood's cape: over the shoulders, and up under the helm. */
const cape = (): THREE.BufferGeometry[] => [
  sweep([[v3(0, 0.44, 0.0), 0.225, 0.156], [v3(0, 0.475, 0.0), 0.222, 0.152], [v3(0, 0.51, 0.002), 0.196, 0.14], [v3(0, 0.55, 0.006), 0.15, 0.122], [v3(0, 0.59, 0.006), 0.11, 0.108], [v3(0, 0.66, 0.004), 0.1, 0.104]], 16, X, [0.05, 0], 2.3),
];

/** A heater shield on his back, curved round him, with a raised edge, a cross and a boss. */
function shield(): THREE.BufferGeometry[] {
  const tall = 0.58;
  const wide = 0.225;
  const z = (x: number) => 0.225 - x * x * 1.35;
  const half = (t: number) => (t < 0.35 ? wide : wide * Math.sqrt(Math.max(0, 1 - ((t - 0.35) / 0.65) ** 2.2)));
  const y = (t: number) => 0.57 - t * tall;
  const pos: number[] = [];
  const index: number[] = [];
  const NX = 6;
  const NY = 8;
  for (const thick of [0.026, 0]) for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
    const x = ((i / NX) * 2 - 1) * Math.max(0.004, half(j / NY));
    pos.push(x, y(j / NY), z(x) + thick);
  }
  const row = NX + 1;
  const back = row * (NY + 1);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const a = j * row + i;
    index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    index.push(back + a, back + a + 1, back + a + row, back + a + 1, back + a + row + 1, back + a + row);
  }
  const rim = (k: number, way: number) => {
    const at = (t: number) => v3(way * half(t), y(t), z(half(t)) + 0.018);
    return sweep(Array.from({ length: k + 1 }, (_, i) => [at(i / k), 0.014, 0.017] as Ring), 5, v3(1, 0, 0), [0.3, 0.3]);
  };
  const lean = (g: THREE.BufferGeometry) => g.rotateX(0.05);
  return [
    shape(pos, index),
    rim(9, 1), rim(9, -1),
    sweep([-1, -0.5, 0, 0.5, 1].map((k) => [v3(k * wide, 0.57, z(k * wide) + 0.018), 0.017, 0.014] as Ring), 5, v3(0, 0, 1), [0.3, 0.3]),
    ...detail(() => [
      sweep([0.05, 0.4, 0.75, 0.93].map((t) => [v3(0, y(t), z(0) + 0.026), 0.028, 0.011] as Ring), 6, X, [0.2, 0.2], 3),
      sweep([-0.95, -0.5, 0, 0.5, 0.95].map((k) => [v3(k * wide, y(0.36), z(k * wide) + 0.026), 0.028, 0.011] as Ring), 6, v3(0, 1, 0), [0.2, 0.2], 3),
      ball(0.05, v3(0, y(0.36), z(0) + 0.03), 1, 1, 0.75, 9),
      band([onChest(-0.13, 0.5, false, 0.006), onChest(-0.02, 0.36, false, 0.007), onChest(0.1, 0.2, false, 0.006), onChest(0.17, 0.1, false, 0.004)], 0.02, 0.007), // the strap it hangs by
    ]),
  ].map(lean);
}

/** The archer's quiver, on his right hip, full of arrows. */
function quiver(): THREE.BufferGeometry[] {
  const tip = (g: THREE.BufferGeometry[]) => bent(g, (p) => p.clone().applyAxisAngle(X, 0.35).applyAxisAngle(v3(0, 0, 1), 0.1).add(v3(0.24, 0.02, 0.06)));
  return tip([
    sweep([[v3(0, -0.36, 0), 0.036, 0.046], [v3(0, 0.0, 0), 0.05, 0.062], [v3(0, 0.12, 0), 0.054, 0.066]], 9, X, [0.4, 0]),
    ...detail(() => [
      new THREE.TorusGeometry(0.058, 0.011, 4, 12).rotateX(Math.PI / 2).translate(0, 0.115, 0),
      new THREE.TorusGeometry(0.048, 0.009, 4, 12).rotateX(Math.PI / 2).translate(0, -0.1, 0),
    ]),
    ...[[-0.02, 0.02], [0.022, 0.025], [0, -0.03], [-0.024, -0.02], [0.026, -0.014]].flatMap(([x, z], i) => [
      limb(v3(x * 0.8, 0.05, z * 0.8), v3(x * 1.5, 0.25 + (i % 3) * 0.02, z * 1.5), 0.0065, 1),
      ...detail(() => [0, 1.05, 2.1].map((a) => pad(0.032, 0.075, 0.005, 0, 0, 0, 0, a).translate(x * 1.45, 0.215 + (i % 3) * 0.02, z * 1.45))),
    ]),
  ]);
}

// ---------- heads ----------

/** A great helm: a flat-topped steel pot, riveted, with a cross on its face that has the slits for his eyes in it. */
export function greatHelm(): THREE.BufferGeometry[] {
  const rings: Ring[] = [
    [v3(0, -0.175, -0.004), 0.112, 0.132], [v3(0, -0.12, -0.004), 0.124, 0.146], [v3(0, -0.02, 0), 0.129, 0.15], [v3(0, 0.05, 0), 0.128, 0.149],
    [v3(0, 0.128, 0.004), 0.113, 0.132], [v3(0, 0.143, 0.004), 0.104, 0.122],
  ];
  const at = (a: number, y: number, out = 0) => {
    let i = 0;
    while (i < rings.length - 2 && y > rings[i + 1][0].y) i++;
    const t = THREE.MathUtils.clamp((y - rings[i][0].y) / (rings[i + 1][0].y - rings[i][0].y), 0, 1);
    const w = THREE.MathUtils.lerp(rings[i][1], rings[i + 1][1], t) + out;
    const d = THREE.MathUtils.lerp(rings[i][2]!, rings[i + 1][2]!, t) + out;
    return v3(Math.sin(a) * w, y, -Math.cos(a) * d + THREE.MathUtils.lerp(rings[i][0].z, rings[i + 1][0].z, t));
  };
  const round = (y: number, from: number, to: number, w: number, d: number, n = 8) =>
    sweep(Array.from({ length: n + 1 }, (_, i) => [at(from + ((to - from) * i) / n, y), w, d] as Ring), 5, v3(0, 1, 0), [0.2, 0.2], 3);
  return [
    sweep(rings, 18, X, [0, 0.12]),
    // Above and below the slits, and down his nose.
    round(0.048, -1.25, 1.25, 0.019, 0.013),
    round(-0.012, -1.25, 1.25, 0.017, 0.012),
    sweep([[at(0, 0.125, 0.002), 0.016, 0.009], [at(0, 0.03, 0.006), 0.018, 0.013], [at(0, -0.05, 0.004), 0.02, 0.012], [at(0, -0.165, 0.002), 0.018, 0.009]], 6, X, [0.2, 0.2], 3),
    ...detail(() => [
      // A rolled edge at the bottom and round the crown, the seam at each side, holes to breathe through, and rivets.
      new THREE.TorusGeometry(1, 0.075, 4, 20).rotateX(Math.PI / 2).scale(0.113, 0.1, 0.133).translate(0, -0.174, -0.004),
      new THREE.TorusGeometry(1, 0.06, 4, 20).rotateX(Math.PI / 2).scale(0.114, 0.1, 0.133).translate(0, 0.13, 0.004),
      ...[-1.62, 1.62].map((a) => sweep([[at(a, 0.12), 0.006, 0.014], [at(a, 0, 0.001), 0.006, 0.016], [at(a, -0.165), 0.006, 0.014]], 5, X, [0.2, 0.2])),
      ...[-1, 1].flatMap((s) => [[0.34, -0.065], [0.54, -0.065], [0.74, -0.065], [0.42, -0.1], [0.62, -0.1], [0.5, -0.135]].map(([a, y]) => {
        const p = at(s * a, y, 0.001);
        return new THREE.TorusGeometry(0.0095, 0.004, 3, 7).rotateY(Math.PI - s * a).translate(p.x, p.y, p.z);
      })),
      ...[-2.6, -2.1, -1.0, -0.6, 0.6, 1.0, 2.1, 2.6, 3.14].map((a) => {
        const p = at(a, 0.104, 0.002);
        return ball(0.009, p, 1, 1, 1, 5);
      }),
    ]),
  ];
}

/** A face in a hood of mail, under a kettle hat with a wide brim. */
export function kettleHat(): THREE.BufferGeometry[] {
  const hood: Ring[] = [[v3(0, -0.2, 0.018), 0.098, 0.1], [v3(0, -0.13, 0.008), 0.106, 0.118], [v3(0, -0.04, 0.014), 0.118, 0.128], [v3(0, 0.04, 0.012), 0.12, 0.134]];
  return [
    sweep(hood, 14, X, [0, 0.2]),
    // His face, let into the front of it.
    sweep([[v3(0, -0.128, -0.082), 0.03, 0.026], [v3(0, -0.09, -0.086), 0.062, 0.044], [v3(0, -0.03, -0.086), 0.074, 0.05], [v3(0, 0.035, -0.08), 0.074, 0.05]], 9, X, [0.4, 0.2]),
    ...detail(() => [
      sweep([[v3(0, 0.0, -0.13), 0.011, 0.012], [v3(0, -0.038, -0.146), 0.015, 0.018], [v3(0, -0.05, -0.138), 0.02, 0.016]], 6),
      pad(0.05, 0.012, 0.014, 0, -0.082, -0.128),
      pad(0.12, 0.02, 0.026, 0, 0.012, -0.124),
    ]),
    // The hat: a riveted crown with a ridge, and the brim turned down all round.
    sweep([[v3(0, 0.034, 0.006), 0.238, 0.258], [v3(0, 0.044, 0.006), 0.234, 0.254], [v3(0, 0.068, 0.006), 0.168, 0.188], [v3(0, 0.084, 0.006), 0.146, 0.166], [v3(0, 0.14, 0.006), 0.13, 0.15], [v3(0, 0.186, 0.006), 0.086, 0.104]], 18, X, [0, 0.35]),
    ...detail(() => [
      new THREE.TorusGeometry(1, 0.045, 4, 22).rotateX(Math.PI / 2).scale(0.236, 0.16, 0.256).translate(0, 0.038, 0.006),
      new THREE.TorusGeometry(1, 0.045, 4, 20).rotateX(Math.PI / 2).scale(0.147, 0.14, 0.167).translate(0, 0.088, 0.006),
      sweep([[v3(0, 0.09, -0.158), 0.01, 0.009], [v3(0, 0.168, -0.112), 0.01, 0.009], [v3(0, 0.21, 0.006), 0.01, 0.009], [v3(0, 0.168, 0.124), 0.01, 0.009], [v3(0, 0.09, 0.17), 0.01, 0.009]], 5, X),
    ]),
  ];
}

// ---------- weapons ----------

/** A crossbow, its trigger at the origin, pointing -Z: a shaped tiller, a steel bow bent back by its string, a bolt in the groove and a stirrup. */
function crossbow(): THREE.BufferGeometry[] {
  const tip = (s: number) => v3(s * 0.4, 0.012, -0.34);
  const prod = [-1, -0.8, -0.5, -0.2, 0, 0.2, 0.5, 0.8, 1].map((k) => [v3(k * 0.4, 0.012, -0.52 + 0.18 * Math.abs(k) ** 1.8), 0.026 - 0.012 * Math.abs(k), 0.013 - 0.004 * Math.abs(k)] as Ring);
  const nut = v3(0, 0.042, -0.05);
  return [
    cutout([[0.36, 0.024], [0.355, -0.072], [0.3, -0.082], [0.12, -0.046], [0.0, -0.05], [-0.3, -0.034], [-0.58, -0.022], [-0.585, 0.026], [-0.05, 0.034], [0.06, 0.03], [0.2, 0.012]], 0.056, 0.011),
    sweep(prod, 7, v3(0, 1, 0), [0.6, 0.6]),
    ...[-1, 1].map((s) => limb(tip(s), nut, 0.0065, 1)),
    limb(v3(0, 0.05, -0.02), v3(0, 0.05, -0.56), 0.0095, 1),
    new THREE.ConeGeometry(0.02, 0.07, 6).rotateX(-Math.PI / 2).translate(0, 0.05, -0.6),
    ...detail(() => [
      new THREE.CylinderGeometry(0.024, 0.024, 0.036, 9).rotateZ(Math.PI / 2).translate(0, 0.03, -0.045),
      ...[-0.018, 0.018].map((x) => pad(0.004, 0.026, 0.09, x, 0.054, -0.08, 0, x * 6)),
      sweep([[v3(0, -0.04, -0.03), 0.009], [v3(0, -0.085, 0.04), 0.009], [v3(0, -0.1, 0.17), 0.008]], 5), // trigger lever
      new THREE.TorusGeometry(0.055, 0.0095, 5, 12).rotateX(Math.PI / 2).scale(1, 1, 1.25).translate(0, 0.004, -0.645),
      // Cord lashing the bow on.
      ...[-0.025, 0.0, 0.025].map((z) => new THREE.TorusGeometry(0.044, 0.007, 4, 9).scale(0.85, 0.9, 1).translate(0, 0.004, -0.52 + z)),
    ]),
  ];
}

const AIM_X = 0.118;
const AIM_Y = 0.555;

function crossbowArms(hips: V, R: V, L: V): THREE.BufferGeometry[] {
  const v = (x: number, y: number, z: number) => v3(x, hips.y + y, hips.z + z);
  return [
    ...laid(crossbow(), v(AIM_X, AIM_Y - 0.03, -0.2), v3(0, 0, -1)),
    ...mailArm(R, v(0.4, 0.38, -0.1), v(AIM_X + 0.012, AIM_Y - 0.1, -0.13), v3(0, 0.5, -1)),
    ...mailArm(L, v(-0.09, 0.27, -0.36), v(AIM_X - 0.012, AIM_Y - 0.105, -0.52), v3(0.2, 0, -1)),
  ];
}

/** Both arms thrown up, empty hands open: "we surrender!" */
function handsUp(hips: V, R: V, L: V): THREE.BufferGeometry[] {
  return [R, L].flatMap((shoulder, i) => {
    const s = i ? -1 : 1;
    const elbow = v3(s * 0.42, hips.y + 0.76, hips.z - 0.07);
    const hand = v3(s * (0.36 + i * 0.02), hips.y + 1.06 - i * 0.03, hips.z - 0.12);
    const wrist = hand.clone().lerp(elbow, 0.12);
    return [
      ball(0.09, shoulder, 1, 1, 1, 9), mail(shoulder, elbow, wrist, 0.076, 0.063, 0.05),
      sweep([[hand.clone().lerp(elbow, 0.42), 0.068], [hand.clone().lerp(elbow, 0.36), 0.066], [hand.clone().lerp(elbow, 0.1), 0.04]], 9, X, [0.05, 0.1]),
      ...openHand(hand, elbow),
    ];
  });
}

/** A longbow drawn to his cheek and aimed up at the sky, for shooting at choppers (the arrows are on fire once they're away). */
function longbowArms(hips: V, R: V, L: V): THREE.BufferGeometry[] {
  const v = (x: number, y: number, z: number) => v3(x, hips.y + y, hips.z + z);
  const d = v3(0, Math.sin(AA_AIM_PITCH), -Math.cos(AA_AIM_PITCH)); // along the arrow
  const n = v3(0, Math.cos(AA_AIM_PITCH), Math.sin(AA_AIM_PITCH)); // up the bow
  const nock = v(0.075, 0.63, -0.1);
  const grip = nock.clone().addScaledVector(d, 0.6).add(v3(-0.1, 0, 0));
  const on = (k: number) => grip.clone().addScaledVector(n, k * 0.76).addScaledVector(d, -0.34 * Math.abs(k) ** 1.9);
  const bow = [-1, -0.85, -0.6, -0.35, -0.12, 0, 0.12, 0.35, 0.6, 0.85, 1].map((k) => [on(k), 0.023 - 0.011 * Math.abs(k), 0.026 - 0.013 * Math.abs(k)] as Ring);
  const point = grip.clone().addScaledVector(d, 0.14).add(v3(0.028, 0, 0));
  return [
    sweep(bow, 7, X, [0.8, 0.8]),
    ...[-1, 1].map((k) => limb(on(k), nock, 0.006, 1)),
    limb(nock, point, 0.009, 1),
    ...detail(() => [
      sweep([[on(-0.1), 0.03, 0.033], [on(0.1), 0.03, 0.033]], 7, X, [0.2, 0.2]),
      ...[0.4, 1.5, 2.6].map((a) => pad(0.05, 0.004, 0.11, 0, 0, 0, 0, 0, a).rotateX(AA_AIM_PITCH).translate(nock.x - 0.012, nock.y + 0.045, nock.z - 0.08)),
    ]),
    new THREE.ConeGeometry(0.026, 0.09, 6).rotateX(AA_AIM_PITCH - Math.PI / 2).translate(point.x, point.y + 0.018, point.z - 0.036),
    ...mailArm(L, L.clone().lerp(grip, 0.5).add(v3(-0.05, -0.04, 0)), grip, n),
    ...mailArm(R, v(0.4, 0.6, 0.16), nock, n),
  ];
}

// ---------- putting him together ----------

export type KnightArms = 'crossbow' | 'longbow' | 'handsUp';

function upper(kind: KnightArms, s: Stance): THREE.BufferGeometry[] {
  const pose = posture(s);
  const R = pose(SHOULDER);
  const L = pose(v3(-SHOULDER.x, SHOULDER.y, SHOULDER.z));
  const archer = kind === 'longbow';
  const low = s.hips.y < 0.8;
  const trunk = [...surcoat(low ? 0.62 : archer ? 0.72 : 1), ...cape(), ...(archer ? quiver() : shield())];
  const at = headAt(s);
  return [
    ...bent(trunk, pose),
    ...(kind === 'crossbow' ? crossbowArms : archer ? longbowArms : handsUp)(s.hips, R, L),
    ...(archer ? kettleHat() : greatHelm()).map((g) => g.applyMatrix4(at)),
  ];
}

/** On his feet, shooting: a crossbow levelled, or a longbow drawn at the sky. Or with his hands up, and his crossbow on the ground beside him. */
export function standingKnight(kind: KnightArms = 'crossbow'): THREE.BufferGeometry {
  const hips = v3(0, HIPS[0], 0);
  const y = hips.y - 0.05;
  const up = kind === 'handsUp';
  const front = up ? v3(-0.14, 0.13, -0.1) : v3(-0.13, 0.13, -0.25);
  const back = up ? v3(0.14, 0.13, 0.05) : v3(0.15, 0.13, 0.23);
  const stance: Stance = { hips };
  if (kind === 'crossbow') Object.assign(stance, { twist: 0.5, lean: 0.06, tilt: 0.1, look: -0.04 });
  else if (kind === 'longbow') Object.assign(stance, { twist: 0.85, lean: -0.13, look: 0.06, tilt: 0.06 });
  else Object.assign(stance, { lean: -0.03, look: 0.12 });
  return cast([
    stand(up ? 0.34 : 0.31, up ? 0.4 : 0.47),
    ...mailLeg(v3(-0.095, y, -0.01), up ? v3(-0.125, 0.54, -0.11) : v3(-0.13, 0.54, -0.2), front, 0.1),
    ...mailLeg(v3(0.095, y, 0.01), up ? v3(0.125, 0.54, 0.0) : v3(0.14, 0.53, 0.09), back, up ? -0.35 : -0.62),
    ...upper(kind, stance),
    ...(up ? crossbow().map((g) => g.rotateZ(1.45).rotateY(0.6).translate(0.62, 0.09, -0.06)) : []),
  ], stance);
}

/** Down on one knee with his crossbow. */
export function kneelingKnight(): THREE.BufferGeometry {
  const hips = v3(0, HIPS[1], 0);
  const stance: Stance = { hips, twist: 0.5, lean: 0.06, tilt: 0.1, look: -0.04 };
  return cast([
    stand(0.32, 0.55, 0.06),
    ...mailLeg(v3(-0.095, hips.y - 0.05, 0), v3(-0.14, 0.55, -0.34), v3(-0.13, 0.13, -0.31), 0.08),
    ...mailLeg(v3(0.095, hips.y - 0.05, 0.04), v3(0.15, 0.13, 0.03), v3(0.16, 0.19, 0.47), 0, 1.15),
    ...upper('crossbow', stance),
  ], stance);
}

/**
 * One of the two gunners who wheel a cannon about, leaning into the push with both hands on the
 * trail (which is at y 0.95, 0.62 m in front of him): his padded coat and legs, and separately the
 * tabard and hat that are in his army's colour. `step` 1 or -1 is which foot's forward.
 */
export function gunner(step: number): { body: THREE.BufferGeometry[]; kit: THREE.BufferGeometry[]; head: THREE.Matrix4 } {
  const hips = v3(0, 0.92, 0);
  const stance: Stance = { hips, lean: 0.42, tilt: 0 };
  const pose = posture(stance);
  const body: THREE.BufferGeometry[] = [];
  const [fore, aft] = step > 0 ? [-1, 1] : [1, -1];
  body.push(
    ...mailLeg(v3(fore * 0.1, 0.87, -0.02), v3(fore * 0.125, 0.55, -0.28), v3(fore * 0.13, 0.13, -0.24), 0.05 * fore),
    ...mailLeg(v3(aft * 0.1, 0.87, 0.02), v3(aft * 0.12, 0.47, 0.16), v3(aft * 0.13, 0.22, 0.5), 0, 0.75),
    ...bent([...cape(), drape([[0.04, 0.186, 0.138, 0, 0], [-0.08, 0.218, 0.176, 0, 0.03], [-0.24, 0.25, 0.226, 0, 0.06]], 12)], pose),
  );
  for (const s of [-1, 1]) {
    const shoulder = pose(v3(s * SHOULDER.x, SHOULDER.y, SHOULDER.z));
    const hand = v3(s * 0.22, 0.95, -0.62);
    body.push(...mailArm(shoulder, shoulder.clone().lerp(hand, 0.5).add(v3(s * 0.12, -0.07, 0.06)), hand, X));
  }
  const at = headAt(stance);
  const [hood, face, ...rest] = kettleHat().map((g) => g.applyMatrix4(at));
  const features = rest.length > 1 ? rest.splice(0, 3) : [];
  body.push(hood, face, ...features);
  const kit = [
    ...bent([
      drape([...CHEST].reverse().map(([y, w, d, z]) => [y, w * 0.99, d * 1.04, z, 0.034 * THREE.MathUtils.smoothstep(0.46 - y, 0, 0.3)]), 10, 0, SQUARE),
      drape([[0.05, 0.18, 0.132, 0, 0.03], [-0.06, 0.206, 0.166, 0, 0.07], [-0.3, 0.232, 0.25, 0, 0.13]], 10),
      sweep([[v3(0, 0.022, 0), 0.194, 0.148], [v3(0, 0.07, 0), 0.193, 0.147]], 16, X, [0, 0], SQUARE),
    ], pose),
    ...rest,
  ];
  return { body, kit, head: at };
}
