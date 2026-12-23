import type { Mission } from '../core/config';
import { mulberry32 } from '../utils/rng';
import { CHRISTMAS } from '../core/season';
import { CAROLS, NIGHT_CAROL, weirdCarol } from './carols';

/**
 * Each level's music, played live by a little step sequencer: drums, a bass line, chords and a
 * tune, all synthesised (no recordings). A song is a loop of bars; each bar is 16 steps
 * (sixteenth notes) over one chord. The tune is made up once from the song's seed, so it's the
 * same every time you play. (The Christmas carols, in carols.ts, are written out.)
 */

type Drum = 'kick' | 'snare' | 'hat' | 'bongoHi' | 'bongoLo' | 'tom' | 'sleigh';
type Lead = 'bugle' | 'flute' | 'marimba' | 'lute' | 'bells';

export interface Song {
  bpm: number;
  /** Steps in a bar: 16 unless it's in three time (12). The drum and bass patterns are as long as a bar. */
  bar?: number;
  /** One chord per bar: its root as a MIDI note, and major or minor. */
  chords: [number, 'maj' | 'min'][];
  /** 16 steps per bar: 'x' a hit, 'o' a soft hit, '.' nothing. A list is used bar by bar, cycling. */
  drums: Partial<Record<Drum, string[]>>;
  /** 16 steps: 'r' root, 'f' fifth, 'o' octave, 't' third, '.' rest. */
  bass: string;
  bassWave: OscillatorType;
  lead: Lead;
  /** Rhythm of the tune, bar by bar (cycling): 'x' starts a note. */
  rhythm: string[];
  /** The key's home note (MIDI). */
  key: number;
  /** Notes the tune picks from: 'chord' for the chord's own notes (a bugle), or a scale in semitones above the key. */
  tuneNotes: 'chord' | number[];
  /** Octaves above the chord root (or key) the tune sits. */
  tuneOctave: number;
  /** Soft sustained chords underneath. */
  pad: boolean;
  seed: number;
  /** A tune that's written out (as long as the chords), instead of one that's made up. */
  melody?: TuneNote[];
  /** What plays the tune the second time round, if it's something else. */
  second?: Lead;
}

// C3 = 48, D3 = 50, A2 = 45 ...
const C = 48;
const D = 50;
const A = 45;
const E = 40;
const G = 43;

/** Night Raid: slower and sneakier in D minor, a pulsing bass, soft pads and a lonely flute. The day battle switches to it as dark falls. */
const NIGHT_SONG: Song = {
  bpm: 92,
  chords: [[D, 'min'], [D, 'min'], [D - 4, 'maj'], [D - 5, 'min'], [D, 'min'], [D - 2, 'maj'], [D - 4, 'maj'], [D - 5, 'min']],
  drums: {
    kick: ['x.........x.....'],
    hat: ['..o...o...o...o.'],
    tom: ['................', '................', '................', '............o.o.'],
  },
  bass: 'r.o.f.o.r.o.f.o.',
  bassWave: 'triangle',
  lead: 'flute',
  rhythm: ['x.......x.......', '....x...........', 'x...x...x.......', '................'],
  key: D,
  tuneNotes: [0, 3, 5, 7, 10, 12],
  tuneOctave: 2,
  pad: true,
  seed: 29,
};

const BASE_SONGS: Record<Exclude<Mission, 6 | 7 | 8 | 9>, Song> = {
  // Day Battle: a jaunty toy-soldier march in C major, with a bugle playing the tune.
  1: {
    bpm: 112,
    chords: [[C, 'maj'], [C + 5, 'maj'], [C + 7, 'maj'], [C, 'maj'], [C, 'maj'], [C + 5, 'maj'], [C + 7, 'maj'], [C, 'maj']],
    drums: {
      kick: ['x.......x.......'],
      snare: ['....x.......x...', '....x.......x...', '....x.......x...', '....x...o.o.xoxo'],
    },
    bass: 'r...f...r...f...',
    bassWave: 'triangle',
    lead: 'bugle',
    rhythm: ['x..xx...x...x...', 'x...x...x.x.x...', 'x..xx...x...x.x.', 'x.......x.......'],
    key: C,
    tuneNotes: 'chord',
    tuneOctave: 1,
    pad: false,
    seed: 11,
  },
  // Jungle Strike: bongos and shakers under a marimba tune in A minor pentatonic.
  2: {
    bpm: 116,
    chords: [[A, 'min'], [A, 'min'], [A - 2, 'maj'], [A, 'min'], [A - 4, 'maj'], [A - 2, 'maj'], [A, 'min'], [A - 5, 'min']],
    drums: {
      kick: ['x.......x.......'],
      hat: ['o.o.o.o.o.o.o.o.'],
      bongoHi: ['x..x..x...x.x...'],
      bongoLo: ['..x.....x..x..x.'],
    },
    bass: 'r..r..f.r..r..o.',
    bassWave: 'sine',
    lead: 'marimba',
    rhythm: ['x.x..x..x.x..x..', 'x..x..x.x...x...', 'x.x..x..x.x..x.x', 'x...x...x..x....'],
    key: A,
    tuneNotes: [0, 3, 5, 7, 10, 12, 15],
    tuneOctave: 2,
    pad: false,
    seed: 47,
  },
  // Castle Siege: a lively jig in G major, a plucked lute over a drone bass, tabor and tambourine.
  3: {
    bpm: 126,
    chords: [[G, 'maj'], [G, 'maj'], [G + 5, 'maj'], [G + 7, 'maj'], [G, 'maj'], [G - 3, 'min'], [G + 5, 'maj'], [G + 7, 'maj']],
    drums: {
      tom: ['x..x..x.x..x..x.', 'x..x..x.x..x.x.x'],
      hat: ['..o..o..o..o..o.'],
    },
    bass: 'r.....f.r.....f.',
    bassWave: 'sawtooth',
    lead: 'lute',
    rhythm: ['x.xx.xx.x.xx.xx.', 'x..x..x.x.xx.x..', 'x.xx.xx.x.x.x.x.', 'x..x..x.x.......'],
    key: G,
    tuneNotes: [0, 2, 4, 5, 7, 9, 11, 12, 14],
    tuneOctave: 2,
    pad: false,
    seed: 61,
  },
  // Zombie Attack: a creepy minor march on a bony xylophone, a heartbeat kick and dark pads.
  4: {
    bpm: 96,
    chords: [[A, 'min'], [A, 'min'], [A - 4, 'maj'], [A - 7, 'min'], [A, 'min'], [A - 2, 'maj'], [A - 7, 'min'], [A + 7, 'maj']],
    drums: {
      kick: ['x..x............', 'x..x......x..x..'],
      tom: ['........x.......', '........x...x.x.'],
      hat: ['....o.......o...'],
    },
    bass: 'r...r...f...r.t.',
    bassWave: 'triangle',
    lead: 'marimba',
    rhythm: ['x.x.x...x.x.x...', 'x...x.x.x.......', 'x.x.x...x.x.x.x.', 'x.......x...x...'],
    key: A,
    tuneNotes: [0, 2, 3, 5, 7, 8, 11, 12],
    tuneOctave: 2,
    pad: true,
    seed: 83,
  },
  // Prison Break: a sneaky caper in E minor, a walking bass, brushed snare and a cheeky flute.
  5: {
    bpm: 108,
    chords: [[E, 'min'], [E, 'min'], [E + 5, 'min'], [E, 'min'], [E + 8, 'maj'], [E + 7, 'maj'], [E, 'min'], [E + 7, 'maj']],
    drums: {
      kick: ['x.....x...x.....'],
      snare: ['....o.......o...', '....o.......o..o'],
      hat: ['o.o.o.o.o.o.o.o.'],
    },
    bass: 'r.t.f.o.r.t.f.t.',
    bassWave: 'triangle',
    lead: 'flute',
    rhythm: ['x..x..x.....x...', 'x.x...x.x.......', 'x..x..x...x.x...', 'x.......x...x...'],
    key: E,
    tuneNotes: [0, 3, 5, 6, 7, 10, 12],
    tuneOctave: 2,
    pad: false,
    seed: 97,
  },
};

/** The Moon epilogue: a slow, floaty tune in F major, soft pads and a flute drifting over a bouncing bass. */
const MOON_SONG: Song = {
  bpm: 84,
  chords: [[C + 5, 'maj'], [C + 5, 'maj'], [C + 2, 'min'], [C + 7, 'maj'], [C + 5, 'maj'], [C + 10, 'maj'], [C + 2, 'min'], [C + 7, 'maj']],
  drums: {
    kick: ['x.......x.......', 'x.......x.....x.'],
    hat: ['..o...o...o...o.'],
    tom: ['................', '................', '................', '..............o.'],
  },
  bass: 'r.......o...f...',
  bassWave: 'sine',
  lead: 'flute',
  rhythm: ['x.......x.......', '..x.....x...x...', 'x.....x.........', '....x.......x...'],
  key: C + 5,
  tuneNotes: [0, 2, 4, 7, 9, 12, 14],
  tuneOctave: 2,
  pad: true,
  seed: 131,
};

/** The siege bonus level plays the castle jig. */
/** The Moon's Weird Side: a bouncy, slightly wonky marimba tune in whole tones over bongos. */
const WEIRD_SONG: Song = {
  bpm: 116,
  chords: [[C, 'maj'], [C + 2, 'maj'], [C, 'maj'], [C - 2, 'maj'], [C + 4, 'min'], [C + 2, 'maj'], [C + 6, 'maj'], [C + 2, 'maj']],
  drums: {
    bongoHi: ['x..x..x...x.x...', 'x..x..x...x.x.x.'],
    bongoLo: ['..x.....x.....x.'],
    hat: ['o...o...o...o...'],
  },
  bass: 'r..o..r.f..o..r.',
  bassWave: 'triangle',
  lead: 'marimba',
  rhythm: ['x.x...x.x.x.....', 'x...x.x...x.x.x.', '..x.x...x...x...', 'x.x.x.x.....x...'],
  key: C,
  tuneNotes: [0, 2, 4, 6, 8, 10, 12],
  tuneOctave: 2,
  pad: false,
  seed: 4242,
};

const SONGS: Record<Mission, Song> = CHRISTMAS ? CAROLS : { ...BASE_SONGS, 6: BASE_SONGS[3], 7: MOON_SONG, 8: BASE_SONGS[2], 9: { ...BASE_SONGS[1], bpm: 104, seed: 43 } };

const NIGHT = CHRISTMAS ? NIGHT_CAROL : NIGHT_SONG;
const WEIRD = CHRISTMAS ? weirdCarol(WEIRD_SONG) : WEIRD_SONG;

const LOOKAHEAD = 0.15; // seconds of notes scheduled ahead
/** The band's overall level, leaving headroom for the sound effects on top. */
const BAND_LEVEL = 0.6;
const TICK_MS = 40;

const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

export interface TuneNote {
  step: number; // from the start of the loop
  midi: number;
  steps: number; // length
}

export class Music {
  private song: Song;
  private tune: TuneNote[];
  private loopSteps: number;
  private readonly noise: AudioBuffer;
  private readonly out: GainNode;
  private timer: number | null = null;
  private step = 0;
  private nextTime = 0;

  constructor(private readonly ctx: AudioContext, destination: AudioNode, private readonly mission: Mission) {
    this.song = SONGS[mission];
    // The tune runs twice round the chords: the second time starts like the first and then goes its own way.
    this.loopSteps = this.song.chords.length * this.barSteps * 2;
    this.tune = this.makeTune();
    this.out = ctx.createGain();
    this.out.gain.value = BAND_LEVEL;
    this.out.connect(destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  private get barSteps(): number {
    return this.song.bar ?? 16;
  }

  private get stepTime(): number {
    return 60 / this.song.bpm / 4;
  }

  /** Swaps to the night song (or back to the mission's own) from the top of its loop. */
  setNight(night: boolean): void {
    this.use(night ? NIGHT : SONGS[this.mission]);
  }

  /** Swaps to the Weird Side's tune on the Moon (or back to the mission's own). */
  setWeird(weird: boolean): void {
    this.use(weird ? WEIRD : SONGS[this.mission]);
  }

  private use(song: Song): void {
    if (song === this.song) return;
    this.song = song;
    this.loopSteps = song.chords.length * this.barSteps * 2;
    this.tune = this.makeTune();
    this.step = 0;
  }

  start(): void {
    if (this.timer !== null) return;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.out.gain.cancelScheduledValues(this.ctx.currentTime);
    this.out.gain.setValueAtTime(BAND_LEVEL, this.ctx.currentTime);
    this.timer = window.setInterval(() => this.schedule(), TICK_MS);
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  /** Victory: the song stops and a bugle plays a big "ta-ta-ta-taaa!" with a drum roll. */
  fanfare(): void {
    this.stop();
    const t = this.ctx.currentTime + 0.15;
    const notes: [number, number, number][] = [
      [67, 0, 0.14], [67, 0.16, 0.14], [67, 0.32, 0.14], [72, 0.48, 0.5],
      [67, 1.05, 0.2], [72, 1.3, 0.2], [76, 1.55, 0.2], [79, 1.8, 1.1],
    ];
    for (const [m, at, len] of notes) this.lead('bugle', t + at, m, len, 0.16);
    for (let i = 0; i < 14; i++) this.drum('snare', t + 1.8 + i * 0.07, 0.25 + i * 0.03);
    this.drum('kick', t + 1.8, 1);
    this.drum('kick', t + 2.8, 1);
  }

  /** A short rising "ta-da!" over the music, for knocking out an enemy base. */
  stinger(): void {
    const t = this.ctx.currentTime + 0.05;
    [[67, 0, 0.12], [72, 0.13, 0.12], [76, 0.26, 0.45]].forEach(([m, at, len]) => this.lead('bugle', t + at, m, len, 0.13));
    this.drum('snare', t + 0.26, 0.6);
  }

  /** A new zombie wave: a low, spooky three-note horn call with a thump. */
  alarm(): void {
    const t = this.ctx.currentTime + 0.05;
    [[45, 0, 0.35], [44, 0.4, 0.35], [40, 0.8, 0.9]].forEach(([m, at, len]) => this.lead('bugle', t + at, m + 12, len, 0.16));
    this.drum('kick', t, 1);
    this.drum('tom', t + 0.8, 1);
  }

  // ---------- sequencing ----------

  private schedule(): void {
    if (this.ctx.state !== 'running') return;
    // After a pause (or before the sound was unlocked) start again from now, not in a rush to catch up.
    if (this.nextTime < this.ctx.currentTime - 0.05) this.nextTime = this.ctx.currentTime + 0.05;
    while (this.nextTime < this.ctx.currentTime + LOOKAHEAD) {
      this.playStep(this.step, this.nextTime);
      this.nextTime += this.stepTime;
      this.step = (this.step + 1) % this.loopSteps;
    }
  }

  private playStep(step: number, t: number): void {
    const s = this.song;
    const bar = Math.floor(step / this.barSteps);
    const inBar = step % this.barSteps;
    const [root, quality] = s.chords[bar % s.chords.length];
    const third = quality === 'maj' ? 4 : 3;

    for (const [drum, bars] of Object.entries(s.drums) as [Drum, string[]][]) {
      const hit = bars[bar % bars.length][inBar];
      if (hit === 'x') this.drum(drum, t, 1);
      else if (hit === 'o') this.drum(drum, t, 0.45);
    }

    const b = s.bass[inBar];
    const offset = { r: 0, f: 7, o: 12, t: third }[b as 'r' | 'f' | 'o' | 't'];
    if (offset !== undefined) this.bass(t, root - 12 + offset, this.stepTime * 3.2);

    if (s.pad && inBar === 0) this.pad(t, [root, root + third, root + 7], this.stepTime * this.barSteps);

    for (const n of this.tune) if (n.step === step) this.lead(step >= this.loopSteps / 2 ? s.second ?? s.lead : s.lead, t, n.midi, this.stepTime * n.steps, 0.11);
  }

  /** Makes up the tune: chord tones or scale notes, moving mostly by small steps. */
  private makeTune(): TuneNote[] {
    const s = this.song;
    if (s.melody) {
      // Written out: twice through.
      const again = this.loopSteps / 2;
      return [...s.melody, ...s.melody.map((n) => ({ ...n, step: n.step + again }))];
    }
    const rng = mulberry32(s.seed);
    const bars = this.loopSteps / 16;
    const notes: TuneNote[] = [];
    let last = 0;
    for (let bar = 0; bar < bars; bar++) {
      // The second time round opens with the same four bars as the first.
      const copyFrom = bar >= s.chords.length && bar < s.chords.length + 4 ? bar - s.chords.length : -1;
      if (copyFrom >= 0) {
        for (const n of notes.filter((n) => Math.floor(n.step / 16) === copyFrom)) notes.push({ ...n, step: n.step + s.chords.length * 16 });
        continue;
      }
      const [root, quality] = s.chords[bar % s.chords.length];
      const pool = s.tuneNotes === 'chord' ? [0, quality === 'maj' ? 4 : 3, 7, 12] : s.tuneNotes;
      const rhythm = s.rhythm[bar % s.rhythm.length];
      const starts = [...rhythm].flatMap((c, i) => (c === 'x' ? [i] : []));
      starts.forEach((i, k) => {
        // Prefer a note near the last one; the last note of the loop comes home to the root.
        const home = bar === bars - 1 && k === starts.length - 1;
        let pick = home ? 0 : pool[Math.floor(rng() * pool.length)];
        if (!home && Math.abs(pick - last) > 7 && rng() < 0.7) pick = pool[Math.min(pool.length - 1, Math.max(0, pool.indexOf(last) + (rng() < 0.5 ? -1 : 1)))] ?? pick;
        last = pick;
        const end = starts[k + 1] ?? 16;
        const base = s.tuneNotes === 'chord' ? root : s.key;
        notes.push({ step: bar * 16 + i, midi: base + 12 * s.tuneOctave + pick, steps: Math.min(end - i, 6) });
      });
    }
    return notes;
  }

  // ---------- instruments ----------

  private env(t: number, peak: number, attack: number, hold: number, release: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    g.connect(this.out);
    return g;
  }

  private osc(type: OscillatorType, freq: number, t: number, stop: number, to: AudioNode): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.connect(to);
    o.start(t);
    o.stop(stop);
    return o;
  }

  private noiseBurst(t: number, length: number, filter: BiquadFilterType, freq: number, to: AudioNode): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    src.connect(f).connect(to);
    src.start(t, Math.random() * 0.5);
    src.stop(t + length);
  }

  private drum(kind: Drum, t: number, vel: number): void {
    switch (kind) {
      case 'kick': {
        const g = this.env(t, 0.55 * vel, 0.003, 0.02, 0.25);
        const o = this.osc('sine', 130, t, t + 0.3, g);
        o.frequency.setValueAtTime(130, t);
        o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
        break;
      }
      case 'snare': {
        this.noiseBurst(t, 0.18, 'highpass', 1400, this.env(t, 0.22 * vel, 0.002, 0.01, 0.13));
        this.osc('triangle', 185, t, t + 0.1, this.env(t, 0.12 * vel, 0.002, 0.01, 0.06));
        break;
      }
      case 'hat':
        this.noiseBurst(t, 0.06, 'highpass', 7500, this.env(t, 0.09 * vel, 0.002, 0.005, 0.035));
        break;
      case 'sleigh': {
        // A shake of little bells: a bright hiss with a few high, clashing notes in it.
        this.noiseBurst(t, 0.12, 'highpass', 8800, this.env(t, 0.05 * vel, 0.004, 0.01, 0.09));
        for (const f of [5270, 6130, 7340]) this.osc('sine', f * (0.985 + Math.random() * 0.03), t, t + 0.2, this.env(t, 0.014 * vel, 0.002, 0.01, 0.15));
        break;
      }
      case 'tom':
      case 'bongoHi':
      case 'bongoLo': {
        const [f0, len, peak] = kind === 'tom' ? [150, 0.35, 0.35] : kind === 'bongoHi' ? [420, 0.13, 0.22] : [280, 0.16, 0.24];
        const g = this.env(t, peak * vel, 0.002, 0.01, len);
        const o = this.osc('sine', f0, t, t + len + 0.05, g);
        o.frequency.setValueAtTime(f0, t);
        o.frequency.exponentialRampToValueAtTime(f0 * 0.75, t + len);
        break;
      }
    }
  }

  private bass(t: number, midi: number, len: number): void {
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 650;
    f.connect(this.env(t, 0.2, 0.01, len * 0.6, len * 0.4));
    this.osc(this.song.bassWave, midiHz(midi), t, t + len + 0.05, f);
  }

  private lead(kind: Lead, t: number, midi: number, len: number, peak: number): void {
    const hz = midiHz(midi);
    if (kind === 'lute') {
      // Plucked strings: a bright sawtooth whose filter closes quickly, plus a soft octave.
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(3200, t);
      f.frequency.exponentialRampToValueAtTime(700, t + 0.25);
      f.connect(this.env(t, peak * 1.1, 0.003, 0.02, Math.min(0.6, len + 0.2)));
      this.osc('sawtooth', hz, t, t + len + 0.3, f);
      this.osc('triangle', hz * 2, t, t + 0.2, this.env(t, peak * 0.3, 0.002, 0.01, 0.15));
      return;
    }
    if (kind === 'bells') {
      // Little struck bells, an octave up: a pure note that rings on, and the clang of its overtones.
      const ring = Math.min(1.6, len + 0.7);
      this.osc('sine', hz * 2, t, t + ring + 0.1, this.env(t, peak * 0.85, 0.002, 0.01, ring));
      this.osc('sine', hz * 5.52, t, t + 0.5, this.env(t, peak * 0.18, 0.002, 0.005, 0.35));
      this.osc('sine', hz * 8.1, t, t + 0.2, this.env(t, peak * 0.08, 0.001, 0.005, 0.12));
      return;
    }
    if (kind === 'marimba') {
      // Wooden bar: a sine plus a quickly-dying high partial.
      this.osc('sine', hz, t, t + 0.6, this.env(t, peak * 1.4, 0.003, 0.01, 0.5));
      this.osc('sine', hz * 4, t, t + 0.15, this.env(t, peak * 0.35, 0.002, 0.005, 0.08));
      return;
    }
    // Bugle (bright, brassy) or flute (soft, breathy), both with a little vibrato.
    const bugle = kind === 'bugle';
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = bugle ? 2600 : 1800;
    f.connect(this.env(t, bugle ? peak : peak * 1.1, bugle ? 0.025 : 0.09, Math.max(0.01, len - 0.1), bugle ? 0.08 : 0.25));
    const o = this.osc(bugle ? 'square' : 'triangle', hz, t, t + len + 0.35, f);
    const vib = this.ctx.createOscillator();
    vib.frequency.value = bugle ? 5.5 : 4.5;
    const depth = this.ctx.createGain();
    depth.gain.value = bugle ? 8 : 14; // cents
    vib.connect(depth).connect(o.detune);
    vib.start(t);
    vib.stop(t + len + 0.35);
    if (!bugle) this.noiseBurst(t, 0.12, 'bandpass', hz * 2, this.env(t, peak * 0.12, 0.02, 0.02, 0.08)); // breath
  }

  private pad(t: number, notes: number[], len: number): void {
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    f.connect(this.env(t, 0.045, 0.5, Math.max(0.1, len - 1.1), 0.6));
    for (const m of notes) {
      for (const cents of [-7, 7]) {
        const o = this.osc('sawtooth', midiHz(m), t, t + len + 0.1, f);
        o.detune.value = cents;
      }
    }
  }
}
