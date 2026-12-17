import type { BattleConfig } from "../../game/BattleConfig";
import {
  createBattlefieldState,
  definitionOf,
  shipsOf,
  shipWorldCells,
  type ShipInstance,
} from "../../game/Battlefield";
import {
  allDeploymentOptions,
  randomizeFleetDeployment,
} from "../../game/Deployment";
import type { Orientation } from "../../game/ShipFootprint";
import { coordKey, type PlayerId, type Rng, type Vec3 } from "../../game/types";

export interface PlannedPlacement {
  shipId: string;
  position: Vec3;
  orientation: Orientation;
}

function chebyshev(a: Vec3, b: Vec3): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));
}

/**
 * Explosion-chain risk between a candidate placement and already
 * placed ships: cells of one ship inside another's explosion volume
 * (radius by type, centered on the pivot), in both directions.
 */
function explosionOverlap(
  candidatePivot: Vec3,
  candidateRadius: number,
  candidateCells: Vec3[],
  placed: Array<{ pivot: Vec3; radius: number; cells: Vec3[] }>,
): number {
  let overlap = 0;
  for (const other of placed) {
    for (const cell of candidateCells) {
      if (chebyshev(cell, other.pivot) <= other.radius) overlap++;
    }
    for (const cell of other.cells) {
      if (chebyshev(cell, candidatePivot) <= candidateRadius) overlap++;
    }
  }
  return overlap;
}

/**
 * AI deployment component: place the fleet spread far apart so a
 * destroyed ship's explosion does not chain into its neighbours.
 *
 * Greedy, largest ship first: for each ship, sample valid placements
 * and keep the one maximizing distance to already-placed ships,
 * heavily penalizing explosion-volume overlap. Retries the whole
 * fleet if greedy placement blocks a later ship, with randomized
 * backtracking deployment as the guaranteed-valid fallback.
 * Seeded RNG makes deployments reproducible.
 */
export function planDeployment(
  config: BattleConfig,
  owner: PlayerId,
  rng: Rng,
  samplesPerShip = 160,
): PlannedPlacement[] {
  for (let attempt = 0; attempt < 24; attempt++) {
    const state = createBattlefieldState(config);
    const ships = shipsOf(state, owner).sort(
      (a, b) =>
        definitionOf(config, b).footprint.length -
        definitionOf(config, a).footprint.length,
    );
    const placed: Array<{ pivot: Vec3; radius: number; cells: Vec3[] }> = [];
    const occupied = new Set<string>();
    const placements: PlannedPlacement[] = [];
    let blocked = false;

    for (const ship of ships) {
      const definition = definitionOf(config, ship);
      const options = allDeploymentOptions(state, ship);
      let best: (typeof options)[number] | null = null;
      let bestScore = -Infinity;
      // Sample placements at random; options are zone-valid by
      // construction, only overlap needs checking.
      for (let sample = 0; sample < samplesPerShip; sample++) {
        const option = options[Math.floor(rng() * options.length)]!;
        if (option.cells.some((c) => occupied.has(coordKey(c)))) continue;
        let score = rng() * 0.01;
        if (placed.length > 0) {
          let minDistance = Infinity;
          let distanceSum = 0;
          for (const cell of option.cells) {
            for (const other of placed) {
              for (const otherCell of other.cells) {
                const d = chebyshev(cell, otherCell);
                if (d < minDistance) minDistance = d;
              }
            }
          }
          for (const other of placed) {
            distanceSum += Math.min(chebyshev(option.position, other.pivot), 8);
          }
          score += minDistance * 4 + distanceSum;
          score -=
            explosionOverlap(
              option.position,
              definition.explosionRadius,
              option.cells,
              placed,
            ) * 6;
        }
        if (score > bestScore) {
          bestScore = score;
          best = option;
        }
      }
      if (!best) {
        blocked = true;
        break;
      }
      ship.position = { ...best.position };
      ship.orientation = best.orientation;
      for (const cell of best.cells) occupied.add(coordKey(cell));
      placed.push({
        pivot: { ...best.position },
        radius: definition.explosionRadius,
        cells: best.cells,
      });
      placements.push({
        shipId: ship.id,
        position: { ...best.position },
        orientation: best.orientation,
      });
    }
    if (!blocked) return placements;
  }

  // Fallback: guaranteed-valid randomized deployment.
  const state = createBattlefieldState(config);
  randomizeFleetDeployment(state, owner, rng);
  return shipsOf(state, owner).map((ship: ShipInstance) => ({
    shipId: ship.id,
    position: { ...(ship.position as Vec3) },
    orientation: ship.orientation,
  }));
}

/** Total explosion-overlap cell pairs in a placement set (for tests/tuning). */
export function deploymentExplosionOverlap(
  config: BattleConfig,
  owner: PlayerId,
  placements: PlannedPlacement[],
): number {
  const state = createBattlefieldState(config);
  const placed = placements.map((placement) => {
    const ship = shipsOf(state, owner).find((s) => s.id === placement.shipId)!;
    ship.position = { ...placement.position };
    ship.orientation = placement.orientation;
    const definition = definitionOf(config, ship);
    return {
      pivot: placement.position,
      radius: definition.explosionRadius,
      ship,
    };
  });
  let total = 0;
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i]!;
      const b = placed[j]!;
      total += explosionOverlap(
        a.pivot,
        a.radius,
        shipWorldCells(state, a.ship),
        [{ pivot: b.pivot, radius: b.radius, cells: shipWorldCells(state, b.ship) }],
      );
    }
  }
  return total;
}

