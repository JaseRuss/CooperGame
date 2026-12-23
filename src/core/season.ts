/**
 * The Christmas version of the game. There's no switch for it: it's simply on until the end of
 * the year and then gone, by the clock of whoever is playing (local midnight as 1 January starts).
 * It's worked out once as the page loads, so a level that's running over midnight finishes as it is.
 *
 * It only changes how things look and sound. Nothing here may change how the game plays.
 */
const CHRISTMAS_ENDS = new Date(2027, 0, 1);

export const CHRISTMAS = new Date() < CHRISTMAS_ENDS;
