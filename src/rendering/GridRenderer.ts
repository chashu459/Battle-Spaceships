import * as THREE from "three";
import type { BattleConfig } from "../game/BattleConfig";
import { coordKey, type Axis, type Vec3 } from "../game/types";
import { CELL_SPACING, cellToWorld } from "./coordinates";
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
  private sliceAxis: Axis = "z";
  private sliceIndex: number | null = null;
  private slicePlane: THREE.Group | null = null;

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
    const tick = (text: string, pos: THREE.Vector3, color = "#a5f3fc") => {
      const label = makeLabel(text, color);
      label.scale.set(1.05, 0.4, 1);
      label.position.copy(pos);
      group.add(label);
    };
    // X ticks along the bottom-front edge, Y up the left-front edge,
    // Z along the bottom-left edge: a readable coordinate system.
    for (let x = 0; x < width; x++) {
      const pos = cellToWorld({ x, y: 0, z: depth - 1 }, this.config);
      tick(String(x), new THREE.Vector3(pos.x, pos.y - CELL_SPACING * 0.95, pos.z));
    }
    for (let y = 0; y < height; y++) {
      const pos = cellToWorld({ x: 0, y, z: depth - 1 }, this.config);
      tick(String(y), new THREE.Vector3(pos.x - CELL_SPACING * 0.95, pos.y, pos.z));
    }
    for (let z = 0; z < depth; z++) {
      const pos = cellToWorld({ x: 0, y: 0, z }, this.config);
      tick(
        String(z),
        new THREE.Vector3(
          pos.x - CELL_SPACING * 0.95,
          pos.y - CELL_SPACING * (0.95 + (z % 2) * 0.4),
          pos.z,
        ),
        "#5eead4",
      );
    }
    const axisTitle = (text: string, cell: Vec3, offset: THREE.Vector3) => {
      const label = makeLabel(text, "#a5f3fc");
      label.scale.set(1.1, 0.42, 1);
      label.position.copy(cellToWorld(cell, this.config)).add(offset);
      group.add(label);
    };
    axisTitle("X →", { x: width - 1, y: 0, z: depth - 1 }, new THREE.Vector3(1.2, -1.9, 0));
    axisTitle("Y ↑", { x: 0, y: height - 1, z: depth - 1 }, new THREE.Vector3(-1.9, 0.6, 0));
    axisTitle("Z ⤢", { x: 0, y: 0, z: 0 }, new THREE.Vector3(-1.9, -1.9, 0));
    return group;
  }

  private layoutPickMesh(): void {
    this.cells.forEach((cell, i) => {
      const inSlice =
        this.sliceIndex === null || cell[this.sliceAxis] === this.sliceIndex;
      this.dummy.position.copy(cellToWorld(cell, this.config));
      this.dummy.scale.setScalar(inSlice ? CELL_SPACING : 0.0001);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.pickMesh.setMatrixAt(i, this.dummy.matrix);
    });
    this.pickMesh.instanceMatrix.needsUpdate = true;
  }

  setSlice(axis: Axis, index: number | null): void {
    if (axis === this.sliceAxis && index === this.sliceIndex) return;
    this.sliceAxis = axis;
    this.sliceIndex = index;
    this.layoutPickMesh();
    this.rebuildSlicePlane();
  }

  /** Translucent plane + border marking the active slice layer. */
  private rebuildSlicePlane(): void {
    if (this.slicePlane) {
      this.group.remove(this.slicePlane);
      this.slicePlane = null;
    }
    if (this.sliceIndex === null) return;
    const { width, height, depth } = this.config.board;
    const dims = { x: width, y: height, z: depth };
    const size = new THREE.Vector3(
      dims.x * CELL_SPACING,
      dims.y * CELL_SPACING,
      dims.z * CELL_SPACING,
    );
    size[this.sliceAxis] = CELL_SPACING;
    const centerCell: Vec3 = {
      x: (width - 1) / 2,
      y: (height - 1) / 2,
      z: (depth - 1) / 2,
    };
    centerCell[this.sliceAxis] = this.sliceIndex;
    const center = cellToWorld(centerCell, this.config);
    const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
    const plane = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color: COLORS.gridBright,
        transparent: true,
        opacity: 0.05,
        depthWrite: false,
      }),
    );
    plane.position.copy(center);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry),
      new THREE.LineBasicMaterial({
        color: COLORS.gridBright,
        transparent: true,
        opacity: 0.85,
      }),
    );
    edges.position.copy(center);

    // Highlighted aiming grid: lines along the two selected plane
    // axes at every coordinate, so the locked aiming plane reads as
    // a graph-paper grid. Aiming picks only cells in this plane.
    const planeAxes = (["x", "y", "z"] as Axis[]).filter(
      (axis) => axis !== this.sliceAxis,
    );
    const [axisA, axisB] = planeAxes as [Axis, Axis];
    const linePositions: number[] = [];
    const cellAt = (a: number, b: number): Vec3 => {
      const cell: Vec3 = { x: 0, y: 0, z: 0 };
      cell[this.sliceAxis] = this.sliceIndex as number;
      cell[axisA] = a;
      cell[axisB] = b;
      return cell;
    };
    for (let a = 0; a < dims[axisA]; a++) {
      const from = cellToWorld(cellAt(a, 0), this.config);
      const to = cellToWorld(cellAt(a, dims[axisB] - 1), this.config);
      linePositions.push(from.x, from.y, from.z, to.x, to.y, to.z);
    }
    for (let b = 0; b < dims[axisB]; b++) {
      const from = cellToWorld(cellAt(0, b), this.config);
      const to = cellToWorld(cellAt(dims[axisA] - 1, b), this.config);
      linePositions.push(from.x, from.y, from.z, to.x, to.y, to.z);
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(linePositions, 3),
    );
    const aimingGrid = new THREE.LineSegments(
      gridGeo,
      new THREE.LineBasicMaterial({
        color: COLORS.selected,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      }),
    );
    this.slicePlane = new THREE.Group();
    this.slicePlane.add(plane, edges, aimingGrid);
    this.group.add(this.slicePlane);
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
      const dimmed =
        this.sliceIndex !== null && cell[this.sliceAxis] !== this.sliceIndex;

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
