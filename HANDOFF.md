# Space Battleship — Developer Handoff

## Reference project

Modeled on [minesweeper-3D](https://github.com/chashu459/minesweeper-3D)
(live: https://minesweeper3d-peach.vercel.app/), inspected at commit
`b97605e`. Patterns carried over:

- **Pure game logic separated from presentation** — reference `game.ts`
  has no Three.js imports; here that split is stricter and wider
  (`src/game` + `src/players` are engine-only, because Battleship has
  hidden information and an AI that must be provably blind).
- **TrackballControls camera** (`cameraController.ts`): 360° orbit +
  roll, no pan, camera-attached studio lights, smooth eased transitions
  for pivot focus/reset, portrait-aware framing distance. Battleship
  needs two of these states (one per battlefield) preserved across
  view switches.
- **Input disambiguation** (`inputController.ts`): pointer-down position
  + movement threshold (~5px) separates click-select from drag-orbit;
  raycast picking against visible meshes with `userData` coordinates;
  long-press/right-click as secondary action; two-finger twist to roll.
- **Board view sync** (`boardView.ts`): meshes built once, `sync(viewState)`
  recolors/shows/hides from game state; depth cueing fades far elements;
  wireframe cages + outer bounding box make the volume legible.
- **Procedural everything**: materials, geometry, and Web Audio sound
  generated in code, zero external assets (`materials.ts`, `sound.ts`).
- **Glass HUD pills over a full-viewport canvas** (`index.html`,
  `style.css`, `main.ts`): minimal permanent chrome, popovers for the
  rest, coordinate badge bottom-left.
- **Strict TS**: `verbatimModuleSyntax`, `erasableSyntaxOnly`
  (`import type` for types, no parameter properties). This project adds
  `strict` + `noUncheckedIndexedAccess`.

Deliberately not carried over: the solver/tutorial machinery, and the
reference's single-file-per-concern flat layout (this spec asks for
game/rendering/controllers/ui separation). Note the reference HANDOFF
has drifted slightly from its code (mentions `tweenManager.ts`, omits
`gameController.ts`); trust code over docs there.

## Coordinate convention

Logical coordinates are integers: `x` 0–7 (left→right), `y` 0–7
(bottom→top, vertical), `z` 0–3 (back→front; z=3 nearest the default
camera). A ship's **anchor is its minimum end** and it extends along
the positive direction of its orientation axis. Occupied cells are
always derived (`cellsAlong` / `shipCells`), never stored.

Three.js world mapping (M2, spacing `s`, board centered at origin):

```
world = ( (x - 3.5) * s, (y - 3.5) * s, (z - 1.5) * s )
```

Default camera sits at +z looking toward −z, so depth layers read
front (z=3) to back (z=0).

## Architecture

```
src/
  main.ts                  App controller: presentation state, turn
                           sequencing, animation timing
  game/                    pure engine — no Three.js, no DOM
    types.ts               Vec3, Ship, GameState, PlayerView, coord helpers
    GameConfig.ts          BOARD 8×8×4, FLEET_SPECS, bounds, neighbors
    rng.ts                 seeded mulberry32 + shuffle (injectable Rng)
    Ship.ts / Fleet.ts     creation, derived cells, occupancy map
    Placement.ts           validation, placement enumeration,
                           randomized-backtracking random deployment
    Board.ts               initial state, buildPlayerView (knowledge)
    Combat.ts              fire resolution: miss/hit/sunk, turns, victory
    actions/               GameAction union + ActionResolver dispatch
    GameEngine.ts          owns state; deployment ops, undo, start, fire
  players/
    Player.ts              TargetChooser interface (human input + AI)
    ai/AIPlayer.ts         difficulty -> strategy; takeTurn via engine
    ai/strategies/         RandomStrategy, HuntTargetStrategy
  styles/main.css
tests/                     placement / combat / ai (Vitest, headless)
```

M2 presentation layer:
```
  rendering/
    coordinates.ts         logical->world mapping, coord formatting
    Materials.ts           holographic palette, labels
    GridRenderer.ts        256 wireframe cells, layer planes/labels
    ShipRenderer.ts        procedural per-class ship silhouettes
    BattlefieldRenderer.ts sync(state, presentation); enemy sector
                           draws only discovered info + wrecks
    EffectsRenderer.ts     projectile trail + impact ring/flash
    SceneManager.ts        scene, starfield/nebula, picking, loop
  controllers/
    CameraController.ts    Trackball + roll, eased pose transitions,
                           per-battlefield pose save/restore, focus
    InputController.ts     click-vs-drag threshold, hover, right-click
                           cancel, double-click focus, touch twist roll
  ui/HUD.ts                DOM HUD from a view model (no state mutation)
```
Planned for M3: main menu, settings, controls help, `src/audio/`
procedural sound, victory/defeat polish.

### Three kinds of state (keep distinct)

1. **Authoritative** (`GameState`): both fleets' anchors/health, phase,
   turn, winner, full shot log. Only `GameEngine`/`Combat` mutate it.
2. **Player knowledge** (`PlayerView` via `buildPlayerView`): the
   viewer's own shot results (`miss`/`hit`/`sunk` per cell), destroyed
   enemy ship types, remaining enemy lengths. This is the *only* enemy
   information AI strategies receive — hidden-information enforcement
   is structural, and tested. A plain hit never reveals ship type;
   sinking reveals type and upgrades that ship's cells to `sunk`.
3. **Presentation** (M2+): selected/hovered cell, active battlefield,
   depth layer, per-view camera, animations. Never feeds back into rules.

### Rules decisions (defaults chosen where the spec was silent)

- Ships **may touch**; only overlap/out-of-bounds are invalid.
- **No bonus turn on hit**; strict alternation, human first.
- Anchor = minimum end, extends +axis (deployment preview shows this).
- AI difficulty maps to the two strategies: Random / Hunt-and-target.
- Random deployment is randomized backtracking over all placements:
  guaranteed to terminate, complete, and valid; `randomizeRemaining`
  keeps manual placements fixed and reports impossibility without
  mutating (practically unreachable on this board, but proven, not hoped).
- Hunt-and-target is probability-density: scores cells by consistent
  placements of remaining ship lengths; parity-restricted hunting;
  target mode counts only placements covering unresolved hits, which
  yields neighbor priority and line-extension (orientation) inference.

### Future extension points

- New mechanics join the `GameAction` union with a case in
  `ActionResolver` (move/rotate/scan/bombardment/laser/shield/decoy),
  each with own validation/execution/result — no placeholder classes.
- Ship position is anchor+orientation, independent of derived cells,
  so movement/rotation are validated mutations of those two fields.
- Knowledge is already separate from authoritative state, so scanning
  (adding knowledge without firing) and stale intel after movement
  fit without restructuring.
- Multiplayer would need the authoritative state server-side and
  `PlayerView` as the wire format; the engine is already DOM-free.

## Known limitations

- M3 not built yet: no main menu, settings, or sound; HUD is the
  functional M2 version. Mobile layout is usable (scrolling panel)
  but not yet polished.
- No persistence (refresh = new game).
- Production bundle is ~612 kB minified (Three.js), Vite warns;
  code-splitting is an M4 consideration.
- Hunt-and-target does not model touching-ship ambiguity beyond the
  density weighting; good enough for the initial difficulty tier.
- `GameEngine` deployment undo history is engine-side UI state, not
  part of serializable `GameState`.
