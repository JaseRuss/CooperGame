# Plan: the Toy Box (progress across the whole game)

Status: steps 1 and 2 are built, and the level toys from step 3: 25 toys for 19 medals (a win for each level, the
eight family bases, the big gun and the S rating). What's left is the other seventeen medals and the new figures.

## In one paragraph

Every level gives **medals**. Medals win **toys**: plastic colours, hats and whole new figures for the
player. They go in a **Toy Box** on the pause screen, where each player dresses their own army man.
One outfit follows you through all nine levels: on foot, up in the tank's hatch, in the jeep, chopper
and motorbike, on the raft and in the Moon buggy. Toys only change how you look.

## Rules

1. **Looks only.** No extra damage, health or speed. The tank can't be destroyed and the levels are
   already balanced, so power would only make them duller, and it'd be unfair between two players.
2. **Nothing that's open now gets locked.** Every level stays in the level select from the start.
3. **No coins, no shop, no lucky dips.** Every toy says how to win it, and shows as a grey shape until then.
4. **One Toy Box, two outfits.** Either player can win a medal and it counts for both. Each picks their own look.
5. **Something in the first five minutes**, and some medals that build up even when you lose.
6. **You can always tell who's who.** See "Colours".

## What there was to start with

| Need | Before the Toy Box |
| --- | --- |
| A record of what's been won | **None.** Only options are saved (`Settings.ts`). `SiegeSave.ts` lasts until the tab closes. Winning a level is forgotten, and so are the Moon's 40 wonders (`Wonders.ts` keeps `found` in memory) |
| Hats on a soldier in any pose | Done: `dressUp(figure, toy)` in `toys.ts`. They sit right standing, charging, throwing and kneeling |
| Other colours | `Tank`, the jeep, chopper and motorbike builders take a colour. `PlayerSoldier`, `PlayerTank`, `Raft` and `Buggy` have `ARMY_GREEN` written in |
| Other bodies | `suit` in `armyMen.ts` already swaps the trunk and legs for a space suit and keeps the pose. The knights use the same skeleton (`SHOULDER`, `posture`, `headAt`) |
| Telling players apart | Player 1 and player 2 are the same model in the same green |
| A menu | `HUD.ts` has Map, Levels and Options. Both pads and the keyboard are merged into one `MenuInput` before it gets there, in seven game loops |

## Medals: three a level

The first is for winning, the second for doing something extra, the third for something harder or sillier.
Numbers marked ~ need tuning by playing.

| Level | Win | Extra | Third |
| --- | --- | --- | --- |
| 1 Trench Jungle | All five officers | Silence every machine gun | Win with ~25 of our men standing |
| 2 Day to Night | The Fortress falls | Shoot down ~5 helicopters | Call in at all eight family bases |
| 3 Jungle Strike | All three dumps | Wreck the three jets | Flatten ~100 trees |
| 4 Castle Siege | The Great Castle falls | Bring down ~5 dragons | ~5 critical hits |
| 5 Zombie Attack | Reach the rocket | Last until the rocket's ready | ~500 zombies, over any number of tries |
| Prison Break | Home to Cooper's Base | Free Keston and Max | Stealth rating A or S |
| Under Siege | The Great Castle falls | Free one prison | Free them all |
| Moon Buggy | All four Moon bases | 20 wonders | All 40 |
| Penicuik | The flag's up at the school | All three upgrades | ~40 defenders |

Nearly all of these are counted already (`silenced`, `airSupportCalled`, `stats.treesFelled`,
`zombiesDowned`, `stealthRating()`, `buddiesFreed`, `freed`, `upgrades()`, `foundCount`). New counting
is needed for helicopters and dragons (`removeEnemy`), critical hits and family bases visited.

## Toys

**Hats from the family.** Drive into a family base for the first time and they give you a hat to match
the monument outside (`Keepsake`). These are the quick early ones, but Level 1 has no family base, so
firing the big gun for the first time (you start beside it) wins the tin hat.

| From | Toy | In `toys.ts` |
| --- | --- | --- |
| Cooper | A gold crown with jewels | `crown` |
| Mum | Hearts on springs, over his helmet | `heartBoppers` |
| Dad | A tall chef's hat | `chefsHat` |
| Innes | A T. rex, hood and tail | `dinosaurHood` |
| Granny | A knitted bobble hat | `bobbleHat` |
| Grandpa | A tweed flat cap with a golf tee tucked in it | `flatCap` |
| Auntie Claire | A cupcake | `cupcake` |
| Uncle Steven | Half a football and a bar scarf, in Falkirk's navy, white and red | `footballFan` |
| The big gun | A tin hat | `tinHat` |

**One for winning each level.**

| Level | Toy | In `toys.ts` |
| --- | --- | --- |
| Trench Jungle | Gas mask, with its hose and canister | `gasMask` |
| Day to Night | Night-raid black plastic | `black` in `PLAIN` |
| Jungle Strike | Jungle camouflage | `camouflagePlastic` |
| Castle Siege | A knight's great helm with a red plume (a whole **knight** figure later) | `knightsHelm` |
| Zombie Attack | A space helmet and its pack (a whole **astronaut** later) | `spaceHelmet` |
| Prison Break | The jailer's tall hat, with his keys on your back | `jailersHat` |
| Under Siege | A tartan bunnet with ginger hair | `tartanBunnet` |
| Moon Buggy | A flying saucer, with its pilot | `saucer` |
| Penicuik | A mortarboard | `mortarboard` |

**The hard ones.** Stealth rating S: see-through plastic, "the Ghost". All 40 wonders: a **robot**
figure, after Claude the repair bot. All nine levels won: solid gold, tank and all.

**In between.** A new plastic colour at 3 (pink), 6 (orange), 9 (white), 12 (purple) and 15 (chocolate) medals, so any
medal gets you nearer to something. That's out of the 19 there are so far; more medals only make them easier.

### How the hats were judged

You see your own man from behind, 4 m away, and the other player at 10 to 20 m. So a toy has to be
recognised **from behind**, by its outline first. Each was made from photos of the real thing, then
looked at close up, from the game's camera, at 14 m, standing, charging, kneeling and throwing.

Thrown out:

| Idea | Why |
| --- | --- |
| Gold star or general's cap (Cooper) | On Level 1 a peaked cap means "enemy officer: shoot him" |
| Alien antennae (Moon) | The same joke as Mum's hearts |
| School cap (Penicuik) | A skullcap from behind |
| Triceratops hood (Innes) | The monument's a T. rex |
| Golf ball on a tee on top (Grandpa) | Looked like a map pin |
| A dinosaur hood by itself | A green lump on a green man from behind. The tail is what says dinosaur |
| A plain gas mask | A black ball from behind, so the canister's on his back |

No photo was found of a bar scarf, hearts on springs, or a bunnet with the hair sewn in, so those are from
photos of their parts, or from memory. The scarf and the hair are the ones to have a second look at.

**To use them:** `dressUp(figure, name, head, chest)` puts one on, and again whenever the pose changes. Except for the
hearts and the orange cover (`overHelmet`), he has to be bare-headed underneath. `outfit.ts` sees to both. They're 1,500 to 10,000 triangles, fine for two players and not for a
crowd. No hat covers the wearer's own crosshair, but the dinosaur's tail sticks out half a metre behind his pack and will go through a wall
he backs up to.

## Colours: the trap

The game tells you who to shoot by colour. Rendered next to the enemy:

- **Gold plastic looks like the tan army, and all-metal gold goes brown under a lamp,** as there's nothing to
  reflect. The gold in `toys.ts` is in between, with a drawn-in sky on Low. It's clearly not tan at 14 m by day; look
  again in the trench's mist.
- **Pale green is what the zombies are made of.** So no glow-in-the-dark, and the see-through plastic is a deep green.
- **Black needs to be dark grey**, or he's a hole in the picture at night.
- Nothing near tan or blue at all. Red is an ally's colour, so leave that to them too.
- Pink and camouflage read clearly. Orange does too, but check it at dusk.

Friendly fire does no harm, so a bad colour isn't unfair, only confusing, which matters most in
the trench's mist and in two-player games. Player 2 starts in an orange helmet cover (`orangeCover`), so the two of you look different before anything's been won.

## How it's built

- **`src/core/Profile.ts`** saves the medals, the Moon's wonders, what's been looked at and both outfits in
  `localStorage`, under `cooper-toybox`. **Every push to `main` is a release, and this is a child's save: never
  rename or reuse an id.** It keeps ids it doesn't know, reads afresh before it writes, so that two tabs can't undo
  each other, and copies a damaged save aside.
- **`src/core/medals.ts`** is the table of toys and what each is won with, and `award(id)`, which any level calls, as often
  as it likes. Medals are saved, not toys, so moving a toy to another medal needs no conversion of old
  saves. Don't award from `HUD.showVictory`: `showDefeat` goes through it too.
- **`src/look/toys.ts`** has the hats and plastics. `repaint(root, finish)` changes a whole vehicle on the spot.
  **Never tint `plastic(ARMY_GREEN)` itself**: it's shared by every green thing in the world.
- **`src/look/outfit.ts`** is who's wearing what. `dressAs(who, dress)` calls `dress` now and whenever that player changes
  their mind, until the function it gives back is called. `PlayerSoldier`, `PlayerTank`, `Buggy` and `Raft` each take the player's number.
  The jailbreak's disguise covers the outfit while it's on.
- **`src/ui/ToyBox.ts`** is the page: a column for each player, moved only by their own controls, so `HUD.handleMenu` is
  given each player's buttons and the keyboard's apart. The turning soldiers are drawn by a small second
  `WebGLRenderer`, made when the page is first opened. If it can't be made, the names still work.
- **`src/ui/ToyNews.ts`** is each player's news. The NEW TOY card waits for the banners and for the one before it, and puts the toy on as
  it comes up, if `award(id, winners)` said that player won it and their `waits` isn't set. The 30 seconds after
  it (`takeOffer`) don't run while paused. Winning a level loads another page, so what hasn't been shown by then
  goes over in `sessionStorage`. The corner panel is `toFind`, from `ON_LEVEL` in `medals.ts`.

A new level needs: `award('win-N')` where it's won, a toy for it and its line in `ON_LEVEL` in `medals.ts`, each player's number passed to
what they're in, and `hud.handleMenu` as the other levels call it.

**Christmas:** the Santa hat is moulded into the figure (`costume`), so a chosen hat pokes through it. If
a hat's been chosen, use the plain bare-headed figure. The finishes in `toys.ts` leave the Santa hat red; a new
one must too (`PAINTED_ON`). It's over on 1 January 2027, but it'll be back.

## Order of work

Each step can be released by itself.

1. **Keeping score.** Built.
2. **The Toy Box.** Built, for both players in every level, with player 2 on the raft.
3. **The rest of the medals (medium).** The other seventeen. The toys for winning levels are in already.
4. **New figures (large).** `suit: boolean` in `armyMen.ts` becomes a choice of body: astronaut
   first (it's nearly there, but `chargingFigure` has no suited version), then knight, then robot. Each
   needs standing, charging, throwing, kneeling and cheering, and the plain twin for the distance. The
   muzzle and the collider stay where they are, so nothing plays differently.
5. **If it's a hit.** Medals on show round the trophy at Cooper's Base, tank extras (flags, stripes),
   and a save code to carry the Toy Box to another computer.

**Checks for every step:** one and two players, on foot, in all four vehicles, on the raft and in the
buggy; Low and High; by day and at night; before and after 1 January. Hats mustn't cover the crosshair over the
shoulder. An old save must still load. `npm run build`.

## Worth knowing

- **Saves stay on one computer, in one browser.** That's all right: Cooper mostly plays on one. But
  the Linux app keeps separate saves for its live and offline copies, so playing without a connection will
  show a different Toy Box. The save code in step 5 is the way round it.
- **Levels beaten before the Toy Box was released don't count,** as nothing was recorded.

## Decided

- Looks only, and no levels locked. One shared Toy Box, with an outfit each.
- Uncle Steven's hat is Falkirk's.
- Cooper mostly plays on one computer, so the save code stays in step 5.

Still to choose: which toys come next. Cooper designed Level 1, so let him choose.
