import type { Mission } from '../core/config';
import type { Song, TuneNote } from './Music';

/**
 * The Christmas music: a carol for each level, in place of its usual tune, arranged for the same
 * band with sleigh bells. All of them are old enough to be out of copyright, and they're written
 * out here as notes: `G4:4` is a G for four steps (a crotchet), `-:4` a rest.
 */

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function notes(text: string): TuneNote[] {
  const out: TuneNote[] = [];
  let step = 0;
  for (const word of text.split(/[\s|]+/).filter(Boolean)) {
    const [, letter, accidental, octave, length] = /^([A-G-])([#b]?)(\d?):(\d+)$/.exec(word) ?? [];
    if (!letter) throw new Error(`Not a note: ${word}`);
    const steps = Number(length);
    if (letter !== '-') out.push({ step, steps, midi: 12 * (Number(octave) + 1) + LETTERS[letter] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0) });
    step += steps;
  }
  return out;
}

const C = 48;
const D = 50;
const E = 40;
const F = 41;
const G = 43;
const A = 45;
const B = 47;
const maj = (...roots: number[]): Song['chords'] => roots.map((r) => [r, 'maj']);

/** What a carol leaves out of a song: there's no tune to make up. */
const WRITTEN = { rhythm: [], key: C, tuneNotes: [], tuneOctave: 0, seed: 0 };

const JINGLE_CHORUS = `
  E4:4 E4:4 E4:8 | E4:4 E4:4 E4:8 | E4:4 G4:4 C4:6 D4:2 | E4:16 |
  F4:4 F4:4 F4:6 F4:2 | F4:4 E4:4 E4:4 E4:2 E4:2 | E4:4 D4:4 D4:4 E4:4 | D4:8 G4:8 |
  E4:4 E4:4 E4:8 | E4:4 E4:4 E4:8 | E4:4 G4:4 C4:6 D4:2 | E4:16 |
  F4:4 F4:4 F4:6 F4:2 | F4:4 E4:4 E4:4 E4:2 E4:2 | G4:4 G4:4 F4:4 D4:4 | C4:16 |`;

/** Jingle Bells: a march on the bugle. */
const JINGLE_BELLS: Song = {
  ...WRITTEN,
  bpm: 176,
  chords: maj(C, C, C, C, F, C, G, G, C, C, C, C, F, C, G, C, C, C, C, F, F, G, G, C, C, C, C, F, F, G, G, C),
  drums: {
    kick: ['x.......x.......'],
    snare: ['....x.......x...', '....x.......x...', '....x.......x...', '....x...x.x.x...'],
    sleigh: ['x...o...x...o...'],
  },
  bass: 'r.......f.......',
  bassWave: 'triangle',
  lead: 'bugle',
  second: 'bells',
  melody: notes(`${JINGLE_CHORUS}
    G3:4 E4:4 D4:4 C4:4 | G3:12 G3:2 G3:2 | G3:4 E4:4 D4:4 C4:4 | A3:16 |
    A3:4 F4:4 E4:4 D4:4 | B3:16 | G4:4 G4:4 F4:4 D4:4 | E4:16 |
    G3:4 E4:4 D4:4 C4:4 | G3:16 | G3:4 E4:4 D4:4 C4:4 | A3:12 A3:4 |
    A3:4 F4:4 E4:4 D4:4 | G4:4 G4:4 G4:4 G4:4 | A4:4 G4:4 F4:4 D4:4 | C4:8 G4:8`),
  pad: false,
};

/** Dusk falls to We Three Kings on a flute. */
const THREE_KINGS: Song = {
  ...WRITTEN,
  bpm: 112,
  bar: 12,
  chords: [[E, 'min'], [E, 'min'], [E, 'min'], [E, 'min'], [G, 'maj'], [G, 'maj'], [A, 'min'], [E, 'min'], [G, 'maj'], [C, 'maj'], [G, 'maj'], [C, 'maj'], [G, 'maj'], [A, 'min'], [G, 'maj'], [C, 'maj']],
  drums: { kick: ['x.....o.....'], sleigh: ['x...o.x...o.'], tom: ['............', '............', '............', '......o.o.o.'] },
  bass: 'r...f.o...f.',
  bassWave: 'triangle',
  lead: 'flute',
  second: 'bells',
  melody: notes(`
    B4:4 A4:2 G4:4 E4:2 | F#4:2 G4:2 F#4:2 E4:6 | B4:4 A4:2 G4:4 E4:2 | F#4:2 G4:2 F#4:2 E4:6 |
    G4:4 G4:2 A4:4 A4:2 | B4:4 B4:2 D5:2 C5:2 B4:2 | A4:2 B4:2 A4:2 G4:4 F#4:2 | E4:6 F#4:6 |
    G4:4 G4:2 G4:4 D4:2 | G4:4 E4:2 G4:6 | G4:4 G4:2 G4:4 D4:2 | G4:4 E4:2 G4:6 |
    G4:4 G4:2 A4:4 B4:2 | C5:4 B4:2 A4:4 B4:2 | G4:4 G4:2 G4:4 D4:2 | G4:4 E4:2 G4:6`),
  pad: true,
};

/** O Christmas Tree on the marimba, with the jungle's bongos. */
const CHRISTMAS_TREE: Song = {
  ...WRITTEN,
  bpm: 108,
  bar: 12,
  chords: maj(F, F, C, F, F, F, C, F, F, C, C, F, F, F, C, F),
  drums: { kick: ['x...........'], bongoHi: ['x..x..x.x...'], bongoLo: ['..x.....x.x.'], sleigh: ['x.o.x.o.x.o.'] },
  bass: 'r...f...f...',
  bassWave: 'sine',
  lead: 'marimba',
  second: 'bells',
  melody: notes(`
    F4:3 F4:1 F4:4 G4:4 | A4:3 A4:1 A4:6 A4:2 | G4:2 A4:2 Bb4:4 E4:4 | G4:4 F4:4 C4:4 |
    F4:3 F4:1 F4:4 G4:4 | A4:3 A4:1 A4:6 A4:2 | G4:2 A4:2 Bb4:4 E4:4 | G4:4 F4:4 -:2 C5:2 |
    C5:2 A4:2 D5:6 C5:2 | C5:2 Bb4:2 Bb4:6 Bb4:2 | Bb4:2 G4:2 C5:6 Bb4:2 | Bb4:2 A4:2 A4:4 C4:4 |
    F4:3 F4:1 F4:4 G4:4 | A4:3 A4:1 A4:6 A4:2 | G4:2 A4:2 Bb4:4 E4:4 | G4:4 F4:4 C4:4`),
  pad: false,
};

/** Good King Wenceslas, as old as the castles: a lute over a drone, with a tabor. */
const WENCESLAS: Song = {
  ...WRITTEN,
  bpm: 138,
  chords: maj(G, G, C, G, G, G, C, G, G, G, C, G, D, D, G, C, G),
  drums: { tom: ['x...o...x..o....', 'x...o...x.o.o...'], sleigh: ['x...x...x...x...'] },
  bass: 'r.......f.......',
  bassWave: 'sawtooth',
  lead: 'lute',
  second: 'flute',
  melody: notes(`
    G4:4 G4:4 G4:4 A4:4 | G4:4 G4:4 D4:8 | E4:4 D4:4 E4:4 F#4:4 | G4:8 G4:8 |
    G4:4 G4:4 G4:4 A4:4 | G4:4 G4:4 D4:8 | E4:4 D4:4 E4:4 F#4:4 | G4:8 G4:8 |
    D5:4 C5:4 B4:4 A4:4 | B4:4 A4:4 G4:8 | E4:4 D4:4 E4:4 F#4:4 | G4:8 G4:8 |
    D4:4 D4:4 E4:4 F#4:4 | G4:4 G4:4 A4:8 | D5:4 C5:4 B4:4 A4:4 | G4:8 C5:8 | G4:16`),
  pad: false,
};

/** Carol of the Bells for the zombies: four notes, round and round, over a heartbeat. */
const BELLS: Song = {
  ...WRITTEN,
  bpm: 118,
  bar: 12,
  chords: [[E, 'min'], [G, 'maj'], [C - 12, 'maj'], [A, 'min'], [E, 'min'], [G, 'maj'], [C - 12, 'maj'], [E, 'min'], [E, 'min'], [G, 'maj'], [C - 12, 'maj'], [A, 'min'], [E, 'min'], [G, 'maj'], [C - 12, 'maj'], [E, 'min']],
  drums: { kick: ['x..x........'], tom: ['............', '........x.x.'], sleigh: ['x...o...o...'] },
  bass: 'r...r...f...',
  bassWave: 'triangle',
  lead: 'bells',
  second: 'marimba',
  melody: notes(`
    ${'G4:4 F#4:2 G4:2 E4:4 | '.repeat(4)}
    ${'B4:4 A4:2 B4:2 G4:4 | '.repeat(4)}
    ${'G5:4 F#5:2 G5:2 E5:4 | '.repeat(4)}
    ${'G4:4 F#4:2 G4:2 E4:4 | '.repeat(3)} E4:12`),
  pad: true,
};

/** God Rest Ye Merry, Gentlemen, creeping about the prison. */
const GOD_REST_YE: Song = {
  ...WRITTEN,
  bpm: 138,
  chords: [[E, 'min'], [C - 12, 'maj'], [A, 'min'], [B - 12, 'maj'], [E, 'min'], [C - 12, 'maj'], [A, 'min'], [B - 12, 'maj'], [A, 'min'], [G, 'maj'], [E, 'min'], [D - 12, 'maj'], [G, 'maj'], [B - 12, 'maj'], [E, 'min'], [D - 12, 'maj'], [G, 'maj'], [B - 12, 'maj'], [E, 'min']],
  drums: { kick: ['x.......x.....o.'], snare: ['....o.......o...'], sleigh: ['x...o...x...o...'] },
  bass: 'r...t...f...t...',
  bassWave: 'triangle',
  lead: 'flute',
  second: 'lute',
  melody: notes(`
    E4:4 B4:4 B4:4 A4:4 | G4:4 F#4:4 E4:4 D4:4 | E4:4 F#4:4 G4:4 A4:4 | B4:12 E4:4 |
    E4:4 B4:4 B4:4 A4:4 | G4:4 F#4:4 E4:4 D4:4 | E4:4 F#4:4 G4:4 A4:4 | B4:12 B4:4 |
    C5:4 A4:4 B4:4 C5:4 | D5:4 E5:4 B4:4 A4:4 | G4:4 E4:4 F#4:4 G4:4 | A4:8 G4:4 A4:4 |
    B4:8 C5:4 B4:4 | B4:4 A4:4 G4:4 F#4:4 | E4:8 G4:2 F#4:2 E4:4 | A4:8 G4:4 A4:4 |
    B4:4 C5:4 D5:4 E5:4 | B4:4 A4:4 G4:4 F#4:4 | E4:12 E4:4`),
  pad: false,
};

/** Deck the Halls: a jig for the jailbreak. */
const DECK_THE_HALLS: Song = {
  ...WRITTEN,
  bpm: 152,
  chords: maj(C, C, G, C, C, C, G, C, G, C, C, G, C, C, F, C),
  drums: { tom: ['x..o..x.x..o..x.'], sleigh: ['x...x...x...x...'] },
  bass: 'r...f...r...f...',
  bassWave: 'sawtooth',
  lead: 'lute',
  second: 'bells',
  melody: notes(`
    G4:6 F4:2 E4:4 D4:4 | C4:4 D4:4 E4:4 C4:4 | D4:2 E4:2 F4:2 D4:2 E4:6 D4:2 | C4:4 B3:4 C4:8 |
    G4:6 F4:2 E4:4 D4:4 | C4:4 D4:4 E4:4 C4:4 | D4:2 E4:2 F4:2 D4:2 E4:6 D4:2 | C4:4 B3:4 C4:8 |
    D4:6 E4:2 F4:4 D4:4 | E4:6 F4:2 G4:4 D4:4 | E4:2 F#4:2 G4:4 A4:2 B4:2 C5:4 | B4:4 A4:4 G4:8 |
    G4:6 F4:2 E4:4 D4:4 | C4:4 D4:4 E4:4 C4:4 | A4:2 A4:2 A4:2 A4:2 G4:6 F4:2 | E4:4 D4:4 C4:8`),
  pad: false,
};

/** Silent Night, floating about on the Moon. */
const SILENT_NIGHT: Song = {
  ...WRITTEN,
  bpm: 72,
  bar: 12,
  chords: maj(C, C, G, C, F, C, F, C, G, C, C, C),
  drums: { sleigh: ['o.....o.....'] },
  bass: 'r.....f.....',
  bassWave: 'sine',
  lead: 'bells',
  second: 'flute',
  melody: notes(`
    G4:3 A4:1 G4:2 E4:6 | G4:3 A4:1 G4:2 E4:6 | D5:4 D5:2 B4:6 | C5:4 C5:2 G4:6 |
    A4:4 A4:2 C5:3 B4:1 A4:2 | G4:3 A4:1 G4:2 E4:6 | A4:4 A4:2 C5:3 B4:1 A4:2 | G4:3 A4:1 G4:2 E4:6 |
    D5:4 D5:2 F5:3 D5:1 B4:2 | C5:6 E5:6 | C5:3 G4:1 E4:2 G4:3 F4:1 D4:2 | C4:12`),
  pad: true,
};

/** We Wish You a Merry Christmas, all the way down the hill. */
const WE_WISH_YOU: Song = {
  ...WRITTEN,
  bpm: 150,
  bar: 12,
  chords: [[G, 'maj'], [C, 'maj'], [A, 'maj'], [D, 'maj'], [B - 12, 'maj'], [E, 'min'], [A, 'min'], [G, 'maj'], [G, 'maj'], [D, 'maj'], [A, 'maj'], [D, 'maj'], [G, 'maj'], [G, 'maj'], [A, 'min'], [G, 'maj']],
  drums: { kick: ['x...........'], snare: ['....o...o...'], sleigh: ['x...o...o...'] },
  bass: 'r...f...f...',
  bassWave: 'triangle',
  lead: 'bugle',
  second: 'bells',
  melody: notes(`
    G4:4 G4:2 A4:2 G4:2 F#4:2 | E4:4 E4:4 E4:4 | A4:4 A4:2 B4:2 A4:2 G4:2 | F#4:4 D4:4 D4:4 |
    B4:4 B4:2 C5:2 B4:2 A4:2 | G4:4 E4:4 D4:2 D4:2 | E4:4 A4:4 F#4:4 | G4:8 D4:4 |
    G4:4 G4:4 G4:4 | F#4:8 F#4:4 | G4:4 F#4:4 E4:4 | D4:8 A4:4 |
    B4:4 A4:4 G4:4 | D5:4 D4:4 D4:2 D4:2 | E4:4 A4:4 F#4:4 | G4:8 D4:4`),
  pad: false,
};

export const CAROLS: Record<Mission, Song> = {
  1: JINGLE_BELLS,
  2: CHRISTMAS_TREE,
  3: WENCESLAS,
  4: BELLS,
  5: GOD_REST_YE,
  6: DECK_THE_HALLS,
  7: SILENT_NIGHT,
  8: { ...CHRISTMAS_TREE, bpm: 96, lead: 'flute', second: 'marimba' },
  9: WE_WISH_YOU,
};
export const NIGHT_CAROL = THREE_KINGS;

/** The Moon's Weird Side: Jingle Bells, except every note's been moved to the nearest whole tone. */
export function weirdCarol(weird: Song): Song {
  return { ...weird, drums: { ...weird.drums, sleigh: ['x...x...x...x...'] }, bpm: 168, chords: JINGLE_BELLS.chords.slice(0, 16).map(([r], i) => [r % 2 ? r + 1 : r, i % 4 === 3 ? 'min' : 'maj']), melody: notes(JINGLE_CHORUS).map((n) => ({ ...n, midi: n.midi % 2 ? n.midi + 1 : n.midi })), second: 'bells' };
}
