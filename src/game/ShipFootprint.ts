import type { Axis, Vec3 } from "./types";

/**
 * A proper 90-degree rotation, stored as the images of the local
 * axes: a local cell (x,y,z) maps to x*xAxis + y*yAxis + z*zAxis.
 * Each axis is a signed unit vector and the basis is right-handed
 * (determinant +1), giving the 24 axis-aligned orientations.
 * No arbitrary-angle rotation.
 */
export interface Orientation {
  xAxis: Vec3;
  yAxis: Vec3;
  zAxis: Vec3;
}

export const IDENTITY_ORIENTATION: Orientation = {
  xAxis: { x: 1, y: 0, z: 0 },
  yAxis: { x: 0, y: 1, z: 0 },
  zAxis: { x: 0, y: 0, z: 1 },
};

/**
 * Orientation pointing the local +X direction (the long axis of the
 * initial linear fleet) along a world axis. Used by the placement UI
 * cycling X/Y/Z; the full rotation set is available via
 * allOrientations() for irregular footprints.
 */
export function orientationAlong(axis: Axis): Orientation {
  switch (axis) {
    case "x":
      return IDENTITY_ORIENTATION;
    case "y":
      return {
        xAxis: { x: 0, y: 1, z: 0 },
        yAxis: { x: -1, y: 0, z: 0 },
        zAxis: { x: 0, y: 0, z: 1 },
      };
    case "z":
      return {
        xAxis: { x: 0, y: 0, z: 1 },
        yAxis: { x: 0, y: 1, z: 0 },
        zAxis: { x: -1, y: 0, z: 0 },
      };
  }
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

const SIGNED_AXES: Vec3[] = [
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 1, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 0, y: 0, z: -1 },
];

/** All 24 proper axis-aligned rotations. */
export function allOrientations(): Orientation[] {
  const orientations: Orientation[] = [];
  for (const xAxis of SIGNED_AXES) {
    for (const yAxis of SIGNED_AXES) {
      const zAxis = cross(xAxis, yAxis);
      if (zAxis.x === 0 && zAxis.y === 0 && zAxis.z === 0) continue;
      orientations.push({ xAxis, yAxis, zAxis });
    }
  }
  return orientations;
}

export function isValidOrientation(o: Orientation): boolean {
  const z = cross(o.xAxis, o.yAxis);
  return z.x === o.zAxis.x && z.y === o.zAxis.y && z.z === o.zAxis.z;
}

/** Rotate one local footprint cell into battlefield-relative coords. */
export function rotateCell(local: Vec3, orientation: Orientation): Vec3 {
  return {
    x:
      local.x * orientation.xAxis.x +
      local.y * orientation.yAxis.x +
      local.z * orientation.zAxis.x,
    y:
      local.x * orientation.xAxis.y +
      local.y * orientation.yAxis.y +
      local.z * orientation.zAxis.y,
    z:
      local.x * orientation.xAxis.z +
      local.y * orientation.yAxis.z +
      local.z * orientation.zAxis.z,
  };
}

/**
 * World cells occupied by a footprint placed at `position` (the world
 * location of local origin) with `orientation`. May be out of bounds;
 * validation is Deployment.ts's job.
 */
export function footprintWorldCells(
  footprint: readonly Vec3[],
  position: Vec3,
  orientation: Orientation,
): Vec3[] {
  return footprint.map((local) => {
    const rotated = rotateCell(local, orientation);
    return {
      x: position.x + rotated.x,
      y: position.y + rotated.y,
      z: position.z + rotated.z,
    };
  });
}
