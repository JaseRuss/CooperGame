/**
 * What's been won, across every level and every visit: medals, the Moon's wonders and what each
 * player's wearing. It's kept in this browser (`localStorage`).
 *
 * This is a child's save, and every push to `main` reaches it. So never rename or reuse a medal's or a
 * toy's id, and whatever's in there that this version doesn't know about is kept as it is.
 */
export interface Outfit {
  /** Names from `FINISHES` and `TOYS` (`src/look/toys.ts`); no hat is null. */
  plastic: string;
  hat: string | null;
  /** Whether new toys wait in the Toy Box, and don't go on as soon as they're won. */
  waits?: boolean;
}

export interface Profile {
  v: number;
  /** Each medal won, and when. Which toys that wins is worked out afresh (see `medals.ts`), so they can be moved about. */
  medals: Record<string, number>;
  /** The Moon's wonders found so far, by id. */
  wonders: string[];
  /** Toys that have been looked at in the Toy Box, so aren't marked NEW. */
  seen: string[];
  outfits: [Outfit, Outfit];
}

const KEY = 'cooper-toybox';

const fresh = (): Profile => ({
  v: 1,
  medals: {},
  wonders: [],
  seen: [],
  // Player 2 starts in a bright cover over the helmet, so the two of them never look the same.
  outfits: [{ plastic: 'green', hat: null }, { plastic: 'green', hat: 'orangeCover' }],
});

/** What was last read or written: all there is if the browser won't keep anything. */
let last: Profile | null = null;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);

function tidy(saved: Record<string, unknown>): Profile {
  const base = fresh();
  const outfits = Array.isArray(saved.outfits) ? saved.outfits : [];
  const outfit = (i: 0 | 1): Outfit => {
    const o: unknown = outfits[i];
    if (!isObject(o)) return base.outfits[i];
    return { ...o, plastic: typeof o.plastic === 'string' ? o.plastic : 'green', hat: typeof o.hat === 'string' ? o.hat : null };
  };
  return {
    ...base,
    ...saved,
    v: typeof saved.v === 'number' ? saved.v : 1,
    medals: isObject(saved.medals) ? (saved.medals as Record<string, number>) : {},
    wonders: strings(saved.wonders),
    seen: strings(saved.seen),
    outfits: [outfit(0), outfit(1)],
  };
}

/** The save as it is now: read afresh each time, as another tab may have won something. */
export function profile(): Profile {
  let text: string | null;
  try {
    text = localStorage.getItem(KEY);
  } catch {
    return (last ??= fresh()); // not allowed to keep anything: it'll last as long as the page does
  }
  if (text === null) return (last ??= fresh());
  try {
    const saved: unknown = JSON.parse(text);
    if (!isObject(saved)) throw new Error('not a save');
    return (last = tidy(saved));
  } catch {
    // It's damaged. Put it aside, in case it can be mended by hand, and carry on with what we last had.
    const good = (last ??= fresh());
    try {
      localStorage.setItem(`${KEY}-damaged`, text);
      localStorage.setItem(KEY, JSON.stringify(good));
    } catch {
      /* full: leave it */
    }
    return good;
  }
}

/** Changes the save and writes it straight away, as levels change by loading the page again. */
export function changeProfile(change: (p: Profile) => void): Profile {
  const p = profile();
  change(p);
  last = p;
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* full, or not allowed: `last` has it for now */
  }
  return p;
}
