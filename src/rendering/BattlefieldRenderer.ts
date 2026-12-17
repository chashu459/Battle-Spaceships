import * as THREE from "three";
import { shipCells } from "../game/Ship";
import {
  coordKey,
  opponentOf,
  sameCoord,
  type GameState,
  type PlayerId,
  type Ship,
  type Vec3,
} from "../game/types";
import { GridRenderer } from "./GridRenderer";
import { COLORS, glowMaterial } from "./Materials";
import { createShipModel, type ShipPalette } from "./ShipRenderer";

const MARKER_MATERIALS = {
  unexplored: glowMaterial(COLORS.gridBright, 0.35),
  miss: glowMaterial(COLORS.miss, 0.55),
  hit: glowMaterial(COLORS.hit, 0.95),
  sunk: glowMaterial(COLORS.sunk, 0.9),
};

export interface BattlefieldPresentation {
  /** Whose board is shown. Enemy ships stay hidden until destroyed. */
  owner: PlayerId;
  /** Isolated depth layer, or null for the full volume. */
  depth: number | null;
  hovered: Vec3 | null;
  selected: Vec3 | null;
  /** Deployment preview cells + validity (empty/null when not placing). */
  previewCells: readonly Vec3[];
  previewValid: boolean | null;
  /** Ghost ship for the deployment preview, if a ship is selected. */
  previewShip: Ship | null;
}

/**
 * Renders one battlefield from authoritative state + presentation
 * state. Contains no game rules: it only reads state. When showing
 * the enemy sector it draws only discovered information (miss/hit/
 * sunk markers and destroyed ship wrecks), never live enemy ships.
 */
export class BattlefieldRenderer {
  readonly group = new THREE.Group();
  private readonly grid = new GridRenderer();
  private shipsGroup = new THREE.Group();
  private shipSignature = "";

  constructor() {
    this.group.add(this.grid.group, this.shipsGroup);
  }

  pickTargets(depth: number | null): THREE.Object3D[] {
    return this.grid.pickTargets(depth);
  }

  sync(state: GameState, view: BattlefieldPresentation): void {
    this.grid.setActiveDepth(view.depth);
    this.syncShips(state, view);
    this.syncCells(state, view);
  }

  private visibleShips(
    state: GameState,
    view: BattlefieldPresentation,
  ): Array<{ ship: Ship; palette: ShipPalette }> {
    const fleet = state.players[view.owner].fleet;
    if (view.owner === "human") {
      return fleet
        .filter((s) => s.anchor !== null)
        .map((ship) => ({ ship, palette: "friendly" as const }));
    }
    // Enemy sector: only destroyed ships are revealed, as wrecks.
    return fleet
      .filter((s) => s.status === "destroyed")
      .map((ship) => ({ ship, palette: "enemy" as const }));
  }

  private syncShips(state: GameState, view: BattlefieldPresentation): void {
    const visible = this.visibleShips(state, view);
    const preview = view.previewShip;
    const signature = JSON.stringify([
      view.owner,
      visible.map(({ ship }) => [ship.id, ship.anchor, ship.orientation, ship.status]),
      preview
        ? [preview.id, preview.anchor, preview.orientation, view.previewValid]
        : null,
    ]);
    if (signature === this.shipSignature) return;
    this.shipSignature = signature;

    this.group.remove(this.shipsGroup);
    this.shipsGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
        obj.geometry.dispose();
        (obj.material as THREE.Material).dispose();
      }
    });
    this.shipsGroup = new THREE.Group();
    for (const { ship, palette } of visible) {
      this.shipsGroup.add(createShipModel(ship, palette));
    }
    if (preview && preview.anchor) {
      const ghost = createShipModel(
        preview,
        view.previewValid ? "preview-valid" : "preview-invalid",
      );
      ghost.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          const mat = obj.material as THREE.Material & { opacity: number };
          mat.transparent = true;
          mat.opacity = Math.min(mat.opacity, 0.55);
        }
      });
      this.shipsGroup.add(ghost);
    }
    this.group.add(this.shipsGroup);
  }

  private syncCells(state: GameState, view: BattlefieldPresentation): void {
    // Shots fired AT this board by the opponent.
    const incoming = state.players[opponentOf(view.owner)].shotsFired;
    const previewKeys = new Set(view.previewCells.map(coordKey));
    const friendlyShipCells = new Set<string>();
    if (view.owner === "human") {
      for (const ship of state.players.human.fleet) {
        for (const cell of shipCells(ship)) friendlyShipCells.add(coordKey(cell));
      }
    }

    for (const visual of this.grid.cells.values()) {
      const { coord, fill, marker } = visual;
      const key = coordKey(coord);
      const known = incoming[key];
      const isHovered = view.hovered !== null && sameCoord(view.hovered, coord);
      const isSelected = view.selected !== null && sameCoord(view.selected, coord);
      const inPreview = previewKeys.has(key);

      // Marker: miss / hit / sunk.
      if (known === "miss") {
        marker.visible = true;
        marker.material = MARKER_MATERIALS.miss;
        marker.scale.setScalar(0.55);
      } else if (known === "hit") {
        marker.visible = true;
        marker.material = MARKER_MATERIALS.hit;
        marker.scale.setScalar(1);
      } else if (known === "sunk") {
        marker.visible = true;
        marker.material = MARKER_MATERIALS.sunk;
        marker.scale.setScalar(0.85);
      } else {
        // Faint center dot so individual cells stay identifiable
        // inside the wireframe volume.
        marker.visible = true;
        marker.material = MARKER_MATERIALS.unexplored;
        marker.scale.setScalar(0.2);
      }

      // Fill: selection/hover/preview take precedence over knowledge.
      const fillMat = fill.material as THREE.MeshBasicMaterial;
      if (isSelected) {
        fill.visible = true;
        fillMat.color.setHex(COLORS.selected);
        fillMat.opacity = 0.38;
      } else if (inPreview) {
        fill.visible = true;
        fillMat.color.setHex(view.previewValid ? COLORS.valid : COLORS.invalid);
        fillMat.opacity = 0.32;
      } else if (isHovered) {
        fill.visible = true;
        fillMat.color.setHex(COLORS.gridBright);
        fillMat.opacity = 0.28;
      } else if (known === "hit") {
        fill.visible = true;
        fillMat.color.setHex(COLORS.hit);
        fillMat.opacity = 0.3;
      } else if (known === "sunk") {
        fill.visible = true;
        fillMat.color.setHex(COLORS.sunk);
        fillMat.opacity = 0.22;
      } else if (known === "miss") {
        fill.visible = true;
        fillMat.color.setHex(COLORS.miss);
        fillMat.opacity = 0.1;
      } else if (friendlyShipCells.has(key)) {
        fill.visible = true;
        fillMat.color.setHex(COLORS.friendly);
        fillMat.opacity = 0.07;
      } else {
        fill.visible = false;
      }
    }
  }

  /** Gentle pulse/rotation on hit markers. */
  update(timeMs: number): void {
    const t = timeMs / 1000;
    for (const { marker } of this.grid.cells.values()) {
      if (!marker.visible) continue;
      marker.rotation.y = t * 1.6;
      marker.rotation.x = t * 0.9;
    }
  }
}
