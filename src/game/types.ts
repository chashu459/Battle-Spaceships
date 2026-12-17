/**
 * Core domain types. This module (and everything under src/game and
 * src/players) must never import Three.js or touch the DOM.
 *
 * Coordinate convention (logical space):
 *   x: 0..7, left -> right   (horizontal)
 *   y: 0..7, bottom -> top   (vertical)
 *   z: 0..3, back -> front   (depth; z=3 is nearest the default camera)
 *
 * A ship's anchor is its minimum end; it extends along the positive
 * direction of its orientation axis. Occupied cells are always derived
 * from anchor + orientation + length, never stored separately.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type Axis = "x" | "y" | "z";

export type PlayerId = "human" | "ai";

export type ShipType =
  | "carrier"
  | "battleship"
  | "cruiser"
  | "submarine"
  | "destroyer";

export type ShipStatus = "unplaced" | "deployed" | "destroyed";

export interface Ship {
  id: string;
  type: ShipType;
  owner: PlayerId;
  /** Minimum end of the ship; null while unplaced. */
  anchor: Vec3 | null;
  orientation: Axis;
  length: number;
  maxHealth: number;
  health: number;
  status: ShipStatus;
}

export type Phase = "deployment" | "battle" | "finished";

/** What an attacker has learned about one enemy cell. Absent = unknown. */
export type CellKnowledge = "miss" | "hit" | "sunk";

export type ShotOutcome = "miss" | "hit" | "sunk";

export interface ShotRecord {
  attacker: PlayerId;
  target: Vec3;
  outcome: ShotOutcome;
  /**
   * Revealed only when a ship is destroyed. A plain hit deliberately
   * does not identify the ship type (hidden-information rule).
   */
  sunkShipType: ShipType | null;
  /** 1-based count of individual turns taken so far, including this one. */
  turn: number;
}

export interface PlayerState {
  id: PlayerId;
  fleet: Ship[];
  /** This player's knowledge of the enemy board, keyed by coordKey(). */
  shotsFired: Record<string, CellKnowledge>;
}

/** Authoritative game state: actual positions, health, and knowledge. */
export interface GameState {
  phase: Phase;
  /** Whose turn it is during the battle phase. */
  turn: PlayerId;
  /** Number of individual turns completed. */
  turnsTaken: number;
  winner: PlayerId | null;
  players: Record<PlayerId, PlayerState>;
  log: ShotRecord[];
}

/**
 * Everything a player (human UI or AI) is allowed to know about the
 * enemy. This is the only enemy information an AI strategy receives,
 * which is what enforces the hidden-information restriction.
 */
export interface PlayerView {
  viewer: PlayerId;
  phase: Phase;
  turn: PlayerId;
  knowledge: Readonly<Record<string, CellKnowledge>>;
  /** Types of enemy ships this player has destroyed, in order. */
  sunkShipTypes: readonly ShipType[];
  /** Lengths of enemy ships not yet destroyed (public fleet composition). */
  remainingShipLengths: readonly number[];
}

/** Random source returning values in [0, 1). Injectable for tests/AI. */
export type Rng = () => number;

export function coordKey(c: Vec3): string {
  return `${c.x},${c.y},${c.z}`;
}

export function parseCoordKey(key: string): Vec3 {
  const [x, y, z] = key.split(",").map(Number);
  return { x: x ?? 0, y: y ?? 0, z: z ?? 0 };
}

export function sameCoord(a: Vec3, b: Vec3): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

export function opponentOf(player: PlayerId): PlayerId {
  return player === "human" ? "ai" : "human";
}

/** Cells from anchor extending `length` steps along +axis. May be OOB. */
export function cellsAlong(anchor: Vec3, axis: Axis, length: number): Vec3[] {
  const cells: Vec3[] = [];
  for (let i = 0; i < length; i++) {
    cells.push({
      x: anchor.x + (axis === "x" ? i : 0),
      y: anchor.y + (axis === "y" ? i : 0),
      z: anchor.z + (axis === "z" ? i : 0),
    });
  }
  return cells;
}
