import * as THREE from "three";
import type { BattleConfig } from "../game/BattleConfig";
import { coordKey, type Vec3 } from "../game/types";
import { CELL_SPACING, cellToWorld, layerLabel } from "./coordinates";
import { COLORS, makeLabel } from "./Materials";

/**
 * The shared battlefield volume: holographic cell grid (one
 * LineSegments), per-cell translucent fills and markers
 * (InstancedMesh with per-instance color/scale), deployment-zone
 * volumes, layer labels, and invisible pick boxes.
 *
 * Cell visual state is supplied by BattlefieldRenderer as a color +
 * marker per cell; this class owns geometry only, no game rules.
 */
export interface CellVisual {
  fill: THREE.Color;
  fillScale: number;
  marker: THREE.Color | null;
  markerScale: number;
}

export class GridRenderer {
  readonly group = new THREE.Group();
  private readonly config: BattleConfig;
  private readonly cells: Vec3[] = [];
  private readonly fills: THREE.InstancedMesh;
  private readonly markers: THREE.InstancedMesh;
  private readonly pickMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private depth: number | null = null;

  constructor(config: BattleConfig) {
    this.config = config;
    const { width, height, depth } = config.board;
    for (let x = 0; x < width; x++)
      for (let y = 0; y < height; y++)
        for (let z = 0; z < depth; z++) this.cells.push({ x, y, z });
    const count = this.cells.length;

    this.group.add(this.buildGridLines());
    this.group.add(this.buildZoneVolumes());
    this.group.add(this.buildLabels());

    this.fills = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.92, 0.92, 0.92),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      }),
      count,
    );
    this.markers = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.16),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      }),
      count,
    );
    this.pickMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
        colorWrite: false,
      }),
      count,
    );
    this.group.add(this.fills, this.markers, this.pickMesh);
    this.layoutPickMesh();
  }

  private buildGridLines(): THREE.LineSegments {
    const positions: number[] = [];
    const half = CELL_SPACING / 2;
    const corners: Array<[number, number, number]> = [];
    for (const dx of [-half, half])
      for (const dy of [-half, half])
        for (const dz of [-half, half]) corners.push([dx, dy, dz]);
    const edges: Array<[number, number]> = [
      [0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3],
      [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7],
    ];
    for (const cell of this.cells) {
      const center = cellToWorld(cell, this.config);
      for (const [a, b] of edges) {
        positions.push(
          center.x + corners[a]![0], center.y + corners[a]![1], center.z + corners[a]![2],
          center.x + corners[b]![0], center.y + corners[b]![1], center.z + corners[b]![2],
        );
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    return new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({
        color: COLORS.grid,
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
      }),
    );
  }

  private buildZoneVolumes(): THREE.Group {
    const group = new THREE.Group();
    const zones: Array<[keyof BattleConfig["deploymentZones"], number]> = [
      ["human", COLORS.friendly],
      ["ai", COLORS.enemy],
    ];
    for (const [owner, color] of zones) {
      const zone = this.config.deploymentZones[owner];
      const min = cellToWorld(zone.min, this.config);
      const max = cellToWorld(zone.max, this.config);
      const size = max.clone().sub(min).addScalar(CELL_SPACING);
      const center = min.clone().add(max).multiplyScalar(0.5);
      const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
      const box = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.045,
          depthWrite: false,
          side: THREE.BackSide,
        }),
      );
      box.position.copy(center);
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.5 }),
      );
      edges.position.copy(center);
      const label = makeLabel(
        owner === "human" ? "YOUR ZONE" : "ENEMY ZONE",
        owner === "human" ? "#7dd3fc" : "#fda4af",
      );
      label.position.set(center.x, max.y + CELL_SPACING * 1.1, center.z);
      label.scale.set(2.6, 0.8, 1);
      group.add(box, edges, label);
    }
    return group;
  }

  private buildLabels(): THREE.Group {
    const group = new THREE.Group();
    const { width, height, depth } = this.config.board;
    for (let z = 0; z < depth; z++) {
      const label = makeLabel(layerLabel(z, depth));
      const pos = cellToWorld({ x: 0, y: 0, z }, this.config);
      label.position.set(
        pos.x - CELL_SPACING * 1.3,
        pos.y - CELL_SPACING * (0.6 + (z % 2) * 0.55),
        pos.z,
      );
      group.add(label);
    }
    const xLabel = makeLabel("X →");
    const xPos = cellToWorld({ x: width - 1, y: 0, z: depth - 1 }, this.config);
    xLabel.position.set(xPos.x, xPos.y - CELL_SPACING * 1.2, xPos.z);
    const yLabel = makeLabel("Y ↑");
    const yPos = cellToWorld({ x: 0, y: height - 1, z: depth - 1 }, this.config);
    yLabel.position.set(yPos.x - CELL_SPACING * 1.2, yPos.y, yPos.z);
    group.add(xLabel, yLabel);
    return group;
  }

  private layoutPickMesh(): void {
    this.cells.forEach((cell, i) => {
      const inDepth = this.depth === null || cell.z === this.depth;
      this.dummy.position.copy(cellToWorld(cell, this.config));
      this.dummy.scale.setScalar(inDepth ? CELL_SPACING : 0.0001);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.pickMesh.setMatrixAt(i, this.dummy.matrix);
    });
    this.pickMesh.instanceMatrix.needsUpdate = true;
  }

  setDepth(depth: number | null): void {
    if (depth === this.depth) return;
    this.depth = depth;
    this.layoutPickMesh();
  }

  pickTargets(): THREE.Object3D[] {
    return [this.pickMesh];
  }

  cellAtInstance(instanceId: number): Vec3 | null {
    return this.cells[instanceId] ?? null;
  }

  /** Apply per-cell visuals; cells absent from the map are cleared. */
  applyVisuals(visuals: Map<string, CellVisual>): void {
    this.cells.forEach((cell, i) => {
      const visual = visuals.get(coordKey(cell));
      const center = cellToWorld(cell, this.config);
      const dimmed = this.depth !== null && cell.z !== this.depth;

      this.dummy.position.copy(center);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(
        visual ? visual.fillScale * CELL_SPACING * (dimmed ? 0.35 : 1) : 0.0001,
      );
      this.dummy.updateMatrix();
      this.fills.setMatrixAt(i, this.dummy.matrix);
      if (visual) this.fills.setColorAt(i, visual.fill);

      this.dummy.scale.setScalar(
        visual?.marker && !dimmed ? visual.markerScale : 0.0001,
      );
      this.dummy.updateMatrix();
      this.markers.setMatrixAt(i, this.dummy.matrix);
      if (visual?.marker) this.markers.setColorAt(i, visual.marker);
    });
    this.fills.instanceMatrix.needsUpdate = true;
    this.markers.instanceMatrix.needsUpdate = true;
    if (this.fills.instanceColor) this.fills.instanceColor.needsUpdate = true;
    if (this.markers.instanceColor) this.markers.instanceColor.needsUpdate = true;
  }

  update(now: number): void {
    (this.markers.material as THREE.MeshBasicMaterial).opacity =
      0.82 + Math.sin(now / 380) * 0.13;
  }
}
