import { changeProfile, profile } from './Profile';
import type { Finish, ToyName } from '../look/toys';
import type { Who } from '../look/outfit';
import { FRIENDLY_BASES, MISSION, type Keepsake, type Mission } from './config';

/** Everything there's a medal for. These ids are what's saved: add to them, but never change or reuse one. */
export type MedalId = `win-${Mission}` | `base-${Keepsake}` | 'big-gun' | 'ghost';

/** A toy in the Toy Box, and how it's won: a medal, so many medals, every one of several, or nothing at all. */
export interface ToyInfo<Id extends string = string> {
  id: Id;
  title: string;
  /** How to win it, as an order. */
  how: string;
  needs?: MedalId | MedalId[] | number;
}

const WINS: MedalId[] = ['win-8', 'win-1', 'win-2', 'win-3', 'win-4', 'win-5', 'win-6', 'win-7', 'win-9'];

export const PLASTICS: ToyInfo<Finish>[] = [
  { id: 'green', title: 'Army green', how: '' },
  { id: 'pink', title: 'Bubblegum pink', how: 'Win any 3 medals', needs: 3 },
  { id: 'orange', title: 'Tangerine orange', how: 'Win any 6 medals', needs: 6 },
  { id: 'white', title: 'Snow white', how: 'Win any 9 medals', needs: 9 },
  { id: 'purple', title: 'Grape purple', how: 'Win any 12 medals', needs: 12 },
  { id: 'chocolate', title: 'Chocolate', how: 'Win any 15 medals', needs: 15 },
  { id: 'black', title: 'Night raid black', how: 'Win Day to Night', needs: 'win-1' },
  { id: 'camouflage', title: 'Jungle camouflage', how: 'Win Jungle Strike', needs: 'win-2' },
  { id: 'ghost', title: 'The Ghost', how: 'Win Prison Break with stealth rating S', needs: 'ghost' },
  { id: 'gold', title: 'Solid gold', how: 'Win all nine levels', needs: WINS },
];

export const HATS: ToyInfo<ToyName | 'none'>[] = [
  { id: 'none', title: 'Army helmet', how: '' },
  { id: 'orangeCover', title: 'Orange helmet', how: '' },
  { id: 'tinHat', title: 'Tin hat', how: 'Fire the big gun in Trench Jungle', needs: 'big-gun' },
  { id: 'crown', title: "Cooper's crown", how: "Drive into Cooper's Base", needs: 'base-trophy' },
  { id: 'heartBoppers', title: "Mum's bouncy hearts", how: "Drive into Mum's Base", needs: 'base-hearts' },
  { id: 'chefsHat', title: "Dad's chef's hat", how: "Drive into Dad's Base", needs: 'base-barbecue' },
  { id: 'dinosaurHood', title: "Innes' dinosaur", how: "Drive into Innes' Base", needs: 'base-dinosaur' },
  { id: 'bobbleHat', title: "Granny's bobble hat", how: "Drive into Granny's Base", needs: 'base-yarn' },
  { id: 'flatCap', title: "Grandpa's flat cap", how: "Drive into Grandpa's Base", needs: 'base-golf' },
  { id: 'cupcake', title: "Auntie Claire's cupcake", how: "Drive into Auntie Claire's Base", needs: 'base-cupcake' },
  { id: 'footballFan', title: "Uncle Steven's football", how: "Drive into Uncle Steven's Base", needs: 'base-football' },
  { id: 'gasMask', title: 'Gas mask', how: 'Win Trench Jungle', needs: 'win-8' },
  { id: 'knightsHelm', title: "Knight's helm", how: 'Win Castle Siege', needs: 'win-3' },
  { id: 'spaceHelmet', title: 'Space helmet', how: 'Reach the rocket in Zombie Attack', needs: 'win-4' },
  { id: 'jailersHat', title: "Jailer's hat and keys", how: 'Get home in Prison Break', needs: 'win-5' },
  { id: 'tartanBunnet', title: 'Tartan bunnet', how: 'Win Under Siege', needs: 'win-6' },
  { id: 'saucer', title: 'Flying saucer', how: 'Build all four bases in Moon Buggy', needs: 'win-7' },
  { id: 'mortarboard', title: 'Mortarboard', how: 'Raise the flag in Penicuik', needs: 'win-9' },
];

const TOY_LIST: ToyInfo[] = [...PLASTICS, ...HATS];

/** The bases are on these levels only, so say so. */
export const BASES_HINT = 'The family bases are in Day to Night, Castle Siege, Zombie Attack and Under Siege';

const has = (medals: Record<string, number>, id: string) => Object.prototype.hasOwnProperty.call(medals, id);

function owns(medals: Record<string, number>, toy: ToyInfo): boolean {
  const { needs } = toy;
  if (needs === undefined) return true;
  if (typeof needs === 'number') return Object.keys(medals).length >= needs;
  return (Array.isArray(needs) ? needs : [needs]).every((id) => has(medals, id));
}

export const owned = (toy: ToyInfo): boolean => owns(profile().medals, toy);
export const hasMedal = (id: MedalId): boolean => has(profile().medals, id);
export const medalCount = (): number => Object.keys(profile().medals).length;
export const toyNamed = (id: string): ToyInfo | undefined => TOY_LIST.find((t) => t.id === id);
export const isPlastic = (toy: ToyInfo): toy is ToyInfo<Finish> => (PLASTICS as ToyInfo[]).includes(toy);
/** What a medal wins by itself, and then any set it'd be the last of. */
export const toysFor = (id: MedalId): ToyInfo[] => [
  ...TOY_LIST.filter((t) => t.needs === id),
  ...TOY_LIST.filter((t) => Array.isArray(t.needs) && t.needs.includes(id) && t.needs.every((n) => n === id || hasMedal(n))),
];

const BASES = FRIENDLY_BASES.map((b): MedalId => `base-${b.keepsake}`);
/** The medals each level has to give. */
const ON_LEVEL: Record<Mission, readonly MedalId[]> = {
  1: ['win-1', ...BASES],
  2: ['win-2'],
  3: ['win-3', ...BASES],
  4: ['win-4', ...BASES],
  5: ['win-5', 'ghost'],
  6: ['win-6', ...BASES],
  7: ['win-7'],
  8: ['big-gun', 'win-8'],
  9: ['win-9'],
};
/** The ones it still has. */
export const leftOn = (mission: Mission): MedalId[] => ON_LEVEL[mission].filter((id) => !hasMedal(id));
/** The same for the level being played, kept up to date, so that it can be asked every frame. */
export const toFind = new Set<MedalId>(leftOn(MISSION));
/** The toys some medals would win, in words, with the family's hats all in one. */
export function inWords(ids: MedalId[]): string {
  const hats = ids.filter((id) => BASES.includes(id));
  const rest = ids.filter((id) => !hats.includes(id));
  return [...(hats.length > 1 ? rest : ids).flatMap(toysFor).map((t) => t.title), ...(hats.length > 1 ? [`${hats.length} family hats`] : [])].join(', ');
}

export const toyCount = (): { won: number; all: number } => {
  const { medals } = profile();
  const toWin = TOY_LIST.filter((t) => t.needs !== undefined);
  return { won: toWin.filter((t) => owns(medals, t)).length, all: toWin.length };
};

const isNew = (toy: ToyInfo, medals: Record<string, number>, seen: string[]) => toy.needs !== undefined && !seen.includes(toy.id) && owns(medals, toy);
/** The toys that have been won but not looked at in the Toy Box yet. */
export function newToys(): Set<string> {
  const { medals, seen } = profile();
  return new Set(TOY_LIST.filter((t) => isNew(t, medals, seen)).map((t) => t.id));
}
export function markSeen(id: string): void {
  if (newToys().has(id)) changeProfile((p) => p.seen.push(id));
}

/** The medals asked for already on this page, so that asking every frame costs nothing. */
const asked = new Set<MedalId>();

type WonListener = (toys: ToyInfo[], winners: readonly Who[]) => void;
let onWon: WonListener | null = null;
/** What to do when toys are won: the HUD shows a card. */
export function whenWon(run: WonListener): void {
  onWon = run;
}

/**
 * Gives a medal, the first time it's earned. Call it as often as you like. It counts for both players,
 * but the toy goes on whoever won it: say who, unless it was both of them.
 */
export function award(id: MedalId, winners: readonly Who[] = [0, 1]): void {
  if (asked.has(id)) return;
  asked.add(id);
  toFind.delete(id);
  if (hasMedal(id)) return;
  const before = new Set(TOY_LIST.filter(owned));
  changeProfile((p) => (p.medals[id] = Date.now()));
  const won = TOY_LIST.filter((t) => !before.has(t) && owned(t));
  if (won.length) onWon?.(won, winners);
}
