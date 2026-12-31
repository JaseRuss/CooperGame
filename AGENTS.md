# Notes for AI coding agents

Read this before changing models, materials or anything that deploys. It records a bug that
shipped once so it doesn't ship again.

## Working in this repo

- Before starting any work in a local checkout, `git fetch origin main` and **rebase onto
  `origin/main`** so you are not building on a stale copy.
- When a change is finished and `npm run build` passes, open the PR and **merge it into `main`
  without asking**, unless the owner says otherwise for that task.
- `main` auto-deploys to GitHub Pages (`.github/workflows/deploy-pages.yml`), so every push is a
  release. Run `npm run build` (it type-checks with `tsc`, including `noUnusedLocals`) before
  pushing.
- Stage code changes and asset additions/deletions in the **same commit**. A commit that deletes a
  model file while the loader still requests it leaves the game stuck on "Loading world".
- Nearly every model in the game is procedural: built from primitives with `PartBuilder`
  (`src/utils/modelKit.ts`), which merges parts into one geometry per material. Prefer that over
  importing new GLB files. The GLBs in `public/models/` are only the towns' buildings and road
  furniture and the cars (`src/world/AssetLibrary.ts`); trees and plants are
  grown in code (`src/look/flora/`). If you add one, also credit it in `CREDITS` in
  `src/ui/HUD.ts` (shown on the pause screen) and in the README.
- Sound effects are Kenney CC0 samples in `public/sounds/`, played through `src/audio/Sound.ts`
  (credit new ones the same way). The music is synthesised live in `src/audio/Music.ts`; there are
  no music files. Browsers block audio until a click or key press (not a gamepad button), which
  the HUD tells the player.
- Friendly armies are green (player) and red; enemies are tan and blue.

## The top of the screen

- It has the next thing or two to do and no more, on every level: `showGoals` in `HUD.ts`. An on-foot level gives all its
  `objectives` (`optional` ones are left out), or says what's `next` itself. `note` is one line for what has to be known that second.
- Everything else (the whole list, scores, `status`) is beside the map on the pause screen: `wholePlan`.
- With two players the goals are shared, but each has their own `stealth` meter and `note` in their own half (`sense`). So work them, and
  the prompts, out for that player: `guards.readingFor(who)` or `enemies.alertedOver(me, partner)`, not all the guards' together.

## The look of things: `src/look/`

The aim: glossy moulded-plastic toys in a world that could be a photograph. Before changing how
something looks, find a photo of the real thing; afterwards look at the game, close up and from
where the player is, by day and by night, and with and without Christmas.

**The picture**

- `Atmosphere.ts` gives each level its sky, clouds, sun, reflections and film (one per game, in its
  constructor). A level that sets `scene.background` or the fog keeps doing so: the sky follows them.
- `Lens.ts` draws the frame: in HDR, then soft shading in corners, bloom, and the film (`film.ts`)
  that turns light into colours. So colours can be brighter than 1, and should be for things that
  shine (`shining`, `lampGlow`, `jet`, `flame`). Low quality skips the lens, and has a plain light
  (`fill`) in place of the sky's reflections: check that too.
- `film.ts` prints each level so its darkest and lightest parts land where a photograph's do. If a
  picture looks milky or muddy, that's where to look, before changing any colours.
- `glare` in `film.ts` is how bright a thing that isn't really a light should be (markers, beads);
  `nightfall.dark` goes from 0 by day to 1 at night, and lamps and windows come on by it. Something
  that only lights up after dark is `litByNight`.
- `Sunlight.ts` has one sun with a sharp shadow map near the camera and a broad one beyond.
- `viewers.ts` leaves out, for each camera, meshes too far off to be more than a speck. An
  `InstancedMesh` is only left out if you tell it how big each copy is, with `fromAfar`, which can
  also give it a coarser shape for the distance. `sandbagGeometry` brings its own.
- Never write light that can go below zero or to infinity: one such pixel blooms into a flash.
  `shader.ts` clamps the standard materials; a `ShaderMaterial` has to look after itself.
- Low has no reflections, so glass is black there unless something puts a sky in it: `windowPanes`,
  `shopGlass` and `carPaint` do (`plainSkyInGlass`). Light from windows and lamps on the ground is
  `windowLight` and `lightPool`, which work on Low too.

**Surfaces**

- `shader.ts` adds looks to three's own shader chunks, switched on per material by a define. They
  work alongside a material's own `onBeforeCompile`, and cloning a material keeps them. All those
  chunks share one scope, so a new variable's name mustn't already be taken: errors only show up in
  the browser's console.
- Use `aged.ts` for made things (`timber`, `masonry`, `thatch`, `tiles`, `ironwork`, `canvasCloth`,
  `sacking`...), `rock.ts` for stone, `ground.ts` for ground, `water.ts` for water. They're drawn
  by where they are in the world, so they'd swim on something that moves: give that `plastic`.
  `masonry` draws its own joints; don't model any.
- For the same reason, cloth, concrete and rough things that move are `matt(color)`
  (`src/utils/plastic.ts`), and rocks on the move are a plain material, not `stoneMaterial`.
- Detail finer than a pixel turns to dots, dashes or rings. Fade it out by `fwidth`, and draw a thin
  line a pixel wide but fainter, never thinner. Don't draw cracks where some noise crosses a level:
  they come out as squiggles. Use the edges between cells, or planes.
- What's laid on from above (craters, grass, grit) is stretched on steep ground: fade it with the slope.
- Paint on the ground is `linePaint`, and its meshes go through `painted`, so they're drawn after what
  they're on.
- Build a wall in one piece. Boxes end to end let dots of light through where they meet, and little
  ledges beside a shaded wall catch the sun as dotted lines.
- Lay things on the ground with a small `polygonOffset` (a big one spoils the corner shading),
  mark roads, yards and pads `underfoot`, and stand things on `footingAt(x, z)`, never `heightAt`:
  the drawn surface can be half a metre above it (`src/world/footing.ts`).
- `roadMaterial`, `yardGround`, `wornGround` and paving with an `edge` fade into what they lie on, so
  that has to be drawn first: give it a `renderOrder` below theirs.
- Don't rotate the ground's coordinates by an angle that varies from place to place: the pattern
  swirls. Use a few fixed angles and choose between them.
- Pavements round the towns' blocks come from `src/world/pavements.ts`; soldiers and players step up
  onto things with `stepUp`. The kits' buildings have their fronts on their -Z side.
- `windows.ts` finds the glass and the walls in the towns' models, for rooms behind the one and
  brick, render or tiles on the other.
- Don't lay the edge of a large ground plane exactly in a camera's plane: the dungeon's ground did,
  and was drawn over the soldiers up to the chest.

**Growing things and the rest**

- `flora/` grows the trees and plants (`species.ts`). Find a species by its name, not its place in a
  list such as `HEDGEROW`. Plant them with a `Grove`, which draws them
  near, further off, and as pictures of themselves in the distance. `Meadow.ts` is the grass
  round the camera.
- Smoke, dust, sparks, spray and earth are `Specks` (`smoke.ts`), through `ImpactEffects`. Tell it
  how high the ground is and what colour its earth is. Fire that stays put is `flame`.
- Two players have two cameras: anything that turns to face the camera, or depends on how far off
  it is, has to do it per camera (`viewers.ts`, `onBeforeRender` or in the shader).
  The same goes for what hangs in the sky, such as the moon (`moonDisc`): it has to be round each of them.
- What's under water mustn't shine: wet sand is glossy above the waterline only, or the moon glares up off the bottom.
- Merge what's spread over a whole island or town in stretches, not all in one, so that what's out of view isn't drawn;
  and what's under a roof needn't cast a shadow (`buildInto(group, false)`).
- A crack or a groove in a texture or a bump has to be a few dots across, or it comes out as a string of beads.
- `src/world/Fields.ts` lays out the countryside's fields and hedges, and `src/jungle/Floor.ts` what
  grows on the jungle's floor.
- `src/world/` has things to use again: containers, fences and tanks (`yard.ts`), crates, drums,
  drum fires and sandbag walls (`stores.ts`), radio masts, dishes, solar panels and huts (`mast.ts`),
  `tent.ts`, `rubble.ts`, `jet.ts`, `checkpoint.ts`, `workshop.ts`, `lakeside.ts` and `straw.ts` (bales,
  round bales, heaps). `src/prison/shoreProps.ts` has a barn, a shed, a tractor and a roadblock.
  `framed` (`checkpoint.ts`) puts parts together in a frame of their own, wherever that's turned.
  `retailPark.ts`, `airfield.ts` and `moonBuildings.ts` are the big shops, the airport and the Moon's
  domes and pads. `signLetters` only has the letters on the signs so far (see its list) and the numbers 1 to 3.
  `src/look/flag.ts` makes a flag stream.
- `src/utils/shapes.ts` has the shapes primitives can't make: `lathe`, `flowing`, `sheet`, `cord`,
  `holedSlab`... A `lathe` profile runs from the bottom up, or you'll see its inside.
- Part of a sphere is a shell with one side: from inside, there's nothing there. The enemy's radar
  dishes were invisible for that reason. Use `dish` or `turningDish`.
- A cone with few sides makes a poor roof, as its shading is round and surfaces swirl on it. Use
  `pyramidRoof` (`roofs.ts`).
- Things that come down on dry land raise dust: `ImpactEffects.landing`, not the splash.
- `beachSand` with a `turf` distance ends in ragged turf. Run the grass on underneath it.

## The soldiers: `src/entities/armyMen.ts`

- The figures are sculpted after moulded plastic army men: helmet, webbing, pack, rifle and an
  oval stand, in one colour. Each has a plain twin about a third of the size, and
  `showDetail(mesh, at)` swaps them by distance from the nearest camera (`src/look/viewers.ts`), so
  call it each frame for a soldier you move yourself.
- Don't place a hat, cap or vest by eye. Use `wear(item, headOf(geometry))` or `chestOf(geometry)`,
  which follow the pose.

## The trench level: `src/trench/`

- `Plan.ts` is the one place that says where things are. The ground's height, the walls, fire steps,
  posts, wire, shell holes and routes all come from its trenches (`runs`, `rooms`), and
  `Battlefield.ts` only builds what it says. Move something there and the AI, the colliders and the
  picture follow.
- Nothing is at y 0: put things on the ground with `grounded(spot)` or `heightAt(x, z)`.
- After changing the plan, check that you can still walk from each ladder to each breach and dugout
  with `route`, and that nobody dithers on the way.
- `Mist.ts` adds to three's own fog chunks, so it must be made before anything is drawn, and is only
  for this level. A new material needs `fog` left on to be in the mist.

## Indoors at the prison: `src/prison/`

- The moon, the sky and the lamps outside would shine through the walls, as nothing stops them. So
  `Indoors.ts` replaces all of it, for whatever's inside, with light worked out from the lamps in the
  plan it's given (`INDOORS` in `Facility.ts`). A new room or lamp in there has to go in the plan.
- It also paints the walls and waxes the floor. It must be set up before anything's drawn, as `Mist.ts` must.
- The furniture is in `cellFittings.ts`; the colliders are apart from it, in `Facility.ts`.

## The Christmas version

- `CHRISTMAS` in `src/core/season.ts` is true until 1 January 2027 by the player's clock, and is
  worked out once as the page loads. **It is not an option in the menu, on purpose.** To bring it
  back another year, change the date there.
- It may only change how things look and sound: no colliders, pickups, damage, sizes or timings.
  Decorations on loaded models are left out of their bounds for the same reason (`attach` in
  `dressModels.ts`).
- The kit: `festive.ts` (trees, lights, hats, presents...), `costumes.ts` (Santa hats for friends,
  antlers for enemies), `frost(root)` in `ground.ts` (snow on everything under `root`; set
  `userData.noSnow` on what should stay clear), `Snowfall.ts` (`addShelter` keeps it out from under
  a roof) and `src/audio/carols.ts`.
- A new level or model needs to look right both ways. Check it with the computer's clock (or
  Playwright's `page.clock.setFixedTime`) before and after 1 January.
- `frost` everything you build outdoors, or it'll be the one thing with no snow on it. Snow lies on
  leaves by `snowy(..., leafy)` and on bare earth by `dusted`.
- `christmasTree` is a real fir, grown when `festiveMesh` draws it.
- Watch the triangle count: anything placed by the hundred should use `bauble`, `wreath(r, true)`
  and no shadow.

## Case study: the invisible enemy helicopter

**Symptom:** in game the enemy helicopter showed up as "a small tube and nothing else".

**What the code did:** PR #3 added a downloaded GLB helicopter
(`public/models/helicopter/light-utility-helicopter.glb`) and tinted each clone to its army's
colour like this:

```ts
model.traverse((child) => {
  if (!(child instanceof THREE.Mesh)) return;
  const materials = Array.isArray(child.material) ? child.material : [child.material];
  child.material = materials.map((mat) => {       // always assigns an ARRAY
    const material = mat.clone();
    material.color.set(color);
    return material;
  });
});
```

### Bug 1: an array of materials on a geometry without groups renders nothing

In three.js, when `mesh.material` is an **array**, the renderer draws only the index ranges listed
in `mesh.geometry.groups`, one draw call per group using `material[group.materialIndex]`. The
GLTFLoader gives each primitive its own mesh with a single material and a geometry with **no
groups**. `[material]` looks harmless, but with `groups.length === 0` there is nothing to draw, so
every mesh of the helicopter silently disappeared. There is no error or warning.

The "small tube" was the chin gun, a separately built `THREE.Mesh` with a single (non-array)
material, which was the only visible part left.

**Correct pattern:** keep the material's original shape. Only map into an array if it already was
one:

```ts
child.material = Array.isArray(child.material)
  ? child.material.map(tint)
  : tint(child.material);
```

### Bug 2: wrong unit scale

The same PR scaled the model with `MODEL_SCALE = 0.58 * 100`, as if the GLB were in centimetres.
It is authored in metres (about 9 x 3.5 x 11 m), so each aircraft was about 650 m across, with a
hit box to match: shells 15 m wide of the airframe still counted as hits, and the cruise height
was pushed up to about 103 m. The fix was a 1.2x scale, but because of bug 1 it still rendered
nothing.

### How it was resolved

The GLB and its loader code were removed. `src/entities/HelicopterEnemy.ts` now builds a toy
gunship procedurally with `PartBuilder` and `loftGeometry`, caches the geometry per army colour and
shares the materials, like the tanks, bunkers and Chinook do.

### Checklist for imported or recoloured models

1. Never replace a single `mesh.material` with an array unless the geometry has matching
   `groups`.
2. Measure the model after loading (`new THREE.Box3().setFromObject(model).getSize(...)`) and
   compare it with a tank hull (2.3 x 1 x 3.8 m, `HULL_HALF_EXTENTS` in `Tank.ts`) before choosing a scale. glTF is in metres.
3. Derive hit boxes from a known, sane size, not from whatever the model reports.
4. Check it in the running game. Count drawn meshes and triangles in the console, and look at a
   screenshot. Passing type checks and AI behaviour tests does not mean it is visible.
5. Remember that cloned materials must be disposed of. Shared or cached ones must not.
