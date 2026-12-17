import * as THREE from "three";
import { shipCells } from "../game/Ship";
import type { Ship } from "../game/types";
import { CELL_SPACING, cellToWorld } from "./coordinates";
import { COLORS, glowMaterial, hullMaterial } from "./Materials";

export type ShipPalette = "friendly" | "enemy" | "preview-valid" | "preview-invalid";

function paletteColors(palette: ShipPalette, destroyed: boolean) {
  if (destroyed) return { hull: 0x1f2937, emissive: COLORS.sunk, glow: COLORS.sunk };
  switch (palette) {
    case "friendly":
      return { hull: COLORS.friendlyHull, emissive: COLORS.friendly, glow: COLORS.friendly };
    case "enemy":
      return { hull: COLORS.enemyHull, emissive: COLORS.enemy, glow: COLORS.enemy };
    case "preview-valid":
      return { hull: 0x064e3b, emissive: COLORS.valid, glow: COLORS.valid };
    case "preview-invalid":
      return { hull: 0x450a0a, emissive: COLORS.invalid, glow: COLORS.invalid };
  }
}

/**
 * Procedural spacecraft silhouette per class, built along local +X
 * spanning the ship's cells, then oriented/positioned in the world.
 * Distinct shapes: carrier = flat deck + island, battleship = twin
 * turrets, cruiser = single turret + fin, submarine = cylinder + sail,
 * destroyer = compact hull + mast.
 */
export function createShipModel(ship: Ship, palette: ShipPalette): THREE.Group {
  const cells = shipCells(ship);
  const group = new THREE.Group();
  if (cells.length === 0) return group;

  const destroyed = ship.status === "destroyed";
  const { hull, emissive, glow } = paletteColors(palette, destroyed);
  const hullMat = hullMaterial(hull, emissive, destroyed ? 0.5 : 0.16);
  const glowMat = glowMaterial(glow, 0.9);
  const L = ship.length * CELL_SPACING;
  const body = new THREE.Group();

  const addBox = (
    sx: number, sy: number, sz: number,
    x: number, y: number, z: number,
    mat: THREE.Material = hullMat,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    mesh.position.set(x, y, z);
    body.add(mesh);
    return mesh;
  };
  const addConeNose = (radius: number, len: number, x: number) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, len, 6), hullMat);
    cone.rotation.z = -Math.PI / 2;
    cone.position.set(x, 0, 0);
    body.add(cone);
  };
  const addTurret = (x: number, scale = 1) => {
    const turret = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17 * scale, 0.2 * scale, 0.16, 8),
      hullMat,
    );
    turret.position.set(x, 0.24, 0);
    body.add(turret);
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 0.55 * scale, 6),
      glowMat,
    );
    barrel.rotation.z = Math.PI / 2.6;
    barrel.position.set(x + 0.2 * scale, 0.36, 0);
    body.add(barrel);
  };
  const addEngineGlow = (x: number, radius = 0.14) => {
    const engine = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), glowMat);
    engine.position.set(x, 0, 0);
    body.add(engine);
  };

  switch (ship.type) {
    case "carrier": {
      addBox(L * 0.92, 0.16, 0.78, 0, 0.05, 0); // flight deck
      addBox(L * 0.7, 0.3, 0.44, -L * 0.05, -0.14, 0); // hull
      addBox(0.5, 0.42, 0.3, -L * 0.28, 0.32, 0.18); // island tower
      addBox(L * 0.86, 0.03, 0.1, 0, 0.15, 0, glowMat); // runway stripe
      addConeNose(0.3, 0.5, L * 0.5);
      addEngineGlow(-L * 0.48, 0.17);
      break;
    }
    case "battleship": {
      addBox(L * 0.82, 0.36, 0.52, -L * 0.04, 0, 0);
      addConeNose(0.34, 0.62, L * 0.46);
      addTurret(L * 0.24, 1.15);
      addTurret(-L * 0.26, 1.15);
      addBox(0.34, 0.4, 0.3, -L * 0.02, 0.34, 0); // bridge
      addEngineGlow(-L * 0.47, 0.16);
      break;
    }
    case "cruiser": {
      addBox(L * 0.8, 0.3, 0.42, -L * 0.04, 0, 0);
      addConeNose(0.28, 0.58, L * 0.45);
      addTurret(L * 0.18);
      const fin = addBox(0.5, 0.44, 0.06, -L * 0.32, 0.3, 0);
      fin.rotation.z = 0.35;
      addEngineGlow(-L * 0.46);
      break;
    }
    case "submarine": {
      const tube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.27, 0.27, L * 0.84, 14),
        hullMat,
      );
      tube.rotation.z = Math.PI / 2;
      body.add(tube);
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 10), hullMat);
      nose.position.set(L * 0.42, 0, 0);
      body.add(nose);
      addBox(0.62, 0.34, 0.16, L * 0.08, 0.36, 0); // sail
      addBox(0.06, 0.62, 0.5, -L * 0.44, 0, 0); // stern planes
      addEngineGlow(-L * 0.48, 0.12);
      break;
    }
    case "destroyer": {
      addBox(L * 0.78, 0.28, 0.4, -L * 0.05, 0, 0);
      addConeNose(0.26, 0.5, L * 0.44);
      addTurret(L * 0.14, 0.9);
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.62, 6),
        glowMat,
      );
      mast.position.set(-L * 0.24, 0.42, 0);
      body.add(mast);
      addEngineGlow(-L * 0.46, 0.11);
      break;
    }
  }

  // Wireframe-ish edge glow around the hull extent for hologram feel.
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(L * 0.98, 0.62, 0.62)),
    new THREE.LineBasicMaterial({ color: glow, transparent: true, opacity: 0.14 }),
  );
  body.add(edges);

  if (ship.orientation === "y") body.rotation.z = Math.PI / 2;
  if (ship.orientation === "z") body.rotation.y = -Math.PI / 2;

  const first = cellToWorld(cells[0]!);
  const last = cellToWorld(cells[cells.length - 1]!);
  group.position.copy(first.add(last).multiplyScalar(0.5));
  group.add(body);
  group.userData.shipId = ship.id;
  return group;
}
