import * as THREE from "three";
import { TrackballControls } from "three/examples/jsm/controls/TrackballControls.js";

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
 * Trackball camera adapted from the Minesweeper 3D reference:
 * 360-degree orbit + roll, no pan, zoom, camera-attached lights,
 * eased transitions for focus/reset/view-switching, and pose
 * save/restore so each battlefield keeps its own orientation/zoom.
 */
export class CameraController {
  readonly controls: TrackballControls;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private transition: CameraTransition | null = null;

  static readonly DEFAULT_DIR = new THREE.Vector3(0.62, 0.42, 1).normalize();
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

    this.controls = new TrackballControls(camera, canvas);
    this.controls.rotateSpeed = 3.0;
    this.controls.zoomSpeed = 1.35;
    this.controls.noPan = true;
    this.controls.noZoom = false;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 60;
    this.controls.dynamicDampingFactor = 0.16;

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
    this.controls.handleResize();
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

  roll(deltaRad: number): void {
    const viewDir = this.controls.target
      .clone()
      .sub(this.camera.position)
      .normalize();
    this.camera.up.applyAxisAngle(viewDir, deltaRad).normalize();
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
  }
}
