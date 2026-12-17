# Space Battleship

A browser-based, three-dimensional Battleship game set in outer space.
You deploy a five-ship fleet in an 8×8×4 volumetric sector and trade
single shots with a computer opponent until one fleet is destroyed.

Built with Three.js, TypeScript, and Vite. The game engine
(`src/game`, `src/players`) has no Three.js or DOM dependencies, so the
rules, AI, and combat resolution can be tested headlessly and could be
ported to another engine (e.g. Unity) without touching rendering.

## Status

- **M0 — Foundation:** done. Project scaffold, coordinate convention,
  core types, architecture docs.
- **M1 — Game engine:** done. Board/fleet models, placement validation,
  manual + random deployment, fire action, combat resolution, turn
  system, victory detection, Random and Hunt-and-target AI, unit tests.
- **M2 — 3D battlefield:** done. Holographic volumetric grid with
  depth-layer isolation, procedural ship models per class, Trackball
  camera with per-battlefield poses, raycast cell selection,
  placement preview (valid/invalid ghost), battlefield switching,
  projectile/impact effects, and a working deployment + combat HUD —
  the game is playable end to end.
- **M3 — Complete game:** next. Main menu, settings, controls help,
  sound effects, turn-transition and victory/defeat polish.
- **M4 — Polish and validation.**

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

## Rules (initial version)

- Battlefield: 8 (x) × 8 (y) × 4 (z) = 256 cells.
- Fleet: Carrier 5, Battleship 4, Cruiser 3, Submarine 3, Destroyer 2.
- Ships are axis-aligned (x, y, or z), cannot overlap or leave the
  battlefield, and **may touch** each other. They do not move.
- Manual deployment with preview, undo, reset, and randomize-remaining,
  or full random deployment. The AI deploys randomly under the same rules.
- One attack per turn, strict alternation (a hit grants no bonus turn).
  The human fires first. Repeated attacks on a coordinate are rejected.
- A plain hit does not reveal the ship type; destroying a ship does.
- AI difficulty: **Random** (uniform unexplored cells) or
  **Hunt-and-target** (probability-density targeting from its own
  shot history only — it never sees your ship positions).

## Controls

- Drag: orbit camera (360° trackball, with roll). Scroll/pinch: zoom.
- Left-click / tap: select cell (clicks are distinguished from drags by
  a small movement threshold). Right-click: cancel selection.
- Depth selector: isolate/inspect one z-layer (0 = back … 3 = front).
- Toggle between **Your Fleet** and **Enemy Sector**; each view keeps
  its own camera. Keys: `1`–`4` depth, `R` rotate orientation during
  deployment, `Tab` switch battlefield, `Esc` cancel.

See `HANDOFF.md` for architecture, coordinate mapping, and extension
points.
