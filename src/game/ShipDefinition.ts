import type { Vec3 } from "./types";

/**
 * A ship class definition: identity, name, footprint, and pivot.
 *
 * The pivot node is the ship's main engine: exactly one footprint
 * cell, and all footprint coordinates are defined RELATIVE to it, so
 * the pivot cell is the local origin (0,0,0). Placement specifies the
 * pivot's world coordinate, and every 90-degree rotation transforms
 * the footprint around the pivot, keeping it fixed. Future movement
 * and rotation mechanics operate on the pivot the same way.
 *
 * World cells are derived from footprint + pivot position +
 * orientation (see ShipFootprint.ts); health is derived from intact
 * footprint cells, so max health is the footprint size.
 */
export interface ShipDefinition {
  id: string;
  name: string;
  /** Local occupied cells, relative to the pivot. Includes the pivot. */
  footprint: readonly Vec3[];
  /** The pivot cell in local coordinates; always the origin. */
  pivot: Vec3;
  /**
   * Chain-reaction explosion radius when this ship is destroyed:
   * the explosion covers a (2r+1)^3 volume centered on the pivot.
   */
  explosionRadius: number;
}

export function shipMaxHealth(definition: ShipDefinition): number {
  return definition.footprint.length;
}

/** Index of the pivot cell within the footprint. */
export function pivotIndex(definition: ShipDefinition): number {
  return definition.footprint.findIndex(
    (c) =>
      c.x === definition.pivot.x &&
      c.y === definition.pivot.y &&
      c.z === definition.pivot.z,
  );
}

/** Structural rules every ship definition must satisfy. */
export function validateShipDefinition(definition: ShipDefinition): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(definition.explosionRadius) || definition.explosionRadius < 0) {
    errors.push(`${definition.id}: explosionRadius must be a non-negative integer`);
  }
  if (definition.footprint.length === 0) {
    errors.push(`${definition.id}: footprint is empty`);
  }
  if (
    definition.pivot.x !== 0 ||
    definition.pivot.y !== 0 ||
    definition.pivot.z !== 0
  ) {
    errors.push(
      `${definition.id}: footprint must be relative to the pivot (pivot at local origin)`,
    );
  }
  const pivotCells = definition.footprint.filter(
    (c) => c.x === 0 && c.y === 0 && c.z === 0,
  );
  if (pivotCells.length !== 1) {
    errors.push(
      `${definition.id}: footprint must contain exactly one pivot cell, found ${pivotCells.length}`,
    );
  }
  const seen = new Set<string>();
  for (const cell of definition.footprint) {
    const key = `${cell.x},${cell.y},${cell.z}`;
    if (seen.has(key)) errors.push(`${definition.id}: duplicate footprint cell ${key}`);
    seen.add(key);
  }
  return errors;
}

function linearShip(id: string, name: string, length: number, explosionRadius: number): ShipDefinition {
  // Pivot (main engine) sits center-ish so rotation swings the hull
  // around its middle rather than around an end.
  const pivotAt = Math.floor((length - 1) / 2);
  return {
    id,
    name,
    explosionRadius,
    pivot: { x: 0, y: 0, z: 0 },
    footprint: Array.from({ length }, (_, i) => ({
      x: i - pivotAt,
      y: 0,
      z: 0,
    })),
  };
}

/** Initial fleet: the classic five ships, 17 occupied cells total. */
export const DEFAULT_FLEET: readonly ShipDefinition[] = [
  linearShip("carrier", "Carrier", 5, 2),
  linearShip("battleship", "Battleship", 4, 2),
  linearShip("cruiser", "Cruiser", 3, 1),
  linearShip("submarine", "Submarine", 3, 1),
  linearShip("destroyer", "Destroyer", 2, 1),
];
