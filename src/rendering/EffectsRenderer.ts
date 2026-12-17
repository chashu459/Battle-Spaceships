import * as THREE from "three";
import type { BattleConfig } from "../game/BattleConfig";
import type { Vec3 } from "../game/types";
import { CELL_SPACING, cellToWorld } from "./coordinates";
import { COLORS, glowMaterial } from "./Materials";

interface ActiveEffect {
  update: (dt: number) => boolean;
  dispose: () => void;
}

export interface VolleyShot {
  /** World-space launch point. For enemy shots this is offset from
   *  the target toward the enemy side — never the hidden pivot. */
  from: THREE.Vector3;
  target: Vec3;
  friendly: boolean;
  hit: boolean;
}

/**
 * Combat effects: simultaneous projectile volley with blast-volume
 * flashes, and ship explosions (chain reactions). Fire-and-forget
 * promises so the controller can sequence volley -> explosions ->
 * next planning round.
 */
export class EffectsRenderer {
  readonly group = new THREE.Group();
  private effects: ActiveEffect[] = [];
  private readonly config: BattleConfig;

  constructor(config: BattleConfig) {
    this.config = config;
  }

  /** All shots fly and impact together (simultaneous resolution). */
  playVolley(shots: VolleyShot[]): Promise<void> {
    if (shots.length === 0) return Promise.resolve();
    const flightDuration = 0.65;
    const impactDuration = 0.55;
    let elapsed = 0;

    const visuals = shots.map((shot) => {
      const end = cellToWorld(shot.target, this.config);
      const color = shot.friendly ? COLORS.gridBright : COLORS.enemy;
      const projectile = new THREE.Mesh(
        new THREE.SphereGeometry(0.13, 12, 8),
        glowMaterial(color, 1),
      );
      projectile.position.copy(shot.from);
      const trailGeo = new THREE.BufferGeometry().setFromPoints([shot.from, shot.from]);
      const trail = new THREE.Line(
        trailGeo,
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.6 }),
      );
      // Blast volume flash: box matching the 3x3x3 weapon volume.
      const blastSize = CELL_SPACING * this.config.blast.width;
      const flashBox = new THREE.Mesh(
        new THREE.BoxGeometry(blastSize, blastSize, blastSize),
        new THREE.MeshBasicMaterial({
          color: shot.hit ? COLORS.hit : COLORS.miss,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      flashBox.position.copy(end);
      const flashEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(flashBox.geometry),
        new THREE.LineBasicMaterial({
          color: shot.hit ? COLORS.hit : COLORS.miss,
          transparent: true,
          opacity: 0,
        }),
      );
      flashEdges.position.copy(end);
      const light = new THREE.PointLight(shot.hit ? COLORS.hit : color, 0, 14);
      light.position.copy(end);
      this.group.add(projectile, trail, flashBox, flashEdges, light);
      return { shot, end, projectile, trail, trailGeo, flashBox, flashEdges, light };
    });

    return new Promise((resolve) => {
      this.effects.push({
        update: (dt) => {
          elapsed += dt;
          if (elapsed <= flightDuration) {
            const t = Math.min(elapsed / flightDuration, 1);
            const eased = t * t;
            for (const v of visuals) {
              v.projectile.position.lerpVectors(v.shot.from, v.end, eased);
              const pos = v.trailGeo.attributes.position as THREE.BufferAttribute;
              pos.setXYZ(0, v.shot.from.x, v.shot.from.y, v.shot.from.z);
              pos.setXYZ(1, v.projectile.position.x, v.projectile.position.y, v.projectile.position.z);
              pos.needsUpdate = true;
            }
            return true;
          }
          const impactT = Math.min((elapsed - flightDuration) / impactDuration, 1);
          for (const v of visuals) {
            v.projectile.visible = false;
            const fade = 1 - impactT;
            (v.flashBox.material as THREE.MeshBasicMaterial).opacity =
              (v.shot.hit ? 0.32 : 0.14) * fade;
            (v.flashEdges.material as THREE.LineBasicMaterial).opacity = 0.9 * fade;
            v.flashBox.scale.setScalar(0.7 + impactT * 0.45);
            v.flashEdges.scale.copy(v.flashBox.scale);
            v.light.intensity = (v.shot.hit ? 60 : 18) * fade;
          }
          if (impactT >= 1) {
            resolve();
            return false;
          }
          return true;
        },
        dispose: () => {
          for (const v of visuals) {
            this.group.remove(v.projectile, v.trail, v.flashBox, v.flashEdges, v.light);
            v.projectile.geometry.dispose();
            v.trailGeo.dispose();
            v.flashBox.geometry.dispose();
          }
        },
      });
    });
  }

  /** Destroyed-ship explosion, sized by its explosion radius. */
  playExplosion(center: Vec3, radius: number, friendly: boolean): Promise<void> {
    const pos = cellToWorld(center, this.config);
    const size = CELL_SPACING * (2 * radius + 1);
    const color = friendly ? COLORS.friendly : COLORS.sunk;
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 24, 16),
      new THREE.MeshBasicMaterial({
        color: COLORS.hit,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    sphere.position.copy(pos);
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(size, size, size),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      }),
    );
    box.position.copy(pos);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(box.geometry),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }),
    );
    edges.position.copy(pos);
    const light = new THREE.PointLight(COLORS.hit, 120, 22);
    light.position.copy(pos);
    this.group.add(sphere, box, edges, light);

    const duration = 0.85;
    let elapsed = 0;
    return new Promise((resolve) => {
      this.effects.push({
        update: (dt) => {
          elapsed += dt;
          const t = Math.min(elapsed / duration, 1);
          const eased = 1 - Math.pow(1 - t, 2);
          sphere.scale.setScalar(0.4 + eased * size * 0.85);
          (sphere.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - t);
          (box.material as THREE.MeshBasicMaterial).opacity = 0.16 * (1 - t);
          (edges.material as THREE.LineBasicMaterial).opacity = 0.95 * (1 - t);
          light.intensity = 120 * (1 - t);
          if (t >= 1) {
            resolve();
            return false;
          }
          return true;
        },
        dispose: () => {
          this.group.remove(sphere, box, edges, light);
          sphere.geometry.dispose();
          box.geometry.dispose();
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
