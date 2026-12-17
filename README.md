# Space Battleship

A browser-based, three-dimensional simultaneous-turn space combat
game. Both fleets share one 16×16×7 battlefield; each round you and
the AI secretly plan one order per ship in 2 minutes, then all
3×3×3 area attacks resolve together. Destroyed ships explode —
radius by ship type — and can chain into their neighbours.

Built with Three.js, TypeScript, and Vite. The game engine
(`src/game`, `src/players`) has no Three.js or DOM dependencies, so
rules, AI, and combat resolution are tested headlessly and could be
ported to another engine (e.g. Unity) without touching rendering.

## Status

- Classic Battleship M0–M2 was built first, then the design pivoted
  (see `DESIGN_AUDIT.md`); classic code was removed in Phase F and
  lives in git history.
- **Phases A–F done:** audit; shared battlefield + footprint ships +
  pivot nodes; area combat with stacking damage and chain-reaction
  explosions; simultaneous planning; two-component AI (spread
  deployment + sweep targeting); full presentation (shared board,
  blast preview with friendly-fire warning, planning countdown,
  volley/explosion animation, combat log).
- **Phase G:** validation (full headless playthrough, hidden-info
  audit) and polish (procedural sound, Three.js vendor chunk).

## Develop

```bash
npm install        # if npm hits an "edgesOut" peer-resolution bug
                   # (seen with vitest 4.1 + npm 10.9), use:
                   # npm install --legacy-peer-deps
npm run dev        # Vite dev server
npm test           # Vitest engine/AI tests (no browser needed)
npm run typecheck  # tsc --noEmit (strict)
npm run build      # typecheck + production build
```

## Rules

- Battlefield: 14 (x) × 14 (y) × 6 (z) = 1,792 cells, shared.
  Axes: X left→right, Y toward the enemy, Z down→up. Deployment zones: you y 0–5, enemy y 10–15; middle is contested. Camera keeps the board level: pan/zoom, sides and underneath allowed, no roll, never the back face.
- Fleet: Carrier 5, Battleship 4, Cruiser 3, Submarine 3, Destroyer 2
  (footprint cells; each ship has a pivot/engine node, placement and
  rotation are around the pivot). Ships may touch, cannot overlap,
  and must deploy entirely inside their zone. They do not move (yet).
- Each round: 2-minute planning, one hidden Attack/Hold order per
  living ship, revisable until you submit. Both submit early or the
  timer expires, then everything resolves simultaneously — a ship
  destroyed this round still fires its committed attack.
- Attacks may target **any** coordinate. The standard weapon is a
  3×3×3 blast (clipped at edges). Damage stacks: multiple blasts
  damage multiple times, friendly fire included.
- A destroyed ship explodes around its pivot (Carrier/Battleship
  radius 2, others radius 1), damaging everything in the volume and
  possibly chaining. An observed explosion marks the wreck — you
  learn a ship died, never its type from a hit.
- Knowledge is per-player: unknown / miss / hit / wreck. Enemy ships
  are invisible until your blasts find them.
- AI: deployment planner spreads its fleet to avoid chains;
  targeting planner sweeps unknown space (Sweep) or fires randomly
  (Random difficulty). It only ever sees its own visible state.

## Controls

- Drag: orbit camera (360° trackball, with roll). Scroll/pinch: zoom.
  Right-drag: roll. Double-click: focus pivot. Right-click/Esc: cancel.
- Deployment: select ship, hover/click a pivot cell, `R` or axis
  buttons rotate, Confirm placement (or Enter). Randomize uses the
  spread deployment planner.
- Planning: select a ship (panel or click it), click a target cell to
  order an attack (hover shows the blast volume + friendly-fire
  warning), Hold button for hold, Submit orders (or Enter) when ready.
- Targeting system: select two axes to define the aiming plane (highlighted grid); aiming locks to that plane at the chosen fixed-axis layer (`Tab` cycles planes, `[`/`]` step layers, `0` = all). Coordinate ticks label every axis.

See `HANDOFF.md` for architecture and extension points.
