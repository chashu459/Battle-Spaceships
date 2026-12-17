import type { ShipType, Vec3 } from "./types";

export const BOARD = {
  /** x extent */
  width: 8,
  /** y extent */
  height: 8,
  /** z extent */
  depth: 4,
} as const;

export const BOARD_CELL_COUNT = BOARD.width * BOARD.height * BOARD.depth; // 256

export interface ShipSpec {
  type: ShipType;
  length: number;
  label: string;
}

export const FLEET_SPECS: readonly ShipSpec[] = [
  { type: "carrier", length: 5, label: "Carrier" },
  { type: "battleship", length: 4, label: "Battleship" },
  { type: "cruiser", length: 3, label: "Cruiser" },
  { type: "submarine", length: 3, label: "Submarine" },
  { type: "destroyer", length: 2, label: "Destroyer" },
];

export function isInBounds(c: Vec3): boolean {
  return (
    Number.isInteger(c.x) &&
    Number.isInteger(c.y) &&
    Number.isInteger(c.z) &&
    c.x >= 0 &&
    c.x < BOARD.width &&
    c.y >= 0 &&
    c.y < BOARD.height &&
    c.z >= 0 &&
    c.z < BOARD.depth
  );
}

export function allCoords(): Vec3[] {
  const coords: Vec3[] = [];
  for (let x = 0; x < BOARD.width; x++)
    for (let y = 0; y < BOARD.height; y++)
      for (let z = 0; z < BOARD.depth; z++) coords.push({ x, y, z });
  return coords;
}

/** The 6 face-neighbors of a cell that lie inside the board. */
export function faceNeighbors(c: Vec3): Vec3[] {
  const deltas: Vec3[] = [
    { x: 1, y: 0, z: 0 },
    { x: -1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: -1, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: -1 },
  ];
  return deltas
    .map((d) => ({ x: c.x + d.x, y: c.y + d.y, z: c.z + d.z }))
    .filter(isInBounds);
}
