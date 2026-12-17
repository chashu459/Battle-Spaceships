import * as THREE from "three";
import type { BattleConfig } from "../game/BattleConfig";
import type { VisibleShip } from "../game/PlayerKnowledge";
import type { Vec3 } from "../game/types";
import { CELL_SPACING, cellToWorld } from "./coordinates";
import { COLORS, glowMaterial, hullMaterial } from "./Materials";

export type ShipPalette = "friendly" | "preview-valid" | "preview-invalid";

/**
 * Footprint ship rendering: one hull segment per occupied cell
 * (works for linear, 2-D, 3-D, and irregular footprints), a glowing
 * pivot/engine node at the pivot cell, damaged cells darkened with
 * red emissive, destroyed ships as dark wreckage.
 */
export function buildShipGroup(
  ship: VisibleShip,
  config: BattleConfig,
  palette: ShipPalette = "friendly",
  selected = false,
): THREE.Group {
  const group = new THREE.Group();
  if (!ship.position) return group;

  const damaged = new Set(ship.damagedCells.map((c) => `${c.x},${c.y},${c.z}`));
  const isPreview = palette !== "friendly";
  const previewColor = palette === "preview-valid" ? COLORS.valid : COLORS.invalid;

  for (const cell of ship.cells) {
    const isDamaged = damaged.has(`${cell.x},${cell.y},${cell.z}`);
    const material = isPreview
      ? new THREE.MeshBasicMaterial({
          color: previewColor,
          transparent: true,
          opacity: 0.4,
          depthWrite: false,
        })
      : hullMaterial(
          ship.destroyed ? 0x1f2937 : isDamaged ? 0x3f1d1d : COLORS.friendlyHull,
          ship.destroyed
            ? 0x7f1d1d
            : isDamaged
              ? COLORS.hit
              : COLORS.friendly,
          ship.destroyed ? 0.25 : isDamaged ? 0.55 : selected ? 0.38 : 0.22,
        );
    const segment = new THREE.Mesh(
      new THREE.BoxGeometry(
        CELL_SPACING * 0.78,
        CELL_SPACING * 0.52,
        CELL_SPACING * 0.62,
      ),
      material,
    );
    segment.position.copy(cellToWorld(cell, config));
    group.add(segment);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(segment.geometry),
      new THREE.LineBasicMaterial({
        color: isPreview ? previewColor : selected ? COLORS.selected : COLORS.friendly,
        transparent: true,
        opacity: isPreview ? 0.8 : 0.55,
      }),
    );
    edges.position.copy(segment.position);
    group.add(edges);
  }

  // Pivot / main engine: glowing core + ring, distinct from hull cells.
  if (ship.pivotCell) {
    const pivotPos = cellToWorld(ship.pivotCell, config);
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(CELL_SPACING * 0.27, 16, 12),
      glowMaterial(
        isPreview ? previewColor : ship.destroyed ? COLORS.sunk : 0x67e8f9,
        0.95,
      ),
    );
    core.position.copy(pivotPos);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(CELL_SPACING * 0.34, 0.025, 8, 32),
      glowMaterial(isPreview ? previewColor : COLORS.friendly, 0.8),
    );
    ring.position.copy(pivotPos);
    ring.rotation.x = Math.PI / 2.6;
    group.add(core, ring);
  }
  return group;
}

export function disposeGroup(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      obj.geometry.dispose();
      const material = obj.material as THREE.Material | THREE.Material[];
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material.dispose();
    }
  });
}

export type { Vec3 };
