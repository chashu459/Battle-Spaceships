# Design Evolution — Phase A Audit (2026-12-16)

Audit of the M1/M2 implementation against the simultaneous-turn,
area-based design. No code changed in this phase.

## What exists today (verified)

- Engine (`src/game`, `src/players`, ~950 lines): Three.js-free,
  strict TS. Board 8×8×4 hardcoded as a `BOARD` constant in
  `GameConfig.ts` (referenced centrally, not scattered). Ships are
  1-D: anchor + axis orientation + length, cells derived. Combat is
  single-cell alternating fire (`Combat.ts`, `actions/`), strict
  turn alternation, human first. Knowledge = per-player shot map
  (`miss`/`hit`/`sunk`); a hit hides ship type, sinking reveals it.
  AI strategies receive only a `PlayerView` (structural hidden-info
  boundary). Random deployment = randomized backtracking over all
  placements. Seeded RNG throughout.
- Presentation (~1,550 lines): SceneManager (starfield/nebula/fog,
  picking, loop), GridRenderer (256 wireframe cells, layer planes),
  BattlefieldRenderer (sync from authoritative state, filters enemy
  ships itself), ShipRenderer (procedural per-class linear models),
  EffectsRenderer (projectile + impact), CameraController
  (Trackball + roll, eased poses, per-board pose save/restore),
  InputController (click-vs-drag, right-click cancel, dbl-click
  focus, touch twist), DOM HUD (deployment + combat panels).
  `main.ts` App controller owns presentation state and turn
  sequencing with animation delays.
- Tests: 22 passing (placement, combat, AI incl. hidden-info and a
  simulation sanity check). Typecheck clean, production build OK.
  Classic version preserved on GitHub at `ced173b`.

## Reuse as-is

- `rng.ts`, coordinate helpers, strict-TS setup, test harness.
- CameraController, InputController, SceneManager environment,
  EffectsRenderer (extended for volume explosions).
- GridRenderer structure (parameterize dimensions; 864 cells).
- Placement backtracking approach (generalize to footprints+zones).
- PlayerView concept (becomes the visible-state boundary for both
  AI and renderer).
- HUD glass-panel structure and deployment interactions.

## Architectural conflicts (must change)

1. **Two boards → one shared battlefield.** `GameState.players[x].fleet`
   + opponent shot maps become one occupancy space; both fleets in
   one coordinate system with deployment zones. View toggle and
   per-board camera poses go away.
2. **Linear ships → footprint ships.** `Ship {anchor, orientation:
   Axis, length, health}` becomes definition (local cells) +
   position + orientation (90° rotation basis) + per-cell damage
   set. Health derived from intact cells. ShipRenderer must render
   arbitrary footprints, not just a hull along an axis.
3. **Alternating single-cell fire → simultaneous area orders.**
   `Combat.resolveFire` + turn alternation replaced by planning
   rounds: hidden orders (Attack/Hold, one per ship, revisable),
   submit/timeout, deterministic simultaneous resolution where a
   ship destroyed this round still fires. Damage applied from a
   pre-resolution snapshot so processing order cannot matter.
4. **Knowledge model.** `sunk` state and type-on-sink reveal go
   away: knowledge is unknown/miss/hit per cell. Renderer must
   consume a player-visible view model, not authoritative state
   with internal filtering.
5. **AI targeting.** Cell-probability hunt becomes region scoring:
   score 3×3×3 blast centers, assign one per ship, penalize overlap
   between own blasts. AI orders generated/locked at planning start
   from a view snapshot (cannot react to human orders).
6. **Config.** Board dimensions, deployment zones, planning
   duration, blast size, and fleet definitions become config passed
   to the engine; rendering derives geometry from config.

## Recommended decisions (need approval)

1. **Classic mode is replaced**, not kept as a second mode. It lives
   on in git history (`ced173b`). Dual-mode would double the engine
   surface for a mode the design calls future.
2. **Deployment zones:** human x∈[0,4], AI x∈[9,13] (enlarged from 12×12×6 after balance sim), full y/z.
   Footprint must lie entirely inside the zone. Middle x∈[4,7] is
   contested space (targetable, not deployable).
3. **Friendly fire on.** A blast damages every occupied cell in the
   volume, including your own ships. (Superseded 2026-12-16:
   damage stacks per instance; destroyed ships explode with
   radius by ship type and can chain.)
4. **Initial fleet unchanged** (Carrier 5 … Destroyer 2, 17 cells)
   expressed as footprint definitions; generic footprint rendering
   with per-class decoration for linear shapes.
5. **Destroyed enemy ship:** combat log reports a vessel destroyed
   (no type), its cells stay as hit markers, no wreck reveal.
   Both fleets wiped in one round = draw.
6. **Timer lives in the UI/controller**, not the engine. Engine
   exposes planning state + submit/timeout; deterministic and
   testable without wall-clock. AI orders lock at round start; UI
   shows "enemy planning" until resolution regardless.
7. **Orientation** represented as a 90° rotation basis (24
   orientations) internally; placement UI cycles the 3 principal
   axes for the initial linear fleet.

## Pacing estimate

5 blasts/round into a known 288-cell deployment zone: each blast
covers up to 27 cells, so a given enemy cell has roughly a
one-in-three chance of being covered per round by untargeted fire,
rising sharply once hits localize ships. Expect games of roughly
4–8 rounds — a few minutes at 120s planning — versus ~78 rounds
simulated for classic one-shot. This design fixes the pacing
problem the salvo idea was aimed at, more interestingly.

## Confirmed clarifications (2026-12-16, Phase B authorization)

- Attack targeting is unrestricted: any in-bounds coordinate; zones
  govern deployment only. Target validation checks bounds/weapon
  rules, not deployment ownership.
- Friendly fire on; Phase F blast preview
  must clearly show friendly ships affected, without exposing
  hidden enemy occupancy.
- Future visual idea recorded in HANDOFF: combat history / damage
  trails (persistent hit markers, blast residue/history overlay,
  movement trails), respecting knowledge visibility. Not in Phase B.

## Phase plan

- **B** Shared battlefield, config, zones, footprint ships,
  occupancy, per-cell damage, knowledge model + tests. **Done.**
- **C** 3×3×3 area attack, blast clipping, damage/destruction,
  knowledge updates + tests (overlap, boundaries, multi-cell).
  **Done**, with pivot nodes: each ship definition has exactly one
  pivot cell (main engine) at the local origin, footprint relative
  to it, placement specifies the pivot world coordinate, rotations
  keep the pivot fixed.
- **D** Simultaneous planning: orders, revision, submit/timeout,
  simultaneous resolution, destroyed-ship-fires, draw + tests
  (order-independence). **Done.** Damage stacks per instance and
  destroyed ships explode (radius by ship type, chain reactions,
  config-toggleable) per 2026-12-16 clarifications.
- **E** AI region-targeting planner + hidden-info tests. **Done**,
  two components: deployment planner (spread fleet, explosion-chain
  avoidance) and targeting planner (sweep-first, capped hit bonus,
  wreck avoidance).
- **F** Presentation: shared board, footprint ships, blast preview,
  planning HUD + countdown, explosion volume effects.
- **G** Full validation, docs, push.
