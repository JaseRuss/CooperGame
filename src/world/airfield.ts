import * as THREE from 'three';
import { ironwork, masonry, sheeting, windowGlass } from '../look/aged';
import { litByNight, windowLight } from '../look/lights';
import { shopGlass } from '../look/shopfront';
import { windowPanes, type Glazing } from '../look/windows';
import { PartBuilder } from '../utils/modelKit';
import { plastic } from '../utils/plastic';
import { signLetters } from './letters';

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const TEAL = 0x1f8f94;
const RED = 0xd94141;

/** The terminal is this wide and deep; `tall` is as far up as it's solid. */
export const TERMINAL = { wide: 110, deep: 26, tall: 12 };

/**
 * The airport's terminal, as they built them in the 1960s: a long glass hall under a row of thin
 * concrete vaults that run on out over the front, carried by slender fins. It faces +Z and stands on y 0.
 */
export function terminal(): THREE.Group {
  const group = new THREE.Group();
  const p = new PartBuilder();
  const concrete = masonry(0xe9e2d1, 0);
  const frame = ironwork(0x2f3438, 0.05);
  const [half, front, spring] = [TERMINAL.wide / 2, TERMINAL.deep / 2, 8.6];
  const glassAt = front - 0.8;
  const vaults = 10;
  const bay = TERMINAL.wide / vaults;

  p.add(box(TERMINAL.wide - 0.2, spring, glassAt + front - 0.2), concrete, 0, spring / 2, (glassAt - front + 0.2) / 2);
  // The vaults: each a thin shell, with glass filling the end of it.
  const arch = new THREE.Shape();
  arch.absellipse(0, 0, bay / 2, 2.75, 0, Math.PI, false, 0);
  arch.absellipse(0, 0, bay / 2 - 0.3, 2.4, Math.PI, 0, true, 0);
  const shell = new THREE.ExtrudeGeometry(arch, { depth: TERMINAL.deep + 4.5, bevelEnabled: false, curveSegments: 22 });
  const end = new THREE.Shape();
  end.absellipse(0, 0, bay / 2 - 0.28, 2.42, 0, Math.PI, false, 0);
  const lunette = new THREE.ShapeGeometry(end, 22);
  const pane = windowGlass(0x22343c);
  for (let i = 0; i < vaults; i++) {
    const x = -half + (i + 0.5) * bay;
    p.add(shell, concrete, x, spring, -front - 0.4);
    p.add(lunette, pane, x, spring, glassAt + 0.02);
    p.add(lunette, concrete, x, spring, -front + 0.02, 0, Math.PI, 0);
    for (const s of [-2.7, 0, 2.7]) p.add(box(0.1, s ? 2.05 : 2.4, 0.12), frame, x + s, spring + (s ? 1.02 : 1.2), glassAt + 0.08);
  }
  // The fins that hold them up, spreading out under the overhang.
  const side = new THREE.Shape([[-1.6, 0], [0, 0], [0.45, 6], [1.3, 7.6], [3.4, spring], [3.4, spring + 0.25], [-1.6, spring + 0.25]].map(([x, y]) => new THREE.Vector2(x, y)));
  const fin = new THREE.ExtrudeGeometry(side, { depth: 0.7, bevelEnabled: false }).translate(0, 0, -0.35).rotateY(-Math.PI / 2);
  for (let i = 0; i <= vaults; i++) p.add(fin, concrete, -half + i * bay + (i === 0 ? 0.35 : i === vaults ? -0.35 : 0), 0, front);

  // Glass from the ground to the vaults, with two sets of doors in it.
  p.add(box(TERMINAL.wide - 0.6, 0.42, 0.5), concrete, 0, spring - 0.1, glassAt + 0.12);
  const doors = [2, 7];
  for (let i = 0; i < vaults; i++) {
    const mid = -half + (i + 0.5) * bay;
    const wide = bay - 0.7;
    for (const y of [3.05, 5.8]) p.add(box(wide, 0.1, 0.16), frame, mid, y, glassAt + 0.08);
    for (let k = 0; k <= 5; k++) p.add(box(0.1, spring - 0.3, 0.16), frame, mid - wide / 2 + (wide * k) / 5, (spring - 0.3) / 2, glassAt + 0.08);
    if (doors.includes(i)) {
      p.add(box(7.4, 0.5, 1.6), plastic(TEAL), mid, 3.25, front - 0.1);
      for (const s of [-1, 1]) p.add(box(0.36, 3, 1.5), plastic(TEAL), mid + s * 3.52, 1.5, front - 0.12);
      for (const s of [-1, 1]) for (const x of [0.06, 1.65]) p.add(box(0.12, 2.9, 0.12), frame, mid + s * x, 1.45, glassAt + 0.24);
    } else {
      p.add(box(wide, 0.36, 0.34), concrete, mid, 0.18, glassAt + 0.12);
    }
  }
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(TERMINAL.wide - 0.8, spring).translate(0, spring / 2, glassAt + 0.02),
    shopGlass({ half: half - 0.4, tall: spring, deep: 23, kind: 'hall', color: 0x1d4f7c }, glassAt + 0.02),
  );
  glass.receiveShadow = true;
  glass.userData.noSnow = true;
  group.add(glass);

  // The other sides: ribs of concrete with tall windows between them, and a way in from the road.
  const windows: Glazing[] = [];
  const wall = (count: number, long: number, place: (along: number) => [number, number], yaw: number, door: number) => {
    for (let i = 0; i < count; i++) {
      const [x, z] = place((-long / 2) + ((i + 0.5) * long) / count);
      const [out, over] = [new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))];
      const put = (geo: THREE.BufferGeometry, mat: THREE.Material, across: number, y: number, off: number) => p.add(geo, mat, x + over.x * across + out.x * off, y, z + over.z * across + out.z * off, 0, yaw, 0);
      put(box(0.5, spring, 0.5), concrete, long / count / 2, spring / 2, 0.15);
      if (i === door) {
        put(box(4.6, 0.4, 2.2), plastic(TEAL), 0, 3.4, 0.6);
        put(box(4, 3.1, 0.1), frame, 0, 1.55, 0.03);
        for (const s of [-1, 1]) put(box(1.75, 2.7, 0.06), pane, s * 0.95, 1.45, 0.08);
        continue;
      }
      put(box(3.3, 0.2, 0.36), concrete, 0, 1.75, 0.12);
      put(box(3.1, 4.5, 0.06), frame, 0, 4.1, 0.02);
      windows.push({ x: x + out.x * 0.07, y: 4.1, z: z + out.z * 0.07, width: 2.9, height: 4.3, yaw, across: 2, up: 3, bare: true });
    }
  };
  wall(20, TERMINAL.wide - 1, (a) => [-a, -front + 0.08], Math.PI, 9);
  wall(4, TERMINAL.deep - 1, (a) => [half - 0.08, -a - 0.4], Math.PI / 2, -1);
  wall(4, TERMINAL.deep - 1, (a) => [0.08 - half, a - 0.4], -Math.PI / 2, -1);
  group.add(windowPanes(windows, 0x3a3f42, 0.6, 0.9));

  // Its name on the roof, on a frame.
  for (const y of [11.95, 13.5]) p.add(box(22, 0.12, 0.12), frame, 0, y, front + 1.6);
  for (let i = -2; i <= 2; i++) {
    const x = (i * bay) / 2;
    const foot = i % 2 ? spring + 2.7 : spring + 0.1; // on the crown of a vault, or in the valley between two
    p.add(box(0.12, 14 - foot, 0.12), frame, x, (14 + foot) / 2, front + 1.6);
    p.beam(new THREE.Vector3(x, 13.4, front + 1.6), new THREE.Vector3(x, foot, front - 2), 0.1, frame);
  }
  p.buildInto(group);
  const name = new PartBuilder();
  for (const g of signLetters('AIRPORT', 2.9, 0.3)) name.add(g, plastic(TEAL), 0, 11.6, front + 1.7);
  for (const mesh of name.buildInto(group)) litByNight(mesh, 0x35b9bf, 1.5);
  const spill = windowLight(TERMINAL.wide, 12, 0xffedd2, 9);
  spill.position.set(0, 0.11, glassAt);
  group.add(spill);
  return group;
}

/** A prism with eight flat sides, one of them facing +Z. */
function eight(top: number, bottom: number, tall: number, open = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(top, bottom, tall, 8, 1, open).rotateY(Math.PI / 8).toNonIndexed();
  g.computeVertexNormals();
  return g;
}

/** The control tower: a tapering concrete shaft, and a glass room on top that leans out so there are no reflections in the way. */
export function controlTower(): THREE.Group {
  const group = new THREE.Group();
  const p = new PartBuilder();
  const concrete = masonry(0xe9e2d1, 0);
  const dark = ironwork(0x2f3438, 0.05);
  const rail = ironwork(0x9aa0a0, 0.15);
  p.add(new THREE.CylinderGeometry(2.45, 2.95, 18.4, 28), concrete, 0, 9.2, 0);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    p.add(box(0.34, 18.2, 0.5), concrete, Math.sin(a) * 2.74, 9.1, Math.cos(a) * 2.74, 0, a, 0);
  }
  p.add(new THREE.CylinderGeometry(4.7, 2.5, 1.7, 28), concrete, 0, 18.9, 0);
  // Stair windows up the shaft, and the block at its foot with the machinery in.
  const slits: Glazing[] = [];
  for (let i = 0; i < 5; i++) {
    const r = 2.95 - ((4.6 + i * 3) / 18.4) * 0.5;
    p.add(box(0.95, 1.5, 0.3), dark, 0, 4.6 + i * 3, r - 0.1);
    slits.push({ x: 0, y: 4.6 + i * 3, z: r + 0.07, width: 0.75, height: 1.3, yaw: 0, across: 1, up: 2, bare: true });
  }
  p.add(box(8.4, 3.2, 6.6), concrete, 0, 1.6, -0.6);
  p.add(box(8.8, 0.3, 7), dark, 0, 3.3, -0.6);
  p.add(box(1.5, 2.4, 0.12), dark, -2.4, 1.2, 2.72);
  p.add(box(1.2, 2.15, 0.1), plastic(0x2c5f86), -2.4, 1.1, 2.77);
  p.add(box(2, 0.14, 1), rail, -2.4, 2.65, 3.1);
  for (let k = 0; k < 7; k++) p.add(box(1.8, 0.07, 0.12), rail, 2.3, 0.9 + k * 0.2, 2.76, 0.5, 0, 0);
  // The gallery round the top, with a rail.
  p.add(eight(6.05, 6.05, 0.26), concrete, 0, 19.86, 0);
  const corner = (r: number, i: number, y: number) => new THREE.Vector3(Math.sin(((i + 0.5) / 8) * Math.PI * 2) * r, y, Math.cos(((i + 0.5) / 8) * Math.PI * 2) * r);
  for (let i = 0; i < 8; i++) {
    for (const y of [20.45, 20.98]) p.beam(corner(5.9, i, y), corner(5.9, i + 1, y), 0.055, rail, true);
    for (let k = 0; k < 4; k++) {
      const at = corner(5.9, i, 0).lerp(corner(5.9, i + 1, 0), k / 4);
      p.add(new THREE.CylinderGeometry(0.03, 0.03, 1, 6), rail, at.x, 20.48, at.z);
    }
  }
  // The room: a low wall, desks inside, and glass leaning out to the roof.
  p.add(eight(4.45, 4.35, 1.05), plastic(0xe9e5da), 0, 20.5, 0);
  p.add(eight(4.35, 4.35, 0.06), plastic(0x3b4148), 0, 20.4, 0);
  p.add(eight(3.9, 3.9, 0.12), plastic(0x6b4a30), 0, 21.05, 0);
  p.add(eight(3, 3, 0.16), plastic(0x3b4148), 0, 21.06, 0);
  p.add(new THREE.CylinderGeometry(0.35, 0.35, 3.1, 14), rail, 0, 22.5, 0);
  for (let i = 0; i < 8; i++) {
    p.beam(corner(4.45, i, 21), corner(5.4, i, 24.15), 0.15, dark);
    p.beam(corner(4.45, i, 21).lerp(corner(4.45, i + 1, 21), 0.5), corner(5.4, i, 24.15).lerp(corner(5.4, i + 1, 24.15), 0.5), 0.09, dark);
  }
  p.add(eight(6.25, 6.25, 0.62), plastic(RED), 0, 24.42, 0);
  p.add(eight(6.05, 6.05, 0.1), plastic(0xe9e5da), 0, 24.09, 0);
  p.add(eight(3.1, 3.6, 0.7), plastic(0xe9e5da), 0, 25, 0);
  for (const [x, z, h] of [[4.4, 2.2, 3.4], [-4.2, 2.8, 2.6], [-2.6, -4.4, 4], [3.2, -4, 2.2]]) {
    p.add(new THREE.CylinderGeometry(0.02, 0.05, h, 6), rail, x, 24.7 + h / 2, z);
    p.add(new THREE.CylinderGeometry(0.12, 0.16, 0.3, 10), dark, x, 24.85, z);
  }
  p.buildInto(group);
  group.add(windowPanes(slits, 0x3a3f42, 0.9, 0.8));

  const screens = new PartBuilder();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    screens.add(box(0.78, 0.5, 0.05), dark, Math.sin(a) * 3.45, 21.42, Math.cos(a) * 3.45, -0.35, a, 0);
  }
  for (const mesh of screens.buildInto(group, false)) litByNight(mesh, 0x3f7f9c, 1.1);
  const lamps = new PartBuilder().add(new THREE.RingGeometry(1.2, 1.7, 24), dark, 0, 24, 0, Math.PI / 2, 0, 0);
  for (const mesh of lamps.buildInto(group, false, false)) litByNight(mesh, 0xffe0b0, 1.6);
  const beacon = new PartBuilder().add(new THREE.SphereGeometry(0.2, 12, 10), dark, -2.6, 28.8, -4.4);
  for (const mesh of beacon.buildInto(group, false, false)) litByNight(mesh, 0xff3020, 7);

  const glass = new THREE.Mesh(eight(5.36, 4.42, 3.12, true).translate(0, 22.6, 0), new THREE.MeshPhysicalMaterial({ color: 0x16323a, roughness: 0.05, transparent: true, opacity: 0.42, envMapIntensity: 1.6, depthWrite: false }));
  glass.userData.noSnow = true;
  group.add(glass);
  return group;
}

/** The airfield's search radar: a wide slatted scoop on a post, which goes round. The bottom of the post is at the origin. */
export function searchRadar(): THREE.Group {
  const group = new THREE.Group();
  const p = new PartBuilder();
  const paint = plastic(0xd8582c);
  const steel = ironwork(0x8b9193, 0.2);
  p.add(new THREE.CylinderGeometry(0.34, 0.5, 1.1, 16), steel, 0, -0.5, 0);
  p.add(box(0.9, 0.5, 0.8), steel, 0, 0.2, 0);
  const at = (x: number, y: number) => new THREE.Vector3(x, 1.35 + y, 0.55 - x * x * 0.085 - y * y * 0.3);
  for (let row = 0; row <= 10; row++) {
    const y = -0.85 + row * 0.17;
    const reach = 3.2 * Math.sqrt(1 - (y / 1.35) ** 2 * 0.55);
    for (let k = 0; k < 8; k++) p.beam(at(-reach + (k / 4) * reach, y), at(-reach + ((k + 1) / 4) * reach, y), row % 10 ? 0.045 : 0.08, paint);
  }
  for (let k = -4; k <= 4; k++) for (let j = 0; j < 4; j++) p.beam(at(k * 0.68, -0.85 + j * 0.425), at(k * 0.68, -0.425 + j * 0.425), 0.07, paint);
  for (const x of [-1.4, 1.4]) p.beam(new THREE.Vector3(0, 0.3, 0), at(x, 0), 0.1, steel);
  // The horn it's fed by, out in front on an arm.
  p.beam(new THREE.Vector3(0, 0.2, 0), new THREE.Vector3(0, 0.55, -1.9), 0.1, steel);
  p.add(box(0.5, 0.34, 0.4), steel, 0, 0.72, -1.95, 0.35, 0, 0);
  p.buildInto(group);
  return group;
}

/**
 * The front of a hangar: tall doors in leaves that slide past each other on two rails, one of them
 * open a little way, with the hangar's number over them. It goes on a wall that faces +Z, with the
 * middle of its foot at the origin.
 */
export function hangarDoors(number: number): THREE.Group {
  const group = new THREE.Group();
  const p = new PartBuilder();
  const [leaf, tall, count] = [3.6, 8.6, 6];
  const skin = sheeting(0x7f8468, 0.36);
  const frame = ironwork(0x565c4c, 0.3);
  const steel = ironwork(0x3a3d3c, 0.4);
  const [yellow, black] = [plastic(0xe9b21f), plastic(0x1c1d1f)];
  const wide = leaf * count;
  p.add(box(wide, tall, 0.04), plastic(0x050505), 0, tall / 2, 0.06);
  const windows: Glazing[] = [];
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * leaf + (i === 3 ? 1.5 : 0);
    const z = i % 2 ? 0.5 : 0.24;
    p.add(box(leaf + 0.1, tall - 0.1, 0.12), skin, x, tall / 2, z);
    for (const s of [-1, 1]) p.add(box(0.16, tall - 0.1, 0.2), frame, x + s * (leaf / 2 - 0.03), tall / 2, z);
    for (const y of [0.12, 2.9, 5.7, tall - 0.12]) p.add(box(leaf, 0.18, 0.2), frame, x, y, z);
    p.add(box(leaf - 0.5, 1.5, 0.16), frame, x, 6.95, z);
    windows.push({ x, y: 6.95, z: z + 0.09, width: leaf - 0.8, height: 1.2, yaw: 0, across: 4, up: 2, bare: true });
    for (let k = 0; k < 8; k++) p.add(box(leaf / 8, 0.3, 0.03), k % 2 ? yellow : black, x + (k - 3.5) * (leaf / 8), 0.42, z + 0.09);
    p.add(box(0.08, 0.6, 0.12), steel, x + (i < 3 ? 1 : -1) * 1.4, 1.5, z + 0.14);
  }
  // The rails, top and bottom.
  p.add(box(wide + 5, 0.62, 0.9), steel, 0, tall + 0.2, 0.42);
  p.add(box(wide + 5, 0.08, 0.9), steel, 0, 0.03, 0.42);
  for (const s of [-1, 1]) p.add(box(0.4, tall, 0.8), steel, s * (wide / 2 + 0.2), tall / 2, 0.36);
  const digit = new PartBuilder();
  for (const g of signLetters(String(number), 2, 0.05, false)) p.add(g, plastic(0xf2ead2), 0, tall + 1.1, 0.02);
  p.buildInto(group);
  group.add(windowPanes(windows, 0x474c3e, 0.5, 0.7));
  for (const s of [-1, 1]) {
    p.add(box(0.12, 0.12, 0.9), steel, s * 5.4, tall + 1.35, 0.5);
    p.add(new THREE.ConeGeometry(0.42, 0.34, 18, 1, true), frame, s * 5.4, tall + 1.2, 0.95);
    digit.add(new THREE.SphereGeometry(0.16, 12, 8), steel, s * 5.4, tall + 1.08, 0.95);
  }
  p.buildInto(group);
  for (const mesh of digit.buildInto(group, false, false)) litByNight(mesh, 0xffe2b0, 6);
  const spill = windowLight(wide, 11, 0xffdfae, 10);
  spill.position.set(0, 0.1, 0.4);
  group.add(spill);
  return group;
}
