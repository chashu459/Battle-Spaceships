import { isInBoard, type BattleConfig } from "./BattleConfig";
import type { Vec3 } from "./types";

/**
 * Area-weapon geometry. The standard weapon is a volumetric blast
 * (default 3x3x3) centered on the target coordinate, clipped at
 * battlefield boundaries, never wrapping.
 *
 * Targeting is unrestricted: any in-bounds coordinate is a valid
 * target, including contested space and the attacker's own
 * deployment zone. Deployment zones never restrict attacks.
 */
export function isValidTarget(config: BattleConfig, target: Vec3): boolean {
  return isInBoard(config, target);
}

function axisOffsets(size: number): number[] {
  const start = -Math.floor((size - 1) / 2);
  return Array.from({ length: size }, (_, i) => start + i);
}

/** Blast cells for a target, clipped to the battlefield. */
export function blastCells(config: BattleConfig, center: Vec3): Vec3[] {
  const cells: Vec3[] = [];
  for (const dx of axisOffsets(config.blast.width))
    for (const dy of axisOffsets(config.blast.height))
      for (const dz of axisOffsets(config.blast.depth)) {
        const cell = { x: center.x + dx, y: center.y + dy, z: center.z + dz };
        if (isInBoard(config, cell)) cells.push(cell);
      }
  return cells;
}

/** Cubic volume of the given radius around a center, clipped. */
export function radiusCells(
  config: BattleConfig,
  center: Vec3,
  radius: number,
): Vec3[] {
  const size = 2 * radius + 1;
  return blastCells(
    { ...config, blast: { width: size, height: size, depth: size } },
    center,
  );
}
