import type { Axis, Vec3 } from "../game/types";

/**
 * Targeting planes: two independently movable highlight planes,
 * each fixing one axis coordinate (e.g. X=13, Y=9). Their
 * intersection is a line along the third axis; aiming near that
 * line snaps strongly to the intersection cell.
 */
export interface TargetPlane {
  axis: Axis;
  /** Fixed coordinate on the axis, or null when the plane is off. */
  value: number | null;
}

export const SNAP_RADIUS = 1;

export function snapToIntersection(
  cell: Vec3,
  planes: readonly TargetPlane[],
): Vec3 {
  const active = planes.filter(
    (plane): plane is { axis: Axis; value: number } => plane.value !== null,
  );
  if (active.length < 2) return cell;
  const nearIntersection = active.every(
    (plane) => Math.abs(cell[plane.axis] - plane.value) <= SNAP_RADIUS,
  );
  if (!nearIntersection) return cell;
  const snapped = { ...cell };
  for (const plane of active) snapped[plane.axis] = plane.value;
  return snapped;
}

export function isIntersectionCell(
  cell: Vec3,
  planes: readonly TargetPlane[],
): boolean {
  const active = planes.filter((plane) => plane.value !== null);
  return (
    active.length >= 2 &&
    active.every((plane) => cell[plane.axis] === plane.value)
  );
}
