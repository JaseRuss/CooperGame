import * as THREE from 'three';
import { changeProfile, profile, type Outfit } from '../core/Profile';
import { chestOf, headOf } from '../entities/armyMen';
import { figureGeometry, type Pose } from '../entities/Soldier';
import { ARMY_GREEN } from '../utils/plastic';
import { castIn, dressUp, FINISHES, TOYS, worn, type Finish, type ToyName } from './toys';

/** Player 1 or player 2. */
export type Who = 0 | 1;

/** An outfit in names this version knows. */
export interface Look {
  finish: Finish;
  hat: ToyName | null;
}

const known = (o: Outfit): Look => ({
  finish: FINISHES.find((f) => f === o.plastic) ?? 'green',
  hat: o.hat !== null && Object.prototype.hasOwnProperty.call(TOYS, o.hat) ? (o.hat as ToyName) : null,
});

export const lookOf = (who: Who): Look => known(profile().outfits[who]);

const wearers = new Set<{ who: Who; dress: (look: Look) => void }>();

/** Dresses something as a player now, and again whenever that player changes in the Toy Box. Call what it returns when it's gone. */
export function dressAs(who: Who, dress: (look: Look) => void): () => void {
  const wearer = { who, dress };
  wearers.add(wearer);
  dress(lookOf(who));
  return () => wearers.delete(wearer);
}

/** Changes what a player's wearing, everywhere they're to be seen. */
export function setLook(who: Who, change: Partial<Look>): void {
  changeProfile((p) => {
    if (change.finish !== undefined) p.outfits[who].plastic = change.finish;
    if (change.hat !== undefined) p.outfits[who].hat = change.hat;
  });
  const look = lookOf(who);
  for (const w of [...wearers]) if (w.who === who) w.dress(look);
}

/** Whether a toy goes on as soon as this player wins it. */
export const wearsNew = (who: Who): boolean => profile().outfits[who].waits !== true;
export function setWearsNew(who: Who, on: boolean): void {
  changeProfile((p) => (p.outfits[who].waits = !on));
}

/** What he has on his head under a hat: his helmet, his helmet and his Santa hat (at Christmas), or only hair. */
export type Under = 'santa' | 'helmet' | 'bare';
export function under(hat: ToyName | null): Under {
  if (!hat) return 'santa';
  const { overHelmet, underSanta } = worn(hat);
  return underSanta ? 'santa' : overHelmet ? 'helmet' : 'bare';
}

/** Puts an army man in a pose, with his hat still on. */
export function poseFigure(figure: THREE.Mesh, pose: Pose, hat: ToyName | null): void {
  const geo = figureGeometry(ARMY_GREEN, pose, false, under(hat));
  figure.geometry = geo;
  dressUp(figure, hat, headOf(geo), chestOf(geo));
}

/** A whole army man dressed for the Toy Box, or the raft. */
export function dressFigure(figure: THREE.Mesh, pose: Pose, look: Look): void {
  castIn(figure, look.finish);
  poseFigure(figure, pose, look.hat);
}

/** A hat over a space helmet: bigger, and sitting on the top of it. */
const OVER_BUBBLE = new THREE.Matrix4().makeScale(1.5, 1.42, 1.5).setPosition(0, 0.02, 0);
/** The same for a man in a space suit, who keeps his helmet on whatever happens. */
export function dressSpaceman(figure: THREE.Mesh, pose: Pose, look: Look): void {
  const hat = look.hat === 'spaceHelmet' ? null : look.hat; // (he's got one)
  castIn(figure, look.finish);
  const geo = figureGeometry(ARMY_GREEN, pose, true, hat ? 'helmet' : 'santa');
  figure.geometry = geo;
  dressUp(figure, hat, headOf(geo)?.clone().multiply(OVER_BUBBLE), chestOf(geo));
}
