import * as THREE from "three";
import { BOARD, allCoords } from "../game/GameConfig";
import { coordKey, type Vec3 } from "../game/types";
import { CELL_SPACING, LAYER_LABELS, cellToWorld } from "./coordinates";
import { COLORS, LAYER_COLORS, glowMaterial, lineMaterial, makeLabel } from "./Materials";

export interface CellVisual {
  coord: Vec3;
  hitBox: THREE.Mesh;
  edges: THREE.LineSegments;
  fill: THREE.Mesh;
  marker: THREE.Mesh;
}

/**
 * The volumetric holographic grid: one wireframe cell + fill + marker
 * per coordinate, translucent depth-layer planes with labels, and an
 * outer bounding box. Visual state is applied by BattlefieldRenderer.
 */
export class GridRenderer {
  readonly group = new THREE.Group();
  readonly cells = new Map<string, CellVisual>();
  private layerPlanes: THREE.Mesh[] = [];
  private layerBorders: THREE.LineSegments[] = [];

  constructor() {
    const cellSize = CELL_SPACING * 0.92;
    const edgesGeo = new THREE.EdgesGeometry(
      new THREE.BoxGeometry(cellSize, cellSize, cellSize),
    );
    const fillGeo = new THREE.BoxGeometry(cellSize * 0.94, cellSize * 0.94, cellSize * 0.94);
    const hitGeo = new THREE.BoxGeometry(CELL_SPACING, CELL_SPACING, CELL_SPACING);
    const markerGeo = new THREE.OctahedronGeometry(0.21);
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });

    for (const coord of allCoords()) {
      const pos = cellToWorld(coord);
      const edges = new THREE.LineSegments(
        edgesGeo,
        lineMaterial(LAYER_COLORS[coord.z]!, 0.15),
      );
      edges.position.copy(pos);

      const fill = new THREE.Mesh(fillGeo, glowMaterial(COLORS.gridBright, 0));
      fill.position.copy(pos);
      fill.visible = false;

      const marker = new THREE.Mesh(markerGeo, glowMaterial(COLORS.miss, 0.9));
      marker.position.copy(pos);
      marker.visible = false;

      const hitBox = new THREE.Mesh(hitGeo, hitMat);
      hitBox.position.copy(pos);
      hitBox.userData.coord = coord;

      this.group.add(edges, fill, marker, hitBox);
      this.cells.set(coordKey(coord), { coord, hitBox, edges, fill, marker });
    }

    // Depth-layer planes + labels.
    const planeW = BOARD.width * CELL_SPACING;
    const planeH = BOARD.height * CELL_SPACING;
    for (let z = 0; z < BOARD.depth; z++) {
      const zPos = cellToWorld({ x: 0, y: 0, z }).z;
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(planeW, planeH),
        glowMaterial(LAYER_COLORS[z]!, 0.02),
      );
      plane.position.z = zPos;
      this.group.add(plane);
      this.layerPlanes.push(plane);

      const border = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.PlaneGeometry(planeW, planeH)),
        lineMaterial(LAYER_COLORS[z]!, 0.35),
      );
      border.position.z = zPos;
      this.group.add(border);
      this.layerBorders.push(border);

      const label = makeLabel(LAYER_LABELS[z]!, "#a5f3fc");
      label.position.set(-planeW / 2 - 0.85, planeH / 2 - 0.3 - z * 0.62, zPos);
      this.group.add(label);
    }

    // Outer bounding volume.
    const outer = new THREE.LineSegments(
      new THREE.EdgesGeometry(
        new THREE.BoxGeometry(
          BOARD.width * CELL_SPACING,
          BOARD.height * CELL_SPACING,
          BOARD.depth * CELL_SPACING,
        ),
      ),
      lineMaterial(COLORS.gridBright, 0.55),
    );
    this.group.add(outer);

    const xLabel = makeLabel("X →");
    xLabel.position.set(planeW / 2 + 0.4, -planeH / 2 - 0.45, 0);
    const yLabel = makeLabel("Y ↑");
    yLabel.position.set(-planeW / 2 - 0.75, planeH / 2 + 0.45, 0);
    this.group.add(xLabel, yLabel);
  }

  /** Emphasize one depth layer (or all when depth is null). */
  setActiveDepth(depth: number | null): void {
    for (const { coord, edges } of this.cells.values()) {
      const mat = edges.material as THREE.LineBasicMaterial;
      if (depth === null) mat.opacity = 0.15;
      else mat.opacity = coord.z === depth ? 0.8 : 0.035;
    }
    this.layerPlanes.forEach((plane, z) => {
      const mat = plane.material as THREE.MeshBasicMaterial;
      mat.opacity = depth === null ? 0.02 : z === depth ? 0.085 : 0.006;
    });
    this.layerBorders.forEach((border, z) => {
      const mat = border.material as THREE.LineBasicMaterial;
      mat.opacity = depth === null ? 0.35 : z === depth ? 0.9 : 0.1;
    });
  }

  /** Pickable hit boxes, restricted to the active layer when isolated. */
  pickTargets(depth: number | null): THREE.Object3D[] {
    const targets: THREE.Object3D[] = [];
    for (const { coord, hitBox } of this.cells.values()) {
      if (depth === null || coord.z === depth) targets.push(hitBox);
    }
    return targets;
  }
}
