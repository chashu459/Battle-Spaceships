import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CameraController } from "../controllers/CameraController";
import type { BattleConfig } from "../game/BattleConfig";
import type { VisibleState } from "../game/PlayerKnowledge";
import type { Axis, Vec3 } from "../game/types";
import {
  BattlefieldRenderer,
  type BattlefieldPresentation,
} from "./BattlefieldRenderer";
import { EffectsRenderer } from "./EffectsRenderer";
/** Big single-letter sprite for the gyroscope; billboards to camera. */
function makeGyroLabel(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.font = "700 170px 'Segoe UI', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 134);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }),
  );
}

/**
 * Owns the Three.js scene: space environment (starfield, restrained
 * nebula glow, fog), the battlefield, effects, camera, raycast
 * picking, and the render loop. Game rules live in the engine; this
 * class only displays state it is given.
 */
export class SceneManager {
  readonly camera: THREE.PerspectiveCamera;
  readonly cameraController: CameraController;
  readonly battlefield: BattlefieldRenderer;
  readonly effects: EffectsRenderer;
  private readonly scene = new THREE.Scene();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly canvas: HTMLCanvasElement;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private lastTime = performance.now();
  private stars: THREE.Points;
  private readonly gyroScene = new THREE.Scene();
  private readonly gyroCamera = new THREE.OrthographicCamera(
    -1.95, 1.95, 1.95, -1.95, 0.1, 10,
  );
  private readonly gyroGroup = new THREE.Group();
  private gyroLabels: Array<{ sprite: THREE.Sprite; dir: THREE.Vector3 }> = [];

  constructor(canvas: HTMLCanvasElement, config: BattleConfig) {
    this.canvas = canvas;
    this.battlefield = new BattlefieldRenderer(config);
    this.effects = new EffectsRenderer(config);
    this.scene.background = new THREE.Color(0x020617);
    this.scene.fog = new THREE.FogExp2(0x020617, 0.008);

    this.camera = new THREE.PerspectiveCamera(
      46,
      window.innerWidth / window.innerHeight,
      0.1,
      220,
    );
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.5;
    pmrem.dispose();

    this.stars = this.buildStarfield();
    this.scene.add(this.stars, this.buildNebula(), this.battlefield.group, this.effects.group);

    this.buildGyroscope();
    this.cameraController = new CameraController(
      this.camera,
      canvas,
      this.scene,
      this.renderer,
    );
    this.animate();
  }

  private buildStarfield(): THREE.Points {
    const count = 1600;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const palette = [
      new THREE.Color(0xffffff),
      new THREE.Color(0xa5f3fc),
      new THREE.Color(0xbfdbfe),
      new THREE.Color(0xfde68a),
    ];
    for (let i = 0; i < count; i++) {
      // Random direction on a far sphere shell.
      const v = new THREE.Vector3(
        Math.random() * 2 - 1,
        Math.random() * 2 - 1,
        Math.random() * 2 - 1,
      )
        .normalize()
        .multiplyScalar(70 + Math.random() * 60);
      positions.set([v.x, v.y, v.z], i * 3);
      const color = palette[Math.floor(Math.random() * palette.length)]!;
      colors.set([color.r, color.g, color.b], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 0.55,
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
  }

  private buildNebula(): THREE.Group {
    const group = new THREE.Group();
    const makeGlow = (color: number, pos: THREE.Vector3, scale: number) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext("2d")!;
      const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
      const c = new THREE.Color(color);
      gradient.addColorStop(0, `rgba(${c.r * 255},${c.g * 255},${c.b * 255},0.55)`);
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 256, 256);
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: new THREE.CanvasTexture(canvas),
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      sprite.position.copy(pos);
      sprite.scale.setScalar(scale);
      group.add(sprite);
    };
    makeGlow(0x0e7490, new THREE.Vector3(-38, 18, -55), 85);
    makeGlow(0x4c1d95, new THREE.Vector3(42, -22, -60), 95);
    makeGlow(0x155e75, new THREE.Vector3(8, 34, -70), 70);
    return group;
  }

  /**
   * Raycast pick with targeting-plane priority: among all cells the
   * ray passes through, prefer an intersection-line cell, then a
   * cell on either highlight plane, then the nearest cell. This
   * makes aiming lock onto the highlighted intersection/planes
   * instead of whatever cell happens to be front-most.
   */
  pickCell(
    clientX: number,
    clientY: number,
    planes: Array<{ axis: Axis; value: number | null }> = [],
  ): Vec3 | null {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(
      this.battlefield.pickTargets(),
      false,
    );
    if (hits.length === 0) return null;
    const cells: Vec3[] = [];
    const seen = new Set<string>();
    for (const hit of hits) {
      if (hit.instanceId === undefined) continue;
      const cell = this.battlefield.cellAtInstance(hit.instanceId);
      if (!cell) continue;
      const key = `${cell.x},${cell.y},${cell.z}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cells.push(cell);
    }
    if (cells.length === 0) return null;
    const active = planes.filter(
      (plane): plane is { axis: Axis; value: number } => plane.value !== null,
    );
    if (active.length > 0) {
      const planeHits = (cell: Vec3) =>
        active.filter((plane) => cell[plane.axis] === plane.value).length;
      const intersection = cells.find((cell) => planeHits(cell) === active.length);
      if (intersection) return intersection;
      const nearIntersection = cells.find((cell) =>
        active.every(
          (plane) => Math.abs(cell[plane.axis] - plane.value) <= 1,
        ),
      );
      if (nearIntersection) {
        const snapped = { ...nearIntersection };
        for (const plane of active) snapped[plane.axis] = plane.value;
        return snapped;
      }
      const onPlane = cells.find((cell) => planeHits(cell) >= 1);
      if (onPlane) return onPlane;
    }
    return cells[0]!;
  }

  sync(view: VisibleState, presentation: BattlefieldPresentation): void {
    this.battlefield.sync(view, presentation);
  }

  /**
   * Small orientation gyroscope rendered in the top-left corner:
   * X/Y/Z axes in a separate scene whose rotation mirrors the main
   * camera, so users can track which way is which while orbiting.
   */
  private buildGyroscope(): void {
    // Game axes in world directions: X right, Y toward the enemy
    // (away from the default camera), Z up.
    const axes: Array<[THREE.Vector3, number, string, string]> = [
      [new THREE.Vector3(1, 0, 0), 0xf87171, "X", "#fca5a5"],
      [new THREE.Vector3(0, 0, -1), 0x4ade80, "Y", "#86efac"],
      [new THREE.Vector3(0, 1, 0), 0x60a5fa, "Z", "#93c5fd"],
    ];
    for (const [dir, color, text, labelColor] of axes) {
      const arrow = new THREE.ArrowHelper(dir, new THREE.Vector3(), 1, color, 0.28, 0.16);
      this.gyroGroup.add(arrow);
      const label = makeGyroLabel(text, labelColor);
      label.scale.set(0.62, 0.62, 1);
      // Labels live outside the rotating group and are repositioned
      // each frame; sprites billboard to the camera, so the letters
      // always face the user and stay readable.
      this.gyroLabels.push({ sprite: label, dir: dir.clone() });
      this.gyroScene.add(label);
      const negative = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(),
          dir.clone().multiplyScalar(-0.55),
        ]),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.35 }),
      );
      this.gyroGroup.add(negative);
    }
    // A great circle for every axis plane (XY, XZ, YZ) gives the
    // gyroscope its sphere element.
    const circles: Array<[THREE.Euler, number]> = [
      [new THREE.Euler(0, 0, 0), 0x4ade80], // world XY = game XZ, normal game Y
      [new THREE.Euler(Math.PI / 2, 0, 0), 0x60a5fa], // world XZ = game XY, normal game Z
      [new THREE.Euler(0, Math.PI / 2, 0), 0xf87171], // world YZ = game YZ, normal game X
    ];
    for (const [rotation, color] of circles) {
      const circle = new THREE.Mesh(
        new THREE.TorusGeometry(1.05, 0.012, 8, 72),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.4,
        }),
      );
      circle.rotation.copy(rotation);
      this.gyroGroup.add(circle);
    }
    this.gyroScene.add(this.gyroGroup);
    this.gyroCamera.position.set(0, 0, 4);
  }

  private renderGyroscope(): void {
    const size = 138;
    const margin = 14;
    const height = this.canvas.clientHeight || window.innerHeight;
    // Mirror the main camera orientation (including roll).
    this.gyroGroup.quaternion.copy(this.camera.quaternion).invert();
    for (const { sprite, dir } of this.gyroLabels) {
      sprite.position
        .copy(dir)
        .applyQuaternion(this.gyroGroup.quaternion)
        .multiplyScalar(1.32);
    }
    this.renderer.setScissorTest(true);
    this.renderer.setScissor(margin, height - size - 58, size, size);
    this.renderer.setViewport(margin, height - size - 58, size, size);
    this.renderer.autoClear = false;
    this.renderer.clearDepth();
    this.renderer.render(this.gyroScene, this.gyroCamera);
    this.renderer.autoClear = true;
    this.renderer.setScissorTest(false);
    const width = this.canvas.clientWidth || window.innerWidth;
    this.renderer.setViewport(0, 0, width, height);
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    const now = performance.now();
    const dt = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;
    this.cameraController.update(dt);
    this.effects.update(dt);
    this.battlefield.update(now);
    this.stars.rotation.y += dt * 0.004;
    this.renderer.render(this.scene, this.camera);
    this.renderGyroscope();
  };
}
