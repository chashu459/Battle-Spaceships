import { FLEET_SPECS } from "./GameConfig";
import { createShip, shipCells } from "./Ship";
import { coordKey, type PlayerId, type Ship } from "./types";

export function createFleet(owner: PlayerId): Ship[] {
  return FLEET_SPECS.map((spec) => createShip(owner, spec));
}

export function findShip(fleet: readonly Ship[], shipId: string): Ship | null {
  return fleet.find((s) => s.id === shipId) ?? null;
}

/** Map of occupied coordKey -> ship, for placed ships only. */
export function occupiedCells(
  fleet: readonly Ship[],
  exceptShipId?: string,
): Map<string, Ship> {
  const map = new Map<string, Ship>();
  for (const ship of fleet) {
    if (ship.id === exceptShipId) continue;
    for (const cell of shipCells(ship)) map.set(coordKey(cell), ship);
  }
  return map;
}

export function allDeployed(fleet: readonly Ship[]): boolean {
  return fleet.every((s) => s.anchor !== null);
}

export function allDestroyed(fleet: readonly Ship[]): boolean {
  return fleet.length > 0 && fleet.every((s) => s.status === "destroyed");
}
