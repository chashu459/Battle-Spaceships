import * as THREE from "three";
import type { ShotOutcome, Vec3 } from "../game/types";
import { cellToWorld } from "./coordinates";
import { COLORS, glowMaterial } from "./Materials";

interface ActiveEffect {
  update: (dt: number) => boolean; // returns false when finished
  dispose: () => void;
}

/**
 * Simple projectile + impact animations. Fire-and-forget promises so
 * the controller can sequence: shoot -> impact -> switch board -> AI.
 */
export class EffectsRenderer {
  readonly group = new THREE.Group();
  private effects: ActiveEffect[] = [];

  /** Animate a shot arriving at `target` from off-board. */
  playShot(target: Vec3, outcome: ShotOutcome, fromEnemy: boolean): Promise<void> {
    const end = cellToWorld(target);
    const start = end
      .clone()
      .add(new THREE.Vector3(fromEnemy ? -9 : 9, 6, 11));
    const color =
      outcome === "miss" ? COLORS.miss : outcome === "hit" ? COLORS.hit : COLORS.sunk;

    const projectile = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 12, 8),
      glowMaterial(color, 1),
    );
    projectile.position.copy(start);
    const trailGeo = new THREE.BufferGeometry().setFromPoints([start, start]);
    const trail = new THREE.Line(
      trailGeo,
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.65 }),
    );
    const flash = new THREE.PointLight(color, 0, 9);
    flash.position.copy(end);
    this.group.add(projectile, trail, flash);

    const duration = 0.55;
    let elapsed = 0;
    let impacted = false;
    let impactElapsed = 0;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.26, 40),
      glowMaterial(color, 0.9),
    );
    ring.position.copy(end);
    ring.visible = false;
    this.group.add(ring);

    return new Promise((resolve) => {
      this.effects.push({
        update: (dt) => {
          if (!impacted) {
            elapsed += dt;
            const t = Math.min(elapsed / duration, 1);
            const eased = t * t;
            projectile.position.lerpVectors(start, end, eased);
            const pos = trailGeo.attributes.position as THREE.BufferAttribute;
            pos.setXYZ(0, start.x, start.y, start.z);
            pos.setXYZ(
              1,
              projectile.position.x,
              projectile.position.y,
              projectile.position.z,
            );
            pos.needsUpdate = true;
            if (t >= 1) {
              impacted = true;
              projectile.visible = false;
              ring.visible = true;
              flash.intensity = outcome === "miss" ? 14 : 42;
            }
            return true;
          }
          impactElapsed += dt;
          const t = Math.min(impactElapsed / 0.45, 1);
          const scale = 1 + t * (outcome === "sunk" ? 7 : 4.5);
          ring.scale.setScalar(scale);
          ring.lookAt(ring.position.clone().add(new THREE.Vector3(0.4, 0.7, 1)));
          (ring.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - t);
          flash.intensity *= Math.pow(0.001, dt);
          if (t >= 1) {
            resolve();
            return false;
          }
          return true;
        },
        dispose: () => {
          this.group.remove(projectile, trail, flash, ring);
          projectile.geometry.dispose();
          trailGeo.dispose();
          ring.geometry.dispose();
        },
      });
    });
  }

  update(dt: number): void {
    this.effects = this.effects.filter((effect) => {
      const alive = effect.update(dt);
      if (!alive) effect.dispose();
      return alive;
    });
  }
}
