import {
  buildOccupancy,
  definitionOf,
  findShipInstance,
  isShipDestroyed,
  type BattlefieldState,
} from "./Battlefield";
import { coordKey, type PlayerId, type Vec3 } from "./types";

export interface CellDamage {
  cell: Vec3;
  shipId: string;
  owner: PlayerId;
  localIndex: number;
  /** True when this damage instance destroyed the ship. */
  shipDestroyed: boolean;
}

/**
 * Low-level per-cell damage primitive for combat resolution.
 *
 * Damage STACKS per instance: every entry in `cells` that lands on an
 * occupied cell deals one damage to that ship, friendly or enemy.
 * Being caught by multiple simultaneous attacks damages multiple
 * times — duplicates in the input count, and already-destroyed cells
 * still take damage (the ship's health pool absorbs it). A cell is
 * marked destroyed the first time it is hit; when a ship's health
 * reaches zero it is destroyed and all its cells become wreckage.
 *
 * No blast geometry, knowledge updates, or turn logic lives here.
 */
export function applyDamageToCells(
  state: BattlefieldState,
  cells: readonly Vec3[],
): CellDamage[] {
  const occupancy = buildOccupancy(state);
  const results: CellDamage[] = [];

  for (const cell of cells) {
    const entry = occupancy.get(coordKey(cell));
    if (!entry) continue;
    const ship = findShipInstance(state, entry.shipId);
    if (!ship || isShipDestroyed(state, ship)) continue;

    ship.damageTaken += 1;
    if (!ship.damagedCellIndices.includes(entry.localIndex)) {
      ship.damagedCellIndices.push(entry.localIndex);
    }
    const destroyed = isShipDestroyed(state, ship);
    if (destroyed) {
      // Wreckage: every footprint cell is destroyed with the ship.
      ship.damagedCellIndices = definitionOf(
        state.config,
        ship,
      ).footprint.map((_, i) => i);
    }
    results.push({
      cell: { ...cell },
      shipId: entry.shipId,
      owner: entry.owner,
      localIndex: entry.localIndex,
      shipDestroyed: destroyed,
    });
  }
  return results;
}
