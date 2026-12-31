import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { MenuInput } from '../input/InputManager';
import { BASES_HINT, HATS, markSeen, medalCount, newToys, owned, PLASTICS, toyCount, type ToyInfo } from '../core/medals';
import { createFigureMesh } from '../entities/Soldier';
import { dressFigure, lookOf, setLook, setWearsNew, wearsNew, type Look, type Who } from '../look/outfit';
import { dressUp, hatOn } from '../look/toys';
import { ARMY_GREEN, matt } from '../utils/plastic';

export const TOY_BOX_STYLE = `
.hud .toys { display:flex; gap:14px; align-items:stretch; }
.hud .toys .who { width:min(400px, 46vw); padding:10px 12px 8px; box-sizing:border-box; display:flex; flex-direction:column; align-items:center; }
.hud .toys .who > .stencil { font-size:16px; color:#e8d9a4; }
.hud .toys canvas { width:330px; height:min(330px, 36vh, max(90px, calc(100vh - 430px))); object-fit:contain; -webkit-mask-image:linear-gradient(#000 88%, transparent); mask-image:linear-gradient(#000 88%, transparent); }
.hud .toys .opt { width:100%; box-sizing:border-box; padding:7px 10px; }
.hud .toys .opt .name { font-size:13px; opacity:0.8; }
.hud .toys .opt .val { gap:6px; }
.hud .toys .opt .val b { min-width:210px; font-size:15px; letter-spacing:0.5px; }
.hud .toys .opt .val b.locked { color:#a9aca4; }
.hud .toys .pips { display:flex; gap:4px; justify-content:center; margin:2px 0 5px; }
.hud .toys .pips i { width:9px; height:9px; border-radius:50%; background:rgba(255,255,255,0.13); box-sizing:border-box; }
.hud .toys .pips i.won { background:#ffd24a; }
.hud .toys .pips i.new { background:#ff75d8; animation:hudPulse 0.5s ease-in-out infinite alternate; }
.hud .toys .pips i.on { outline:2px solid #fff; outline-offset:1px; }
.hud .toys .how { min-height:54px; font-size:13.5px; line-height:1.4; text-align:center; font-weight:700; margin-top:2px; }
.hud .toys .how b { color:#ffd24a; }
.hud .toys .how.won { color:#9be27a; }
.hud .toys-score { font-size:15px; letter-spacing:1px; color:#ffd24a; }
`;

type Kind = 'plastic' | 'hat';
/** The last is whether new toys go on by themselves. */
export type Row = Kind | 'wear';
const ROWS: Row[] = ['plastic', 'hat', 'wear'];
const SHELF: Record<Kind, readonly ToyInfo[]> = { plastic: PLASTICS, hat: HATS };
const ROW_NAMES: Record<Row, string> = { plastic: 'Plastic', hat: 'Hat', wear: 'Wear new toys' };
/** How big each picture of a soldier is, in dots. */
const SIZE = { w: 640, h: 640 };

/** What one player's looking at: any toy, won or not. Only the ones that have been won go on. */
interface Shopper {
  who: Who;
  row: Row;
  at: Record<Kind, number>;
  box: HTMLElement;
  picture: HTMLCanvasElement;
  rows: HTMLElement;
}

/**
 * The pause screen's Toy Box: each player dresses their own army man, with only their own controls.
 * Everything can be looked at, but what hasn't been won yet is a grey shape, with how to win it.
 */
export class ToyBox {
  private readonly score: HTMLElement;
  private readonly shoppers: Shopper[];
  private players: 1 | 2 = 1;
  private open = false;
  private turntable: Turntable | null | undefined;

  constructor(page: HTMLElement, private readonly sfx: (kind: 'move' | 'change') => void, private readonly changed: () => void) {
    this.score = make('div', 'toys-score stencil', page);
    const shelf = make('div', 'toys', page);
    this.shoppers = ([0, 1] as const).map((who) => {
      const box = make('div', 'panel who', shelf);
      make('div', 'stencil', box, who ? "Co-op'er" : 'Cooper');
      const picture = make('canvas', '', box);
      picture.width = SIZE.w;
      picture.height = SIZE.h;
      return { who, row: 'hat', at: { plastic: 0, hat: 0 }, box, picture, rows: make('div', '', box) };
    });
    this.shoppers.forEach((s) => (s.rows.style.width = '100%'));
  }

  /** One player's box or two. */
  setPlayers(players: 1 | 2): void {
    this.players = players;
    if (this.open) this.render();
  }

  get twoPlayers(): boolean {
    return this.players === 2;
  }

  /** `rows` is where each player starts. */
  show(rows?: [Row, Row]): void {
    this.open = true;
    for (const s of this.shoppers) {
      if (rows) s.row = rows[s.who];
      const look = lookOf(s.who);
      s.at = { plastic: Math.max(0, PLASTICS.findIndex((t) => t.id === look.finish)), hat: Math.max(0, HATS.findIndex((t) => t.id === (look.hat ?? 'none'))) };
      if (s.who < this.players) for (const id of [look.finish, look.hat]) if (id) markSeen(id); // it may have gone on by itself
    }
    this.render();
    if (this.turntable === undefined) {
      try {
        this.turntable = new Turntable();
      } catch {
        this.turntable = null; // no second picture on this computer: the names still work
      }
    }
    this.dress();
    requestAnimationFrame(this.turn);
  }

  hide(): void {
    this.open = false;
  }

  /** One player's buttons. */
  handle(who: Who, menu: MenuInput): void {
    const s = this.shoppers[who];
    if (menu.up || menu.down) {
      s.row = ROWS[(ROWS.indexOf(s.row) + (menu.up ? ROWS.length - 1 : 1)) % ROWS.length];
      this.sfx('move');
      this.render();
    }
    if (menu.left || menu.right || menu.confirm) this.step(s, s.row, menu.left ? -1 : 1);
  }

  private step(s: Shopper, row: Row, by: 1 | -1): void {
    if (row === 'wear') {
      s.row = row;
      setWearsNew(s.who, !wearsNew(s.who));
      this.sfx('change');
      this.render();
      return;
    }
    this.pick(s, row, (s.at[row] + by + SHELF[row].length) % SHELF[row].length);
  }

  private pick(s: Shopper, row: Kind, index: number): void {
    s.row = row;
    s.at[row] = index;
    const toy = SHELF[row][index];
    if (owned(toy)) {
      setLook(s.who, row === 'plastic' ? { finish: toy.id as Look['finish'] } : { hat: toy.id === 'none' ? null : (toy.id as Look['hat']) });
      markSeen(toy.id);
      this.changed();
    }
    this.sfx('change');
    this.render();
    this.dress();
  }

  private dress(): void {
    for (const s of this.shoppers) {
      const [plastic, hat] = [PLASTICS[s.at.plastic], HATS[s.at.hat]];
      this.turntable?.dress(s.who, { finish: plastic.id, hat: hat.id === 'none' ? null : hat.id }, owned(plastic), owned(hat));
    }
  }

  private render(): void {
    const { won, all } = toyCount();
    const medals = medalCount();
    this.score.textContent = `★ ${medals} medal${medals === 1 ? '' : 's'}  ·  ${won} of ${all} toys won`;
    const fresh = newToys();
    for (const s of this.shoppers) {
      s.box.style.display = s.who < this.players ? '' : 'none';
      s.rows.replaceChildren();
      for (const row of ROWS) {
        const toy = row === 'wear' ? null : SHELF[row][s.at[row]];
        const line = make('div', `opt${s.row === row ? ' sel' : ''}`, s.rows);
        make('div', 'name', line, ROW_NAMES[row]);
        const val = make('div', 'val', line);
        for (const [arrow, by] of [['◀', -1], ['▶', 1]] as const) {
          const button = make('span', 'arrow', val, arrow);
          if (by < 0) make('b', !toy || owned(toy) ? '' : 'locked', val, toy ? toy.title : wearsNew(s.who) ? 'ON' : 'OFF');
          button.addEventListener('click', (e) => {
            e.stopPropagation();
            this.step(s, row, by);
          });
        }
        line.addEventListener('click', () => this.step(s, row, 1));
        if (row === 'wear') continue;
        const pips = make('div', 'pips', s.rows);
        SHELF[row].forEach((t, i) => {
          const pip = make('i', `${fresh.has(t.id) ? 'new' : owned(t) ? 'won' : ''}${i === s.at[row] ? ' on' : ''}`, pips);
          pip.title = t.title;
          pip.addEventListener('click', () => this.pick(s, row, i));
        });
      }
      if (s.row === 'wear') {
        make('div', 'how', s.rows, wearsNew(s.who) ? 'A new toy goes on as soon as you win it' : 'A new toy waits in here until you put it on');
        continue;
      }
      const toy = SHELF[s.row][s.at[s.row]];
      const how = make('div', `how${owned(toy) ? ' won' : ''}`, s.rows);
      if (!owned(toy)) {
        make('b', '', how, 'To win it: ');
        how.append(typeof toy.needs === 'number' ? `${toy.how} (you have ${medals})` : toy.how);
        if (typeof toy.needs === 'string' && toy.needs.startsWith('base-')) make('div', '', how, `(${BASES_HINT}.)`).style.cssText = 'font-size:11px; opacity:0.75';
      } else how.textContent = toy.needs === undefined ? '' : `★ Won: ${toy.how.toLowerCase().startsWith('win any') ? 'enough medals' : toy.how}`;
    }
  }

  private lastTurn = 0;
  /** Turns the soldiers round, for as long as the page is open. */
  private readonly turn = (now: number): void => {
    if (!this.open || !this.turntable) return;
    requestAnimationFrame(this.turn);
    if (now - this.lastTurn < 30) return;
    this.lastTurn = now;
    for (const s of this.shoppers) if (s.who < this.players) this.turntable.draw(s.who, s.picture, now / 1000);
  };
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  parent.appendChild(e);
  return e;
}

/** What a toy that hasn't been won looks like. */
const GREY = matt(0x5d625c);

/** A little studio of its own, with a soldier in it for each player. The shapes and plastics are the game's. */
class Turntable {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(24, SIZE.w / SIZE.h, 0.1, 30);
  private readonly men = [0, 1].map(() => createFigureMesh(0, ARMY_GREEN));

  constructor() {
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(SIZE.w, SIZE.h, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const studio = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = studio.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    studio.dispose();
    const sun = new THREE.DirectionalLight(0xfff2dc, 2.1);
    sun.position.set(-3, 5, -5);
    const rim = new THREE.DirectionalLight(0xdfeaff, 1.1);
    rim.position.set(4, 4, 5);
    this.scene.add(sun, rim, new THREE.HemisphereLight(0xe6eef6, 0x6a6450, 0.6), ...this.men);
    // From the knees up: it's his hat that matters.
    this.camera.position.set(0, 1.95, -4.1);
    this.camera.lookAt(0, 1.47, 0);
  }

  dress(who: Who, look: Look, plasticWon: boolean, hatWon: boolean): void {
    const man = this.men[who];
    dressUp(man, null, undefined, undefined); // (a clean start: what's grey stays grey)
    dressFigure(man, 'stand', plasticWon ? look : { ...look, finish: 'green' });
    if (!plasticWon) man.material = GREY;
    if (hatWon) return;
    for (const part of hatOn(man)) part.traverse((o) => o instanceof THREE.Mesh && (o.material = GREY));
  }

  draw(who: Who, on: HTMLCanvasElement, time: number): void {
    this.men.forEach((man, i) => (man.visible = i === who));
    this.men[who].rotation.y = time * 0.7;
    this.renderer.render(this.scene, this.camera);
    const ctx = on.getContext('2d');
    ctx?.clearRect(0, 0, on.width, on.height);
    ctx?.drawImage(this.renderer.domElement, 0, 0);
  }
}
