import * as THREE from "three";
import type { BattleConfig } from "../game/BattleConfig";
import type { VisibleShip, VisibleState } from "../game/PlayerKnowledge";
import { coordKey, type Axis, type Vec3 } from "../game/types";
import { CELL_SPACING, cellToWorld } from "./coordinates";
import { GridRenderer, type CellVisual } from "./GridRenderer";
import { COLORS } from "./Materials";
import { buildShipGroup, disposeGroup, type ShipPalette } from "./ShipRenderer";

export interface BattlefieldPresentation {
  planes: Array<{ axis: Axis; value: number | null }>;
  hovered: Vec3 | null;
  selected: Vec3 | null;
  selectedShipId: string | null;
  /** Deployment preview footprint cells + validity. */
  previewCells: Vec3[];
  previewValid: boolean;
  previewShip: VisibleShip | null;
  /** Blast volume preview (planning) + friendly cells caught in it. */
  blastCells: Vec3[];
  friendlyWarningCells: Vec3[];
  /** Committed own attack orders to draw as target markers. */
  orderTargets: Array<{ shipId: string; target: Vec3 }>;
}

export const EMPTY_PRESENTATION: BattlefieldPresentation = {
  planes: [],
  hovered: null,
  selected: null,
  selectedShipId: null,
  previewCells: [],
  previewValid: true,
  previewShip: null,
  blastCells: [],
  friendlyWarningCells: [],
  orderTargets: [],
};

const color = (hex: number) => new THREE.Color(hex);

/**
 * Renders the shared battlefield from the human player's
 * VisibleState ONLY: own ships in full, discovered hit/miss/wreck
 * knowledge, zone volumes. Enemy ship positions are never present
 * in the input, so they cannot leak through rendering.
 */
export class BattlefieldRenderer {
  readonly group = new THREE.Group();
  private readonly config: BattleConfig;
  private readonly grid: GridRenderer;
  private shipGroup = new THREE.Group();
  private overlayGroup = new THREE.Group();
  private shipSignature = "";

  constructor(config: BattleConfig) {
    this.config = config;
    this.grid = new GridRenderer(config);
    this.group.add(this.grid.group, this.shipGroup, this.overlayGroup);
  }

  pickTargets(): THREE.Object3D[] {
    return this.grid.pickTargets();
  }

  cellAtInstance(instanceId: number): Vec3 | null {
    return this.grid.cellAtInstance(instanceId);
  }

  sync(view: VisibleState, presentation: BattlefieldPresentation): void {
    this.grid.setPlanes(presentation.planes);
    this.syncCells(view, presentation);
    this.syncShips(view, presentation);
    this.syncOverlays(view, presentation);
  }

  private syncCells(
    view: VisibleState,
    presentation: BattlefieldPresentation,
  ): void {
    const visuals = new Map<string, CellVisual>();
    const set = (
      cell: Vec3,
      fill: number,
      fillScale: number,
      marker: number | null,
      markerScale = 1,
    ) => {
      visuals.set(coordKey(cell), {
        fill: color(fill),
        fillScale,
        marker: marker === null ? null : color(marker),
        markerScale,
      });
    };

    // Knowledge markers: persistent hit / miss / wreck.
    for (const [key, knowledge] of Object.entries(view.knowledge)) {
      const [x, y, z] = key.split(",").map(Number);
      const cell = { x: x!, y: y!, z: z! };
      if (knowledge === "hit") set(cell, COLORS.hit, 0.55, COLORS.hit, 1.15);
      else if (knowledge === "wreck") set(cell, COLORS.sunk, 0.7, COLORS.sunk, 1.5);
      else set(cell, COLORS.miss, 0.22, COLORS.miss, 0.45);
    }

    // Base layer over the ENTIRE grid: faint dot per unexplored
    // cell (enemy zone slightly stronger), and when a slice layer
    // is active every cell in that layer gets a visible fill so the
    // layer reads across your zone, contested space, and enemy zone.
    const enemyZone = this.config.deploymentZones.ai;
    const { width, height, depth } = this.config.board;
    for (let x = 0; x < width; x++)
      for (let y = 0; y < height; y++)
        for (let z = 0; z < depth; z++) {
          const cell = { x, y, z };
          if (visuals.has(coordKey(cell))) continue;
          const activePlanes = presentation.planes.filter(
            (plane) => plane.value !== null,
          );
          const planeHits = activePlanes.filter(
            (plane) => cell[plane.axis] === plane.value,
          ).length;
          const inEnemy =
            x >= enemyZone.min.x &&
            x <= enemyZone.max.x &&
            y >= enemyZone.min.y &&
            y <= enemyZone.max.y;
          if (activePlanes.length >= 2 && planeHits === activePlanes.length) {
            // Intersection line cells: strongest highlight.
            set(cell, COLORS.selected, 0.55, COLORS.selected, 0.8);
          } else if (planeHits === 1) {
            set(cell, COLORS.gridBright, 0.3, COLORS.gridBright, 0.3);
          } else if (inEnemy) {
            set(cell, COLORS.enemy, 0.1, COLORS.enemy, 0.28);
          } else {
            set(cell, COLORS.grid, 0.08, COLORS.grid, 0.2);
          }
        }

    // Own ship cells tint.
    for (const ship of view.ownShips) {
      for (const cell of ship.cells) {
        if (!visuals.has(coordKey(cell))) {
          set(cell, COLORS.friendly, 0.3, null);
        }
      }
    }

    // Blast preview volume, then friendly-fire warnings on top.
    for (const cell of presentation.blastCells) {
      set(cell, COLORS.hit, 0.85, COLORS.hit, 0.7);
    }
    for (const cell of presentation.friendlyWarningCells) {
      set(cell, COLORS.invalid, 1, COLORS.invalid, 1.4);
    }

    // Deployment preview.
    for (const cell of presentation.previewCells) {
      set(
        cell,
        presentation.previewValid ? COLORS.valid : COLORS.invalid,
        0.9,
        presentation.previewValid ? COLORS.valid : COLORS.invalid,
        0.8,
      );
    }

    if (presentation.hovered) {
      const existing = visuals.get(coordKey(presentation.hovered));
      set(
        presentation.hovered,
        COLORS.gridBright,
        0.95,
        existing?.marker ? COLORS.gridBright : COLORS.gridBright,
        0.9,
      );
    }
    if (presentation.selected) {
      set(presentation.selected, COLORS.selected, 1, COLORS.selected, 1.2);
    }

    this.grid.applyVisuals(visuals);
  }

  private syncShips(
    view: VisibleState,
    presentation: BattlefieldPresentation,
  ): void {
    const signature = JSON.stringify([
      view.ownShips.map((s) => [
        s.id,
        s.position,
        s.orientation,
        s.damagedCells,
        s.destroyed,
      ]),
      presentation.selectedShipId,
      presentation.previewShip
        ? [
            presentation.previewShip.id,
            presentation.previewShip.position,
            presentation.previewShip.orientation,
            presentation.previewValid,
          ]
        : null,
    ]);
    if (signature === this.shipSignature) return;
    this.shipSignature = signature;

    this.group.remove(this.shipGroup);
    disposeGroup(this.shipGroup);
    this.shipGroup = new THREE.Group();
    for (const ship of view.ownShips) {
      this.shipGroup.add(
        buildShipGroup(
          ship,
          this.config,
          "friendly",
          ship.id === presentation.selectedShipId,
        ),
      );
    }
    if (presentation.previewShip) {
      const palette: ShipPalette = presentation.previewValid
        ? "preview-valid"
        : "preview-invalid";
      this.shipGroup.add(buildShipGroup(presentation.previewShip, this.config, palette));
    }
    this.group.add(this.shipGroup);
  }

  private syncOverlays(
    view: VisibleState,
    presentation: BattlefieldPresentation,
  ): void {
    this.group.remove(this.overlayGroup);
    disposeGroup(this.overlayGroup);
    this.overlayGroup = new THREE.Group();

    // Blast volume boundary box.
    if (presentation.blastCells.length > 0) {
      const points = presentation.blastCells.map((c) => cellToWorld(c, this.config));
      const box = new THREE.Box3();
      for (const p of points) box.expandByPoint(p);
      box.expandByScalar(CELL_SPACING / 2);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry),
        new THREE.LineBasicMaterial({
          color: COLORS.hit,
          transparent: true,
          opacity: 0.95,
        }),
      );
      edges.position.copy(center);
      this.overlayGroup.add(edges);
    }

    // Order target markers + lines from firing ship pivots.
    for (const order of presentation.orderTargets) {
      const ship = view.ownShips.find((s) => s.id === order.shipId);
      const targetPos = cellToWorld(order.target, this.config);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(CELL_SPACING * 0.42, 0.03, 8, 36),
        new THREE.MeshBasicMaterial({
          color: COLORS.selected,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
        }),
      );
      ring.position.copy(targetPos);
      ring.rotation.x = Math.PI / 2.4;
      this.overlayGroup.add(ring);
      if (ship?.pivotCell) {
        const from = cellToWorld(ship.pivotCell, this.config);
        const lineGeo = new THREE.BufferGeometry().setFromPoints([from, targetPos]);
        const line = new THREE.Line(
          lineGeo,
          new THREE.LineBasicMaterial({
            color: COLORS.selected,
            transparent: true,
            opacity: 0.35,
          }),
        );
        this.overlayGroup.add(line);
      }
    }
    this.group.add(this.overlayGroup);
  }

  update(now: number): void {
    this.grid.update(now);
  }
}
