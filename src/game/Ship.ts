import { cellsAlong, type PlayerId, type Ship, type Vec3 } from "./types";
import type { ShipSpec } from "./GameConfig";

export function createShip(owner: PlayerId, spec: ShipSpec): Ship {
  return {
    id: `${owner}-${spec.type}`,
    type: spec.type,
    owner,
    anchor: null,
    orientation: "x",
    length: spec.length,
    maxHealth: spec.length,
    health: spec.length,
    status: "unplaced",
  };
}

/** Occupied cells, derived from anchor/orientation/length. [] if unplaced. */
export function shipCells(ship: Ship): Vec3[] {
  if (!ship.anchor) return [];
  return cellsAlong(ship.anchor, ship.orientation, ship.length);
}

export function isDestroyed(ship: Ship): boolean {
  return ship.status === "destroyed";
}
