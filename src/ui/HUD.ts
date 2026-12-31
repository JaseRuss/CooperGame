import { TOY_STAR, type WorldMap, type MapView } from './WorldMap';
import type { AimTarget } from './AimGuide';
import type { ArmorZone } from '../entities/Tank';
import { joinMenus, type MenuInput } from '../input/InputManager';
import { hasMedal, inWords, leftOn, newToys, whenWon, type ToyInfo } from '../core/medals';
import type { Who } from '../look/outfit';
import { ToyBox, TOY_BOX_STYLE, type Row } from './ToyBox';
import { ToyNews, TOY_NEWS_STYLE } from './ToyNews';
import type { TankerHUD } from '../world/TankerRun';
import { OPTION_ROWS, DEFAULT_BUDDY_NAMES, BUDDY_NAME_MAX, cleanBuddyName, type Settings } from '../core/Settings';
import { WORLD_SIZE, MISSION, MISSIONS, KNIGHTS, ZOMBIES, type Mission } from '../core/config';
import { CHRISTMAS } from '../core/season';

type Page = 'map' | 'levels' | 'toys' | 'options';
const PAGES: readonly Page[] = ['map', 'levels', 'toys', 'options'];

/** The pause menu's clicks and beeps. */
export type MenuSound = 'move' | 'change' | 'back' | 'open' | 'confirm';

/** Where the ready-made models and the font came from, grouped by site, for the pause screen. */
const CREDITS: { site: string; url: string; items: string }[] = [
  {
    site: 'kenney.nl',
    url: 'https://kenney.nl',
    items: 'City Kit Suburban, Commercial, Industrial and Roads, and Car Kit; Sci-fi, Impact and Interface Sounds · CC0',
  },
  { site: 'openstreetmap.org', url: 'https://www.openstreetmap.org/copyright', items: 'The streets, houses, gardens and woods of Penicuik © OpenStreetMap contributors · ODbL' },
  { site: 'registry.opendata.aws', url: 'https://registry.opendata.aws/terrain-tiles/', items: 'The lie of the land in Penicuik: Terrain Tiles (Mapzen terrarium elevation, from public sources incl. SRTM and EU-DEM)' },
  { site: 'fonts.google.com', url: 'https://fonts.google.com/specimen/Black+Ops+One', items: 'Black Ops One font by James Grieshaber and Eben Sorkin · SIL Open Font License' },
];

export interface ObjectiveLine {
  label: string;
  done: boolean;
  /** Only listed on the pause screen. */
  optional?: boolean;
}

/** The zombie mission's scoreboard. */
export interface ZombieHUD {
  wave: number;
  nextWaveIn: number;
  /** Zombies on their feet or still to come this wave. */
  standing: number;
  fortStrength: number;
  fortMax: number;
  /** Seconds held so far. */
  survived: number;
  downed: number;
  /** Zombies are battering the wall right now. */
  atWall: boolean;
  over: boolean;
  /** Seconds until the rocket's ready to go. */
  rocketIn: number;
  /** Once it's ready: seconds left to reach the launch pad (null before then). */
  escapeLeft: number | null;
  /** Metres from the player to the launch pad. */
  rocketDistance: number;
}

/** The bonus prison level, on foot: what to do next and the zones taken so far. */
export interface PrisonHUD {
  title: string;
  /** All of them. The first two still to do go at the top of the screen, and the whole list on the pause screen. */
  objectives: ObjectiveLine[];
  /** What to do next, best first, where that isn't just the next ones in the list. */
  next?: string[];
  /** A line under them, for something that has to be known right now. */
  note?: string | null;
  /** A hint in the middle of the screen, or null. */
  prompt: string | null;
  /** Seconds left before the player is back on their feet, while knocked down (0 when standing). */
  downFor: number;
  /** On the raft: paddles instead of a rifle, and the raft's hull in place of health. */
  onRaft?: boolean;
  /** The jam riot cannon's tank, 0..1. */
  jam: number;
  /** The stealth meter: how close the guards (or the search helicopters) are to being sure of you, with a word for how it stands. Null when it doesn't apply. */
  stealth?: { level: number; label: string; color: string } | null;
  /** Extra lines under the list on the pause screen. */
  status?: string[];
  /** A grenade launcher: rounds left, the magazine, and the reload (seconds left, and how long it takes). Shown in the weapon card. */
  launcher?: { shots: number; max: number; reloadLeft: number; reloadTime: number; name?: string };
  /** The gun's name in the weapon card (RIFLE when unset). */
  gun?: string;
  /** Plantable bombs, shown in the weapon card. */
  bombs?: { count: number; max: number };
  /** Driving a vehicle (the Moon epilogue's buggy): the card's labels and the key hints, in place of the on-foot ones. */
  vehicle?: { gun: string; hull: string; ready: string; mode: string; keysPad: string; keysKb: string };
}

/** A marker pointing the way to somewhere: on screen over it, or pinned to the edge toward it. */
export interface Waypoint {
  x: number;
  y: number;
  onScreen: boolean;
  /** Direction to point when off screen (radians, screen space, 0 = right, clockwise). */
  angle: number;
  label: string;
}

export interface HUDState {
  /** Set on the zombie mission. */
  zombies: ZombieHUD | null;
  health: number;
  maxHealth: number;
  reloadFraction: number; // 0 = ready to fire, 1 = just fired
  /** Seconds left of a double damage pickup (0 when there's none). */
  damageBoost: number;
  /**
   * Set while in the jeep, chopper or motorbike from a changing station: seconds left of it, its
   * missile reload (0..1; the motorbike's rocket jump charge), and whether the chopper is coming
   * in to land.
   */
  ride: { vehicle: 'jeep' | 'chopper' | 'motorbike'; timeLeft: number; total: number; missileCharge: number; landing: boolean } | null;
  cameraMode: 'first' | 'third';
  usingGamepad: boolean;
  keyboardPlayer: 1 | 2;
  keyboardEnabled: boolean;
  /** Name of the family base the player is parked in, or null. */
  insideBase: string | null;
  map: MapView;
  /** Where the shell will land, in screen pixels, or null if off-screen. */
  aimScreen: { x: number; y: number } | null;
  /** Ground distance to the predicted impact, or null if it lands out of range. */
  aimRange: number | null;
  aimTarget: AimTarget;
  /** 0..1; the rocket can launch at 1. */
  rocketCharge: number;
  /** The hull's too badly damaged for the rocket or missiles: repair at a home base. */
  rocketDamaged: boolean;
  /** Screen position of the enemy the rocket would lock onto, when ready. */
  rocketLockScreen: { x: number; y: number } | null;
  /** AA darts left, out of `aaMax`; they're only restocked at a home base. */
  aaLoaded: number;
  aaMax: number;
  aaFiring: boolean;
  aaRearming: boolean;
  /** Screen position of the helicopter the AA salvo would chase, when loaded. */
  aaLockScreen: { x: number; y: number } | null;
  /** 0..1; a buddy tank rolls in by itself at 1. */
  buddyCharge: number;
  /** 0..1; the mega jam (X) is ready at 1. */
  megaJamCharge: number;
  /** Every buddy's name, and which of them are out right now. */
  buddyRoster: string[];
  buddyOut: boolean[];
  buddyMax: number;
  /** True while the rocket cam / explosion replay is playing. */
  cinematic: boolean;
  /** The tag in the corner of a cinematic ("● ROCKET CAM"), or '' for none. */
  cinematicLabel: string;
  /** The way to the launch pad, in the zombie mission's last minute. */
  waypoint: Waypoint | null;
  /** A second, green marker for an optional side trip (Penicuik's supply depot). */
  sideWaypoint?: Waypoint | null;
  enemyBasesLeft: number;
  enemyBasesTotal: number;
  /** When close to an enemy base: what still needs destroying there. */
  nearbyBase: { name: string; distance: number; objectives: ObjectiveLine[] } | null;
  /** The enemy jets at the airbase; once they're all down, paratroopers back up attacks on bases. Null with no airbase. */
  airSupport: { total: number; left: number; ready: boolean } | null;
  /** The bomb tanker objective on the first mission, or null on the others. */
  tanker: TankerHUD | null;
  /** The siege level's prisoners (knights locked up, ours still held), or null on the other missions. */
  siege: { captives: number; ours: number; surrendered: number; carrying: number; wave: { text: string; left: number; chased: boolean } | null; prompt: string | null; garrison: { name: string; knights: number; towers: number } | null } | null;
  /** Set on the bonus prison level, where the player is on foot. */
  prison: PrisonHUD | null;
  driveStyle: Settings['driveStyle'];
  /** Remind the player to click so the browser hands over the mouse for aiming. */
  mouseCaptureHint: boolean;
  /** The browser won't play sound until the player clicks or presses a key. */
  soundLocked: boolean;
}

const HIT_MARKER_TEXT: Record<ArmorZone, { text: string; color: string }> = {
  front: { text: 'FRONT ARMOUR ×0.5', color: '#c9d3dc' },
  side: { text: 'SIDE HIT ×1', color: '#ffd27a' },
  rear: { text: 'REAR HIT ×2!', color: '#ff6a5a' },
};
const HIT_MARKER_TIME = 1.1;
const clock = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;
const BANNER_TIME = 4;
const HULL_SEGMENTS = 20;
const FULLSCREEN_ROW_INDEX = OPTION_ROWS.length + DEFAULT_BUDDY_NAMES.length;

const RETICLE_COLORS: Record<AimTarget, string> = {
  enemy: '#ff6a5a',
  building: '#ffb050',
  ground: 'rgba(255,255,255,0.9)',
  none: 'rgba(255,255,255,0.6)',
  critical: '#ffd24a',
  crack: '#ff9a3d',
};

/** Letters a controller cycles through when editing a buddy's name. */
const NAME_LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ' ', '-'];

const MINIMAP_SIZE = 200;
const MINIMAP_METERS = 700; // meters shown across the minimap

// ---------- look ----------

/** One repeat of the snow lying along the top of a panel, dripping over its edge here and there. */
const SNOW_CAP = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="86" height="13" viewBox="0 0 86 13"><path d="M0 4Q12 0 25 2.500T52 2T86 4V7Q81 8 77 10.500T69 8Q62 6 55 8T45 11.500T36 8Q28 6 20 9T8 9T0 7Z" fill="#f4f9ff"/><path d="M0 7Q4 7 8 9T20 9Q28 6 36 8T45 11.500T55 8Q62 6 69 8T77 10.500T86 7" fill="none" stroke="#a9c4de" stroke-width="1.200" opacity=".7"/></svg>',
)}")`;

/** Snow on the panels, a candy-cane ring round the map, and fairy lights under the banner and the PAUSED title. */
const CHRISTMAS_STYLE = `
.hud.christmas .card::before, .hud.christmas .bases::before, .hud.christmas .jeeptimer::before { content:''; position:absolute; left:3px; right:3px; top:-6px; height:13px;
  background:${SNOW_CAP} left top / 86px 13px round no-repeat; background-repeat:round no-repeat; border-radius:7px 7px 0 0; filter:drop-shadow(0 1px 1px rgba(0,0,0,0.45)); pointer-events:none; }
.hud.christmas .minimap { background:repeating-conic-gradient(from 6deg, #c8202c 0deg 12deg, #f7f4ee 12deg 24deg); }
.hud.christmas .banner { padding-bottom:22px; }
.hud.christmas .banner::after, .hud.christmas .overlay h1::after { content:''; position:absolute; left:14%; right:14%; bottom:5px; height:9px;
  background:radial-gradient(circle at 9px 5px, #ff4a4a 0 3.2px, rgba(255,60,60,0.35) 4px, transparent 6px), radial-gradient(circle at 31px 5px, #ffd24a 0 3.2px, rgba(255,200,60,0.35) 4px, transparent 6px),
    radial-gradient(circle at 53px 5px, #58d86a 0 3.2px, rgba(80,220,100,0.35) 4px, transparent 6px), radial-gradient(circle at 75px 5px, #5ab0ff 0 3.2px, rgba(80,170,255,0.35) 4px, transparent 6px);
  background-size:88px 9px; background-repeat:round no-repeat; animation:hud-twinkle 1.6s ease-in-out infinite alternate; }
.hud.christmas .overlay h1 { position:relative; padding:0 10px 16px; }
.hud.christmas .overlay h1::after { left:0; right:0; }
.hud.christmas .victory:not(.defeat)::after { content:'MERRY CHRISTMAS!'; font-family:"Black Ops One", Impact, "Arial Black", sans-serif; font-size:26px; letter-spacing:3px; color:#ff6a62; text-shadow:0 2px 0 #fff3, 0 3px 10px #000; }
@keyframes hud-twinkle { from { opacity:0.65; } to { opacity:1; } }
@media (prefers-reduced-motion:reduce) { .hud.christmas .banner::after, .hud.christmas .overlay h1::after { animation:none; } }
`;

const STYLE = `
.hud { position:absolute; inset:0; pointer-events:none; font-family:"Segoe UI",system-ui,sans-serif; color:#eef3f8; user-select:none; }
.hud * { box-sizing:border-box; }
.hud .stencil { font-family:"Black Ops One", Impact, "Arial Black", sans-serif; font-weight:400; letter-spacing:1.5px; }
.hud .panel { background:linear-gradient(180deg, rgba(34,44,26,0.86), rgba(20,27,16,0.86)); border:1px solid rgba(214,196,138,0.45);
  border-radius:8px; box-shadow:0 3px 12px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.08); }
.hud .shadow { text-shadow:0 1px 3px #000; }

.hud .card { position:absolute; left:18px; bottom:18px; width:300px; padding:12px 14px 12px; }
.hud.coop .card { transform:scale(0.88); transform-origin:bottom left; }
.hud.coop-secondary .card { left:auto; right:18px; transform-origin:bottom right; }
.hud.coop .keys { display:none; }
.hud .card-head { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:6px; }
.hud .callsign { font-size:18px; color:#e8d9a4; }
.hud .subtle { font-size:11px; opacity:0.7; letter-spacing:0.5px; }
.hud .row-label { display:flex; justify-content:space-between; font-size:11px; font-weight:700; letter-spacing:1px; margin:8px 0 3px; opacity:0.92; }
.hud .segs { display:flex; gap:2px; height:14px; }
.hud .seg { flex:1; border-radius:2px; background:rgba(0,0,0,0.45); }
.hud .bar { height:8px; border-radius:4px; background:rgba(0,0,0,0.5); overflow:hidden; border:1px solid rgba(255,255,255,0.12); }
.hud .fill { height:100%; width:0%; border-radius:4px; transition:width 0.12s linear; }
.hud .slot { display:flex; align-items:center; gap:10px; margin-top:9px; }
.hud .slot .icon { width:30px; height:30px; flex:none; display:flex; align-items:center; justify-content:center; border-radius:6px;
  background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.14); }
.hud .slot .body { flex:1; min-width:0; }
.hud .ready { animation:hudPulse 0.8s ease-in-out infinite alternate; }
@keyframes hudPulse { from { filter:brightness(1); } to { filter:brightness(1.6); } }
.hud .chips { display:flex; gap:4px; margin-top:5px; }
.hud .chip { flex:1; text-align:center; font-size:10.5px; font-weight:800; letter-spacing:0.5px; padding:3px 0; border-radius:4px;
  background:rgba(0,0,0,0.4); color:rgba(238,243,248,0.45); border:1px solid rgba(255,255,255,0.1); }
.hud .chip.on { background:rgba(120,190,80,0.3); color:#d6f7c0; border-color:rgba(155,226,122,0.7); }

.hud .keys { position:absolute; left:18px; top:16px; font-size:11.5px; line-height:1.9; opacity:0.85; }
.hud .key { display:inline-block; min-width:20px; padding:0 5px; margin:0 3px 0 8px; border-radius:4px; text-align:center; font-weight:800; font-size:10.5px;
  background:rgba(232,217,164,0.9); color:#1c2414; box-shadow:0 1px 0 #6f6446; }
.hud .key:first-child { margin-left:0; }

.hud .bases { position:absolute; left:50%; top:12px; transform:translateX(-50%); padding:7px 16px 8px; text-align:center; }
.hud .bases .title, .hud .plan .title { font-size:13px; color:#e8d9a4; }
.hud .bases .goal { margin-top:3px; font-size:13.5px; font-weight:700; white-space:nowrap; }
.hud .bases .note, .hud .sense .note { margin-top:3px; font-size:12px; color:#c9d3dc; }
.hud .stealth { margin-top:6px; font-size:11px; letter-spacing:0.1em; }
.hud .stealthbar { height:7px; background:rgba(255,255,255,0.16); border-radius:4px; overflow:hidden; }
.hud .stealthbar div { height:100%; }
.hud .sense { position:absolute; top:92px; width:220px; box-sizing:border-box; padding:1px 12px 9px; text-align:center; }
.hud.coop-primary .sense { right:10px; }
.hud.coop-secondary .sense { left:10px; }
.hud.wide .sense { left:50%; right:auto; transform:translateX(-50%); }
.hud.wide.coop-secondary .sense { top:12px; }
.hud .maprow { display:grid; grid-template-columns:minmax(0, 1fr) auto minmax(0, 1fr); gap:14px; align-items:start; width:96vw; }
.hud .maprow.nomap { display:block; width:auto; }
.hud .maprow:not(.nomap) ~ .legend { max-width:min(1100px, 96vw); }
.hud .plan { justify-self:end; box-sizing:border-box; max-width:400px; padding:10px 14px 12px; font-size:12.5px; line-height:1.4; }
.hud .plan .line { margin-top:4px; padding-left:15px; text-indent:-15px; }
.hud .plan .line.done { color:#9be27a; }
.hud .plan .line i { opacity:0.7; }
.hud .plan .note { margin-top:5px; color:#c9d3dc; }
.hud .plan .flags { flex-wrap:wrap; }
.hud .flags { display:flex; gap:8px; justify-content:center; margin-top:4px; }
.hud .flag { display:flex; flex-direction:column; align-items:center; font-size:9.5px; font-weight:800; letter-spacing:0.5px; }

.hud .minimap { position:absolute; right:18px; top:16px; width:${MINIMAP_SIZE + 12}px; height:${MINIMAP_SIZE + 12}px; border-radius:50%; padding:6px;
  background:conic-gradient(from 0deg, #8f845d, #c9b983, #8f845d, #c9b983, #8f845d); box-shadow:0 3px 12px rgba(0,0,0,0.5); }
.hud .minimap canvas { display:block; border-radius:50%; }
.hud.coop .minimap { width:172px; height:172px; padding:5px; }
.hud.coop .minimap canvas { width:160px; height:160px; }
.hud.coop-primary .minimap { left:18px; right:auto; }
.hud.coop-primary .bases { position:fixed; left:50%; }
.hud.coop-secondary .bases { display:none !important; }
.hud.coop-primary .checklist { position:fixed; left:50%; right:auto; top:104px; transform:translateX(-50%); width:220px; }
.hud.wide.coop-primary .checklist { left:auto; right:18px; top:12px; transform:none; }
.hud.coop-secondary .checklist { display:none !important; }
.hud .fps { position:absolute; right:0; top:-8px; padding:3px 6px; border-radius:4px; background:rgba(10,16,10,0.85);
  font-size:11px; font-weight:700; font-variant-numeric:tabular-nums; white-space:nowrap; }
.hud .north { position:absolute; left:50%; top:-3px; transform:translateX(-50%); font-size:12px; color:#1c2414; background:#e8d9a4;
  border-radius:8px; padding:0 6px; line-height:16px; }

.hud .checklist { position:absolute; right:18px; top:${MINIMAP_SIZE + 42}px; width:${MINIMAP_SIZE + 12}px; padding:0 0 8px; overflow:hidden; font-size:12.5px; line-height:1.6; }
.hud .checklist .head { padding:6px 12px; background:repeating-linear-gradient(135deg, rgba(200,60,40,0.85) 0 10px, rgba(160,40,30,0.85) 10px 20px); }
.hud .checklist .line { padding:0 12px; }
.hud .checklist .done { color:#9be27a; text-decoration:line-through; opacity:0.75; }

.hud .banner { position:absolute; left:50%; top:17%; transform:translateX(-50%); text-align:center; opacity:0; width:max-content; max-width:92%; box-sizing:border-box; padding:10px 34px 12px;
  background:linear-gradient(90deg, transparent, rgba(20,26,14,0.85) 12%, rgba(20,26,14,0.85) 88%, transparent); }
.hud .banner .big { font-size:32px; color:#ffd24a; text-shadow:0 3px 8px #000, 0 0 18px rgba(255,160,40,0.45); }
.hud .banner .small { font-size:15px; font-weight:700; margin-top:4px; }

.hud .prompt { position:absolute; left:50%; top:var(--prompt-top,73%); transform:translateX(-50%); max-width:calc(100% - 28px); text-align:center; padding:7px 18px; border-radius:20px; font-size:15px; font-weight:700; display:none;
  background:rgba(15,20,12,0.7); border:1px solid rgba(255,255,255,0.2); }
.hud .coop-control-heading { flex-basis:100%; text-align:center; }

.hud .crosshair { position:absolute; left:0; top:0; width:24px; height:24px; margin:-12px 0 0 -12px; border:2px solid; border-radius:50%;
  box-shadow:0 0 4px rgba(0,0,0,0.7); display:none; }
.hud .crosshair::before, .hud .crosshair::after { content:""; position:absolute; background:currentColor; }
.hud .crosshair::before { left:50%; top:-8px; width:2px; height:6px; margin-left:-1px; box-shadow:0 30px 0 currentColor; }
.hud .crosshair::after { top:50%; left:-8px; height:2px; width:6px; margin-top:-1px; box-shadow:30px 0 0 currentColor; }
.hud .crosshair .dot { position:absolute; left:50%; top:50%; width:4px; height:4px; margin:-2px 0 0 -2px; background:currentColor; border-radius:50%; }
.hud .helitag { position:absolute; left:0; top:0; display:none; align-items:center; gap:5px; margin:-11px 0 0 26px; padding:2px 7px 2px 4px;
  border-radius:5px; background:rgba(10,30,50,0.55); border:1px solid #8fd3ff; color:#8fd3ff; font-size:12px; font-weight:800; white-space:nowrap;
  text-shadow:0 1px 3px #000; box-shadow:0 0 8px rgba(143,211,255,0.5); animation:hudPulse 0.8s ease-in-out infinite alternate; }
.hud .crosshair .range { position:absolute; left:50%; top:30px; transform:translateX(-50%); font-size:12px; font-weight:800; white-space:nowrap; text-shadow:0 1px 3px #000; }

.hud .lock { position:absolute; left:0; top:0; width:36px; height:36px; margin:-18px 0 0 -18px; border:2px solid #ff5a4a; display:none;
  box-shadow:0 0 8px rgba(255,90,74,0.8); }
.hud .lock span { position:absolute; left:50%; top:-22px; transform:translateX(-50%) rotate(-45deg); font-size:11px; font-weight:800; color:#ff6a5a; }
.hud .lock.aa { border-color:#8fd3ff; box-shadow:0 0 8px rgba(143,211,255,0.8); border-radius:50%; }
.hud .lock.aa span { color:#8fd3ff; transform:translateX(-50%); }
.hud .pips { display:flex; gap:2px; }
.hud .pip { flex:1; height:8px; border-radius:2px; background:rgba(0,0,0,0.5); border:1px solid rgba(255,255,255,0.12); }
.hud .pip.on { background:linear-gradient(180deg,#f0ece0,#d0463a); }

.hud .overlay { position:absolute; inset:0; display:none; align-items:center; justify-content:center; flex-direction:column; gap:10px; pointer-events:auto;
  background:radial-gradient(ellipse at center, rgba(20,30,14,0.72), rgba(0,0,0,0.82)); backdrop-filter:blur(3px); }
.hud.coop-primary .overlay { position:fixed; inset:0; z-index:20; }
.hud.secondary .overlay { display:none !important; }
.hud .overlay h1 { margin:0; font-size:34px; letter-spacing:8px; color:#e8d9a4; text-shadow:0 3px 10px #000; font-weight:400; }
.hud .tabs { display:flex; gap:6px; }
.hud .tab { padding:6px 22px; border-radius:6px 6px 0 0; font-size:15px; cursor:pointer; background:rgba(0,0,0,0.35); color:rgba(238,243,248,0.6);
  border:1px solid rgba(214,196,138,0.3); border-bottom:none; }
.hud .tab.on { background:rgba(214,196,138,0.9); color:#1c2414; }
.hud .tab.new::after { content:'NEW'; margin-left:8px; padding:1px 6px; border-radius:8px; background:#ff75d8; color:#1c2414; font-size:10px; vertical-align:2px; }
.hud .page { display:none; }
.hud .page.on { display:flex; flex-direction:column; align-items:center; gap:8px; max-height:calc(100vh - 160px); overflow-y:auto; }
.hud .legend { font-size:12.5px; opacity:0.9; display:flex; gap:14px; flex-wrap:wrap; justify-content:center; max-width:760px; }
.hud .legend i { display:inline-block; width:10px; height:10px; border-radius:50%; margin-right:5px; vertical-align:-1px; }
.hud .options { width:min(560px, 92vw); padding:10px; max-height:calc(100vh - 340px); overflow-y:auto; }
.hud .opt { display:flex; align-items:center; justify-content:space-between; padding:12px 14px; border-radius:6px; cursor:pointer; border:1px solid transparent; }
.hud .opt.sel { background:rgba(214,196,138,0.16); border-color:rgba(214,196,138,0.6); }
.hud .opt .name { font-size:16px; font-weight:700; }
.hud .opt .val { display:flex; align-items:center; gap:10px; font-size:16px; }
.hud .opt .val b { font-family:"Black Ops One", Impact, sans-serif; font-weight:400; letter-spacing:1px; color:#ffd24a; min-width:92px; text-align:center; }
.hud .opt .arrow { opacity:0.5; font-size:13px; }
.hud .opt.sel .arrow { opacity:1; }
.hud .opt.first-name { margin-top:8px; border-top-color:rgba(214,196,138,0.25); }
.hud .options .section { margin:12px 14px 2px; padding-top:8px; border-top:1px solid rgba(214,196,138,0.25); font-size:13px; color:#e8d9a4; }
.hud .opt.level { padding:8px 14px; }
.hud .opt .left { font-size:11.5px; font-weight:700; color:#ff9ae2; }
.hud .opt .medal { font-size:20px; line-height:18px; color:rgba(238,243,248,0.35); }
.hud .opt .medal.won { color:#ffd24a; text-shadow:0 0 8px rgba(255,200,60,0.6); }
.hud .hint .prize { font-weight:700; color:#ffd24a; }
.hud .hint .prize.won { color:#9be27a; }
.hud .credits { max-width:min(780px, 94vw); padding:5px 14px 6px; font-size:11px; line-height:1.5; text-align:center; opacity:0.85; }
.hud .overlay.full .credits { display:none; }
.hud .credits .head { font-size:11.5px; color:#e8d9a4; }
.hud .credits a { color:#ffd24a; font-weight:700; text-decoration:none; }
.hud .opt .val b.pen { color:#9be27a; }
.hud .letters { display:flex; gap:3px; }
.hud .letters span { width:17px; height:26px; display:flex; align-items:center; justify-content:center; font-family:"Black Ops One", Impact, sans-serif;
  font-size:17px; color:#ffd24a; border-bottom:2px solid rgba(255,210,74,0.35); }
.hud .letters span.cur { background:rgba(255,210,74,0.22); border-bottom-color:#ffd24a; animation:hudPulse 0.5s ease-in-out infinite alternate; }
.hud .hint { min-height:42px; max-width:520px; text-align:center; font-size:13px; line-height:1.5; opacity:0.85; margin-top:4px; }
.hud .footer { font-size:12px; opacity:0.75; margin-top:4px; }

.hud .letterbox { position:absolute; left:0; right:0; height:0; background:#000; transition:height 0.35s; }
.hud .cine { position:absolute; left:24px; top:10.5vh; font-size:15px; letter-spacing:3px; color:#ff8a3d; display:none; }
.hud .hitmark { position:absolute; left:50%; top:40%; transform:translateX(-50%); font-size:18px; font-weight:800; letter-spacing:1px; text-shadow:0 2px 4px #000; opacity:0; }

.hud .jeeptimer { position:absolute; left:50%; bottom:18px; transform:translateX(-50%); width:260px; padding:7px 14px 9px; text-align:center; display:none; }
.hud .jeeptimer .row { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:5px; }
.hud .jeeptimer .what { font-size:15px; color:#8fe0ff; }
.hud .jeeptimer .time { font-size:22px; color:#ffd24a; }
.hud .jeeptimer.low .time { color:#ff6a5a; animation:hudPulse 0.5s ease-in-out infinite alternate; }
.hud .victory { position:absolute; inset:0; display:none; flex-direction:column; align-items:center; justify-content:center; gap:14px; text-align:center;
  background:radial-gradient(ellipse at center, rgba(40,80,30,0.6), rgba(0,0,0,0.3)); }
.hud .victory .big { font-size:72px; color:#ffd24a; text-shadow:0 4px 14px #000, 0 0 30px rgba(255,200,60,0.7); }
.hud .victory.defeat { background:radial-gradient(ellipse at center, rgba(60,90,40,0.55), rgba(20,0,30,0.7)); }
.hud .victory.defeat .big { color:#c8ff7a; text-shadow:0 4px 14px #000, 0 0 30px rgba(120,255,80,0.6); }
.hud .victory.ending { justify-content:flex-start; padding-top:12vh; gap:10px; background:linear-gradient(rgba(0,0,0,0.55), rgba(0,0,0,0) 38%); }
.hud .victory.ending.defeat { background:radial-gradient(ellipse at center, rgba(0,0,0,0) 35%, rgba(40,90,20,0.55)), linear-gradient(rgba(0,0,0,0.6), rgba(0,0,0,0) 40%); }
.hud .victory.ending .big { font-size:64px; }
.hud .fade { position:absolute; inset:0; opacity:0; pointer-events:none; background:#fff; }
.hud .zrocket { margin-top:4px; font-size:13px; letter-spacing:1px; color:#ffb36a; }
.hud .zrocket b { color:#ffd24a; font-weight:400; }
.hud .zrocket.go { font-size:17px; color:#ff6a5a; animation:hudPulse 0.4s ease-in-out infinite alternate; }
.hud .tanker { margin-top:7px; padding-top:6px; border-top:1px solid rgba(214,196,138,0.35); text-align:left; }
.hud .tanker .head { font-size:13px; letter-spacing:1.5px; color:#ffb36a; display:flex; justify-content:space-between; gap:12px; }
.hud .tanker .head b { color:#ffd24a; font-weight:400; }
.hud .tanker .part { display:flex; align-items:center; gap:7px; font-size:11.5px; font-weight:800; letter-spacing:0.5px; color:#b8b09a; margin-top:2px; }
.hud .tanker .part i { display:inline-block; width:11px; height:11px; border:2px solid #b8b09a; border-radius:2px; box-sizing:border-box; }
.hud .tanker .part.found { color:#ffd24a; }
.hud .tanker .part.found i { border-color:#ffd24a; background:#ffd24a; }
.hud .tanker .part.fitted { color:#9be27a; }
.hud .tanker .part.fitted i { border-color:#9be27a; background:#9be27a; }
.hud .tanker .note { margin-top:4px; font-size:11.5px; font-weight:800; letter-spacing:0.5px; color:#c9d3dc; }
.hud .tanker .go { font-size:17px; color:#ff6a5a; animation:hudPulse 0.4s ease-in-out infinite alternate; margin-top:4px; letter-spacing:1px; }
.hud .waypoint { position:absolute; left:0; top:0; display:none; pointer-events:none; }
.hud .waypoint .arrow { position:absolute; left:-13px; top:-30px; width:0; height:0; border-left:13px solid transparent; border-right:13px solid transparent;
  border-top:22px solid #ff6a5a; filter:drop-shadow(0 2px 3px #000); animation:hudPulse 0.4s ease-in-out infinite alternate; }
.hud .waypoint span { position:absolute; left:50%; top:-58px; transform:translateX(-50%); white-space:nowrap; font-size:15px; color:#ffd24a; letter-spacing:1px; }
.hud .waypoint.off .arrow { left:-11px; top:-13px; border-left:22px solid #ff6a5a; border-top:13px solid transparent; border-bottom:13px solid transparent; border-right:0; transform-origin:11px 13px; }
.hud .waypoint.off span { top:18px; }
.hud .waypoint.side .arrow { border-top-color:#7be24a; }
.hud .waypoint.side.off .arrow { border-left-color:#7be24a; }
.hud .waypoint.side span { color:#b8f08a; font-size:13px; }
.hud .zwall { width:260px; margin:5px auto 0; }
.hud .zwall .bar { height:10px; }
.hud .zstats { display:flex; gap:14px; justify-content:center; margin-top:5px; font-size:11.5px; font-weight:800; letter-spacing:0.5px; }
.hud .zstats b { color:#ffd24a; font-weight:800; }
.hud .zalarm { color:#c8ff7a; animation:hudPulse 0.4s ease-in-out infinite alternate; }
`;

/** Side view of a helicopter, for the AA lock tag. */
const HELI_ICON = `<svg width="20" height="14" viewBox="0 0 20 14" fill="#8fd3ff"><rect x="1" y="1" width="16" height="1.4" rx=".7"/>
<rect x="8.3" y="2" width="1.4" height="2.5"/><path d="M4 5.5h7.5c2 0 3.5 1.5 3.5 3.3S13.5 12 11.5 12H6.5C5 12 4 10.8 4 9.3z"/>
<path d="M11 7h-3v2.5h4z" fill="#0a1e32"/><rect x="0" y="7.3" width="5" height="1.4"/><rect x="0" y="5.5" width="1.3" height="3.2"/>
<rect x="6" y="12.6" width="8" height="1.2" rx=".6"/></svg>`;

/** Three little darts climbing on wobbly smoke trails. */
const AA_ICON = `<svg width="22" height="22" viewBox="0 0 24 24"><g fill="none" stroke="#cfd6dc" stroke-width="1.3" opacity=".7">
<path d="M5 22c-1-3 2-4 1-7"/><path d="M12 22c1-3-2-5 0-8"/><path d="M19 22c-1-2 2-4 0-7"/></g>
<g fill="#f0ece0"><rect x="5" y="7" width="2.2" height="7" rx="1"/><rect x="10.9" y="5" width="2.2" height="7" rx="1"/><rect x="17" y="8" width="2.2" height="7" rx="1"/></g>
<g fill="#d0463a"><path d="M5 7l1.1-2.5L7.2 7z"/><path d="M10.9 5L12 2.5 13.1 5z"/><path d="M17 8l1.1-2.5L19.2 8z"/></g></svg>`;

const JAM_ICON = `<svg width="22" height="22" viewBox="0 0 24 24"><rect x="6" y="7" width="12" height="14" rx="2.5" fill="#dff4ff" opacity=".5"/>
<rect x="7" y="10" width="10" height="10" rx="2" fill="#b3142e"/><path d="M4.5 7.5 L12 3 L19.5 7.5 L18 8.5 H6z" fill="#fff"/>
<path d="M6 5.6h3v2.4H6zM12 4h3v3h-3zM9 3.9h3v2.2H9z" fill="#d33" opacity=".7"/><circle cx="10" cy="13" r="1.2" fill="#ff8aa0"/></svg>`;
const ROCKET_ICON = `<svg width="22" height="22" viewBox="0 0 24 24"><path d="M12 2c3 2 4.5 5.5 4.5 9.5v5h-9v-5C7.5 7.5 9 4 12 2z" fill="#e8e4d8"/>
<path d="M12 2c1.6 1 2.8 2.6 3.5 4.5h-7C9.2 4.6 10.4 3 12 2z" fill="#d0463a"/><path d="M7.5 13l-3 4v2l3-1.5zM16.5 13l3 4v2l-3-1.5z" fill="#6fae4a"/>
<path d="M10 17h4l-.5 2.5h-3z" fill="#555"/><path d="M10.5 20h3l-1.5 3z" fill="#ffb040"/></svg>`;
const TANK_ICON = `<svg width="24" height="20" viewBox="0 0 26 20"><rect x="2" y="11" width="22" height="6" rx="3" fill="#6fae4a"/>
<rect x="6" y="6" width="11" height="6" rx="2" fill="#8cc865"/><rect x="16" y="7.5" width="9" height="2" fill="#8cc865"/>
<circle cx="6" cy="14" r="1.6" fill="#2c4a1c"/><circle cx="11" cy="14" r="1.6" fill="#2c4a1c"/><circle cx="16" cy="14" r="1.6" fill="#2c4a1c"/><circle cx="21" cy="14" r="1.6" fill="#2c4a1c"/></svg>`;
const flagIcon = (color: string, done: boolean) =>
  `<svg width="22" height="22" viewBox="0 0 22 22"><rect x="4" y="2" width="2" height="19" fill="#d8d2bd"/><path d="M6 3h12l-3 4 3 4H6z" fill="${color}"/>${
    done ? '<path d="M8.5 7l2 2 4-4" stroke="#fff" stroke-width="1.8" fill="none"/>' : ''
  }</svg>`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}
/** Plain-DOM + canvas HUD overlay, including the pause screen (map and options). */
export class HUD {
  private readonly root: HTMLDivElement;
  private readonly secondary: boolean;
  private readonly segs: HTMLDivElement[] = [];
  private readonly healthText: HTMLSpanElement;
  private readonly reloadFill: HTMLDivElement;
  private readonly reloadText: HTMLSpanElement;
  private readonly rocketSlot: HTMLDivElement;
  private readonly jamSlot: HTMLDivElement;
  private readonly rocketFill: HTMLDivElement;
  private readonly rocketText: HTMLSpanElement;
  private readonly gunName: HTMLSpanElement;
  private readonly rocketName: HTMLSpanElement;
  private readonly jeepTimer: HTMLDivElement;
  private readonly jeepWhat: HTMLSpanElement;
  private readonly jeepClock: HTMLSpanElement;
  private readonly jeepFill: HTMLDivElement;
  private readonly buddyFill: HTMLDivElement;
  private readonly jamText: HTMLSpanElement;
  private readonly aaSlot: HTMLDivElement;
  private readonly aaName: HTMLSpanElement;
  private readonly aaText: HTMLSpanElement;
  private readonly aaPips: HTMLDivElement;
  private readonly aaLockMarker: HTMLDivElement;
  private readonly buddyText: HTMLSpanElement;
  private readonly buddyChips: HTMLDivElement;
  private readonly modeText: HTMLSpanElement;
  private readonly keys: HTMLDivElement;
  private readonly fullscreenTarget: HTMLElement;
  private readonly minimapCtx: CanvasRenderingContext2D;
  private readonly fps: HTMLDivElement;
  private readonly overlay: HTMLDivElement;
  private readonly tabs: Record<Page, HTMLDivElement>;
  private readonly pages: Record<Page, HTMLDivElement>;
  private readonly toyBox: ToyBox;
  private readonly news: ToyNews;
  private readonly mapRow: HTMLDivElement;
  private readonly plan: HTMLDivElement;
  private lastState: HUDState | null = null;
  private readonly bigMapCanvas: HTMLCanvasElement;
  private readonly bigMapCtx: CanvasRenderingContext2D;
  private readonly optionList: HTMLDivElement;
  private readonly optionHint: HTMLDivElement;
  private readonly levelList: HTMLDivElement;
  private readonly levelHint: HTMLDivElement;
  private readonly footer: HTMLDivElement;
  private readonly crosshair: HTMLDivElement;
  private readonly rangeLabel: HTMLDivElement;
  private readonly heliTag: HTMLDivElement;
  private readonly heliTagText: HTMLSpanElement;
  private readonly promptLabel: HTMLDivElement;
  private readonly lockMarker: HTMLDivElement;
  private readonly hitMarker: HTMLDivElement;
  private readonly letterbox: HTMLDivElement[];
  private readonly cinematicLabel: HTMLDivElement;
  private readonly baseCounter: HTMLDivElement;
  /** This player's own stealth meter and warnings, when there are two. */
  private readonly sense: HTMLDivElement;
  private readonly checklist: HTMLDivElement;
  private readonly banner: HTMLDivElement;
  private readonly victory: HTMLDivElement;
  private readonly victoryBig: HTMLDivElement;
  private readonly victoryText: HTMLDivElement;
  private readonly victoryFooter: HTMLDivElement;
  private readonly waypoint: HTMLDivElement;
  private readonly sideWaypoint: HTMLDivElement;
  private readonly fade: HTMLDivElement;
  private onMissionStart: ((m: Mission) => void) | null = null;
  /** Plays a menu click (see setSoundHook). */
  private soundHook: ((kind: MenuSound) => void) | null = null;
  private readonly hudBits: HTMLElement[];
  private readonly html = new Map<HTMLElement, string>();
  private worldMap: WorldMap | null = null;
  private readonly hullName: HTMLSpanElement;
  private readonly jamName: HTMLSpanElement;
  private readonly jamHint: HTMLDivElement;
  private readonly buddySlot: HTMLDivElement;
  private readonly minimapWrap: HTMLDivElement;
  private readonly mapLegends: HTMLDivElement[] = [];
  private onFootControls = '';
  private playerTwoControls = '';
  private onFootMapLegend = '';
  private onFootHasMap = false;
  private lastDrawnMap: MapView | null = null;
  private pausedOpen = false;
  private page: Page = 'map';
  private optionIndex = 0;
  private levelIndex = 0;
  /** The buddy name being edited on the options screen, if any. */
  private nameEdit: { crew: number; chars: string[]; cursor: number } | null = null;
  private settings: Settings | null = null;
  private onSettingsChange: ((s: Settings) => void) | null = null;
  private mirror: HUD | null = null;
  private viewportWidth = window.innerWidth;
  private viewportHeight = window.innerHeight;
  private viewportLeft = 0;
  private viewportTop = 0;
  private hitMarkerAge = HIT_MARKER_TIME;
  private bannerAge = BANNER_TIME;
  private started = false;
  private lastUpdate = performance.now();
  private fpsSampleStart: number | null = null;
  private fpsFrames = 0;

  constructor(container: HTMLElement, secondary = false) {
    this.secondary = secondary;
    const style = document.createElement('style');
    style.textContent = STYLE + TOY_BOX_STYLE + TOY_NEWS_STYLE + (CHRISTMAS ? CHRISTMAS_STYLE : '');
    document.head.appendChild(style);
    const root = el('div', secondary ? 'hud secondary' : 'hud', container);
    root.classList.toggle('christmas', CHRISTMAS);
    this.root = root;
    this.fullscreenTarget = container;

    // --- tank status card (bottom-left) ---
    const card = el('div', 'panel card', root);
    const head = el('div', 'card-head', card);
    el('div', 'stencil callsign', head, secondary ? "Co-op'er" : 'Cooper');
    this.modeText = el('span', 'subtle', head);

    const hullLabel = el('div', 'row-label', card);
    this.hullName = el('span', '', hullLabel, 'HULL');
    this.healthText = el('span', '', hullLabel);
    const segs = el('div', 'segs', card);
    for (let i = 0; i < HULL_SEGMENTS; i++) this.segs.push(el('div', 'seg', segs));

    const gunLabel = el('div', 'row-label', card);
    this.gunName = el('span', '', gunLabel, 'MAIN GUN');
    this.reloadText = el('span', '', gunLabel);
    this.reloadFill = el('div', 'fill', el('div', 'bar', card));
    this.reloadFill.style.background = 'linear-gradient(90deg,#b9982f,#ffd24a)';

    this.rocketSlot = el('div', 'slot', card);
    el('div', 'icon', this.rocketSlot).innerHTML = ROCKET_ICON;
    const rocketBody = el('div', 'body', this.rocketSlot);
    const rocketLabel = el('div', 'row-label', rocketBody);
    rocketLabel.style.marginTop = '0';
    this.rocketName = el('span', '', rocketLabel, 'HOMING ROCKET');
    this.rocketText = el('span', '', rocketLabel);
    this.rocketFill = el('div', 'fill', el('div', 'bar', rocketBody));
    this.rocketFill.style.background = 'linear-gradient(90deg,#c0392b,#ff8a3d)';

    this.aaSlot = el('div', 'slot', card);
    el('div', 'icon', this.aaSlot).innerHTML = AA_ICON;
    const aaBody = el('div', 'body', this.aaSlot);
    const aaLabel = el('div', 'row-label', aaBody);
    aaLabel.style.marginTop = '0';
    this.aaName = el('span', '', aaLabel, 'AA MISSILES');
    this.aaText = el('span', '', aaLabel);
    this.aaPips = el('div', 'pips', aaBody);

    const jamSlot = el('div', 'slot', card);
    this.jamSlot = jamSlot;
    el('div', 'icon', jamSlot).innerHTML = JAM_ICON;
    const jamBody = el('div', 'body', jamSlot);
    const jamLabel = el('div', 'row-label', jamBody);
    jamLabel.style.margin = '0';
    this.jamName = el('span', '', jamLabel, 'JAM CANNON');
    this.jamText = el('span', '', jamLabel);
    this.jamText.style.color = '#ff8aa0';
    this.jamHint = el('div', 'subtle', jamBody, 'Sticks soldiers and tanks · X: jam all round');

    const buddySlot = el('div', 'slot', card);
    this.buddySlot = buddySlot;
    el('div', 'icon', buddySlot).innerHTML = TANK_ICON;
    const buddyBody = el('div', 'body', buddySlot);
    const buddyLabel = el('div', 'row-label', buddyBody);
    buddyLabel.style.marginTop = '0';
    el('span', '', buddyLabel, 'BUDDY TANKS');
    this.buddyText = el('span', '', buddyLabel);
    this.buddyFill = el('div', 'fill', el('div', 'bar', buddyBody));
    this.buddyFill.style.background = 'linear-gradient(90deg,#3f7a2a,#9be27a)';
    this.buddyChips = el('div', 'chips', buddyBody);

    // --- lock-on diamond over the rocket's target ---
    this.lockMarker = el('div', 'lock', root);
    this.lockMarker.innerHTML = '<span>LOCK</span>';
    this.aaLockMarker = el('div', 'lock aa', root);
    this.aaLockMarker.innerHTML = '<span>AA</span>';

    this.hitMarker = el('div', 'hitmark', root);

    // --- rocket cam letterbox ---
    this.letterbox = ['top', 'bottom'].map((side) => {
      const bar = el('div', 'letterbox', root);
      bar.style[side as 'top' | 'bottom'] = '0';
      return bar;
    });
    this.cinematicLabel = el('div', 'stencil cine shadow', root, '● ROCKET CAM');

    // --- control hints (top-left) ---
    this.keys = el('div', 'keys shadow', root);

    // --- enemy base counter (top-centre) ---
    this.baseCounter = el('div', 'panel bases', root);
    this.sense = el('div', 'panel sense', root);
    this.sense.style.display = 'none';

    // --- minimap (top-right) ---
    const minimapWrap = el('div', 'minimap', root);
    this.minimapWrap = minimapWrap;
    const minimapCanvas = el('canvas', '', minimapWrap);
    minimapCanvas.width = MINIMAP_SIZE;
    minimapCanvas.height = MINIMAP_SIZE;
    this.minimapCtx = minimapCanvas.getContext('2d') as CanvasRenderingContext2D;
    el('div', 'stencil north', minimapWrap, 'N');
    this.fps = el('div', 'fps', minimapWrap, '— FPS');
    this.fps.hidden = true;
    document.addEventListener('visibilitychange', () => this.resetFps());

    // --- target checklist when near an enemy base (under the minimap) ---
    this.checklist = el('div', 'panel checklist', root);
    this.checklist.style.display = 'none';

    // --- event banner (base destroyed etc.) ---
    this.banner = el('div', 'banner', root);

    // --- pause screen: map and options tabs ---
    this.overlay = el('div', 'overlay', root);
    el('h1', 'stencil', this.overlay, 'PAUSED');
    const tabRow = el('div', 'tabs', this.overlay);
    this.tabs = {
      map: el('div', 'stencil tab', tabRow, 'MAP'),
      levels: el('div', 'stencil tab', tabRow, 'LEVELS'),
      toys: el('div', 'stencil tab', tabRow, 'TOY BOX'),
      options: el('div', 'stencil tab', tabRow, 'OPTIONS'),
    };
    for (const page of PAGES) this.tabs[page].addEventListener('click', () => this.showPage(page));

    this.pages = { map: el('div', 'page', this.overlay), options: el('div', 'page', this.overlay), levels: el('div', 'page', this.overlay), toys: el('div', 'page', this.overlay) };
    this.toyBox = new ToyBox(this.pages.toys, (kind) => this.sfx(kind), () => this.markNewToys());
    this.news = new ToyNews(root, secondary ? 1 : 0, () => this.sfx('confirm'));
    if (!secondary) {
      whenWon((toys, winners) => this.showNewToys(toys, winners));
      window.addEventListener('pagehide', () => this.news.keep());
    }
    this.mapRow = el('div', 'maprow', this.pages.map);
    this.plan = el('div', 'panel plan', this.mapRow);
    this.bigMapCanvas = el('canvas', '', this.mapRow);
    this.bigMapCanvas.style.cssText = 'border:3px solid rgba(214,196,138,0.7); border-radius:8px; box-shadow:0 4px 18px rgba(0,0,0,0.6);';
    this.bigMapCtx = this.bigMapCanvas.getContext('2d') as CanvasRenderingContext2D;
    this.mapLegends.push(el('div', 'legend shadow', this.pages.map));
    this.mapLegends[0].innerHTML = ZOMBIES
      ? '<span><i style="background:#4b7a2e"></i>Green army: you</span><span><i style="background:#b8392e"></i>Red</span>' +
        '<span><i style="background:#c4a468"></i>Tan</span><span><i style="background:#3d6fc4"></i>Blue: all friends now</span><span><i style="background:#9fb98a"></i>Zombies: the enemy</span>'
      : '<span><i style="background:#4b7a2e"></i>Green army: you</span><span><i style="background:#b8392e"></i>Red army: friendly</span>' +
        '<span><i style="background:#c4a468"></i>Tan army: enemy</span><span><i style="background:#3d6fc4"></i>Blue army: enemy</span>';
    this.mapLegends.push(el('div', 'legend shadow', this.pages.map));
    this.mapLegends[1].innerHTML =
      '<span><i style="background:#5fe05f"></i>You</span><span><i style="background:#9be27a"></i>Buddies &amp; friendly troops</span>' +
      '<span><i style="background:#ffcc33"></i>Family bases</span>' +
      `<span style="color:${TOY_STAR}">★ Has a hat to win</span>` +
      '<span><i style="background:#d23c32"></i>Enemy bases</span>' +
      '<span><i style="background:linear-gradient(90deg,#ffd44a,#dc2a1a)"></i>Enemies gathered</span>' +
      `<span><i style="background:#ff75d8"></i>${KNIGHTS ? 'Dragon' : 'Enemy helicopter'}</span><span><i style="background:#2fb8ff; border-radius:2px"></i>Jeep station</span><span><i style="background:#ff9a2f"></i>Chopper station</span>`;

    this.optionList = el('div', 'panel options', this.pages.options);
    this.optionHint = el('div', 'hint shadow', this.pages.options);
    this.levelList = el('div', 'panel options', this.pages.levels);
    this.levelHint = el('div', 'hint shadow', this.pages.levels);
    document.addEventListener('fullscreenchange', () => {
      if (this.page === 'options') this.renderOptions();
    });
    window.addEventListener('keydown', (e) => this.onNameKey(e));
    this.footer = el('div', 'footer shadow', this.overlay);

    // Where the ready-made models and the font came from, grouped by site.
    const credits = el('div', 'panel credits shadow', this.overlay);
    el('div', 'stencil head', credits, 'MODELS, SOUNDS & FONT FROM');
    for (const c of CREDITS) {
      const line = el('div', '', credits);
      const link = el('a', '', line, c.site);
      link.href = c.url;
      link.target = '_blank';
      link.rel = 'noopener';
      line.append(`: ${c.items}`);
    }
    el('div', 'subtle', credits, 'Tanks, soldiers, bases, trees, skies, the music and everything else are made in code.');

    // --- crosshair: where the shell will land ---
    this.crosshair = el('div', 'crosshair', root);
    el('div', 'dot', this.crosshair);
    this.rangeLabel = el('div', 'range', this.crosshair);
    // "HELI LOCKED" tag beside the reticle while the AA missiles have a target.
    this.heliTag = el('div', 'helitag', root);
    this.heliTag.innerHTML = `${HELI_ICON}<span></span>`;
    this.heliTagText = this.heliTag.querySelector('span') as HTMLSpanElement;

    this.promptLabel = el('div', 'prompt shadow', root);

    // --- the way to the launch pad (zombie mission's last minute) ---
    this.waypoint = el('div', 'waypoint');
    root.insertBefore(this.waypoint, this.overlay);
    el('div', 'arrow', this.waypoint);
    el('span', 'stencil shadow', this.waypoint);
    this.sideWaypoint = el('div', 'waypoint side');
    root.insertBefore(this.sideWaypoint, this.waypoint);
    el('div', 'arrow', this.sideWaypoint);
    el('span', 'stencil shadow', this.sideWaypoint);

    // --- a full-screen fade, for cutting between cutscene shots ---
    this.fade = el('div', 'fade', root);

    // --- victory screen ---
    this.victory = el('div', 'victory', root);
    this.victoryBig = el('div', 'stencil big', this.victory, 'WELL DONE COOPER!');
    this.victoryText = el('div', 'shadow', this.victory);
    this.victoryText.style.cssText = 'font-size:22px; font-weight:700;';
    this.victoryFooter = el('div', 'shadow', this.victory);
    this.victoryFooter.style.cssText = 'font-size:14px; opacity:0.85;';

    // --- jeep / chopper timer (bottom-centre), while in one ---
    this.jeepTimer = el('div', 'panel jeeptimer');
    root.insertBefore(this.jeepTimer, this.overlay); // under the pause screen, like the rest of the HUD
    const jeepRow = el('div', 'row', this.jeepTimer);
    this.jeepWhat = el('span', 'stencil what', jeepRow, 'JEEP TIME');
    this.jeepClock = el('span', 'stencil time', jeepRow);
    this.jeepFill = el('div', 'fill', el('div', 'bar', this.jeepTimer));
    this.jeepFill.style.background = 'linear-gradient(90deg,#2fb8ff,#8fe0ff)';

    this.hudBits = [card, this.keys, minimapWrap, this.promptLabel, this.baseCounter, this.sense, this.checklist, this.jeepTimer, this.news.panel];
    this.showPage('map');
  }

  /** Restricts this HUD to one local co-op viewport. Coordinates inside it remain viewport-local. */
  setViewport(viewport: { left: number; top: number; width: number; height: number } | null): void {
    this.root.classList.toggle('wide', !!viewport && viewport.height < window.innerHeight * 0.75); // (one above the other)
    if (viewport && this.root.classList.contains('coop')) {
      this.root.style.setProperty('--prompt-top', viewport.width < window.innerWidth * 0.75 ? '60%' : '73%');
    } else {
      this.root.style.removeProperty('--prompt-top');
    }
    if (!viewport) {
      if (this.viewportLeft === 0 && this.viewportTop === 0 && this.viewportWidth === window.innerWidth && this.viewportHeight === window.innerHeight) return;
      this.viewportLeft = 0;
      this.viewportTop = 0;
      this.viewportWidth = window.innerWidth;
      this.viewportHeight = window.innerHeight;
      Object.assign(this.root.style, { left: '0', top: '0', width: '100%', height: '100%', right: '0', bottom: '0' });
      return;
    }
    if (this.viewportLeft === viewport.left && this.viewportTop === viewport.top && this.viewportWidth === viewport.width && this.viewportHeight === viewport.height) return;
    this.viewportLeft = viewport.left;
    this.viewportTop = viewport.top;
    this.viewportWidth = viewport.width;
    this.viewportHeight = viewport.height;
    Object.assign(this.root.style, {
      left: `${viewport.left}px`, top: `${viewport.top}px`, width: `${viewport.width}px`, height: `${viewport.height}px`,
      right: 'auto', bottom: 'auto',
    });
  }

  setActive(active: boolean): void {
    this.root.style.display = active ? 'block' : 'none';
  }

  setMirror(mirror: HUD | null): void {
    this.mirror = mirror;
  }

  setCoopLayout(enabled: boolean): void {
    this.mirror?.setCoopLayout(enabled);
    if (this.root.classList.contains('coop') === enabled) return;
    this.root.classList.toggle('coop', enabled);
    this.root.classList.toggle('coop-primary', enabled && !this.secondary);
    this.root.classList.toggle('coop-secondary', enabled && this.secondary);
    this.toyBox.setPlayers(enabled ? 2 : 1);
    if (!enabled) this.root.style.removeProperty('--prompt-top');
    this.renderOnFootControls();
  }

  /**
   * The bonus prison level: the player's on foot, so there's no map, rocket, AA, jam cannon or
   * buddy meter. The pause screen's map page shows the controls instead.
   */
  setOnFoot(controls: string, withMap?: { legend: string }, secondaryControls = controls): void {
    this.mirror?.setOnFoot(secondaryControls);
    this.onFootControls = controls;
    this.playerTwoControls = secondaryControls;
    this.onFootMapLegend = withMap?.legend ?? '';
    this.onFootHasMap = !!withMap;
    this.minimapWrap.style.display = withMap ? '' : 'none';
    this.bigMapCanvas.style.display = withMap ? '' : 'none';
    this.mapRow.classList.toggle('nomap', !withMap);
    this.tabs.map.textContent = withMap ? 'MAP' : 'CONTROLS';
    this.mapLegends[0].innerHTML = withMap
      ? withMap.legend
      : '<span><i style="background:#4b7a2e"></i>Green army: you and your buddies</span><span><i style="background:#c4a468"></i>Tan army: the guards</span>';
    this.renderOnFootControls();
  }

  private renderOnFootControls(): void {
    if (!this.onFootControls) return;
    const mapLegend = this.onFootHasMap
      ? this.onFootMapLegend
      : '<span><i style="background:#4b7a2e"></i>Green army: you and your buddies</span><span><i style="background:#c4a468"></i>Tan army: the guards</span>';
    this.mapLegends[0].innerHTML = mapLegend;
    this.mapLegends[1].innerHTML = `${this.onFootControls}${this.root.classList.contains('coop') && this.playerTwoControls !== this.onFootControls
      ? `<div class="coop-control-heading"><b>Player 2 on keyboard / mouse (on a pad, use the buttons above)</b></div>${this.playerTwoControls}`
      : ''}`;
  }

  setWorldMap(map: WorldMap): void {
    this.mirror?.setWorldMap(map);
    this.worldMap = map;
  }

  /** The options screen edits these; `onChange` fires with the new values after every change. */
  setSettings(settings: Settings, onChange: (s: Settings) => void): void {
    this.settings = settings;
    this.onSettingsChange = onChange;
    this.resetFps();
    this.renderOptions();
  }

  private resetFps(): void {
    this.fpsSampleStart = null;
    this.fpsFrames = 0;
    this.fps.textContent = '— FPS';
  }

  /** Called after a gameplay render; use real time, since simulation time is capped on slow machines. */
  recordFrame(): void {
    if (!this.settings?.showFps || this.pausedOpen || document.hidden) return;
    const now = performance.now();
    if (this.fpsSampleStart === null) {
      this.fpsSampleStart = now;
      return;
    }
    this.fpsFrames++;
    const elapsed = now - this.fpsSampleStart;
    if (elapsed < 500) return;
    this.fps.textContent = `${Math.round(this.fpsFrames * 1000 / elapsed)} FPS`;
    this.fpsSampleStart = now;
    this.fpsFrames = 0;
  }

  /** Called when a different mission is picked and confirmed on the options screen. */
  setMissionStart(onStart: (m: Mission) => void): void {
    this.onMissionStart = onStart;
  }

  get paused(): boolean {
    return this.pausedOpen;
  }

  private toggleFullscreen(): void {
    const action = document.fullscreenElement === this.fullscreenTarget
      ? document.exitFullscreen()
      : this.fullscreenTarget.requestFullscreen();
    void action.catch(() => {
      this.optionHint.textContent = 'Fullscreen is unavailable in this browser.';
    });
    this.sfx('change');
  }

  /** True while a buddy's name is being edited, so typed letters are text rather than controls. */
  get editingText(): boolean {
    return this.nameEdit !== null;
  }

  /** Menu clicks and beeps: moving between rows, changing one, backing out, opening the pause screen. */
  setSoundHook(play: (kind: MenuSound) => void): void {
    this.soundHook = play;
  }

  private sfx(kind: MenuSound): void {
    this.soundHook?.(kind);
  }

  /** Opens or closes the pause screen (it always opens on the map). */
  toggleBigMap(): void {
    this.nameEdit = null;
    this.pausedOpen = !this.pausedOpen;
    this.mirror?.setPausePresentation(this.pausedOpen);
    this.resetFps();
    this.sfx(this.pausedOpen ? 'open' : 'back');
    this.overlay.style.display = this.pausedOpen ? 'flex' : 'none';
    // Straight to the Toy Box, for a while after something's been won.
    const offers = [this, this.mirror].map((hud) => hud?.news.takeOffer() ?? false);
    if (this.pausedOpen && offers.includes(true)) this.showPage('toys', [this.news.row, this.mirror?.news.row ?? 'hat']);
    else this.showPage('map');
    // Free the mouse so the options can be clicked.
    if (this.pausedOpen && document.pointerLockElement) document.exitPointerLock();
  }

  private setPausePresentation(paused: boolean): void {
    this.pausedOpen = paused;
    this.overlay.style.display = paused ? 'flex' : 'none';
    if (paused) this.showPage('map');
  }

  /**
   * Controller/keyboard navigation while paused: X / O goes on to the next page, B / Esc backs out,
   * D-pad or stick picks a row and changes it. Either player can work any page, except that in the Toy
   * Box they each dress their own soldier, so their buttons come separately, and the keyboard's as well.
   */
  handleMenu(one: MenuInput, two: MenuInput | null | undefined, keyboard: MenuInput, keyboardIsSecond: boolean): void {
    if (!this.pausedOpen) return;
    const menu = joinMenus(one, two, keyboard);
    if (this.page === 'toys') {
      if (menu.back || menu.options) {
        this.showPage(menu.back ? 'map' : 'options');
        this.sfx(menu.back ? 'back' : 'move');
      } else if (this.toyBox.twoPlayers) {
        this.toyBox.handle(0, joinMenus(one, keyboardIsSecond ? null : keyboard));
        this.toyBox.handle(1, joinMenus(two, keyboardIsSecond ? keyboard : null));
      } else this.toyBox.handle(0, menu);
      return;
    }
    if (this.page === 'map') {
      if (menu.options || menu.right) {
        this.showPage('levels');
        this.sfx('move');
      } else if (menu.back) this.toggleBigMap();
      return;
    }
    if (this.page === 'levels') {
      if (menu.back) {
        this.showPage('map');
        this.sfx('back');
        return;
      }
      if (menu.left) {
        this.showPage('map');
        this.sfx('move');
        return;
      }
      if (menu.right || menu.options) {
        this.showPage('toys');
        this.sfx('move');
        return;
      }
      const n = MISSIONS.length;
      if (menu.up) this.levelIndex = (this.levelIndex + n - 1) % n;
      if (menu.down) this.levelIndex = (this.levelIndex + 1) % n;
      if (menu.up || menu.down) this.sfx('move');
      if (menu.confirm) this.startLevel(MISSIONS[this.levelIndex].mission);
      this.renderLevels();
      return;
    }
    if (this.nameEdit) {
      this.handleNameEdit(menu);
      return;
    }
    if (menu.options) {
      this.showPage('map');
      this.sfx('move');
      return;
    }
    if (menu.back) {
      this.showPage('map');
      this.sfx('back');
      return;
    }
    const rows = FULLSCREEN_ROW_INDEX + 1;
    if (menu.up) this.optionIndex = (this.optionIndex + rows - 1) % rows;
    if (menu.down) this.optionIndex = (this.optionIndex + 1) % rows;
    if (menu.up || menu.down) this.sfx('move');
    const crew = this.optionIndex - OPTION_ROWS.length;
    if (this.optionIndex === FULLSCREEN_ROW_INDEX) {
      if (menu.left || menu.right || menu.confirm) this.toggleFullscreen();
    } else if (crew >= 0) {
      if (menu.confirm || menu.right) this.startNameEdit(crew);
    } else {
      if (menu.left) this.cycleOption(this.optionIndex, -1);
      if (menu.right || menu.confirm) this.cycleOption(this.optionIndex, 1);
    }
    this.renderOptions();
  }

  // ---------- buddy name editor ----------
  // Arcade-style on a pad (up/down picks the letter, left/right moves along, X deletes) and
  // plain typing on a keyboard. A / Enter saves, B / Esc cancels.

  private startNameEdit(crew: number): void {
    if (!this.settings) return;
    const chars = [...this.settings.buddyNames[crew]];
    this.nameEdit = { crew, chars, cursor: Math.min(chars.length, BUDDY_NAME_MAX - 1) };
    this.sfx('change');
    this.showPage('options');
  }

  private handleNameEdit(menu: MenuInput): void {
    const edit = this.nameEdit;
    if (!edit) return;
    if (menu.back) {
      this.nameEdit = null;
      this.sfx('back');
    } else if (menu.confirm) {
      this.saveNameEdit();
    } else {
      if (menu.up || menu.down) this.cycleLetter(menu.up ? 1 : -1);
      if (menu.left) edit.cursor = Math.max(0, edit.cursor - 1);
      if (menu.right) edit.cursor = Math.min(edit.chars.length, BUDDY_NAME_MAX - 1, edit.cursor + 1);
      if (menu.options && edit.cursor < edit.chars.length) {
        edit.chars.splice(edit.cursor, 1);
      }
      if (menu.up || menu.down || menu.left || menu.right || menu.options) this.sfx('move');
    }
    this.showPage('options');
  }

  /** Steps the letter under the cursor through A–Z, space and hyphen, capitalising word starts. */
  private cycleLetter(dir: 1 | -1): void {
    const edit = this.nameEdit;
    if (!edit) return;
    const set = NAME_LETTERS;
    const at = edit.cursor;
    const current = edit.chars[at];
    // A new slot starts at A going up, or Z going down.
    let i = current === undefined ? (dir > 0 ? -1 : set.indexOf('Z') + 1) : set.indexOf(current.toUpperCase());
    i = (i + dir + set.length) % set.length;
    const wordStart = at === 0 || edit.chars[at - 1] === ' ' || edit.chars[at - 1] === '-';
    const letter = wordStart ? set[i] : set[i].toLowerCase();
    if (current === undefined) edit.chars.push(letter);
    else edit.chars[at] = letter;
  }

  /** Typing on the keyboard while a name is open. */
  private onNameKey(e: KeyboardEvent): void {
    const edit = this.nameEdit;
    if (!edit || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Backspace') {
      if (edit.cursor > 0) {
        edit.chars.splice(edit.cursor - 1, 1);
        edit.cursor--;
      }
    } else if (e.key === 'Delete') {
      if (edit.cursor < edit.chars.length) edit.chars.splice(edit.cursor, 1);
    } else if (e.key.length === 1 && /[A-Za-z0-9 '-]/.test(e.key)) {
      if (edit.chars.length >= BUDDY_NAME_MAX) return;
      edit.chars.splice(edit.cursor, 0, e.key);
      edit.cursor = Math.min(edit.cursor + 1, BUDDY_NAME_MAX - 1);
    } else {
      return; // arrows, Enter and Esc arrive as menu moves
    }
    e.preventDefault();
    this.renderOptions();
  }

  private saveNameEdit(): void {
    const edit = this.nameEdit;
    if (!edit || !this.settings) return;
    const buddyNames = [...this.settings.buddyNames];
    buddyNames[edit.crew] = cleanBuddyName(edit.chars.join(''), DEFAULT_BUDDY_NAMES[edit.crew]);
    this.nameEdit = null;
    this.settings = { ...this.settings, buddyNames };
    this.onSettingsChange?.(this.settings);
    this.sfx('confirm');
  }

  /** `rows` is where each player starts in the Toy Box. */
  private showPage(page: Page, rows?: [Row, Row]): void {
    this.page = page;
    this.lastDrawnMap = null;
    for (const p of PAGES) {
      this.tabs[p].classList.toggle('on', p === page);
      this.pages[p].classList.toggle('on', p === page);
    }
    this.footer.textContent =
      page === 'map'
        ? 'Start / M: resume  ·  X / O: levels  ·  B / Esc: resume'
        : page === 'levels'
          ? 'D-pad / arrows: choose  ·  A / Enter: start from the beginning  ·  →: Toy Box  ·  B / Esc: back to map'
        : page === 'toys'
          ? `D-pad / arrows: ↑↓ choose, ←→ change it${this.toyBox.twoPlayers ? ' (each of you moves your own)' : ''}  ·  X / O: options  ·  B / Esc: back to map`
          : this.nameEdit
          ? 'Type, or D-pad ↑↓: letter  ·  ←→: move  ·  X / Backspace: delete  ·  A / Enter: save  ·  B / Esc: cancel'
          : 'D-pad / arrows: choose and change  ·  A / Enter: change  ·  X / O or B / Esc: back to map';
    if (page === 'options') this.renderOptions();
    if (page === 'levels') this.renderLevels();
    this.overlay.classList.toggle('full', page === 'toys' || page === 'levels'); // (they need the credits' room)
    if (page === 'toys' && !this.secondary) this.toyBox.show(rows);
    else this.toyBox.hide();
    this.markNewToys();
  }

  /** A pink dot on the Toy Box's tab while there's something in it that hasn't been looked at. */
  private markNewToys(): void {
    this.tabs.toys.classList.toggle('new', newToys().size > 0);
  }

  /** Shows off what's just been won, on both players' screens, after whatever's being shown off already. */
  private showNewToys(toys: ToyInfo[], winners: readonly Who[]): void {
    if (this.toyBox.twoPlayers) this.mirror?.news.tell(toys, winners);
    this.news.tell(toys, winners);
  }

  private cycleOption(index: number, dir: 1 | -1): void {
    if (!this.settings) return;
    const row = OPTION_ROWS[index];
    const current = row.values.findIndex((v) => v.value === this.settings?.[row.key]);
    let next = row.values[(current + dir + row.values.length) % row.values.length];
    for (let attempts = 0; attempts < row.values.length; attempts++) {
      const duplicateKeyboard = (row.key === 'player1Controller' && next.value === -1 && this.settings.player2Controller === -1)
        || (row.key === 'player2Controller' && next.value === -1 && this.settings.player1Controller === -1);
      const duplicatePad = (row.key === 'player1Controller' && typeof next.value === 'number' && next.value >= 0 && next.value === this.settings.player2Controller)
        || (row.key === 'player2Controller' && typeof next.value === 'number' && next.value >= 0 && next.value === this.settings.player1Controller);
      if (!duplicateKeyboard && !duplicatePad) break;
      const at = row.values.indexOf(next);
      next = row.values[(at + dir + row.values.length) % row.values.length];
    }
    this.settings = { ...this.settings, [row.key]: next.value };
    this.onSettingsChange?.(this.settings);
    this.sfx('change'); // after the change, so a new volume is heard straight away
    this.renderOptions();
  }

  private startLevel(mission: Mission): void {
    if (mission === MISSION) return;
    this.sfx('confirm');
    this.onMissionStart?.(mission);
  }

  private renderOptions(): void {
    if (!this.settings) return;
    const settings = this.settings;
    this.optionList.replaceChildren();
    OPTION_ROWS.forEach((row, i) => {
      const current = row.values.find((v) => v.value === settings[row.key]) ?? row.values[0];
      const line = el('div', `opt${i === this.optionIndex ? ' sel' : ''}`, this.optionList);
      el('div', 'name', line, row.label);
      const val = el('div', 'val', line);
      const left = el('span', 'arrow', val, '◀');
      el('b', '', val, current.label);
      const right = el('span', 'arrow', val, '▶');
      line.addEventListener('mouseenter', () => {
        if (this.optionIndex === i) return;
        this.optionIndex = i;
        this.renderOptions();
      });
      left.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cycleOption(i, -1);
      });
      right.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cycleOption(i, 1);
      });
      line.addEventListener('click', () => this.cycleOption(i, 1));
      if (i === this.optionIndex) this.optionHint.textContent = current.hint;
    });

    // One row per buddy crew, in rota order; pick one to rename it.
    settings.buddyNames.forEach((name, crew) => {
      const i = OPTION_ROWS.length + crew;
      const editing = this.nameEdit?.crew === crew ? this.nameEdit : null;
      const line = el('div', `opt${i === this.optionIndex ? ' sel' : ''}${crew === 0 ? ' first-name' : ''}`, this.optionList);
      el('div', 'name', line, `Buddy ${crew + 1}`);
      const val = el('div', 'val', line);
      if (editing) {
        const letters = el('div', 'letters', val);
        const slots = Math.min(BUDDY_NAME_MAX, Math.max(editing.chars.length, editing.cursor + 1));
        for (let c = 0; c < slots; c++) {
          const ch = editing.chars[c] ?? '';
          el('span', c === editing.cursor ? 'cur' : '', letters, ch === ' ' ? ' ' : ch);
        }
      } else {
        el('b', '', val, name);
        el('span', 'arrow', val, '✎');
      }
      line.addEventListener('mouseenter', () => {
        if (this.optionIndex === i || this.nameEdit) return;
        this.optionIndex = i;
        this.renderOptions();
      });
      line.addEventListener('click', () => {
        if (this.nameEdit) return;
        this.optionIndex = i;
        this.startNameEdit(crew);
      });
      if (i === this.optionIndex) {
        this.optionHint.textContent = editing
          ? `Leave it empty to go back to ${DEFAULT_BUDDY_NAMES[crew]}. Up to ${BUDDY_NAME_MAX} letters.`
          : `Press A / Enter to rename. ${name === DEFAULT_BUDDY_NAMES[crew] ? '' : `(Was ${DEFAULT_BUDDY_NAMES[crew]}.)`}`;
      }
    });

    const fullscreenLine = el('div', `opt${this.optionIndex === FULLSCREEN_ROW_INDEX ? ' sel' : ''}`, this.optionList);
    el('div', 'name', fullscreenLine, 'Fullscreen');
    const fullscreenValue = el('div', 'val', fullscreenLine);
    el('span', 'arrow', fullscreenValue, '◀');
    el('b', '', fullscreenValue, document.fullscreenElement === this.fullscreenTarget ? 'ON' : 'OFF');
    el('span', 'arrow', fullscreenValue, '▶');
    fullscreenLine.addEventListener('mouseenter', () => {
      if (this.optionIndex === FULLSCREEN_ROW_INDEX) return;
      this.optionIndex = FULLSCREEN_ROW_INDEX;
      this.renderOptions();
    });
    fullscreenLine.addEventListener('click', () => this.toggleFullscreen());
    if (this.optionIndex === FULLSCREEN_ROW_INDEX) {
      this.optionHint.textContent = 'Play the game in fullscreen. Select again to exit fullscreen.';
    }
    this.optionList.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  }

  /** Level select: one row per mission; picking another starts it from the beginning. */
  private renderLevels(): void {
    this.levelList.replaceChildren();
    MISSIONS.forEach((level, n) => {
      const playing = level.mission === MISSION;
      const line = el('div', `opt level${n === this.levelIndex ? ' sel' : ''}`, this.levelList);
      el('div', 'name', line, `${n + 1} · ${level.title}`);
      const won = hasMedal(`win-${level.mission}`);
      const val = el('div', 'val', line);
      const left = leftOn(level.mission);
      if (left.length) el('span', 'left', val, `${left.length} to win`);
      el('span', `medal${won ? ' won' : ''}`, val, won ? '★' : '☆');
      el('b', playing ? 'pen' : '', val, playing ? 'PLAYING' : 'START ▶');
      line.addEventListener('mouseenter', () => {
        if (this.levelIndex === n) return;
        this.levelIndex = n;
        this.renderLevels();
      });
      line.addEventListener('click', () => this.startLevel(level.mission));
      if (n === this.levelIndex) {
        this.levelHint.textContent = playing
          ? `${level.blurb} (You're playing this one now.)`
          : `${level.blurb} Press A / Enter to start it from the beginning.`;
        this.levelHint.prepend(el('div', `prize${left.length ? '' : ' won'}`, undefined, left.length ? `☆ Toys to win here: ${inWords(left)}` : "★ You've won every toy here"));
      }
    });
  }

  showHitMarker(zone: ArmorZone): void {
    const { text, color } = HIT_MARKER_TEXT[zone];
    this.hitMarker.textContent = text;
    this.hitMarker.style.color = color;
    this.hitMarkerAge = 0;
  }

  /** A short line in the middle of the screen that floats up and fades (like the armour hit markers). */
  showCallout(text: string, color: string): void {
    this.mirror?.showCallout(text, color);
    this.hitMarker.textContent = text;
    this.hitMarker.style.color = color;
    this.hitMarkerAge = 0;
  }

  showBanner(title: string, subtitle: string): void {
    this.mirror?.showBanner(title, subtitle);
    this.banner.replaceChildren();
    el('div', 'stencil big', this.banner, title);
    el('div', 'small shadow', this.banner, subtitle);
    this.bannerAge = 0;
  }

  showVictory(message: string, footer: string): void {
    this.mirror?.showVictory(message, footer);
    this.victoryText.textContent = message;
    this.victoryFooter.textContent = footer;
    this.victory.style.display = 'flex';
    this.bannerAge = BANNER_TIME; // the victory screen replaces any "base destroyed" banner
  }

  /** The zombie mission's end: the zombies got in. */
  showDefeat(title: string, message: string): void {
    this.victoryBig.textContent = title;
    this.victory.classList.add('defeat');
    this.showVictory(message, '');
  }

  /**
   * The zombie mission's cutscene endings: the words sit at the top so the scene shows through.
   * `happy` is the Moon base; otherwise the zombies got you.
   */
  showEnding(happy: boolean, title: string, message: string): void {
    this.mirror?.showEnding(happy, title, message);
    this.victoryBig.textContent = title;
    this.victory.classList.add('ending');
    this.victory.classList.toggle('defeat', !happy);
    this.showVictory(message, '');
  }

  /** Covers the screen in `color` (0 = clear, 1 = solid), for fading between cutscene shots. */
  setFade(opacity: number, color = '#ffffff'): void {
    this.mirror?.setFade(opacity, color);
    this.fade.style.opacity = `${opacity}`;
    this.fade.style.background = color;
  }

  setVictoryFooter(text: string): void {
    this.mirror?.setVictoryFooter(text);
    this.victoryFooter.textContent = text;
  }

  hideVictory(): void {
    this.mirror?.hideVictory();
    this.victory.style.display = 'none';
  }

  get victoryVisible(): boolean {
    return this.victory.style.display === 'flex';
  }

  /** Sets innerHTML only when it actually changes (cheap to call every frame). */
  private setHTML(target: HTMLElement, html: string): void {
    if (this.html.get(target) === html) return;
    this.html.set(target, html);
    target.innerHTML = html;
  }

  update(state: HUDState): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;
    this.lastState = state;
    if (this.pausedOpen && this.page === 'map' && !this.secondary) this.setHTML(this.plan, this.wholePlan(state));
    this.fps.hidden = !this.settings?.showFps;

    // Hull: segmented bar that shifts green → amber → red.
    const healthFrac = Math.max(0, state.health / state.maxHealth);
    const lit = Math.ceil(healthFrac * HULL_SEGMENTS);
    const hullColor = healthFrac > 0.5 ? '#6fd35a' : healthFrac > 0.25 ? '#e8c23f' : '#e0503f';
    this.segs.forEach((s, i) => (s.style.background = i < lit ? hullColor : 'rgba(0,0,0,0.45)'));
    this.healthText.textContent = `${Math.ceil(state.health)} / ${state.maxHealth}`;
    const loaded = state.reloadFraction <= 0;
    const ride = state.ride;
    const chopper = ride?.vehicle === 'chopper';
    const bike = ride?.vehicle === 'motorbike';
    this.gunName.textContent = ride ? (chopper ? 'CHIN GUN' : bike ? 'MACHINE GUN' : 'JAM GUN') : 'MAIN GUN';
    if (state.damageBoost > 0) this.gunName.textContent += ` · 2× DAMAGE ${Math.ceil(state.damageBoost)}s`;
    this.gunName.style.color = state.damageBoost > 0 ? '#ff9a3d' : '';
    this.reloadFill.style.width = `${(1 - state.reloadFraction) * 100}%`;
    this.reloadText.textContent = ride ? 'RAPID FIRE' : loaded ? 'LOADED' : 'RELOADING';
    this.reloadText.style.color = ride ? (chopper ? '#ffd24a' : '#ff8aa8') : loaded ? '#ffd24a' : '#eef3f8';
    this.modeText.textContent = `${state.cameraMode === 'first' ? '1st' : '3rd'} person · ${chopper ? 'Flying' : bike ? 'Motorbike' : `${state.driveStyle === 'warthog' ? 'Warthog' : 'Classic'} drive`}`;

    // The jeep and chopper swap the homing rocket for quick-reloading missiles, the motorbike for its rocket jump.
    const charge = ride ? ride.missileCharge : state.rocketCharge;
    const rocketReady = charge >= 1 && !state.rocketDamaged;
    this.rocketName.textContent = ride ? (chopper ? 'CHOPPER MISSILES' : bike ? 'ROCKET JUMP' : 'JEEP MISSILES') : 'HOMING ROCKET';
    this.rocketFill.style.width = `${Math.floor(charge * 100)}%`;
    this.rocketText.textContent = state.rocketDamaged
      ? 'DAMAGED · REPAIR AT BASE'
      : rocketReady
        ? `READY · ${state.keyboardEnabled ? state.keyboardPlayer === 2 ? 'NUM 3' : 'F' : 'LB'}`
        : `${Math.floor(charge * 100)}%`;

    // Jeep / chopper timer: counts down, and flashes red near the end (and while the chopper lands).
    this.jeepTimer.style.display = ride ? 'block' : 'none';
    if (ride) {
      const secs = Math.ceil(ride.timeLeft);
      const low = ride.timeLeft < 15 || ride.landing;
      this.jeepTimer.classList.toggle('low', low);
      this.jeepWhat.textContent = ride.landing ? 'LANDING' : low ? 'BACK TO TANK IN' : chopper ? 'CHOPPER TIME' : bike ? 'MOTORBIKE TIME' : 'JEEP TIME';
      this.jeepClock.textContent = ride.landing ? '' : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      this.jeepFill.style.width = `${(ride.timeLeft / Math.max(1, ride.total)) * 100}%`;
    }
    this.rocketText.style.color = state.rocketDamaged ? '#ff6a5a' : rocketReady ? '#ff9a5a' : '#eef3f8';
    this.rocketSlot.classList.toggle('ready', rocketReady);
    this.jamSlot.style.display = bike ? 'none' : ''; // the bike has no jam cannon
    const prison = state.prison;
    this.hullName.textContent = prison ? 'HEALTH' : 'HULL';
    this.rocketSlot.style.display = prison && !prison.launcher ? 'none' : '';
    this.buddySlot.style.display = prison ? 'none' : '';
    const launcher = prison?.launcher;
    if (launcher) {
      const reloading = launcher.reloadLeft > 0;
      this.rocketName.textContent = launcher.name ?? 'GRENADE LAUNCHER';
      this.rocketFill.style.width = `${Math.round((reloading ? 1 - launcher.reloadLeft / launcher.reloadTime : launcher.shots / launcher.max) * 100)}%`;
      this.rocketText.textContent = reloading ? `RELOADING · ${Math.ceil(launcher.reloadLeft)}s` : `${launcher.shots} / ${launcher.max} · ${state.keyboardEnabled ? state.keyboardPlayer === 2 ? 'NUM 3' : 'F' : 'LB'}`;
      this.rocketText.style.color = reloading ? '#ff8a7a' : '#ff9a5a';
      this.rocketSlot.classList.toggle('ready', !reloading);
    }
    if (prison) {
      this.jamName.textContent = 'JAM RIOT CANNON';
      this.jamHint.textContent = 'Sticks guards fast, then they slip over';
      this.gunName.textContent = prison.onRaft ? 'PADDLES' : prison.gun ?? 'RIFLE';
      this.hullName.textContent = prison.onRaft ? 'RAFT' : 'HEALTH';
      this.reloadText.textContent = prison.downFor > 0 ? 'KNOCKED DOWN' : prison.onRaft ? 'PADDLING' : 'READY';
      this.reloadText.style.color = prison.downFor > 0 ? '#ff8a7a' : '#ffd24a';
      this.modeText.textContent = prison.onRaft ? 'Raft · At sea' : `${state.cameraMode === 'first' ? '1st' : '3rd'} person · On foot`;
      this.jamSlot.style.display = prison.onRaft ? 'none' : '';
      const vehicle = prison.vehicle;
      if (vehicle) {
        this.gunName.textContent = vehicle.gun;
        this.hullName.textContent = vehicle.hull;
        this.reloadText.textContent = vehicle.ready;
        this.reloadText.style.color = '#ffd24a';
        this.modeText.textContent = vehicle.mode;
        this.jamSlot.style.display = 'none';
      }
    }

    const aaLocked = state.aaLockScreen !== null;
    this.aaText.textContent = state.aaRearming
      ? 'REARMING'
      : state.aaFiring
        ? 'FIRING'
        : state.aaLoaded === 0
          ? 'EMPTY · RETURN TO BASE'
          : aaLocked
            ? `LOCKED · ${state.keyboardEnabled ? state.keyboardPlayer === 2 ? 'NUM 5' : 'Q' : 'RB'}`
            : `${state.aaLoaded} · NO LOCK`;
    this.aaText.style.color = state.aaLoaded === 0 ? '#ff8a7a' : aaLocked ? '#8fd3ff' : '#eef3f8';
    this.aaSlot.classList.toggle('ready', aaLocked);
    const bombs = prison?.bombs;
    this.aaSlot.style.display = bombs ? '' : bike || prison ? 'none' : '';
    this.aaName.textContent = bombs ? 'BOMBS' : 'AA MISSILES';
    if (bombs) {
      this.aaText.textContent = bombs.count > 0 ? `${state.keyboardEnabled ? state.keyboardPlayer === 2 ? 'NUM 5' : 'Q' : 'RB'} · PLANT AT A DUMP` : 'NONE LEFT';
      this.aaText.style.color = bombs.count > 0 ? '#eef3f8' : '#ff8a7a';
      this.aaSlot.classList.toggle('ready', false);
    }
    this.setHTML(
      this.aaPips,
      Array.from({ length: bombs ? bombs.max : state.aaMax }, (_, i) => `<div class="pip${i < (bombs ? bombs.count : state.aaLoaded) ? ' on' : ''}"></div>`).join(''),
    );
    if (state.aaLockScreen) {
      this.aaLockMarker.style.display = 'block';
      this.aaLockMarker.style.transform = `translate(${state.aaLockScreen.x}px, ${state.aaLockScreen.y}px)`;
    } else {
      this.aaLockMarker.style.display = 'none';
    }

    const hold = state.keyboardEnabled ? state.keyboardPlayer === 2 ? 'HOLD NUM 1' : 'HOLD E' : 'HOLD LT';
    this.jamText.textContent = prison
      ? `${hold} · ${Math.floor(prison.jam * 100)}%`
      : state.megaJamCharge >= 1
        ? `${hold} · ${state.keyboardEnabled && state.keyboardPlayer === 2 ? 'NUM 7' : 'X'} MEGA`
        : `${hold} · MEGA ${Math.floor(state.megaJamCharge * 100)}%`;

    // Buddies roll in by themselves when the meter fills.
    const allOut = state.buddyOut.filter(Boolean).length >= state.buddyMax;
    this.buddyFill.style.width = `${Math.floor(state.buddyCharge * 100)}%`;
    this.buddyText.textContent = allOut ? 'ALL OUT' : `NEXT ${Math.floor(state.buddyCharge * 100)}%`;
    this.buddyText.style.color = allOut ? '#9be27a' : '#eef3f8';
    this.setHTML(
      this.buddyChips,
      // Names only ever hold letters, digits, spaces, hyphens and apostrophes, so they're safe as HTML.
      state.buddyRoster.map((n, i) => `<div class="chip${state.buddyOut[i] ? ' on' : ''}">${n}</div>`).join(''),
    );

    const k = (key: string, what: string) => `<span class="key">${key}</span>${what}`;
    const fire = ride ? (chopper ? 'chin gun' : bike ? 'machine gun' : 'jam gun') : 'fire';
    const rocket = ride ? (chopper ? 'missiles' : bike ? 'rocket jump' : 'missile') : 'rocket';
    const drive = chopper ? 'fly' : 'drive';
    const jailbreak = !!prison && /jailbreak|dungeon/i.test(prison.title);
    const p2Special = jailbreak ? 'disguise' : 'squad';
    const p2Decimal = jailbreak ? 'gate' : prison?.title.includes('TRENCH') ? 'use' : 'checkpoint';
    this.setHTML(
      this.keys,
      (prison?.vehicle
        ? !state.keyboardEnabled
          ? prison.vehicle.keysPad
          : prison.vehicle.keysKb + (state.mouseCaptureHint ? '<br><span style="color:#ffd24a">Click the game to capture the mouse for aiming</span>' : '')
        : prison
        ? !state.keyboardEnabled
          ? `${k('LS', 'move')}${k('RS', 'aim')}${k('RB', 'creep')}${k('RT', 'fire')}${k('LT', 'jam')}${prison.launcher ? `${k('LB', 'grenade')}${k('RB', 'bomb')}` : ''}${k('X', jailbreak ? 'disguise' : 'squad')}${k('Y', 'camera')}${k('Start', 'pause · options')}${k('Back', jailbreak ? 'gate' : 'checkpoint')}`
          : this.secondary
            ? `${k('Arrows', 'move')}${k('Num 4/6/8/2', 'aim')}${k('Right Shift', 'creep')}${k('Num 0', 'fire')}${k('Num 1', 'jam')}${prison.launcher ? `${k('Num 3', 'grenade')}${prison.bombs ? k('Num 5', 'bomb') : ''}` : ''}${k('Num 7', p2Special)}${k('Num 9', 'camera')}${k('Num ↵', 'pause · map')}${k('Num .', p2Decimal)}`
            : `${k('WASD', 'move')}${k('Mouse', 'aim')}${k('Shift', 'creep')}${k('Click', 'fire')}${k('E', 'jam')}${prison.launcher ? `${k('F', 'grenade')}${k('Q', 'bomb')}` : ''}${k('X', jailbreak ? 'disguise' : 'squad')}${k('C', 'camera')}${k('M', 'pause · options')}${k('R', jailbreak ? 'gate' : 'checkpoint')}` +
            (state.mouseCaptureHint ? '<br><span style="color:#ffd24a">Click the game to capture the mouse for aiming</span>' : '')
        : !state.keyboardEnabled
        ? `${k('LS', drive)}${k('RS', 'aim')}${k('RT', fire)}${bike ? '' : k('LT', 'jam')}${k('LB', rocket)}${bike ? '' : k('RB', 'AA')}<br>${bike ? '' : k('X', 'mega jam')}${k('Y', 'camera')}${k('Start', 'pause · options')}${k('Back', 'home')}`
        : this.secondary
          ? `${k('Arrows', drive)}${k('Num 4/6/8/2', 'aim')}${k('Num 0', fire)}${bike ? '' : k('Num 1', 'jam')}${k('Num 3', rocket)}${bike ? '' : k('Num 5', 'AA')}<br>${bike ? '' : k('Num 7', 'mega jam')}${k('Num 9', 'camera')}${k('Num ↵', 'pause · options')}${k('Num .', 'home')}` +
            (state.mouseCaptureHint ? '<br><span style="color:#ffd24a">Move the cursor into this view to aim</span>' : '')
          : `${k('WASD', drive)}${k('Mouse', 'aim')}${k('Click', fire)}${bike ? '' : k('E', 'jam')}${k('F', rocket)}${bike ? '' : k('Q', 'AA')}<br>${bike ? '' : k('X', 'mega jam')}${k('C', 'camera')}${k('M', 'pause · options')}${k('R', 'home')}` +
            (state.mouseCaptureHint ? '<br><span style="color:#ffd24a">Click the game to capture the mouse for aiming</span>' : '')) +
        // A gamepad press doesn't count for the browser's "user has interacted" rule, so say so.
        (state.soundLocked ? '<br><span style="color:#8fe0ff">Sound is off until you click or press a key</span>' : ''),
    );

    if (state.rocketLockScreen) {
      this.lockMarker.style.display = 'block';
      this.lockMarker.style.transform = `translate(${state.rocketLockScreen.x}px, ${state.rocketLockScreen.y}px) rotate(45deg)`;
    } else {
      this.lockMarker.style.display = 'none';
    }

    this.hitMarkerAge += dt;
    this.hitMarker.style.opacity = `${Math.max(0, 1 - this.hitMarkerAge / HIT_MARKER_TIME)}`;
    this.hitMarker.style.transform = `translateX(-50%) translateY(${-this.hitMarkerAge * 20}px)`;

    if (!this.started && !this.secondary) this.news.recall((toys, winners) => this.showNewToys(toys, winners));
    this.started = true;
    this.bannerAge += dt;
    this.news.update(dt, {
      paused: this.pausedOpen,
      busy: this.bannerAge < BANNER_TIME,
      victory: this.victoryVisible,
      button: !state.keyboardEnabled ? 'START' : this.secondary ? 'NUM ↵' : 'M',
      at: { x: state.map.playerX, z: state.map.playerZ },
      bases: state.map.friendlyBases,
    });
    const bannerT = this.bannerAge / BANNER_TIME;
    this.banner.style.opacity = `${bannerT < 0.1 ? bannerT * 10 : Math.max(0, (1 - bannerT) * 2.5)}`;
    this.banner.style.transform = `translateX(-50%) scale(${1 + Math.max(0, 0.15 - this.bannerAge) * 2})`;

    // How it stands with this player: at the top along with the goals, or if there are two, each in their own half.
    const own = prison
      ? (prison.note ? `<div class="note">${prison.note}</div>` : '') +
        (prison.stealth
          ? `<div class="stealth" style="color:${prison.stealth.color}">${prison.stealth.label}</div>` +
            `<div class="stealthbar"><div style="width:${Math.round(prison.stealth.level * 100)}%; background:${prison.stealth.color}"></div></div>`
          : '')
      : '';
    const coop = this.root.classList.contains('coop');
    this.sense.style.display = coop && own ? '' : 'none';
    if (coop) this.setHTML(this.sense, own);
    if (prison) {
      this.showGoals(
        prison.title,
        prison.next ?? prison.objectives.filter((o) => !o.done && !o.optional).map((o) => o.label),
        coop ? '' : own,
      );
      this.checklist.style.display = 'none';
    } else if (state.zombies) {
      this.setHTML(this.baseCounter, this.zombiePanel(state.zombies));
      this.updateChecklist(state);
    } else {
      this.updateBaseCounter(state);
    }

    // Rocket cam: letterbox, hide the regular HUD.
    for (const bar of this.letterbox) bar.style.height = state.cinematic ? '9vh' : '0';
    this.cinematicLabel.style.display = state.cinematic && state.cinematicLabel ? 'block' : 'none';
    this.cinematicLabel.textContent = state.cinematicLabel;
    for (const bit of this.hudBits) bit.style.visibility = state.cinematic ? 'hidden' : 'visible';

    const hideWays = state.cinematic || this.pausedOpen;
    for (const [box, way] of [[this.waypoint, hideWays ? null : state.waypoint], [this.sideWaypoint, hideWays ? null : state.sideWaypoint ?? null]] as const) {
      box.style.display = way ? 'block' : 'none';
      if (!way) continue;
      box.classList.toggle('off', !way.onScreen);
      box.style.transform = `translate(${way.x}px, ${way.y}px)`;
      (box.firstChild as HTMLDivElement).style.transform = way.onScreen ? '' : `rotate(${way.angle}rad)`;
      const label = box.lastChild as HTMLSpanElement;
      label.textContent = way.label;
      // Pinned to the edge, the label hangs inward so it stays on this player's own screen.
      const edge = way.onScreen ? '' : way.x < this.viewportWidth * 0.3 ? 'left' : way.x > this.viewportWidth * 0.7 ? 'right' : '';
      label.style.left = edge === 'left' ? '-11px' : edge === 'right' ? 'auto' : '';
      label.style.right = edge === 'right' ? '-11px' : '';
      label.style.transform = edge ? 'none' : '';
    }

    if (state.cinematic || this.pausedOpen) {
      this.crosshair.style.display = 'none';
    } else if (state.aimScreen) {
      this.crosshair.style.display = 'block';
      this.crosshair.style.transform = `translate(${state.aimScreen.x}px, ${state.aimScreen.y}px)`;
      const color = RETICLE_COLORS[state.aimTarget];
      this.crosshair.style.borderColor = color;
      this.crosshair.style.color = color;
      const range = state.aimRange === null ? 'out of range' : `${Math.round(state.aimRange)} m`;
      this.rangeLabel.textContent = state.prison ? '' : state.aimTarget === 'critical' ? `CRITICAL · ${range}` : state.aimTarget === 'crack' ? `CRACK ×2 · ${range}` : range;
    } else {
      this.crosshair.style.display = 'none';
    }

    // Beside the reticle (or mid-screen when the reticle is off-screen, aiming high).
    if (state.aaLockScreen && !state.cinematic && !this.pausedOpen) {
      const at = state.aimScreen ?? { x: this.viewportWidth / 2, y: this.viewportHeight / 2 };
      this.heliTag.style.display = 'flex';
      this.heliTag.style.transform = `translate(${at.x}px, ${at.y}px)`;
      this.heliTagText.textContent = `${KNIGHTS ? 'DRAGON' : 'HELI'} LOCKED · ${state.keyboardEnabled ? state.keyboardPlayer === 2 ? 'NUM 5' : 'Q' : 'RB'}`;
    } else {
      this.heliTag.style.display = 'none';
    }

    if (this.pausedOpen) {
      this.promptLabel.style.display = 'none';
    } else if (prison) {
      this.promptLabel.style.display = prison.prompt ? 'block' : 'none';
      this.promptLabel.style.color = prison.downFor > 0 ? '#ff9a8a' : '#eef3f8';
      this.promptLabel.textContent = prison.prompt ?? '';
    } else if (state.siege?.prompt) {
      this.promptLabel.style.display = 'block';
      this.promptLabel.style.color = '#ffd24a';
      this.promptLabel.textContent = state.siege.prompt;
    } else if (state.insideBase) {
      this.promptLabel.style.display = 'block';
      this.promptLabel.style.color = '#eef3f8';
      this.promptLabel.textContent = state.health < state.maxHealth ? `🔧 ${state.insideBase} — repairing` : state.insideBase;
    } else if (healthFrac < 0.3) {
      this.promptLabel.style.display = 'block';
      this.promptLabel.style.color = '#ff9a8a';
      this.promptLabel.textContent = ZOMBIES
        ? 'Hull critical — rockets are out! Drive into the Fortress (or a family base) to repair'
        : 'Hull critical — rockets are out! Head back to a family base (yellow rings on the map)';
    } else {
      this.promptLabel.style.display = 'none';
    }

    if (!this.worldMap) return;
    const mapChanged = this.lastDrawnMap !== state.map;
    if (!this.pausedOpen && !state.cinematic && mapChanged) {
      this.worldMap.draw(this.minimapCtx, MINIMAP_SIZE, MINIMAP_SIZE, state.map.playerX, state.map.playerZ, MINIMAP_METERS, state.map, {
        arrowScale: 1,
        labels: false,
        rimPointer: true,
        heatmap: false,
      });
      this.lastDrawnMap = state.map;
    }

    if (this.pausedOpen && this.page === 'map') {
      const size = Math.max(1, Math.floor(Math.min(window.innerWidth * 0.9, window.innerHeight - 310)));
      const resized = this.bigMapCanvas.width !== size;
      if (resized) {
        this.bigMapCanvas.width = size;
        this.bigMapCanvas.height = size;
      }
      if (mapChanged || resized) {
        this.worldMap.draw(this.bigMapCtx, size, size, 0, 0, WORLD_SIZE, state.map, { arrowScale: 3.8, labels: true, rimPointer: false, heatmap: true });
        this.lastDrawnMap = state.map;
      }
    }
  }

  /** Enemy bases: a flag each, red while standing, green with a tick once taken, then the Fortress. */
  /**
   * The top of the screen: what to do next, two things at the very most. Everything there is to do, with
   * how it's going, is beside the map on the pause screen (`wholePlan`).
   */
  private showGoals(title: string, goals: string[], extra = ''): void {
    const lines = [...new Set(goals)].slice(0, 2).map((g) => `<div class="goal">${g}</div>`);
    this.setHTML(this.baseCounter, `<div class="stencil title">${title}</div>${lines.join('')}${extra}`);
  }

  private updateBaseCounter(state: HUDState): void {
    const fort = state.map.fortress;
    const tanker = state.tanker;
    if (fort.destroyed) this.showGoals(`VICTORY! ${fort.title.toUpperCase()} HAS FALLEN`, []);
    // On the run the rig is the whole mission.
    else if (tanker && tanker.phase !== 'hunt') this.showGoals('BOMB TANKER RUN', [], this.tankerPanel(tanker));
    else if (state.enemyBasesLeft > 0) this.showGoals(this.basesLeft(state), this.baseGoals(state));
    else this.showGoals(fort.locked ? 'BOMB TANKER' : 'FINAL ASSAULT', this.baseGoals(state));
    this.updateChecklist(state);
  }

  private basesLeft(state: HUDState): string {
    return `ENEMY ${KNIGHTS ? 'CASTLES' : 'BASES'} LEFT <span style="color:#ff8a7a">${state.enemyBasesLeft}</span> / ${state.enemyBasesTotal}`;
  }

  /** What's next, tank to tank: a bomb part that wants picking up or fitting, then the nearest base to each player. */
  private baseGoals(state: HUDState): string[] {
    const { siege, tanker, map: { fortress: fort, enemyBases } } = state;
    const goals: string[] = [];
    if (siege?.wave?.chased) goals.push(siege.wave.text);
    if (tanker && fort.locked) {
      const lying = tanker.parts.find((p) => p.lying);
      if (tanker.carried > 0) goals.push("Take the bomb parts to the tanker outside Cooper's Base");
      if (lying) goals.push(`Pick up the ${lying.name.toLowerCase()} in ${lying.source}'s ruins`);
    }
    const partner = this.root.classList.contains('coop') ? this.mirror?.lastState : null;
    for (const s of partner ? [state, partner] : [state]) {
      const at = s.map.objective;
      const base = at && enemyBases.find((b) => b.x === at.x && b.z === at.z && !b.destroyed);
      if (!base) continue;
      const garrison = s.siege?.garrison?.name === base.name.toUpperCase() ? s.siege.garrison : null;
      if (!garrison) goals.push(`Destroy ${base.title}`);
      else if (garrison.knights + garrison.towers === 0) goals.push(`Hold on: ${base.title} is giving up!`);
      else goals.push(`Destroy ${base.title}, or beat its ${count(garrison.knights, 'knight')} and ${count(garrison.towers, 'archer tower')}`);
    }
    if (!fort.locked) goals.push(`Destroy ${fort.title.replace(/^The /, 'the ')}`);
    return goals;
  }

  /** Everything there is to do and how it's going, for the pause screen. */
  private wholePlan(state: HUDState): string {
    const { prison, zombies, tanker, map: { fortress: fort } } = state;
    const title = (text: string) => `<div class="stencil title">${text}</div>`;
    if (prison) {
      return (
        title(prison.title) +
        prison.objectives.map((o) => `<div class="line${o.done ? ' done' : ''}">${o.done ? '☑' : '☐'} ${o.label}${o.optional ? ' <i>(optional)</i>' : ''}</div>`).join('') +
        (prison.status ?? []).map((line) => `<div class="note">${line}</div>`).join('')
      );
    }
    if (zombies) {
      return (
        this.zombiePanel(zombies) +
        `<div class="zstats"><span>HELD <b>${clock(zombies.survived)}</b></span><span>ZOMBIES <b>${zombies.standing}</b></span><span>KNOCKED OVER <b>${zombies.downed}</b></span></div>`
      );
    }
    const flags = state.map.enemyBases
      .map((b) => `<div class="flag" style="color:${b.destroyed ? '#9be27a' : '#ff8a7a'}">${flagIcon(b.destroyed ? '#5fbf4a' : '#d23c32', b.destroyed)}${b.name.toUpperCase()}</div>`)
      .join('');
    const fortColor = fort.destroyed ? '#9be27a' : fort.locked ? '#b8b09a' : '#ff5a4a';
    const fortIcon = fort.locked
      ? `<svg width="22" height="22" viewBox="0 0 22 22"><path d="M7 10V7a4 4 0 0 1 8 0v3" stroke="#d8d2bd" stroke-width="2" fill="none"/><rect x="5" y="10" width="12" height="9" rx="1.5" fill="#d9a520"/></svg>`
      : flagIcon(fort.destroyed ? '#5fbf4a' : '#8a3cc8', fort.destroyed);
    const fortFlag = `<div class="flag" style="color:${fortColor}; margin-left:6px; padding-left:10px; border-left:1px solid rgba(214,196,138,0.35)">${fortIcon}${fort.name.toUpperCase()}</div>`;
    return `${title(this.basesLeft(state))}<div class="flags">${flags}${fortFlag}</div>${this.airSupportLine(state)}${this.siegeLine(state)}${tanker && fort.locked ? this.tankerPanel(tanker) : ''}`;
  }

  /** The bomb tanker: the parts to find, then the ride to the Fortress. */
  private tankerPanel(t: TankerHUD): string {
    const found = t.parts.filter((p) => p.found).length;
    if (t.phase === 'hunt') {
      const status = (p: TankerHUD['parts'][number]) =>
        p.fitted ? ' · FITTED' : p.found ? ' · CARRYING' : p.lying ? ` · GRAB IT IN ${p.source.toUpperCase()}'S RUINS` : ` · DESTROY BASE ${p.source.toUpperCase()}`;
      const list = t.parts.map((p) => `<div class="part ${p.fitted ? 'fitted' : p.found || p.lying ? 'found' : ''}"><i></i>${p.name.toUpperCase()}${status(p)}</div>`).join('');
      const note =
        t.carried > 0
          ? 'Bring them home to the bomb tanker outside Cooper\'s Base to fit them'
          : found === t.parts.length
            ? 'Every part fitted!'
            : 'Every enemy base drops a part · fit them at the rig outside Cooper\'s Base';
      return `<div class="tanker"><div class="head"><span>BOMB TANKER PARTS</span><b>${found} / ${t.parts.length}</b></div>${list}<div class="note">${note}</div></div>`;
    }
    const crew = t.crew.length ? `<div class="note">GUNNERS · ${t.crew.join(' · ').toUpperCase()}</div>` : '';
    if (t.phase === 'assemble') {
      return `<div class="tanker"><div class="head"><span>THE RIG IS READY</span></div>${t.countdown !== null ? `<div class="go">HOLD ON!</div>` : ''}${crew}</div>`;
    }
    if (t.phase === 'run') {
      return (
        `<div class="tanker"><div class="head"><span>THUNDER ROAD</span><b>${Math.round(t.metresLeft)} m TO THE FORTRESS</b></div>` +
        `<div class="bar" style="margin-top:5px"><div class="fill" style="width:${t.progress * 100}%; background:#ffb36a"></div></div>${crew}</div>`
      );
    }
    if (t.phase === 'fuse') return `<div class="tanker"><div class="go">BOMB ARMED! DETONATION IN ${Math.max(1, Math.ceil(t.countdown ?? 0))}</div></div>`;
    return '<div class="tanker"><div class="go">STAND BACK!</div></div>';
  }

  /** The zombie mission's: the wave, the countdown to the rocket and the wall's strength. */
  private zombiePanel(z: ZombieHUD): string {
    const frac = Math.max(0, z.fortStrength / z.fortMax);
    const color = frac > 0.5 ? '#6fd35a' : frac > 0.25 ? '#e8c23f' : '#e0503f';
    const title = z.over
      ? 'THE ZOMBIES GOT IN!'
      : z.wave === 0
        ? `ZOMBIES COMING IN <span style="color:#c8ff7a">${Math.ceil(z.nextWaveIn)}</span>`
        : `WAVE <span style="color:#c8ff7a">${z.wave}</span> · NEXT IN ${Math.ceil(z.nextWaveIn)}`;
    const wall = z.atWall && !z.over ? '<span class="zalarm">ZOMBIES AT THE WALL!</span>' : 'FORTRESS WALL';
    const rocket =
      z.escapeLeft !== null
        ? `<div class="stencil zrocket go">GET TO THE ROCKET! <b>${clock(Math.ceil(z.escapeLeft))}</b> · ${Math.round(z.rocketDistance)} m</div>`
        : `<div class="stencil zrocket">MOON ROCKET READY IN <b>${clock(Math.ceil(z.rocketIn))}</b></div>`;
    return (
      `<div class="stencil title">${title}</div>` +
      (z.over ? '' : rocket) +
      `<div class="zwall"><div class="row-label" style="margin:0 0 3px">${wall}<span>${Math.ceil(frac * 100)}%</span></div>` +
      `<div class="bar"><div class="fill" style="width:${frac * 100}%; background:${color}"></div></div></div>`
    );
  }

  /** "✈ JETS LEFT 3 / 5 · PARATROOPERS LOCKED", or "✈ PARATROOPERS READY" once the airbase is cleared. */
  private airSupportLine(state: HUDState, compact = false): string {
    const air = state.airSupport;
    if (!air) return '';
    const text = air.ready
      ? `✈ AIRBASE CLEARED · <b style="color:#9be27a">PARATROOPERS READY</b>`
      : `✈ AIRBASE JETS LEFT <b style="color:#ff8a7a">${air.left}</b> / ${air.total} · destroy them to call in paratroopers`;
    return `<div class="airsupport" style="font-size:${compact ? 11 : 12}px; margin-top:4px; opacity:0.95">${text}</div>`;
  }

  /** "⛓ KNIGHTS LOCKED UP 6 · OURS STILL HELD 8 · 3 SURRENDERED WAITING FOR THE WAGON". */
  private siegeLine(state: HUDState, compact = false): string {
    const siege = state.siege;
    if (!siege) return '';
    const waiting = siege.surrendered > 0 ? ` · <b style="color:#ffd24a">${siege.surrendered}</b> surrendered waiting for the wagon` : '';
    const garrison = siege.garrison
      ? `<br>🏰 ${siege.garrison.name} garrison: <b style="color:#ff8a7a">${siege.garrison.knights}</b> knights · <b style="color:#ff8a7a">${siege.garrison.towers}</b> archer tower${siege.garrison.towers === 1 ? '' : 's'}` +
        (siege.garrison.knights + siege.garrison.towers === 0 ? ' · <b style="color:#9be27a">hold on, they are giving up…</b>' : ' (beat them all and the castle surrenders)')
      : '';
    const wave = siege.wave ? `<br>➜ ${siege.wave.text} · <b style="color:#9be27a">${siege.wave.left}</b> soldiers` : '';
    return (
      `<div class="siege" style="font-size:${compact ? 11 : 12}px; margin-top:4px; opacity:0.95">` +
      `⛓ KNIGHTS LOCKED UP <b style="color:#9be27a">${siege.captives}</b> · OURS STILL HELD <b style="color:#ff8a7a">${siege.ours}</b>${waiting}${garrison}${wave}</div>`
    );
  }

  private updateChecklist(state: HUDState): void {
    const base = state.nearbyBase;
    if (!base) {
      this.checklist.style.display = 'none';
      return;
    }
    this.checklist.style.display = 'block';
    const left = base.objectives.filter((o) => !o.done).length;
    this.setHTML(
      this.checklist,
      `<div class="head"><div class="stencil" style="font-size:13px">${base.name.toUpperCase()}</div>` +
        `<div style="font-size:11px; opacity:0.9">${Math.round(base.distance)} m · ${left} target${left === 1 ? '' : 's'} left</div></div>` +
        `<div style="height:6px"></div>` +
        base.objectives.map((o) => `<div class="line${o.done ? ' done' : ''}">${o.done ? '☑' : '☐'} ${o.label}</div>`).join('') +
        this.airSupportLine(state, true) +
        this.siegeLine(state, true),
    );
  }
}
