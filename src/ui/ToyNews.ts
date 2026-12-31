import type { FriendlyBase } from '../core/config';
import { isPlastic, toFind, toyNamed, toysFor, type MedalId, type ToyInfo } from '../core/medals';
import { setLook, wearsNew, type Look, type Who } from '../look/outfit';

export const TOY_NEWS_STYLE = `
.hud .toycard, .hud .toychip { position:absolute; left:0; bottom:min(336px, calc(100% - 150px)); z-index:6; display:none; align-items:center; border-left:none; border-radius:0 10px 10px 0; }
.hud .toycard.right, .hud .toychip.right { left:auto; right:0; border-left:1px solid rgba(214,196,138,0.45); border-right:none; border-radius:10px 0 0 10px; }
.hud.wide .toycard:not(.low), .hud.wide .toychip:not(.low) { top:20%; bottom:auto; }
.hud .toycard { gap:14px; padding:10px 20px 11px 16px; max-width:min(400px, 92%); box-sizing:border-box; }
.hud .toycard.low, .hud .toychip.low { bottom:4%; }
.hud .toycard .star { font-size:44px; line-height:44px; color:#ffd24a; text-shadow:0 0 16px rgba(255,200,60,0.8); }
.hud .toycard .big { font-size:22px; color:#ff9ae2; text-shadow:0 2px 6px #000; }
.hud .toycard .what { font-size:17px; font-weight:800; color:#ffd24a; }
.hud .toycard .on { font-size:14px; font-weight:800; color:#9be27a; margin-top:1px; }
.hud .toycard .small { font-size:12px; line-height:1.55; opacity:0.92; margin-top:2px; }
.hud .toychip { gap:4px; padding:5px 14px 6px 10px; font-size:12.5px; font-weight:800; letter-spacing:0.5px; }
.hud .toychip i { font-style:normal; min-width:18px; text-align:right; color:#ffd24a; font-variant-numeric:tabular-nums; }
.hud .toycard .key, .hud .toychip .key { margin-left:0; }
.hud .tofind { position:absolute; right:18px; bottom:18px; max-width:236px; padding:7px 12px 8px; box-sizing:border-box; font-size:11.5px; line-height:1.35; }
.hud.coop .tofind { max-width:196px; transform:scale(0.88); transform-origin:bottom right; }
.hud.coop-secondary .tofind { right:auto; left:18px; transform-origin:bottom left; }
.hud .tofind .title { font-size:12px; color:#ff9ae2; }
.hud .tofind div + div { margin-top:4px; }
.hud .tofind b { display:block; color:#ffd24a; font-size:12.5px; }
`;

/** How long a NEW TOY card stays up, and how long the pause button goes straight to the Toy Box once it has come. */
const CARD_TIME = 7;
const OFFER_TIME = 30;
/** Where what hasn't been shown off yet waits while the next level loads. */
const KEY = 'cooper-toybox-news';

interface News {
  toys: ToyInfo[];
  /** Whoever won it: it goes on them. */
  winners: readonly Who[];
}

/** How the screen stands for this player. */
export interface NewsState {
  paused: boolean;
  /** Something else is being announced: wait. */
  busy: boolean;
  victory: boolean;
  /** The pause button, on what this player's using. */
  button: string;
  at: { x: number; z: number };
  /** The family bases on this level's map, if it has one. */
  bases: readonly FriendlyBase[];
}

/**
 * One player's news of toys: a corner panel of what this level still has to win, a card when they win
 * something, which goes on them there and then, and a few seconds in which pausing goes straight to the Toy Box.
 */
export class ToyNews {
  private readonly card: HTMLElement;
  private readonly chip: HTMLElement;
  readonly panel: HTMLElement;
  private readonly queue: News[] = [];
  private age = CARD_TIME;
  private offer = 0;
  private shown = '';
  /** What the last card was about, for the Toy Box to open at. */
  row: 'plastic' | 'hat' = 'hat';

  constructor(private readonly root: HTMLElement, private readonly who: Who, private readonly chime: () => void) {
    this.panel = add('div', 'panel tofind', root);
    this.card = add('div', 'panel toycard', root);
    this.chip = add('div', 'panel toychip', root);
  }

  tell(toys: ToyInfo[], winners: readonly Who[]): void {
    this.queue.push({ toys, winners });
  }

  update(dt: number, state: NewsState): void {
    if (state.paused) {
      for (const e of [this.card, this.chip, this.panel]) e.style.display = 'none';
      return;
    }
    this.age += dt;
    this.offer = Math.max(0, this.offer - dt);
    if (this.age >= CARD_TIME && !state.busy && this.queue.length) this.show(this.queue.shift()!, state.button);
    // From the outer edge, never across the other player's half. One above the other, from the side their map isn't on.
    const right = (this.who === 1) !== this.root.classList.contains('wide');
    const out = Math.max(0, 1 - this.age / 0.35, 1 - (CARD_TIME - this.age) / 0.35);
    this.card.style.display = this.age < CARD_TIME ? 'flex' : 'none';
    this.card.style.transform = `translateX(${(right ? 110 : -110) * Math.min(1, out)}%)`;
    const waiting = this.age >= CARD_TIME && this.offer > 0;
    this.chip.style.display = waiting ? 'flex' : 'none';
    if (waiting) this.write(this.chip, `<span class="key">${state.button}</span>TOY BOX<i>${Math.ceil(this.offer)}</i>`);
    for (const e of [this.card, this.chip]) {
      e.classList.toggle('low', state.victory); // clear of the words
      e.classList.toggle('right', right);
    }
    const list = state.victory ? '' : this.list(state);
    this.panel.style.display = list ? '' : 'none';
    if (list !== this.shown) this.panel.innerHTML = this.shown = list;
  }

  private show({ toys, winners }: News, button: string): void {
    const wear = winners.includes(this.who) && wearsNew(this.who);
    const look: Partial<Look> = {};
    for (const toy of toys) {
      if (isPlastic(toy)) look.finish = toy.id;
      else look.hat = toy.id as Look['hat'];
    }
    if (wear) setLook(this.who, look);
    this.row = look.hat ? 'hat' : 'plastic';
    this.card.replaceChildren();
    add('div', 'star', this.card, '★');
    const words = add('div', '', this.card);
    add('div', 'stencil big', words, toys.length > 1 ? 'NEW TOYS!' : 'NEW TOY!');
    for (const toy of toys) add('div', 'what', words, toy.title);
    if (wear) add('div', 'on', words, "You're wearing it now!");
    add('div', 'small', words).innerHTML = `<span class="key">${button}</span>opens the TOY BOX${wear ? ': change it there, or turn off <b>Wear new toys</b>' : ', to put it on'}`;
    this.age = 0;
    this.offer = OFFER_TIME;
    this.chime();
  }

  /** Whether pausing now should go to the Toy Box. It only does it once. */
  takeOffer(): boolean {
    const open = this.offer > 0;
    this.offer = 0;
    if (open) this.age = CARD_TIME;
    return open;
  }

  /** What's left to win here, and where. Nothing, once it's all been won. */
  private list({ bases, at }: NewsState): string {
    let html = '';
    const line = (what: string, how: string) => (html += `<div><b>${what}</b>${how}</div>`);
    for (const id of toFind) {
      const toys = id.startsWith('base-') ? [] : toysFor(id);
      if (toys.length) line(toys.map((t) => t.title).join(' + '), toys[0].how.replace(/ in [A-Z][\w ]+$/, '')); // (they know where they are)
    }
    const hats = bases.filter((b) => toFind.has(baseMedal(b))).map((b) => ({ b, d: Math.hypot(b.x - at.x, b.z - at.z) }));
    if (hats.length) {
      const { b, d } = hats.reduce((a, c) => (c.d < a.d ? c : a));
      line(hats.length > 1 ? `${hats.length} family hats` : toysFor(baseMedal(b))[0].title, `${hats.length > 1 ? 'Nearest: ' : 'Drive into '}${b.name}, ${Math.round(d / 10) * 10} m`);
    }
    return html && `<div class="stencil title">★ TOYS TO WIN HERE</div>${html}`;
  }

  private write(e: HTMLElement, html: string): void {
    if (e.dataset.shown === html) return;
    e.innerHTML = e.dataset.shown = html;
  }

  /** The next level is another page, so whatever this one didn't get round to goes with it. */
  keep(): void {
    try {
      if (this.offer <= 0 && !this.queue.length) return;
      sessionStorage.setItem(KEY, JSON.stringify({ offer: this.offer, cards: this.queue.map((n) => ({ toys: n.toys.map((t) => t.id), winners: n.winners })) }));
    } catch {
      /* it's still in the Toy Box, marked NEW */
    }
  }

  /** What the last level didn't get round to. `tell` is told of each card. */
  recall(tell: (toys: ToyInfo[], winners: readonly Who[]) => void): void {
    try {
      const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { offer: number; cards: { toys: string[]; winners: Who[] }[] } | null;
      sessionStorage.removeItem(KEY);
      if (!kept) return;
      this.offer = Math.min(OFFER_TIME, Number(kept.offer) || 0);
      for (const { toys, winners } of kept.cards) {
        const known = toys.map(toyNamed).filter((t) => t !== undefined);
        if (known.length) tell(known, winners);
      }
    } catch {
      /* it's still in the Toy Box, marked NEW */
    }
  }
}

const baseMedal = (b: FriendlyBase): MedalId => `base-${b.keepsake}`;

function add(tag: 'div', className: string, parent: HTMLElement, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  parent.appendChild(e);
  return e;
}
