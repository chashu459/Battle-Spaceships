import { describe, expect, it } from "vitest";
import { isIntersectionCell, snapToIntersection } from "../src/ui/targeting";

const planes = [
  { axis: "x" as const, value: 12 },
  { axis: "y" as const, value: 8 },
];

describe("targeting planes", () => {
  it("snaps near the intersection line, keeping the free coordinate", () => {
    expect(snapToIntersection({ x: 11, y: 9, z: 3 }, planes)).toEqual({
      x: 12,
      y: 8,
      z: 3,
    });
    expect(snapToIntersection({ x: 13, y: 7, z: 6 }, planes)).toEqual({
      x: 12,
      y: 8,
      z: 6,
    });
  });

  it("does not snap far from the intersection", () => {
    expect(snapToIntersection({ x: 10, y: 8, z: 3 }, planes)).toEqual({
      x: 10,
      y: 8,
      z: 3,
    });
    expect(snapToIntersection({ x: 12, y: 5, z: 3 }, planes)).toEqual({
      x: 12,
      y: 5,
      z: 3,
    });
  });

  it("no snap when a plane is off", () => {
    expect(
      snapToIntersection({ x: 11, y: 9, z: 3 }, [
        { axis: "x", value: 12 },
        { axis: "y", value: null },
      ]),
    ).toEqual({ x: 11, y: 9, z: 3 });
  });

  it("identifies intersection cells", () => {
    expect(isIntersectionCell({ x: 12, y: 8, z: 0 }, planes)).toBe(true);
    expect(isIntersectionCell({ x: 12, y: 9, z: 0 }, planes)).toBe(false);
  });
});
