# Space Battleship — Developer Handoff

Simultaneous-turn 3D area-combat game. Classic alternating
Battleship (M0–M2) was replaced by this design; see
`DESIGN_AUDIT.md` for the audit, decisions, and phase history.
Reference for camera/input/HUD quality: minesweeper-3D
(https://github.com/chashu459/minesweeper-3D), never modified.

## Architecture

```
src/game/            pure engine — no Three.js, no DOM
  types.ts           Vec3, Axis, PlayerId, Rng, coord helpers
  BattleConfig.ts    board/zones/fleet/blast/planning/chain config;
                     zones govern deployment only, never targeting
  ShipDefinition.ts  footprint classes; pivot node (main engine) is
                     the one footprint cell at the local origin, all
                     cells relative to it; explosionRadius by type
  ShipFootprint.ts   90-degree rotation basis (24 orientations),
                     footprint -> world cells around the pivot
  Battlefield.ts     shared state, both fleets one coordinate
                     system, shared occupancy, derived health
  Deployment.ts      whole-footprint zone validation, randomized
                     backtracking placement (cached options)
  DamageSystem.ts    stacking per-instance damage, friendly fire
  AreaAttack.ts      blast volume geometry, clipped, unrestricted
                     targeting (bounds only)
  CombatResolver.ts  simultaneous batch resolution from a
                     pre-resolution snapshot: order-independent,
                     destroyed ships still fire, chain-reaction
                     explosions in deterministic waves, hit/miss/
                     wreck knowledge, win/draw
  Planning.ts        Attack/Hold orders + validation
  PlayerKnowledge.ts unknown/miss/hit/wreck; VisibleState (own fleet
                     + knowledge + enemyShipsDestroyed, zero enemy
                     ship data) — the only input AI/rendering get
  BattlefieldEngine.ts deployment ops, planning rounds (hidden
                     revisable orders, early submit, expirePlanning
                     timeout), blast preview w/ friendly warning.
                     Engine owns no wall clock; controller times.
  rng.ts             seeded mulberry32, shuffle, pick
src/players/ai/
  DeploymentPlanner.ts  greedy spread deployment, explosion-overlap
                        penalty, seeded, valid fallback
  TargetingPlanner.ts   sweep-first (unknown=1, hit=0.5 capped,
                        wreck/miss=0, overlap discounted, friendly
                        penalty) + random difficulty; VisibleState only
  SimultaneousAI.ts     orchestrates both; planRound at round start,
                        submits immediately (cannot react to human)
src/rendering/
  coordinates.ts     logical->world, centered, spacing 1.05
  GridRenderer.ts    instanced fills/markers/pick boxes, grid lines,
                     zone volumes + labels, depth isolation
  ShipRenderer.ts    footprint hull segments + pivot engine node,
                     damaged/destroyed/preview palettes
  BattlefieldRenderer.ts sync(VisibleState, presentation): knowledge
                     markers, blast preview, order markers/lines
  EffectsRenderer.ts simultaneous volley + blast flashes, explosions
  SceneManager.ts    scene, starfield/nebula, picking, loop
  Materials.ts       holographic palette, labels
src/controllers/     Trackball camera, input disambiguation
src/ui/HUD.ts        DOM HUD from view model, callbacks only
src/ui/SoundManager.ts procedural Web Audio SFX, mute toggle
src/main.ts          app controller: presentation state, countdown,
                     resolution sequencing, combat log
tests/               battlefield (15), area-combat (15),
                     planning (8), ai-planner (8) — 46 tests
```

## Rules summary

16×16×7 shared board (1,792 cells), zones human x0–5 / AI x10–15
(sim-tuned: median game ~11 rounds at 16x16x7; was ~6 at 14x14x6). Fleet Carrier 5 / Battleship 4 /
Cruiser 3 / Submarine 3 / Destroyer 2 footprint cells, pivot
center-ish. 120s simultaneous planning, one hidden Attack/Hold order
per living ship, revisable until submit, default Hold. 3×3×3 blast,
unrestricted targeting, stacking damage, friendly fire. Destroyed
ships explode around the pivot (radius: carrier/battleship 2,
others 1; `chainReactions` config can disable) and chain in waves.
Explosion observed = wreck knowledge + destroyed count; hits never
reveal ship type. Mutual wipe = draw.

## Information boundary

Authoritative state (`BattlefieldState`) never reaches rendering or
AI. Both consume `VisibleState`: own ships, own knowledge, own
pending orders, public config, enemy destroyed count. Enemy launch
points in volley animation are offset from the target, never the
hidden pivot. AI orders lock at round start from a snapshot.

## Known limitations

- No main menu or settings screen; difficulty picker is in the
  deployment panel, sound toggle top-right. No persistence
  (refresh = new game).
- Ship models are footprint hull segments, not per-class silhouettes.
- Bundle: app ~53 kB + Three.js vendor ~573 kB (gzip ~158 kB total).
- Mobile layout usable (bottom-sheet panel) but not polished.
- Headless (SwiftShader) animation runs slower than real time due
  to the dt cap; on GPU hardware effects run at designed speed.
- Future ideas recorded: combat-history overlay / blast residue,
  damage trails once movement exists (visibility rules in
  DESIGN_AUDIT.md); movement/rotation orders, scanning, weapon
  types, environmental objects/events, multiplayer — architecture
  accommodates, none implemented.
