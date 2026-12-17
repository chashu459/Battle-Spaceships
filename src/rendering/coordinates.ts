import * as THREE from "three";
import {
  DEFAULT_BATTLE_CONFIG,
  type BattleConfig,
} from "../game/BattleConfig";
import type { Vec3 } from "../game/types";

/**
 * Logical -> world mapping, centered on the battlefield:
 *   world = ((x - (W-1)/2) * s, (y - (H-1)/2) * s, (z - (D-1)/2) * s)
 * Default camera at +z, so the highest z is the front layer.
 */
export const CELL_SPACING = 1.05;

export function cellToWorld(
  c: Vec3,
  config: BattleConfig = DEFAULT_BATTLE_CONFIG,
): THREE.Vector3 {
  return new THREE.Vector3(
    (c.x - (config.board.width - 1) / 2) * CELL_SPACING,
    (c.y - (config.board.height - 1) / 2) * CELL_SPACING,
    (c.z - (config.board.depth - 1) / 2) * CELL_SPACING,
  );
}

export function formatCoord(c: Vec3 | null): string {
  if (!c) return "—";
  return `X${c.x} · Y${c.y} · Z${c.z}`;
}

export function layerLabel(z: number, depth: number): string {
  if (z === 0) return "Z0 · back";
  if (z === depth - 1) return `Z${z} · front`;
  return `Z${z}`;
}
