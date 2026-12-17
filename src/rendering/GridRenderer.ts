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
  private planes: Array<{ axis: Axis; value: number | null }> = [];
  private planeGroup: THREE.Group | null = null;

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
      const size = max
        .clone()
        .sub(min)
        .set(Math.abs(max.x - min.x), Math.abs(max.y - min.y), Math.abs(max.z - min.z))
        .addScalar(CELL_SPACING);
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
    // X ticks left->right along the bottom-front edge, Y ticks
    // going away from the player along the left-bottom edge, Z
    // ticks up the left-front edge.
    for (let x = 0; x < width; x++) {
      const pos = cellToWorld({ x, y: 0, z: 0 }, this.config);
      tick(String(x), new THREE.Vector3(pos.x, pos.y - CELL_SPACING * 0.95, pos.z), "#fca5a5");
    }
    for (let y = 0; y < height; y++) {
      const pos = cellToWorld({ x: 0, y, z: 0 }, this.config);
      tick(String(y), new THREE.Vector3(pos.x - CELL_SPACING * 0.95, pos.y - CELL_SPACING * 0.4, pos.z), "#86efac");
    }
    for (let z = 0; z < depth; z++) {
      const pos = cellToWorld({ x: 0, y: 0, z }, this.config);
      tick(String(z), new THREE.Vector3(pos.x - CELL_SPACING * 0.95, pos.y, pos.z), "#93c5fd");
    }
    const axisTitle = (text: string, cell: Vec3, offset: THREE.Vector3) => {
      const label = makeLabel(text, "#a5f3fc");
      label.scale.set(1.1, 0.42, 1);
      label.position.copy(cellToWorld(cell, this.config)).add(offset);
      group.add(label);
    };
    axisTitle("X →", { x: width - 1, y: 0, z: 0 }, new THREE.Vector3(1.4, -1.9, 0));
    axisTitle("Y ⤢ enemy", { x: 0, y: height - 1, z: 0 }, new THREE.Vector3(-1.9, -1.2, 0));
    axisTitle("Z ↑", { x: 0, y: 0, z: depth - 1 }, new THREE.Vector3(-1.9, 0.7, 0));
    return group;
  }

  private layoutPickMesh(): void {
    this.cells.forEach((cell, i) => {
      const inSlice = true; // planes highlight/snap; picking is free
      this.dummy.position.copy(cellToWorld(cell, this.config));
      this.dummy.scale.setScalar(inSlice ? CELL_SPACING : 0.0001);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.pickMesh.setMatrixAt(i, this.dummy.matrix);
    });
    this.pickMesh.instanceMatrix.needsUpdate = true;
  }

  setPlanes(planes: Array<{ axis: Axis; value: number | null }>): void {
    const signature = JSON.stringify(planes);
    if (signature === JSON.stringify(this.planes)) return;
    this.planes = planes.map((plane) => ({ ...plane }));
    this.rebuildPlanes();
  }

  /**
   * Two independently movable highlight planes (different colors)
   * plus their bright intersection line along the third axis.
   */
  private rebuildPlanes(): void {
    if (this.planeGroup) {
      this.group.remove(this.planeGroup);
      this.planeGroup = null;
    }
    const active = this.planes.filter(
      (plane): plane is { axis: Axis; value: number } => plane.value !== null,
    );
    if (active.length === 0) return;
    const { width, height, depth } = this.config.board;
    const dims = { x: width, y: height, z: depth };
    const colors: Record<Axis, number> = { x: 0xf87171, y: 0x4ade80, z: 0x60a5fa };
    this.planeGroup = new THREE.Group();

    active.forEach((plane) => {
      const color = colors[plane.axis];
      // World axes: X = game x, Y = game z (up), Z = game y.
      const size = new THREE.Vector3(
        dims.x * CELL_SPACING,
        dims.z * CELL_SPACING,
        dims.y * CELL_SPACING,
      );
      if (plane.axis === "x") size.x = CELL_SPACING;
      else if (plane.axis === "z") size.y = CELL_SPACING;
      else size.z = CELL_SPACING;
      const centerCell: Vec3 = {
        x: (width - 1) / 2,
        y: (height - 1) / 2,
        z: (depth - 1) / 2,
      };
      centerCell[plane.axis] = plane.value;
      const center = cellToWorld(centerCell, this.config);
      const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.03,
          depthWrite: false,
        }),
      );
      mesh.position.copy(center);
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.45 }),
      );
      edges.position.copy(center);
      this.planeGroup!.add(mesh, edges);
    });

    for (let i = 0; i < active.length; i++)
    for (let j = i + 1; j < active.length; j++) {
      const first = active[i]!;
      const second = active[j]!;
      const freeAxis = (["x", "y", "z"] as Axis[]).find(
        (axis) => axis !== first.axis && axis !== second.axis,
      )!;
      const fromCell: Vec3 = { x: 0, y: 0, z: 0 };
      const toCell: Vec3 = { x: 0, y: 0, z: 0 };
      fromCell[first.axis] = first.value;
      fromCell[second.axis] = second.value;
      toCell[first.axis] = first.value;
      toCell[second.axis] = second.value;
      toCell[freeAxis] = dims[freeAxis] - 1;
      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        cellToWorld(fromCell, this.config),
        cellToWorld(toCell, this.config),
      ]);
      const line = new THREE.Line(
        lineGeo,
        new THREE.LineBasicMaterial({
          color: COLORS.selected,
          transparent: true,
          opacity: 0.65,
        }),
      );
      this.planeGroup.add(line);
    }
    this.group.add(this.planeGroup);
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
      const dimmed = false;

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
