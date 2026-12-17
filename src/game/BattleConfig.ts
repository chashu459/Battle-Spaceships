import { DEFAULT_FLEET, type ShipDefinition } from "./ShipDefinition";
import type { PlayerId, Vec3 } from "./types";

/** Inclusive axis-aligned region of the battlefield. */
export interface Zone {
  min: Vec3;
  max: Vec3;
}

/**
 * Axis convention (player-facing):
 *   x: left to right, low to high
 *   y: toward the enemy, low (your side) to high (enemy side)
 *   z: up and down, low (down) to high (up)
 */
export interface BoardDimensions {
  width: number; // x extent
  height: number; // y extent (toward enemy)
  depth: number; // z extent (up)
}

/**
 * Everything playtest-tunable in one place. Deployment zones govern
 * where ships may be placed; they do NOT restrict attack targeting —
 * attacks may target any in-bounds coordinate (Phase C validates
 * targets against battlefield bounds and weapon rules only).
 */
export interface BattleConfig {
  board: BoardDimensions;
  deploymentZones: Record<PlayerId, Zone>;
  fleet: readonly ShipDefinition[];
  /** Area-weapon blast dimensions (Phase C); odd values center cleanly. */
  blast: BoardDimensions;
  planningDurationSeconds: number;
  /** Destroyed ships explode and can chain (radius per ship type). */
  chainReactions: boolean;
}

export const DEFAULT_BATTLE_CONFIG: BattleConfig = {
  board: { width: 16, height: 16, depth: 7 },
  deploymentZones: {
    human: { min: { x: 0, y: 0, z: 0 }, max: { x: 15, y: 5, z: 6 } },
    ai: { min: { x: 0, y: 10, z: 0 }, max: { x: 15, y: 15, z: 6 } },
  },
  fleet: DEFAULT_FLEET,
  blast: { width: 3, height: 3, depth: 3 },
  planningDurationSeconds: 120,
  chainReactions: true,
};

export function isInBoard(config: BattleConfig, c: Vec3): boolean {
  return (
    Number.isInteger(c.x) &&
    Number.isInteger(c.y) &&
    Number.isInteger(c.z) &&
    c.x >= 0 &&
    c.x < config.board.width &&
    c.y >= 0 &&
    c.y < config.board.height &&
    c.z >= 0 &&
    c.z < config.board.depth
  );
}

export function isInZone(zone: Zone, c: Vec3): boolean {
  return (
    c.x >= zone.min.x &&
    c.x <= zone.max.x &&
    c.y >= zone.min.y &&
    c.y <= zone.max.y &&
    c.z >= zone.min.z &&
    c.z <= zone.max.z
  );
}

export function allBoardCoords(config: BattleConfig): Vec3[] {
  const coords: Vec3[] = [];
  for (let x = 0; x < config.board.width; x++)
    for (let y = 0; y < config.board.height; y++)
      for (let z = 0; z < config.board.depth; z++) coords.push({ x, y, z });
  return coords;
}
