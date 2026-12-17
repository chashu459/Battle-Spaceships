import * as THREE from "three";

/** Shared holographic palette. Cyan/blue = friendly/interface,
 *  orange/red = enemy/combat, green = valid, red = invalid. */
export const COLORS = {
  grid: 0x155e75,
  gridBright: 0x22d3ee,
  friendly: 0x38bdf8,
  friendlyHull: 0x14304f,
  enemy: 0xfb7185,
  enemyHull: 0x3d1524,
  hit: 0xf97316,
  sunk: 0xef4444,
  miss: 0x64748b,
  valid: 0x34d399,
  invalid: 0xef4444,
  selected: 0xfacc15,
} as const;

/** Per-depth-layer tint so layers are distinguishable at a glance. */
export const LAYER_COLORS = [0x1d4ed8, 0x0284c7, 0x0891b2, 0x2dd4bf] as const;

export function lineMaterial(
  color: number,
  opacity: number,
): THREE.LineBasicMaterial {
  return new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
  });
}

export function glowMaterial(
  color: number,
  opacity: number,
): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
  });
}

export function hullMaterial(
  color: number,
  emissive: number,
  emissiveIntensity = 0.35,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    metalness: 0.55,
    roughness: 0.42,
    emissive,
    emissiveIntensity,
  });
}

/** Small canvas-texture sprite used for axis/layer labels. */
export function makeLabel(text: string, color = "#67e8f9"): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext("2d")!;
  ctx.font = "600 44px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 42);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    }),
  );
  sprite.scale.set(1.15, 0.36, 1);
  return sprite;
}
