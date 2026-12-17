import * as THREE from "three";
import { BOARD } from "../game/GameConfig";
import type { Vec3 } from "../game/types";

/**
 * Logical -> world mapping (see HANDOFF.md):
 *   world = ((x - 3.5) * s, (y - 3.5) * s, (z - 1.5) * s)
 * Default camera at +z, so z=3 is the front layer, z=0 the back.
 */
export const CELL_SPACING = 1.15;

export function cellToWorld(c: Vec3): THREE.Vector3 {
  return new THREE.Vector3(
    (c.x - (BOARD.width - 1) / 2) * CELL_SPACING,
    (c.y - (BOARD.height - 1) / 2) * CELL_SPACING,
    (c.z - (BOARD.depth - 1) / 2) * CELL_SPACING,
  );
}

export function formatCoord(c: Vec3 | null): string {
  if (!c) return "—";
  return `X${c.x} · Y${c.y} · Z${c.z}`;
}

export const LAYER_LABELS = ["Z0 · back", "Z1", "Z2", "Z3 · front"] as const;
