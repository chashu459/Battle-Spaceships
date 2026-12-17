import type { Vec3 } from "../game/types";

export interface InputCallbacks {
  onHover: (cell: Vec3 | null) => void;
  onSelect: (cell: Vec3) => void;
  onCancel: () => void;
  onFocus: (cell: Vec3) => void;
  onRoll: (deltaRad: number) => void;
  onInteractStart: () => void;
}

/**
 * Mouse/touch input following the Minesweeper 3D reference:
 * a movement threshold separates click-select from drag-orbit,
 * right-click cancels (right-drag rolls the camera), double-click
 * focuses the camera pivot, tap selects on touch.
 */
export class InputController {
  private downPos = { x: 0, y: 0 };
  private downButton = 0;
  private isRightDragging = false;
  private prevMouseX = 0;
  private prevTouchAngle: number | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    pick: (clientX: number, clientY: number) => Vec3 | null,
    callbacks: InputCallbacks,
  ) {
    canvas.addEventListener("pointerdown", (e) => {
      callbacks.onInteractStart();
      this.downPos = { x: e.clientX, y: e.clientY };
      this.downButton = e.button;
      if (e.pointerType !== "touch" && e.button === 2) {
        this.isRightDragging = true;
        this.prevMouseX = e.clientX;
      }
    });

    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      if (this.isRightDragging) {
        callbacks.onRoll((e.clientX - this.prevMouseX) * 0.008);
        this.prevMouseX = e.clientX;
        return;
      }
      // While orbiting with the left button held, don't churn hover.
      if (e.buttons !== 0) return;
      callbacks.onHover(pick(e.clientX, e.clientY));
    });

    canvas.addEventListener("pointerup", (e) => {
      if (e.button === 2) this.isRightDragging = false;
      const moved = Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y);
      if (moved > 6) return; // it was a drag/orbit, not a click
      if (this.downButton === 2) {
        callbacks.onCancel();
        return;
      }
      if (this.downButton !== 0) return;
      const cell = pick(e.clientX, e.clientY);
      if (cell) callbacks.onSelect(cell);
      else callbacks.onCancel();
    });

    canvas.addEventListener("pointerleave", () => callbacks.onHover(null));

    canvas.addEventListener("dblclick", (e) => {
      const cell = pick(e.clientX, e.clientY);
      if (cell) callbacks.onFocus(cell);
    });

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    // Two-finger twist rolls the camera on touchscreens.
    canvas.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches.length >= 2) {
          const dx = e.touches[1]!.clientX - e.touches[0]!.clientX;
          const dy = e.touches[1]!.clientY - e.touches[0]!.clientY;
          this.prevTouchAngle = Math.atan2(dy, dx);
        }
      },
      { passive: true },
    );
    canvas.addEventListener(
      "touchmove",
      (e) => {
        if (e.touches.length === 2 && this.prevTouchAngle !== null) {
          const dx = e.touches[1]!.clientX - e.touches[0]!.clientX;
          const dy = e.touches[1]!.clientY - e.touches[0]!.clientY;
          const angle = Math.atan2(dy, dx);
          let delta = angle - this.prevTouchAngle;
          if (delta > Math.PI) delta -= Math.PI * 2;
          if (delta < -Math.PI) delta += Math.PI * 2;
          this.prevTouchAngle = angle;
          callbacks.onRoll(-delta);
        }
      },
      { passive: true },
    );
    canvas.addEventListener(
      "touchend",
      () => {
        this.prevTouchAngle = null;
      },
      { passive: true },
    );
  }
}
