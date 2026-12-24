import * as THREE from 'three';
import type { Trooper } from '../jungle/Trooper';
import { FRONT, HOLES, NESTS, STEP_H, ladders, posts, zoneOf, type Crater, type Ladder, type Post, type Spot } from './Plan';

export type Phase = 'artillery' | 'front' | 'assault' | 'won';
/**
 * Holds a line from its fire step, an officer, (ours, in the assault) a grenade thrower or a
 * rifleman, or (theirs, out in no man's land) on a machine gun, sniping from a shell hole, or one
 * of the raiders who come at us with the bayonet.
 */
export type Role = 'line' | 'officer' | 'grenadier' | 'rifleman' | 'gunner' | 'sniper' | 'raider';
/**
 * `reserve`: one of ours waiting in the support trench for the whistle. `climb`: on his way to a
 * ladder. `over`: crossing no man's land from one shell hole to the next, `hole`: down in one.
 * `lurk`: a raider lying low, `raid`: charging. `fight`: in among the trenches, anyone's.
 * `return`: one of ours, patched up by a medic, on his way back to his place.
 */
type Mode = 'duck' | 'up' | 'reserve' | 'climb' | 'over' | 'hole' | 'fight' | 'dugout' | 'nest' | 'lurk' | 'raid' | 'return';

export interface Target {
  pos: THREE.Vector3;
  chest: THREE.Vector3;
  down: boolean;
}

/** What the soldiers need from the game. */
export interface Front {
  phase: Phase;
  /** Our guns are shelling their trench to cover the assault: they keep their heads down. */
  barrage: boolean;
  /** How far anyone can see through the mist. */
  sight: number;
  sees(a: THREE.Vector3, b: THREE.Vector3): boolean;
  /** Whoever's playing: one of them, or two. */
  players: Target[];
  /** Fires one round at `aim` with this much scatter (radians). `heavy`: from a machine gun. */
  fireAt(shooter: Trooper, aim: THREE.Vector3, spread: number, heavy?: boolean): void;
  /** Lobs a grenade from a soldier toward a spot. */
  throwGrenade(from: THREE.Vector3, at: THREE.Vector3): void;
  /** A raider's got to someone with his bayonet: one of ours, or a player (by his place in `players`). */
  stab(by: Trooper, victim: Man | number): void;
  /** The raiders at `from` have broken cover. */
  raid(from: THREE.Vector3): void;
}

/** Where a soldier starts: on a fire step, or just somewhere. `nest` is which machine gun he's on, `raid` which party of raiders he's in. */
export interface Place {
  post?: Post;
  at?: THREE.Vector3;
  mode: Mode;
  line?: number;
  nest?: number;
  raid?: number;
}

export interface Man {
  t: Trooper;
  role: Role;
  mode: Mode;
  /** Which line he holds: ours is 0, theirs 0 (front), 1 (support) or 2 (reserve); -1 out in no man's land. */
  line: number;
  /** Ours, in the assault: one of the bombing party that goes on up their trenches with the players. */
  party: boolean;
  /** His place on a fire step (or in a hole), and where he gets down to from it. */
  post: Spot;
  duck: Spot;
  yaw: number;
  timer: number;
  fire: number;
  scan: number;
  aim: THREE.Vector3 | null;
  /** How many times wilder than usual he's shooting. */
  wild: number;
  grenades: number;
  nest: number;
  raid: number;
  /** Rounds left in this burst (a machine gunner). */
  burst: number;
  ladder: Ladder | null;
  /** Where in their front line he makes for, once he's across. */
  goal: Spot;
  /** Seconds since he set off for wherever he's going now. */
  since: number;
}

/** How far the lines can shoot across no man's land when it's clear, and the close fighting range. */
const LINE_RANGE = 120;
const CLOSE_RANGE = 24;
const PISTOL_RANGE = 20;
/** A defender gets down off the step to fight once an attacker is this close. */
const DEFEND_CLOSE = 13;
const RUN = 5.2;
const WALK = 2.6;
const CHARGE = 6.4;
/** How far a soldier can lob a grenade. */
const THROW_RANGE = 26;
/** Ours in the bombing party that follows the players up their trenches (the rest hold their front line), and the fewest it's let get down to before more join. */
const PARTY_EVERY = 7;
const PARTY_MIN = 6;
/** A machine gun fires bursts of this many, this fast, with this long between them, and holds up anyone within this far in front of it. */
const BURST = [6, 10];
const BURST_EVERY = 0.12;
const BURST_GAP = [1.3, 2.6];
const HOLDS_UP = 38;
/** Our men only keep a machine gun's head down till it's held them up for this long: it's the players' to knock out. Then they deal with it themselves. */
const LEAVE_IT = 32;
/** How much wilder they shoot at it till then. */
const COVERING = 7;
/** And at raiders coming at them out of the mist. */
const STARTLED = 4;
/** Raiders wait till someone's this close, or this long after the whistle. */
const RAID_NEAR = 20;
const RAID_BY = 55;
const BAYONET = 1.75;

const between = ([a, b]: number[]): number => a + Math.random() * (b - a);
const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * Every soldier in the trench battle but the players and the medics.
 *
 * Before the assault both lines pop up on their fire steps to shoot and duck back down (out of
 * reach of anything but a shell or a grenade); their officers keep down and only look over now and
 * then. At the whistle ours make for the ladders, climb out one after another, and cross no man's
 * land in short rushes from one shell hole to the next, shooting and throwing grenades from each.
 * They don't have it to themselves: machine guns dug in half way pin down whoever's in front of
 * them until somebody deals with them, there are riflemen in shell holes, and raiders lying up by
 * their wire charge out of the mist. Then it's in through the breaches, and up their trenches.
 */
export class Troops {
  readonly men: Man[] = [];
  /** Seconds since the whistle. */
  private crossing = 0;
  /** For each machine gun: how long it's been holding our men up. */
  private readonly held = NESTS.map(() => 0);
  private readonly raided = new Set<number>();
  private players: Target[] = [];
  /** How many of ours have been sent over the top, to share out the jobs, and how many wait at each ladder. */
  private sent = 0;
  private readonly queue = new Map<Ladder, number>();

  add(t: Trooper, role: Role, place: Place): Man {
    const at = place.at ?? t.pos;
    const m: Man = {
      t,
      role,
      mode: place.mode,
      line: place.line ?? place.post?.line ?? 0,
      party: false,
      post: place.post ?? { x: at.x, z: at.z },
      duck: place.post?.duck ?? { x: at.x, z: at.z },
      yaw: place.post?.yaw ?? (t.side === 'friend' ? 0 : Math.PI),
      timer: Math.random() * 6,
      fire: 0.5 + Math.random() * 1.5,
      scan: Math.random() * 0.4,
      aim: null,
      wild: 1,
      grenades: 0,
      nest: place.nest ?? -1,
      raid: place.raid ?? -1,
      burst: 0,
      ladder: null,
      goal: { x: 0, z: 0 },
      since: 0,
    };
    this.men.push(m);
    t.yaw = m.yaw;
    if (place.post) this.getDown(m);
    else if (m.mode === 'reserve' || m.mode === 'nest' || m.mode === 'lurk' || m.role === 'sniper') t.crouch(true, true);
    return m;
  }

  friends(): Man[] {
    return this.men.filter((m) => m.t.side === 'friend');
  }

  enemies(): Man[] {
    return this.men.filter((m) => m.t.side === 'enemy');
  }

  officers(): Man[] {
    return this.men.filter((m) => m.role === 'officer');
  }

  /** Is there still someone to fire this machine gun? */
  manned(nest: number): boolean {
    return this.men.some((m) => m.nest === nest && !m.t.down);
  }

  /** Down off the step (or to the bottom of his hole), out of sight. */
  private getDown(m: Man): void {
    if (m.t.lift > 0) m.t.setLift(0);
    m.t.warp(m.duck.x, m.duck.z);
    m.t.crouch(true, true);
    m.t.yaw = m.yaw;
    m.mode = 'duck';
  }

  private standUp(m: Man): void {
    if (m.line >= 0) m.t.setLift(STEP_H);
    m.t.warp(m.post.x, m.post.z);
    m.t.crouch(false);
    m.t.yaw = m.yaw;
    m.mode = 'up';
  }

  /** Off the step and on his feet, to fight close up. */
  private meetThem(m: Man): void {
    if (m.t.lift > 0) {
      m.t.setLift(0);
      m.t.warp(m.duck.x, m.duck.z);
    }
    m.t.crouch(false);
    m.mode = 'fight';
  }

  /**
   * The whistle: every one of ours makes for a ladder. They're split into riflemen and (more of
   * them) grenade throwers.
   */
  overTheTop(): void {
    this.crossing = 0;
    for (const m of this.friends()) if (!m.t.down) this.sendOver(m);
    // They've all gone by the time anyone who's been patched up comes along.
    this.queue.clear();
  }

  /** Sends one of ours to a ladder, and on over the top. */
  private sendOver(m: Man): void {
    const n = this.sent++;
    this.meetThem(m);
    m.role = n % 5 < 3 ? 'grenadier' : 'rifleman';
    m.party = n % PARTY_EVERY === 0 || n % PARTY_EVERY === 3;
    // Grenade throwers keep one back for bombing along their trenches.
    m.grenades = m.role === 'grenadier' ? 4 : 1;
    m.mode = 'climb';
    m.since = 0;
    m.burst = 0;
    // The nearest ladder, allowing for how many are waiting at it already.
    const wait = (l: Ladder) => apart(l, m.t.pos) + (this.queue.get(l) ?? 0) * 4;
    m.ladder = ladders.reduce((a, b) => (wait(b) < wait(a) ? b : a));
    this.queue.set(m.ladder, (this.queue.get(m.ladder) ?? 0) + 1);
    m.goal = posts(false, 0, 24).map((p) => p.duck).reduce((a, b) => (Math.abs(b.x - m.t.pos.x) + Math.random() * 14 < Math.abs(a.x - m.t.pos.x) ? b : a));
  }

  /** A medic has patched one of ours up at `at`: on his feet, and back to his place (or, in the assault, over the top again). */
  patchedUp(m: Man, at: Spot, hp: number, phase: Phase): void {
    m.t.setLift(0);
    m.t.warp(at.x, at.z);
    m.t.crouch(false);
    m.t.revive(hp);
    m.aim = null;
    m.since = 0;
    if (phase === 'assault') {
      this.sendOver(m);
      this.queue.clear();
    } else m.mode = phase === 'won' ? 'fight' : 'return';
  }

  update(dt: number, front: Front): void {
    this.players = front.players;
    if (front.phase === 'assault') {
      this.crossing += dt;
      this.topUpParty(front);
      this.watchRaiders(front);
      NESTS.forEach((n, i) => {
        if (this.manned(i) && this.men.some((m) => m.t.side === 'friend' && m.t.active && (m.mode === 'hole' || m.mode === 'over') && this.under(m.t.pos, n))) this.held[i] += dt;
      });
    }
    for (const m of this.men) {
      m.t.update(dt);
      if (!m.t.active) continue;
      m.scan -= dt;
      m.fire -= dt;
      m.timer -= dt;
      m.since += dt;
      if (m.t.side === 'friend') this.thinkFriend(m, dt, front);
      else this.thinkEnemy(m, dt, front);
    }
  }

  /** Men from their captured front line join the bombing party when it's down to a handful. */
  private topUpParty(front: Front): void {
    let party = 0;
    for (const m of this.men) if (m.party && m.t.active) party++;
    if (party >= PARTY_MIN) return;
    const near = (m: Man) => Math.min(...front.players.map((p) => apart(p.pos, m.t.pos)));
    let best: Man | null = null;
    for (const m of this.men) {
      if (m.t.side !== 'friend' || m.party || !m.t.active || m.mode !== 'fight' || zoneOf(m.t.pos.x, m.t.pos.z) < 3) continue;
      if (!best || near(m) < near(best)) best = m;
    }
    if (best) best.party = true;
  }

  // ---------- ours ----------

  private thinkFriend(m: Man, dt: number, front: Front): void {
    const t = m.t;
    if (m.mode === 'reserve' || front.phase === 'won') return;
    if (m.mode === 'return') {
      t.stepToward(m.duck.x, m.duck.z, WALK + 1, dt);
      if (apart(t.pos, m.duck) > 0.6 && m.since < 40) return;
      // The reserve have no place on the fire step: they just wait where they were.
      const reserve = m.post.x === m.duck.x && m.post.z === m.duck.z;
      this.getDown(m);
      m.timer = 2 + Math.random() * 3;
      if (reserve) m.mode = 'reserve';
      return;
    }
    if (front.phase !== 'assault') {
      this.holdTheLine(m, dt, front, front.phase === 'artillery' ? 99 : 4 + Math.random() * 3, 2.5 + Math.random() * 2);
      return;
    }
    if (m.mode === 'climb' && m.ladder) {
      const foot = { x: m.ladder.x - 0.3, z: m.ladder.z + 0.9 };
      t.stepToward(foot.x, foot.z, RUN, dt);
      // Up the ladder as soon as he gets to it (or, if he's got himself stuck on the way, anyway).
      if (apart(t.pos, foot) > 1.2 && m.since < 26) return;
      const top = m.ladder.top;
      t.warp(top.x + (Math.random() - 0.5) * 1.6, top.z - Math.random() * 0.8);
      this.rush(m);
      return;
    }
    if (m.mode === 'over') {
      // Shooting on the move if someone's right there.
      this.shootIfSeen(m, dt, front, 14, 0.03, 0.0015);
      t.stepToward(m.post.x, m.post.z, RUN, dt);
      if (apart(t.pos, m.post) > 0.9 && m.since < 9) return;
      if (t.pos.z < -FRONT + 11) {
        m.mode = 'fight';
        return;
      }
      m.mode = 'hole';
      m.timer = 1 + Math.random() * 3;
      m.since = 0;
      t.crouch(true);
      return;
    }
    if (m.mode === 'hole') {
      this.inTheHole(m, dt, front);
      return;
    }
    // Fight: shoot anyone in sight close by, or lob a grenade round the next corner, otherwise go
    // for the nearest of theirs (in through a breach, then on up the communication trenches to
    // their support and reserve lines). Once it's clear, they hold it near where they are.
    if (this.shootIfSeen(m, dt, front, CLOSE_RANGE, 0.02, 0.001)) return;
    if (m.timer <= 0 && m.grenades > 0 && this.bomb(m, front)) {
      m.timer = 2.5 + Math.random() * 2;
      return;
    }
    // They take their front line on their own, but push on into their trench system no further than
    // one step past whichever player's got furthest: up the communication trenches with him, not miles ahead of him.
    const furthest = Math.max(3, ...front.players.filter((p) => !p.down).map((p) => zoneOf(p.pos.x, p.pos.z) + 1));
    const foe = this.nearestFoe(m, m.party ? furthest : 3);
    if (foe) t.stepToward(foe.x, foe.z, RUN, dt);
    else if (zoneOf(t.pos.x, t.pos.z) < 3) t.stepToward(m.goal.x, m.goal.z, RUN, dt);
  }

  /** Off to the next shell hole on the way over, ten or twenty metres on (or the last rush, for a breach). */
  private rush(m: Man): void {
    const p = m.t.pos;
    m.t.crouch(false);
    m.mode = 'over';
    m.since = 0;
    let best: Crater | null = null;
    let bestScore = Infinity;
    for (const h of HOLES) {
      const on = p.z - h.z;
      if (on < 5 || on > 22 || Math.abs(h.x - p.x) > 15 || h.z < -FRONT + 13) continue;
      if (NESTS.some((n, i) => apart(n, h) < 5 && this.manned(i))) continue;
      const crowd = this.men.reduce((n, o) => n + (o !== m && o.t.side === 'friend' && !o.t.down && apart(o.post, h) < h.r ? 1 : 0), 0);
      const score = Math.abs(on - 12) + Math.abs(h.x - p.x) * 0.8 + crowd * 5 + Math.random() * 5;
      if (score < bestScore) [best, bestScore] = [h, score];
    }
    // Up behind its front edge, where he can kneel out of sight or stand to shoot over.
    if (best) m.post = { x: best.x + (Math.random() - 0.5) * best.r * 1.1, z: best.z - best.r * (0.42 + Math.random() * 0.16) };
    else if (p.z > -FRONT + 24) m.post = { x: p.x + (Math.random() - 0.5) * 8, z: p.z - 9 };
    else {
      m.mode = 'fight';
      m.timer = Math.random();
    }
  }

  /** Is `p` in front of a machine gun at `n`, where it can hold him up? */
  private under(p: THREE.Vector3, n: Spot): boolean {
    const ahead = p.z - n.z;
    return ahead > -2 && ahead < HOLDS_UP && Math.abs(p.x - n.x) < 8 + ahead * 0.75;
  }

  /** Down in a shell hole: up for a few shots or a grenade, down again, and on when he can. */
  private inTheHole(m: Man, dt: number, front: Front): void {
    const t = m.t;
    const nest = NESTS.findIndex((n, i) => this.manned(i) && this.under(t.pos, n));
    if (m.timer > 0) {
      // Up: shooting. Down: waiting.
      if (m.burst) this.shootIfSeen(m, dt, front, 60, 0.018, 0.0006);
      return;
    }
    if (m.burst) {
      m.burst = 0;
      t.crouch(true);
      m.timer = 1.2 + Math.random() * 2;
      return;
    }
    // A grenade, if there's someone to throw it at (they leave the machine guns to the players for a while).
    if (m.grenades > 1 && Math.random() < 0.7 && this.bomb(m, front, nest >= 0 && this.held[nest] > LEAVE_IT ? nest : -1)) {
      m.timer = 1.2 + Math.random();
      return;
    }
    // On to the next hole, unless there's a machine gun over it (they still edge up to within a throw of it).
    const pinned = nest >= 0 && apart(t.pos, NESTS[nest]) < THROW_RANGE - 5;
    if (m.since > 2.5 + Math.random() * 3 && !pinned) {
      this.rush(m);
      return;
    }
    m.burst = 1;
    t.crouch(false);
    m.timer = 1.5 + Math.random() * 1.8;
  }

  /** Throws a grenade at one of theirs (or the crew of a machine gun). True if he did. */
  private bomb(m: Man, front: Front, nest = -1): boolean {
    const t = m.t;
    let at: THREE.Vector3 | null = null;
    if (nest >= 0 && apart(NESTS[nest], t.pos) < THROW_RANGE) at = this.men.find((o) => o.nest === nest && !o.t.down)?.t.pos ?? null;
    else {
      let bestD = THROW_RANGE;
      for (const o of this.men) {
        if (o.t.side === 'friend' || !o.t.active || o.role === 'officer' || o.role === 'gunner' || o.mode === 'dugout' || o.mode === 'lurk') continue;
        const d = apart(o.t.pos, t.pos);
        if (d < bestD && d > 6) [bestD, at] = [d, o.t.pos];
      }
    }
    if (!at || front.players.some((p) => apart(p.pos, at as THREE.Vector3) < 9)) return false;
    m.grenades--;
    t.crouch(false);
    t.faceToward(at.x, at.z, 1, 99);
    t.threw();
    const wide = nest >= 0 ? 4.5 : 7;
    front.throwGrenade(t.pos.clone().setY(t.pos.y + 1.8), new THREE.Vector3(at.x + (Math.random() - 0.5) * wide, at.y, at.z + (Math.random() - 0.5) * wide * 0.7));
    return true;
  }

  // ---------- theirs ----------

  private thinkEnemy(m: Man, dt: number, front: Front): void {
    const t = m.t;
    if (front.phase === 'won') return;
    if (m.mode === 'dugout') {
      // Their officers in the dugouts: they only fight the players, when they come for them.
      this.shootIfSeen(m, dt, front, PISTOL_RANGE, 0.025, 0.0012);
      return;
    }
    if (m.line < 0) {
      // Out in no man's land they lie low till we're on our way over.
      if (front.phase !== 'assault') return;
      if (m.role === 'gunner') this.onTheGun(m, front);
      else if (m.role === 'raider') this.raid(m, dt, front);
      else this.holdTheLine(m, dt, front, 1.5 + Math.random() * 2, 2.5 + Math.random() * 2);
      return;
    }
    // His own line, and the communication trenches either side of it: what he defends.
    const home = 3 + m.line * 2;
    const defends = (p: Spot) => {
      const z = zoneOf(p.x, p.z);
      return z >= 3 && Math.abs(z - home) <= 1;
    };
    if (front.phase === 'assault') {
      if (front.barrage && m.mode !== 'fight') {
        if (m.mode !== 'duck') this.getDown(m);
        m.timer = Math.random() * 2;
        return;
      }
      if (m.mode === 'fight') {
        if (this.shootIfSeen(m, dt, front, m.role === 'officer' ? PISTOL_RANGE : CLOSE_RANGE, 0.02, 0.0012)) return;
        const foe = this.nearestFoe(m);
        // Defend the trench (down the communication trench to meet them, if need be), don't leave it.
        if (foe && defends(foe) && apart(foe, t.pos) < 30) t.stepToward(foe.x, foe.z, WALK + 1, dt);
        return;
      }
      const close = this.nearestFoe(m);
      if (m.role === 'officer' || (close && (apart(close, t.pos) < DEFEND_CLOSE || (defends(close) && Math.abs(close.x - t.pos.x) < 26)))) {
        this.meetThem(m);
        return;
      }
      this.holdTheLine(m, dt, front, 2 + Math.random() * 2, 2 + Math.random() * 2);
      return;
    }
    // Their support and reserve lines keep their heads down until we come over.
    if (m.line > 0) {
      if (m.mode !== 'duck') this.getDown(m);
      return;
    }
    if (m.role === 'officer') {
      // Keeps his head down; now and then a look over the top through his field glasses.
      if (front.phase === 'artillery') {
        if (m.mode !== 'duck') this.getDown(m);
        return;
      }
      if (m.mode === 'duck' && m.timer <= 0) {
        this.standUp(m);
        m.timer = 2.5 + Math.random() * 2;
      } else if (m.mode === 'up' && m.timer <= 0) {
        this.getDown(m);
        m.timer = 7 + Math.random() * 8;
      }
      return;
    }
    this.holdTheLine(m, dt, front, front.phase === 'artillery' ? 99 : 3 + Math.random() * 4, 2.5 + Math.random() * 2);
  }

  /** On a machine gun: bursts at whoever he can see. His mate feeds it, and takes over if he's hit. */
  private onTheGun(m: Man, front: Front): void {
    const t = m.t;
    const first = this.men.find((o) => o.nest === m.nest && o.t.active);
    if (first !== m) return;
    if (t.inCover) {
      const n = NESTS[m.nest];
      t.warp(n.x, n.z + 0.75);
      t.crouch(false);
      m.timer = 0.8;
    }
    if (m.burst > 0) {
      if (m.fire > 0 || !m.aim) return;
      m.fire = BURST_EVERY;
      m.burst--;
      if (m.burst === 0) m.timer = between(BURST_GAP);
      front.fireAt(t, m.aim, 0.034, true);
      return;
    }
    if (m.scan > 0) return;
    m.scan = 0.3;
    m.aim = this.look(m, front, Math.min(front.sight, 46));
    if (!m.aim) return;
    t.faceToward(m.aim.x, m.aim.z, 0.3);
    if (m.timer <= 0) m.burst = Math.round(between(BURST));
  }

  /** Someone's got close to a party of raiders, or they've got tired of waiting: out they come. */
  private watchRaiders(front: Front): void {
    for (const m of this.men) {
      if (m.mode !== 'lurk' || !m.t.active || this.raided.has(m.raid)) continue;
      const near = front.players.some((p) => !p.down && apart(p.pos, m.t.pos) < RAID_NEAR) || this.men.some((o) => o.t.side === 'friend' && o.t.active && apart(o.t.pos, m.t.pos) < RAID_NEAR - 6);
      if (!near && this.crossing < RAID_BY + m.raid * 12) continue;
      this.raided.add(m.raid);
      front.raid(m.t.pos);
    }
    for (const m of this.men) {
      if (m.mode !== 'lurk' || !this.raided.has(m.raid)) continue;
      m.mode = 'raid';
      m.timer = Math.random() * 0.7;
      m.t.crouch(false);
    }
  }

  /** Straight at the nearest of us with a bayonet. */
  private raid(m: Man, dt: number, front: Front): void {
    if (m.mode !== 'raid' || m.timer > 0) return;
    const t = m.t;
    const foe = this.nearestFoe(m);
    if (!foe) return;
    const d = apart(foe, t.pos);
    if (d > BAYONET) {
      if (d > 5) this.shootIfSeen(m, dt, front, 18, 0.05, 0.001);
      t.stepToward(foe.x, foe.z, CHARGE, dt);
      return;
    }
    t.faceToward(foe.x, foe.z, dt, 14);
    if (m.fire > 0) return;
    m.fire = 1.1;
    front.stab(t, foe.who);
  }

  // ---------- both ----------

  /** Up to shoot for a while, then down again for a while. */
  private holdTheLine(m: Man, dt: number, front: Front, downFor: number, upFor: number): void {
    if (m.mode === 'duck') {
      if (m.timer <= 0) {
        this.standUp(m);
        m.timer = upFor;
      }
      return;
    }
    if (m.mode !== 'up') return;
    // Shooting at men charging them through the mist, they're far wilder.
    if (front.phase === 'assault') this.shootIfSeen(m, dt, front, LINE_RANGE, 0.018, 0.0004);
    else this.shootIfSeen(m, dt, front, LINE_RANGE, 0.006, 0.00014);
    if (m.timer <= 0 || front.phase === 'artillery') {
      this.getDown(m);
      m.timer = downFor;
    }
  }

  /** Looks for someone to shoot within `range` and fires when ready; true if he has a target. */
  private shootIfSeen(m: Man, dt: number, front: Front, range: number, base: number, perMetre: number): boolean {
    if (m.scan <= 0) {
      m.scan = 0.35 + Math.random() * 0.2;
      m.aim = this.look(m, front, Math.min(range, front.sight));
    }
    if (!m.aim) return false;
    m.t.faceToward(m.aim.x, m.aim.z, dt);
    if (m.fire <= 0) {
      const officer = m.role === 'officer';
      m.fire = (officer ? 1.1 : m.mode === 'up' ? 1.7 : 1.0) * (0.75 + Math.random() * 0.6);
      const d = m.aim.distanceTo(m.t.pos);
      front.fireAt(m.t, m.aim, (base + d * perMetre) * m.wild);
    }
    return true;
  }

  /** The nearest foe he can see within range (an aim point at the chest), or null. */
  private look(m: Man, front: Front, range: number): THREE.Vector3 | null {
    const t = m.t;
    const eye = t.eye();
    const options: { d: number; at: THREE.Vector3; wild: number }[] = [];
    for (const o of this.men) {
      if (o.t.side === t.side || !o.t.active || o.t.inCover) continue;
      // Nobody but the players fights in or out of the dugouts: the officers in there are theirs to find.
      if (o.mode === 'dugout' || m.mode === 'dugout') continue;
      const d = apart(o.t.pos, t.pos);
      if (d < range) options.push({ d, at: o.t.chest(), wild: o.nest >= 0 && this.held[o.nest] < LEAVE_IT ? COVERING : o.mode === 'raid' ? STARTLED : 1 });
    }
    if (t.side === 'enemy') {
      for (const p of front.players) {
        if (p.down) continue;
        const d = apart(p.pos, t.pos);
        if (d < range) options.push({ d: d * 0.75, at: p.chest.clone(), wild: 1 });
      }
    }
    options.sort((a, b) => a.d - b.d);
    for (let i = 0; i < Math.min(5, options.length); i++) {
      if (!front.sees(eye, options[i].at)) continue;
      m.wild = options[i].wild;
      return options[i].at;
    }
    return null;
  }

  /** The nearest foe to make for (for ours: not in a dugout or out in no man's land, and in zone `reach` or nearer). For theirs, that can be a player. */
  private nearestFoe(m: Man, reach = 8): { x: number; z: number; who: Man | number } | null {
    const t = m.t;
    let best: { x: number; z: number; who: Man | number } | null = null;
    let bestD = Infinity;
    for (const o of this.men) {
      // Ours don't go into their dugouts: the officers in there are the players' to find.
      if (o.t.side === t.side || !o.t.active || (t.side === 'friend' && (o.mode === 'dugout' || o.line < 0 || zoneOf(o.t.pos.x, o.t.pos.z) > reach))) continue;
      const d = apart(o.t.pos, t.pos);
      if (d < bestD) [bestD, best] = [d, { x: o.t.pos.x, z: o.t.pos.z, who: o }];
    }
    if (t.side === 'enemy') {
      this.players.forEach((p, i) => {
        const d = apart(p.pos, t.pos) * 0.8;
        if (!p.down && (m.role !== 'raider' || zoneOf(p.pos.x, p.pos.z) === 2) && d < bestD) [bestD, best] = [d, { x: p.pos.x, z: p.pos.z, who: i }];
      });
    }
    return best;
  }
}
