import { BOARD, isInBounds } from "./GameConfig";
import { occupiedCells } from "./Fleet";
import { shuffle } from "./rng";
import {
  cellsAlong,
  coordKey,
  type Axis,
  type Rng,
  type Ship,
  type Vec3,
} from "./types";

export type PlacementFailure =
  | "out-of-bounds"
  | "overlap"
  | "unknown-ship"
  | "wrong-phase";

export type PlacementValidation =
  | { ok: true; cells: Vec3[] }
  | { ok: false; reason: PlacementFailure; message: string; cells: Vec3[] };

/**
 * Validate placing a ship of `length` at anchor/orientation against a
 * fleet. Ships may touch each other; only overlap and out-of-bounds
 * are rejected. `cells` is always returned (even when invalid) so the
 * UI can render a preview and explain the failure.
 */
export function validatePlacement(
  fleet: readonly Ship[],
  length: number,
  anchor: Vec3,
  orientation: Axis,
  exceptShipId?: string,
): PlacementValidation {
  const cells = cellsAlong(anchor, orientation, length);
  if (!isInBounds(anchor) || cells.some((c) => !isInBounds(c))) {
    return {
      ok: false,
      reason: "out-of-bounds",
      message: "Ship extends outside the battlefield.",
      cells,
    };
  }
  const occupied = occupiedCells(fleet, exceptShipId);
  if (cells.some((c) => occupied.has(coordKey(c)))) {
    return {
      ok: false,
      reason: "overlap",
      message: "Ship overlaps another vessel.",
      cells,
    };
  }
  return { ok: true, cells };
}

export interface PlacementOption {
  anchor: Vec3;
  orientation: Axis;
  cells: Vec3[];
}

const placementCache = new Map<number, PlacementOption[]>();

/**
 * Every legal (anchor, orientation) for a ship length on an empty
 * board. Cached and shared: callers must not mutate the result
 * (copy before shuffling).
 */
export function allPlacements(length: number): readonly PlacementOption[] {
  const cached = placementCache.get(length);
  if (cached) return cached;
  const placements: PlacementOption[] = [];
  const axes: Axis[] = ["x", "y", "z"];
  for (const orientation of axes) {
    const maxX = orientation === "x" ? BOARD.width - length : BOARD.width - 1;
    const maxY = orientation === "y" ? BOARD.height - length : BOARD.height - 1;
    const maxZ = orientation === "z" ? BOARD.depth - length : BOARD.depth - 1;
    for (let x = 0; x <= maxX; x++)
      for (let y = 0; y <= maxY; y++)
        for (let z = 0; z <= maxZ; z++) {
          const anchor = { x, y, z };
          placements.push({
            anchor,
            orientation,
            cells: cellsAlong(anchor, orientation, length),
          });
        }
  }
  placementCache.set(length, placements);
  return placements;
}

/**
 * Randomly place every unplaced ship in the fleet, leaving already
 * placed ships untouched. Uses randomized backtracking over the full
 * placement enumeration, so it always terminates and either produces
 * a complete valid deployment or proves none exists given the ships
 * already placed (returns false, fleet unchanged in that case).
 */
export function randomizeUnplaced(fleet: Ship[], rng: Rng): boolean {
  const unplaced = fleet
    .filter((s) => s.anchor === null)
    .sort((a, b) => b.length - a.length);
  if (unplaced.length === 0) return true;

  const occupied = new Set(occupiedCells(fleet).keys());
  const chosen: Array<{ ship: Ship; anchor: Vec3; orientation: Axis }> = [];

  const search = (index: number): boolean => {
    if (index >= unplaced.length) return true;
    const ship = unplaced[index] as Ship;
    const candidates = shuffle([...allPlacements(ship.length)], rng);
    for (const candidate of candidates) {
      if (candidate.cells.some((c) => occupied.has(coordKey(c)))) continue;
      for (const c of candidate.cells) occupied.add(coordKey(c));
      chosen.push({
        ship,
        anchor: candidate.anchor,
        orientation: candidate.orientation,
      });
      if (search(index + 1)) return true;
      chosen.pop();
      for (const c of candidate.cells) occupied.delete(coordKey(c));
    }
    return false;
  };

  if (!search(0)) return false;
  for (const { ship, anchor, orientation } of chosen) {
    ship.anchor = { ...anchor };
    ship.orientation = orientation;
    ship.status = "deployed";
  }
  return true;
}

/** Clear all placements, then randomize the whole fleet. Always succeeds. */
export function randomizeFleet(fleet: Ship[], rng: Rng): void {
  for (const ship of fleet) {
    ship.anchor = null;
    ship.status = "unplaced";
    ship.health = ship.maxHealth;
  }
  const ok = randomizeUnplaced(fleet, rng);
  if (!ok) throw new Error("randomizeFleet: no valid deployment exists");
}
