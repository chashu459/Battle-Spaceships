import type { BattleConfig } from "./BattleConfig";
import { validateShipDefinition, type ShipDefinition } from "./ShipDefinition";
import {
  footprintWorldCells,
  IDENTITY_ORIENTATION,
  type Orientation,
} from "./ShipFootprint";
import { coordKey, type PlayerId, type Vec3 } from "./types";

/**
 * One ship in the shared battlefield. Definition, position,
 * orientation, and damage are separate: occupied world cells are
 * derived, health is derived from intact footprint cells, and damage
 * is tracked per footprint cell (by local index, so it stays attached
 * to the ship if movement arrives later).
 */
export interface ShipInstance {
  id: string;
  definitionId: string;
  owner: PlayerId;
  /** World coordinate of the pivot (main engine); null while unplaced.
   *  Footprint cells are relative to the pivot, and rotations keep
   *  this cell fixed. */
  position: Vec3 | null;
  orientation: Orientation;
  /** Indices into the definition footprint that have been destroyed. */
  damagedCellIndices: number[];
  /**
   * Total damage instances taken. Multiple simultaneous attacks stack:
   * being caught by three blasts damages three times, even on cells
   * already destroyed. Health = footprint size - damageTaken.
   */
  damageTaken: number;
}

/**
 * miss = empty when attacked; hit = something occupied it;
 * wreck = cell of a ship observed exploding/destroyed. The wreck
 * signal is what lets a player (or AI) stop chasing a dead ship.
 */
export type KnowledgeState = "miss" | "hit" | "wreck";

/**
 * Authoritative shared-battlefield state: both fleets in one
 * coordinate system, plus each player's private knowledge.
 * Knowledge is stored here but only ever exposed per-player through
 * the visible-state builder (PlayerKnowledge.ts).
 */
export interface BattlefieldState {
  config: BattleConfig;
  ships: ShipInstance[];
  /** Per-player discovered cells. Absent key = unknown. */
  knowledge: Record<PlayerId, Record<string, KnowledgeState>>;
}

export function definitionOf(
  config: BattleConfig,
  ship: ShipInstance,
): ShipDefinition {
  const definition = config.fleet.find((d) => d.id === ship.definitionId);
  if (!definition) throw new Error(`Unknown ship definition: ${ship.definitionId}`);
  return definition;
}

export function createBattlefieldState(config: BattleConfig): BattlefieldState {
  const definitionErrors = config.fleet.flatMap(validateShipDefinition);
  if (definitionErrors.length > 0) {
    throw new Error(`Invalid ship definitions: ${definitionErrors.join("; ")}`);
  }
  const ships: ShipInstance[] = [];
  for (const owner of ["human", "ai"] as PlayerId[]) {
    for (const definition of config.fleet) {
      ships.push({
        id: `${owner}-${definition.id}`,
        definitionId: definition.id,
        owner,
        position: null,
        orientation: IDENTITY_ORIENTATION,
        damagedCellIndices: [],
        damageTaken: 0,
      });
    }
  }
  return { config, ships, knowledge: { human: {}, ai: {} } };
}

export function shipsOf(
  state: BattlefieldState,
  owner: PlayerId,
): ShipInstance[] {
  return state.ships.filter((s) => s.owner === owner);
}

export function findShipInstance(
  state: BattlefieldState,
  shipId: string,
): ShipInstance | null {
  return state.ships.find((s) => s.id === shipId) ?? null;
}

/** Occupied world cells, derived. [] while unplaced. */
export function shipWorldCells(
  state: BattlefieldState,
  ship: ShipInstance,
): Vec3[] {
  if (!ship.position) return [];
  return footprintWorldCells(
    definitionOf(state.config, ship).footprint,
    ship.position,
    ship.orientation,
  );
}

/** World coordinate of the ship's pivot cell; null while unplaced. */
export function pivotWorldCell(ship: ShipInstance): Vec3 | null {
  return ship.position ? { ...ship.position } : null;
}

export function shipHealth(state: BattlefieldState, ship: ShipInstance): number {
  return Math.max(
    0,
    definitionOf(state.config, ship).footprint.length - ship.damageTaken,
  );
}

export function isShipDestroyed(
  state: BattlefieldState,
  ship: ShipInstance,
): boolean {
  return ship.position !== null && shipHealth(state, ship) <= 0;
}

export interface OccupancyEntry {
  shipId: string;
  owner: PlayerId;
  /** Index into the ship definition's footprint. */
  localIndex: number;
  cell: Vec3;
  damaged: boolean;
}

/**
 * Shared occupancy map: battlefield coordKey -> occupying ship cell,
 * across BOTH fleets. This is the authoritative lookup combat
 * resolution (Phase C) will use; it must never reach a player view.
 */
export function buildOccupancy(
  state: BattlefieldState,
  exceptShipId?: string,
): Map<string, OccupancyEntry> {
  const map = new Map<string, OccupancyEntry>();
  for (const ship of state.ships) {
    if (ship.id === exceptShipId || !ship.position) continue;
    const damaged = new Set(ship.damagedCellIndices);
    shipWorldCells(state, ship).forEach((cell, localIndex) => {
      map.set(coordKey(cell), {
        shipId: ship.id,
        owner: ship.owner,
        localIndex,
        cell,
        damaged: damaged.has(localIndex),
      });
    });
  }
  return map;
}

export function allShipsDeployed(
  state: BattlefieldState,
  owner: PlayerId,
): boolean {
  return shipsOf(state, owner).every((s) => s.position !== null);
}
