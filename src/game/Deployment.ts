import { isInBoard, isInZone } from "./BattleConfig";
import {
  buildOccupancy,
  definitionOf,
  shipsOf,
  type BattlefieldState,
  type ShipInstance,
} from "./Battlefield";
import { shuffle } from "./rng";
import {
  allOrientations,
  footprintWorldCells,
  type Orientation,
} from "./ShipFootprint";
import { coordKey, type PlayerId, type Rng, type Vec3 } from "./types";

export type DeploymentFailure =
  | "out-of-bounds"
  | "outside-deployment-zone"
  | "overlap"
  | "unknown-ship";

export type DeploymentValidation =
  | { ok: true; cells: Vec3[] }
  | { ok: false; reason: DeploymentFailure; message: string; cells: Vec3[] };

/**
 * Validate placing a ship at position/orientation: the ENTIRE
 * transformed footprint must lie inside the owner's deployment zone
 * (so a 5-cell ship cannot lie along X in a 4-wide zone, but may fit
 * along Y or Z), and must not overlap any ship of either fleet in
 * the shared battlefield. Cells are always returned for preview.
 */
export function validateDeployment(
  state: BattlefieldState,
  ship: ShipInstance,
  position: Vec3,
  orientation: Orientation,
): DeploymentValidation {
  const cells = footprintWorldCells(
    definitionOf(state.config, ship).footprint,
    position,
    orientation,
  );
  if (cells.some((c) => !isInBoard(state.config, c))) {
    return {
      ok: false,
      reason: "out-of-bounds",
      message: "Ship extends outside the battlefield.",
      cells,
    };
  }
  const zone = state.config.deploymentZones[ship.owner];
  if (cells.some((c) => !isInZone(zone, c))) {
    return {
      ok: false,
      reason: "outside-deployment-zone",
      message: "Ship must deploy entirely inside your deployment zone.",
      cells,
    };
  }
  const occupancy = buildOccupancy(state, ship.id);
  if (cells.some((c) => occupancy.has(coordKey(c)))) {
    return {
      ok: false,
      reason: "overlap",
      message: "Ship overlaps another vessel.",
      cells,
    };
  }
  return { ok: true, cells };
}

interface PlacementOption {
  position: Vec3;
  orientation: Orientation;
  cells: Vec3[];
}

/**
 * Every placement of a ship inside its owner's zone, deduplicated by
 * occupied-cell set (a linear footprint has many equivalent
 * orientations). Used by randomized deployment.
 */
const optionsCache = new Map<string, PlacementOption[]>();

export function allDeploymentOptions(
  state: BattlefieldState,
  ship: ShipInstance,
): PlacementOption[] {
  const zone = state.config.deploymentZones[ship.owner];
  const footprint = definitionOf(state.config, ship).footprint;
  const cacheKey = JSON.stringify([footprint, zone]);
  const cached = optionsCache.get(cacheKey);
  if (cached) return cached;
  const seen = new Set<string>();
  const options: PlacementOption[] = [];

  for (const orientation of allOrientations()) {
    // Relative cells determine the valid position range in the zone.
    const relative = footprintWorldCells(footprint, { x: 0, y: 0, z: 0 }, orientation);
    const min = {
      x: Math.min(...relative.map((c) => c.x)),
      y: Math.min(...relative.map((c) => c.y)),
      z: Math.min(...relative.map((c) => c.z)),
    };
    const max = {
      x: Math.max(...relative.map((c) => c.x)),
      y: Math.max(...relative.map((c) => c.y)),
      z: Math.max(...relative.map((c) => c.z)),
    };
    for (let x = zone.min.x - min.x; x <= zone.max.x - max.x; x++)
      for (let y = zone.min.y - min.y; y <= zone.max.y - max.y; y++)
        for (let z = zone.min.z - min.z; z <= zone.max.z - max.z; z++) {
          const position = { x, y, z };
          const cells = footprintWorldCells(footprint, position, orientation);
          const signature = cells.map(coordKey).sort().join("|");
          if (seen.has(signature)) continue;
          seen.add(signature);
          options.push({ position, orientation, cells });
        }
  }
  optionsCache.set(cacheKey, options);
  return options;
}

/**
 * Randomly place every unplaced ship of a player, leaving placed
 * ships (and the other fleet) untouched. Randomized backtracking
 * over the full placement enumeration: always terminates, and either
 * completes a valid deployment or proves none exists given current
 * placements (returns false, state unchanged).
 */
export function randomizeUnplacedShips(
  state: BattlefieldState,
  owner: PlayerId,
  rng: Rng,
): boolean {
  const unplaced = shipsOf(state, owner)
    .filter((s) => s.position === null)
    .sort(
      (a, b) =>
        definitionOf(state.config, b).footprint.length -
        definitionOf(state.config, a).footprint.length,
    );
  if (unplaced.length === 0) return true;

  const occupied = new Set(buildOccupancy(state).keys());
  const chosen: Array<{ ship: ShipInstance; option: PlacementOption }> = [];

  const search = (index: number): boolean => {
    if (index >= unplaced.length) return true;
    const ship = unplaced[index]!;
    const candidates = shuffle([...allDeploymentOptions(state, ship)], rng);
    for (const option of candidates) {
      if (option.cells.some((c) => occupied.has(coordKey(c)))) continue;
      for (const c of option.cells) occupied.add(coordKey(c));
      chosen.push({ ship, option });
      if (search(index + 1)) return true;
      chosen.pop();
      for (const c of option.cells) occupied.delete(coordKey(c));
    }
    return false;
  };

  if (!search(0)) return false;
  for (const { ship, option } of chosen) {
    ship.position = { ...option.position };
    ship.orientation = option.orientation;
  }
  return true;
}

/** Clear a player's placements, then randomize their whole fleet. */
export function randomizeFleetDeployment(
  state: BattlefieldState,
  owner: PlayerId,
  rng: Rng,
): void {
  for (const ship of shipsOf(state, owner)) {
    ship.position = null;
    ship.damagedCellIndices = [];
    ship.damageTaken = 0;
  }
  if (!randomizeUnplacedShips(state, owner, rng)) {
    throw new Error(`randomizeFleetDeployment: no valid deployment for ${owner}`);
  }
}
