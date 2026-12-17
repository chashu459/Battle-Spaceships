import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export interface CameraPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
  up: THREE.Vector3;
}

interface CameraTransition {
  elapsed: number;
  duration: number;
  from: CameraPose;
  to: CameraPose;
}

/**
 * Camera keeps the board level (no roll/horizon tilt): pan, zoom,
 * swing to the sides and underneath, but never around to the back
 * face. Eased transitions for focus/reset.
 */
export class CameraController {
  readonly controls: OrbitControls;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private transition: CameraTransition | null = null;

  // Slight top-down from the player's side: front face visible,
  // own zone closest, enemy far ahead.
  static readonly DEFAULT_DIR = new THREE.Vector3(0, 0.45, 1).normalize();
  static readonly DEFAULT_DISTANCE = 29;

  constructor(
    camera: THREE.PerspectiveCamera,
    canvas: HTMLCanvasElement,
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
  ) {
    this.camera = camera;
    this.canvas = canvas;
    this.renderer = renderer;

    // OrbitControls keeps the horizon level by construction:
    // yaw/pitch only, never roll. Azimuth limits keep the back
    // face hidden while allowing side views; polar limits allow
    // underneath and top-down.
    this.controls = new OrbitControls(camera, canvas);
    this.controls.rotateSpeed = 0.85;
    this.controls.zoomSpeed = 1.1;
    this.controls.enablePan = true;
    this.controls.panSpeed = 0.9;
    this.controls.enableZoom = true;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 60;
    this.controls.minAzimuthAngle = -1.5;
    this.controls.maxAzimuthAngle = 1.5;
    this.controls.minPolarAngle = 0.32;
    this.controls.maxPolarAngle = Math.PI - 0.32;

    // Camera-attached studio lights: shading stays consistent orbiting.
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.85));
    scene.add(camera);
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(6, 10, 12);
    camera.add(key);
    const rim = new THREE.DirectionalLight(0x67e8f9, 0.7);
    rim.position.set(-9, -5, 7);
    camera.add(rim);

    this.reset(true);
    this.handleResize();
    window.addEventListener("resize", this.handleResize);
    window.visualViewport?.addEventListener("resize", this.handleResize);
  }

  private handleResize = (): void => {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    if (width === 0 || height === 0) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private defaultPose(): CameraPose {
    const portraitScale =
      this.camera.aspect < 1
        ? 1 / Math.max(0.55, this.camera.aspect * 1.15)
        : 1;
    return {
      position: CameraController.DEFAULT_DIR.clone().multiplyScalar(
        CameraController.DEFAULT_DISTANCE * portraitScale,
      ),
      target: new THREE.Vector3(0, 0, 0),
      up: new THREE.Vector3(0, 1, 0),
    };
  }

  pose(): CameraPose {
    return {
      position: this.camera.position.clone(),
      target: this.controls.target.clone(),
      up: this.camera.up.clone(),
    };
  }

  /** Smoothly move to a pose (view switch, focus, reset). */
  goToPose(pose: CameraPose, duration = 0.55): void {
    this.transition = {
      elapsed: 0,
      duration,
      from: this.pose(),
      to: {
        position: pose.position.clone(),
        target: pose.target.clone(),
        up: pose.up.clone(),
      },
    };
  }

  reset(instant = false): void {
    const pose = this.defaultPose();
    if (instant) {
      this.transition = null;
      this.camera.position.copy(pose.position);
      this.camera.up.copy(pose.up);
      this.controls.target.copy(pose.target);
      this.controls.update();
    } else {
      this.goToPose(pose, 0.5);
    }
  }

  /** Pivot the camera around a point, keeping viewing direction. */
  focusOn(point: THREE.Vector3): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    if (offset.length() > 11) offset.setLength(11);
    this.goToPose(
      {
        position: point.clone().add(offset),
        target: point.clone(),
        up: this.camera.up.clone(),
      },
      0.45,
    );
  }

  unfocus(): void {
    const offset = this.camera.position
      .clone()
      .sub(this.controls.target)
      .normalize()
      .multiplyScalar(CameraController.DEFAULT_DISTANCE);
    this.goToPose(
      {
        position: offset,
        target: new THREE.Vector3(0, 0, 0),
        up: this.camera.up.clone(),
      },
      0.45,
    );
  }

  roll(_deltaRad: number): void {
    // Roll is disabled while the camera is locked to the front.
  }

  /** Pan target stays near the board. */
  private clampPanTarget(): void {
    const target = this.controls.target;
    target.x = THREE.MathUtils.clamp(target.x, -11, 11);
    target.y = THREE.MathUtils.clamp(target.y, -6, 6);
    target.z = THREE.MathUtils.clamp(target.z, -11, 11);
  }

  cancelTransition(): void {
    this.transition = null;
  }

  update(dt: number): void {
    if (this.transition) {
      const tr = this.transition;
      tr.elapsed += dt;
      const raw = Math.min(tr.elapsed / tr.duration, 1);
      const t = 1 - Math.pow(1 - raw, 3); // ease-out cubic
      this.camera.position.lerpVectors(tr.from.position, tr.to.position, t);
      this.controls.target.lerpVectors(tr.from.target, tr.to.target, t);
      this.camera.up.lerpVectors(tr.from.up, tr.to.up, t).normalize();
      if (raw >= 1) this.transition = null;
    }
    this.controls.update();
    this.clampPanTarget();
  }
}
