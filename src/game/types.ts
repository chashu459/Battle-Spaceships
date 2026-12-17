/**
 * Core domain types. This module (and everything under src/game and
 * src/players) must never import Three.js or touch the DOM.
 *
 * Coordinate convention (logical space, shared battlefield):
 *   x: left -> right   (human zone low x, AI zone high x)
 *   y: bottom -> top   (vertical)
 *   z: back -> front   (depth; highest z nearest the default camera)
 * Board dimensions come from BattleConfig (default 16x16x7).
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type Axis = "x" | "y" | "z";

export type PlayerId = "human" | "ai";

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
