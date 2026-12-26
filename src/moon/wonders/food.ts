import * as THREE from 'three';
import { CARRY_CRATE_AT } from '../../entities/Soldier';
import { ARMY_GREEN, ARMY_RED, ARMY_TAN, ARMY_BLUE } from '../../utils/plastic';
import { P, v3, box, ball, cyl, guy, put, built, felt, panel, signTexture, signboard, alien, fishbowl, ufo, twinkle, checkTexture, greeter } from './kit';
import { cheeseWedge, cracker, jamJar, sandwich, toasterBody } from './models';
import { cord, upright } from '../../utils/shapes';
import { iceVan } from './vehicles';
import type { WonderTools, WonderAnim } from './types';

const CHEESE = 0xf6c93c;
const HOLE = 0xe2a826;

/** A mouse about a metre long in a fishbowl helmet, nose toward -Z. */
function mouse(): THREE.Group {
  return built((p) => {
    const fur = P(0x9a98a0);
    const pink = P(0xf2a0b4);
    p.add(ball(0.42, 14, 10), fur, 0, 0.42, 0.1, 0, 0, 0, 0.8, 0.75, 1.15);
    p.add(ball(0.27, 14, 10), fur, 0, 0.62, -0.42);
    p.add(ball(0.06, 8, 6), pink, 0, 0.6, -0.69);
    for (const s of [-1, 1]) {
      p.add(cyl(0.2, 0.2, 0.04, 14), fur, s * 0.2, 0.86, -0.4, Math.PI / 2, 0, s * 0.3);
      p.add(cyl(0.13, 0.13, 0.05, 12), pink, s * 0.2, 0.86, -0.39, Math.PI / 2, 0, s * 0.3);
      p.add(ball(0.04, 6, 5), P(0x15161a), s * 0.1, 0.7, -0.64);
    }
    // A long tail curling up behind.
    let prev = v3(0, 0.3, 0.55);
    for (let i = 1; i <= 6; i++) {
      const next = v3(Math.sin(i * 0.7) * 0.25, 0.3 + i * 0.12, 0.55 + i * 0.16);
      p.beam(prev, next, 0.05, pink, true);
      prev = next;
    }
    fishbowl(p, 0, 0.66, -0.42, 0.42);
  });
}

/** The Moon really is made of cheese: a wedge the size of a house, with mice in space helmets nibbling it. */
export function cheese(g: THREE.Group, tools: WonderTools): WonderAnim {
  const rng = tools.rng;
  g.add(
    built((p) => {
      cheeseWedge(p);
      // Crumbs, where the mice have been.
      for (let i = 0; i < 26; i++) {
        const s = 0.2 + rng() * 0.6;
        p.add(box(s, s * (0.5 + rng() * 0.4), s * (0.6 + rng() * 0.5)), P(i % 3 ? CHEESE : HOLE), (rng() - 0.5) * 15, s * 0.3, -3 + rng() * 14, (rng() - 0.5) * 0.7, rng() * 3, (rng() - 0.5) * 0.7);
      }
      // A cracker leaning on the back, as big as a door, and another lying about.
      cracker(p, -2.6, 1.48, -5.35, 1.3, 0.15, 0);
      cracker(p, 7.4, 0.02, -2.4, 0.03, 0.5, 0);
    }),
  );
  for (const [x, z, r] of [[0, -2, 4.5], [0, 3, 3], [0, 7, 1.5]]) tools.solid(x, z, r, 6);
  const mice = [put(g, mouse(), -1.2, 6.05, 1.5, 0.4), put(g, mouse(), 1.8, 6.05, -1, -0.6), put(g, mouse(), 0.2, 6.05, -3.2, 3), put(g, mouse(), 5, 0, 7, -2.2)];
  const fan = put(g, guy(ARMY_GREEN, 'point'), 7, 0, 7.5, Math.PI * 0.75);
  fan.scale.setScalar(1.1);
  put(g, signboard(['THE MOON:', '100% CHEESE'], 4, 1.6, { bg: '#ffe9a0' }), -8, 0, 7, 0.4);
  const hello = greeter(36, ['SQUEAK! (THIS IS OUR CHEESE)', 'SQUEAK SQUEAK!']);
  return (ctx) => {
    mice.forEach((m, i) => {
      const nibble = Math.max(0, Math.sin(ctx.t * 9 + i * 2));
      m.rotation.x = -0.25 * nibble;
      m.position.y = (i < 3 ? 6.05 : 0) + 0.08 * nibble;
    });
    hello(ctx);
  };
}

/** A toaster as big as a house that pops its toast up so high it takes ages to come down. */
export function toaster(g: THREE.Group, tools: WonderTools): WonderAnim {
  g.add(built(toasterBody));
  tools.solid(-2.5, 0, 3.4, 6);
  tools.solid(2.5, 0, 3.4, 6);
  const toast = [-2.1, 2.1].map((x) =>
    put(
      g,
      built((p) => {
        // A slice: brown crust, toasted middle, and butter melting down it.
        const loaf = (w: number, h: number) => {
          const s = new THREE.Shape();
          s.moveTo(-w, -h);
          s.lineTo(-w, h * 0.35);
          s.bezierCurveTo(-w * 1.14, h * 1.02, -w * 0.5, h * 1.06, 0, h);
          s.bezierCurveTo(w * 0.5, h * 1.06, w * 1.14, h * 1.02, w, h * 0.35);
          s.lineTo(w, -h);
          s.closePath();
          return s;
        };
        p.add(upright(loaf(1.7, 1.85), 0.66, 0.16).translate(0, -0.33, 0).rotateX(Math.PI / 2), P(0x8a5426));
        p.add(upright(loaf(1.48, 1.62), 0.74, 0.05).translate(0, -0.37, 0).rotateX(Math.PI / 2), felt(0xd89a4e));
        p.add(box(1.0, 0.85, 0.2), P(0xfff0a0), 0.25, 0.35, 0.45, 0, 0, 0.2);
        p.add(ball(0.55), P(0xffe27a), 0.05, 0, 0.36, 0, 0, 0, 1.1, 1.5, 0.12);
      }),
      x,
      4.4,
      0,
    ),
  );
  // Hungry army men holding out plates.
  [ARMY_RED, ARMY_TAN, ARMY_BLUE].forEach((c, i) => {
    const man = put(g, guy(c, 'carry'), -4 + i * 4, 0, 7.5 + (i % 2), Math.PI + (i - 1) * 0.3);
    const plate = new THREE.Mesh(cyl(0.45, 0.35, 0.06, 18), P(0xf2eee2));
    plate.position.copy(CARRY_CRATE_AT).setY(CARRY_CRATE_AT.y - 0.2);
    man.add(plate);
  });
  put(g, signboard(['TOAST TAKES', 'A WHILE', 'UP HERE'], 3, 1.8, { bg: '#fff6d8' }), 8.5, 0, 6, -0.5);
  let phase = 2;
  let up = false;
  const hello = greeter(34, 'POP!… (wait for it…)');
  return (ctx) => {
    phase += ctx.dt;
    const POP = 7.5;
    const flight = 7;
    if (phase > POP + flight) {
      phase = 0;
      up = false;
    }
    if (!up && phase > POP) {
      up = true;
      if (ctx.dist < 120) ctx.sound('thud', 0.7, 1.7);
      ctx.dust(v3(0, 5.8, 0), 6, 2);
    }
    const f = up ? phase - POP : 0;
    const y = up ? 4.4 + 9 * f - 0.5 * 2.5 * f * f : 4.4;
    toast.forEach((t, i) => {
      t.position.y = Math.max(4.4, y + i * 0.3);
      t.rotation.x = up && y > 4.5 ? f * (i ? 0.9 : -0.7) : 0;
    });
    hello(ctx);
  };
}

/** The great jam sandwich: every shot of the jam cannon had to come from somewhere. */
export function jamSandwich(g: THREE.Group, tools: WonderTools): WonderAnim {
  g.add(
    built((p) => {
      sandwich(p);
      jamJar(p, -8, 0, -2);
      // The knife, left balanced on the crust: a blade with a rounded end, and jam on it.
      const at = new THREE.Matrix4().compose(v3(2.2, 4.32, -6.2), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.05, 0.6, 0)), v3(1, 1, 1));
      const blade = new THREE.Shape();
      blade.moveTo(-0.32, 0);
      blade.lineTo(-0.36, 5.4);
      blade.quadraticCurveTo(-0.2, 6.3, 0.34, 6.2);
      blade.lineTo(0.32, 0);
      blade.closePath();
      p.addMatrix(upright(blade, 0.12, 0.04).rotateY(Math.PI).translate(0, 0, -0.2), P(0xdfe4ea), at);
      p.addMatrix(ball(0.4).scale(0.8, 0.3, 2.2).translate(0, 0.14, 4.9), P(0xc8142e), at);
      p.addMatrix(new THREE.CapsuleGeometry(0.36, 2.6, 8, 20).rotateX(Math.PI / 2).scale(1, 0.62, 1).translate(0, 0.05, -1.8), P(0x7a4a24), at);
      for (const z of [-1, -2.6]) p.addMatrix(ball(0.1).translate(0, 0.27, z), P(0xdfe4ea), at);
    }),
  );
  // The label, wrapped round the jar.
  const label = new THREE.Mesh(new THREE.CylinderGeometry(1.88, 1.88, 1.7, 32, 1, true, -0.75, 1.5), new THREE.MeshStandardMaterial({ map: signTexture(['STRAWBERRY', 'JAM'], 2.8, 1.7, { bg: '#fbf4e2', fg: '#c81e36', border: '#c81e36' }), roughness: 0.7 }));
  put(g, label, -8, 2.45, -2);
  tools.solid(0, 0, 5.6, 4.2);
  tools.solid(-8, -2, 2, 5);
  // Army men on top, spreading and cheering; one stuck fast in the jam.
  const top = [put(g, guy(ARMY_GREEN, 'cheer'), -1.5, 4.1, 1, 0.5), put(g, guy(ARMY_RED, 'wave'), 2, 4.1, -1.5, -2.5)];
  const stuck = put(g, guy(ARMY_TAN, 'stand'), 6.5, 0.1, 4, -0.6);
  stuck.rotation.z = 0.25;
  put(g, signboard(['WHERE ALL', 'THE JAM', 'WENT'], 3, 1.8, { bg: '#ffd8de', fg: '#8a1024' }), -4, 0, 8.5, 0.3);
  const hello = greeter(36, ["I'M STUCK! …AND IT'S DELICIOUS", 'MMMM, STRAWBERRY'], '#ff6a8a');
  return (ctx) => {
    top.forEach((m, i) => (m.position.y = 4.1 + Math.abs(Math.sin(ctx.t * 2.2 + i * 1.7)) * 1.6));
    stuck.rotation.z = 0.25 + Math.sin(ctx.t * 5) * 0.08;
    hello(ctx);
  };
}

/** Mr Moonwhippy's ice cream van, with a queue of aliens and army men. */
export function iceCreamVan(g: THREE.Group, tools: WonderTools): WonderAnim {
  g.add(iceVan());
  const cone = built((p) => {
    p.add(new THREE.ConeGeometry(1.1, 3.2, 40).rotateX(Math.PI), P(0xdca052), 0, 1.6, 0);
    // The waffle: two sets of ridges winding round it.
    for (const way of [-1, 1]) for (let k = 0; k < 9; k++) {
      p.add(cord(Array.from({ length: 9 }, (_, i) => {
        const a = (k / 9) * Math.PI * 2 + way * i * 0.16;
        const r = (1.12 * i) / 8;
        return [Math.cos(a) * r, 0.02 + (3.16 * i) / 8, Math.sin(a) * r];
      }), 0.035, 16, 5), P(0xb87a34));
    }
    p.add(new THREE.TorusGeometry(1.1, 0.1, 10, 40).rotateX(Math.PI / 2), P(0xdca052), 0, 3.18, 0);
    // The ice cream, piped round and round to a point that's flopped over.
    p.add(cord(Array.from({ length: 56 }, (_, i) => {
      const t = i / 55;
      const a = t * Math.PI * 9;
      const r = 0.78 * (1 - t) ** 0.85;
      return [Math.cos(a) * r + (t > 0.93 ? (t - 0.93) * 4 : 0), 3.35 + t * 2.35, Math.sin(a) * r];
    }), 0.36, 220, 14), P(0xfdf8ee));
    p.add(new THREE.ConeGeometry(0.95, 2.1, 30), P(0xfdf8ee), 0, 4.3, 0);
    p.add(cyl(0.17, 0.17, 2.4, 18), P(0x6a3e1e), 0.62, 5.0, 0.2, 0, 0, -0.5);
    for (let i = 0; i < 26; i++) p.add(new THREE.CapsuleGeometry(0.04, 0.16, 3, 6), P([0xe8407a, 0x3a9ae8, 0xffd23a, 0x5ac04a][i % 4]), Math.cos(i * 2.4) * (1.1 - i * 0.026), 3.5 + i * 0.06, Math.sin(i * 2.4) * (1.1 - i * 0.026), i, i, 0);
  });
  put(g, cone, 0, 4.1, 1.5);
  // Its name along both sides, and what it sells.
  const name = signTexture(['MR MOONWHIPPY'], 3.1, 0.62, { bg: '#fdf3e3', fg: '#e8407a', border: '#fdf3e3' });
  for (const s of [-1, 1]) {
    put(g, panel(signTexture(['99 FLAVOURS (ALL MOON DUST)'], 4.6, 0.42, { bg: '#f58fb8', fg: '#ffffff', border: '#f58fb8' }), 4.6, 0.42), s * 2.115, 1.36, -1.0, (s * Math.PI) / 2);
    if (s < 0) put(g, panel(signTexture(['MR', 'MOONWHIPPY'], 5.6, 1.6, { bg: '#fdf3e3', fg: '#e8407a', border: '#fdf3e3' }), 5.6, 1.6), -2.075, 3.0, 0.6, -Math.PI / 2);
  }
  put(g, panel(name, 3.1, 0.62), 2.075, 3.95, 0.6, Math.PI / 2);
  put(g, panel(name, 3.1, 0.62), 0, 3.6, 4.31, 0);
  tools.solid(0, -1, 3.5, 5);
  tools.solid(0, 3, 3, 5);
  // The queue, out from the hatch.
  const queue: THREE.Object3D[] = [];
  for (let i = 0; i < 6; i++) {
    const who = i % 2 === 0 ? alien(i === 0 ? 'cheer' : 'stand', [0x8ee05a, 0x5ad0e0, 0xd08ef0][i % 3]) : guy([ARMY_GREEN, ARMY_RED, ARMY_BLUE][i % 3], 'stand');
    queue.push(put(g, who, 4.2 + i * 1.6, 0, 0.6 + Math.sin(i) * 0.4, -Math.PI / 2));
  }
  const hello = greeter(36, ['♪ DING-A-LING-A-LING ♪', 'ONE MOON DUST RIPPLE, PLEASE!'], '#ff9ad0');
  return (ctx) => {
    cone.rotation.y += ctx.dt * 0.8;
    queue.forEach((q, i) => (q.position.y = Math.max(0, Math.sin(ctx.t * 3 + i * 1.3)) * 0.35));
    if (hello(ctx)) {
      ctx.sound('uiConfirm', 0.6, 1.3);
    }
  };
}

/** A picnic with the neighbours: three aliens, one army man, sandwiches and a jelly that might be alive. */
export function alienPicnic(g: THREE.Group, tools: WonderTools): WonderAnim {
  const blanket = new THREE.Mesh(new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: checkTexture('#d83a3a', '#f4efe0'), roughness: 0.9 }));
  blanket.position.y = 0.08;
  blanket.receiveShadow = true;
  g.add(blanket);
  g.add(
    built((p) => {
      // The basket.
      const wicker = [felt(0xb9823f), felt(0x9c6a2e)];
      for (let r = 0; r < 6; r++) for (let k = 0; k < 20; k++) {
        // Woven: each strand goes over one stake and under the next.
        const a = (k / 20) * Math.PI * 2;
        const w = 1 + r * 0.02;
        const [x, z] = [Math.cos(a), Math.sin(a)].map((v) => Math.sign(v) * Math.abs(v) ** 0.55);
        p.add(box(0.36, 0.2, 0.09), wicker[(k + r) % 2], -2.6 + x * w, 0.22 + r * 0.19, -2.6 + z * 0.7 * w, 0, -Math.atan2(Math.sin(a) * 0.7, Math.cos(a)) + Math.PI / 2, 0);
      }
      p.add(box(1.86, 1.0, 1.26), wicker[1], -2.6, 0.66, -2.6);
      p.add(cord([[-3.5, 1.2, -2.6], [-3.35, 1.95, -2.6], [-2.6, 2.3, -2.6], [-1.85, 1.95, -2.6], [-1.7, 1.2, -2.6]], 0.08, 30, 8), wicker[0]);
      p.add(box(1.5, 0.16, 1.1), P(0xd83a3a), -2.5, 1.22, -2.6, 0, 0.2, 0.08);
      // Plates with sandwiches, cups, and a teapot.
      for (const [x, z] of [[-1.5, 1.2], [1.6, 1.4], [1.4, -1.6], [-1.2, -0.5]]) {
        p.add(cyl(0.5, 0.42, 0.06, 18), P(0xf2eee2), x, 0.14, z);
        p.add(new THREE.CylinderGeometry(0.42, 0.42, 0.22, 3), P(0xf3dfb0), x, 0.3, z, 0, x);
        p.add(new THREE.CylinderGeometry(0.43, 0.43, 0.06, 3), P(0x7ac24a), x, 0.3, z, 0, x);
      }
      p.add(ball(0.55, 16, 12), P(0x5ab4e8), 0.6, 0.6, 0.2);
      p.beam(v3(1.05, 0.6, 0.2), v3(1.5, 0.95, 0.2), 0.12, P(0x5ab4e8), true);
      p.add(new THREE.TorusGeometry(0.28, 0.06, 6, 12), P(0x5ab4e8), 0.05, 0.65, 0.2);
      for (const [x, z] of [[-0.4, 1.8], [2.1, 0.2]]) p.add(cyl(0.14, 0.11, 0.24, 10), P(0xf2eee2), x, 0.2, z);
    }),
  );
  // The jelly: a green wobbler with a cherry on top.
  const jelly = built((p) => {
    const pts = [v3(0, 0, 0), v3(0.75, 0, 0), v3(0.7, 0.35, 0), v3(0.62, 0.38, 0), v3(0.58, 0.75, 0), v3(0.48, 0.78, 0), v3(0.42, 1.05, 0), v3(0, 1.08, 0)].map((v) => new THREE.Vector2(v.x, v.y));
    p.add(new THREE.LatheGeometry(pts, 18), new THREE.MeshPhysicalMaterial({ color: 0x5ee03a, roughness: 0.1, clearcoat: 1, transparent: true, opacity: 0.85 }), 0, 0, 0);
    p.add(ball(0.16, 10, 8), P(0xd8102a), 0, 1.15, 0);
    for (const s of [-1, 1]) p.add(ball(0.06, 6, 5), P(0x101010), s * 0.18, 0.75, -0.52);
  });
  put(g, jelly, -0.4, 0.14, -1.4);
  const guests = [put(g, alien('sit'), 0, 0, 3, Math.PI), put(g, alien('wave', 0x5ad0e0), 3.2, 0, -0.5, -Math.PI / 2), put(g, alien('sit', 0xd08ef0), -0.5, 0, -3.4, 0.1)];
  put(g, guy(ARMY_GREEN, 'kneel'), -3.2, 0, 0.6, Math.PI / 2);
  const ship = ufo(0xb8c0cc);
  put(g, ship.group, 4, 0, -9.5, 0.3, 0.8);
  tools.solid(4, -9.5, 3.8, 5);
  tools.solid(-2.6, -2.6, 1, 1.4);
  const hello = greeter(30, ['GREETINGS, EARTHLING. JELLY?', 'TAKE ME TO YOUR SANDWICHES'], '#9bf07a');
  return (ctx) => {
    const w = Math.sin(ctx.t * 7) * 0.12 * (ctx.dist < 30 ? 1.6 : 1);
    jelly.scale.set(1 + w, 1 - w, 1 + w);
    jelly.rotation.z = w * 0.4;
    guests[1].rotation.z = Math.sin(ctx.t * 4) * 0.12;
    guests.forEach((a, i) => (a.position.y = i === 1 ? 0 : Math.max(0, Math.sin(ctx.t * 2 + i)) * 0.12));
    twinkle(ship.lights, ctx.t);
    hello(ctx);
  };
}

