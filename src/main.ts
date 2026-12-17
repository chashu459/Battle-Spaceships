import "./styles/main.css";
import * as THREE from "three";
import { BattlefieldEngine } from "./game/BattlefieldEngine";
import type { CombatResolution } from "./game/CombatResolver";
import { footprintWorldCells, orientationAlong } from "./game/ShipFootprint";
import { coordKey, type Axis, type Vec3 } from "./game/types";
import { InputController } from "./controllers/InputController";
import { planDeployment } from "./players/ai/DeploymentPlanner";
import { SimultaneousAI, type SimultaneousDifficulty } from "./players/ai/SimultaneousAI";
import {
  EMPTY_PRESENTATION,
  type BattlefieldPresentation,
} from "./rendering/BattlefieldRenderer";
import { cellToWorld, formatCoord } from "./rendering/coordinates";
import { SceneManager } from "./rendering/SceneManager";
import { HUD, type HudModel } from "./ui/HUD";
import { SoundManager } from "./ui/SoundManager";
import { snapToIntersection, type TargetPlane } from "./ui/targeting";

/**
 * App controller: owns presentation state and the planning
 * countdown; all rules live in BattlefieldEngine, all AI decisions
 * in SimultaneousAI. Rendering consumes VisibleState only.
 */
class App {
  private engine = new BattlefieldEngine();
  private ai = new SimultaneousAI("sweep");
  private difficulty: SimultaneousDifficulty = "sweep";
  private readonly scene: SceneManager;
  private readonly hud: HUD;
  private readonly sound = new SoundManager();

  /** Two independent targeting planes; aiming snaps to their
   *  intersection line. */
  private planes: TargetPlane[] = [
    { axis: "x", value: 8 },
    { axis: "y", value: 12 },
    { axis: "z", value: 3 },
  ];

  /** The single focused cell when all three planes are on. */
  private focusedCell(): Vec3 | null {
    if (this.planes.some((plane) => plane.value === null)) return null;
    const cell: Vec3 = { x: 0, y: 0, z: 0 };
    for (const plane of this.planes) cell[plane.axis] = plane.value as number;
    return cell;
  }
  private hovered: Vec3 | null = null;
  private selected: Vec3 | null = null;
  private selectedShipId: string | null = null;
  private orientation: Axis = "y";
  private status = "Select a ship, then a pivot cell in your zone.";
  private log: string[] = [];
  private busy = false;
  private countdown: number | null = null;
  private countdownTimer: number | null = null;

  constructor() {
    const canvas = document.getElementById("scene") as HTMLCanvasElement;
    const hudRoot = document.getElementById("hud") as HTMLElement;
    this.scene = new SceneManager(canvas, this.engine.config);
    this.hud = new HUD(hudRoot, {
      onSelectShip: (shipId) => {
        this.selectedShipId = shipId;
        this.refresh();
      },
      onOrientation: (axis) => {
        this.orientation = axis;
        this.refresh();
      },
      onConfirmPlacement: () => this.confirmPlacement(),
      onUndo: () => {
        this.engine.undoLastPlacement();
        this.refresh();
      },
      onResetDeployment: () => {
        this.engine.resetDeployment("human");
        this.selectFirstUnplaced();
        this.refresh();
      },
      onRandomize: () => this.randomizeHumanDeployment(),
      onStartBattle: () => this.startBattle(),
      onHold: () => {
        if (this.selectedShipId) {
          this.engine.setOrder("human", { shipId: this.selectedShipId, type: "hold" });
          this.advanceSelection();
          this.refresh();
        }
      },
      onSubmitOrders: () => void this.submitOrders(),
      onDifficulty: (difficulty) => {
        this.difficulty = difficulty;
        this.ai = new SimultaneousAI(difficulty);
      },
      onPlaneValue: (slot, value) => {
        const dims = {
          x: this.engine.config.board.width,
          y: this.engine.config.board.height,
          z: this.engine.config.board.depth,
        };
        const plane = this.planes[slot]!;
        plane.value =
          value === null
            ? null
            : Math.max(0, Math.min(value, dims[plane.axis] - 1));
        this.refresh();
      },
      onResetCamera: () => this.scene.cameraController.reset(),
      onNewGame: () => this.newGame(),
      onToggleSound: () => {
        this.sound.enabled = !this.sound.enabled;
        this.sound.unlock();
        this.refresh();
      },
    });

    new InputController(
      canvas,
      (x, y) => this.scene.pickCell(x, y, this.planes),
      {
        onHover: (cell) => {
          this.hovered = cell ? snapToIntersection(cell, this.planes) : null;
          this.refresh(false);
        },
        onSelect: (cell) => this.onSelectCell(cell),
        onCancel: () => {
          this.selected = null;
          this.scene.cameraController.unfocus();
          this.refresh();
        },
        onFocus: (cell) =>
          this.scene.cameraController.focusOn(cellToWorld(cell, this.engine.config)),
        onRoll: (delta) => this.scene.cameraController.roll(delta),
        onInteractStart: () => {
          this.sound.unlock();
          this.scene.cameraController.cancelTransition();
        },
      },
    );

    window.addEventListener("keydown", (event) => this.onKey(event));
    this.ai.planDeployment(this.engine);
    this.selectFirstUnplaced();
    this.refresh();
  }

  // ---------- deployment ----------

  private selectFirstUnplaced(): void {
    const view = this.engine.visibleStateFor("human");
    this.selectedShipId =
      view.ownShips.find((s) => !s.position)?.id ?? view.ownShips[0]?.id ?? null;
  }

  private randomizeHumanDeployment(): void {
    const placements = planDeployment(
      this.engine.config,
      "human",
      Math.random,
    );
    this.engine.resetDeployment("human");
    for (const placement of placements) {
      this.engine.placeShip(placement.shipId, placement.position, placement.orientation);
    }
    this.status = "Fleet deployed spread out. Start when ready.";
    this.refresh();
  }

  private deploymentPreview(): {
    cells: Vec3[];
    valid: boolean;
    message: string | null;
    anchor: Vec3 | null;
  } {
    if (this.engine.phase !== "deployment" || !this.selectedShipId) {
      return { cells: [], valid: true, message: null, anchor: null };
    }
    const anchor = this.selected ?? this.hovered;
    if (!anchor) return { cells: [], valid: true, message: null, anchor: null };
    const validation = this.engine.previewDeployment(
      this.selectedShipId,
      anchor,
      orientationAlong(this.orientation),
    );
    const ship = this.engine
      .visibleStateFor("human")
      .ownShips.find((s) => s.id === this.selectedShipId);
    return {
      cells: validation.cells,
      valid: validation.ok,
      anchor,
      message: validation.ok
        ? `${ship?.name} pivot at ${formatCoord(anchor)} (${this.orientation.toUpperCase()}) — valid.`
        : validation.message,
    };
  }

  private confirmPlacement(): void {
    const preview = this.deploymentPreview();
    if (!preview.anchor || !preview.valid || !this.selectedShipId) return;
    const result = this.engine.placeShip(
      this.selectedShipId,
      preview.anchor,
      orientationAlong(this.orientation),
    );
    if (result.ok) {
      this.selected = null;
      this.selectFirstUnplaced();
      this.status = this.engine.readyToStart()
        ? "Fleet deployed. Start the battle when ready."
        : "Select the next ship.";
    }
    this.refresh();
  }

  // ---------- battle / planning ----------

  private startBattle(): void {
    if (!this.engine.startBattle()) return;
    this.log = ["Battle started. Both fleets plan simultaneously."];
    this.beginPlanningRound();
  }

  private beginPlanningRound(): void {
    // AI orders lock in at round start from its visible snapshot.
    this.ai.planRound(this.engine);
    const view = this.engine.visibleStateFor("human");
    this.selectedShipId =
      view.ownShips.find((s) => !s.destroyed)?.id ?? null;
    this.selected = null;
    this.status = `Round ${this.engine.round}: select a ship, click a target. Orders are hidden until resolution.`;
    this.startCountdown();
    this.refresh();
  }

  private startCountdown(): void {
    this.stopCountdown();
    this.countdown = this.engine.config.planningDurationSeconds;
    this.countdownTimer = window.setInterval(() => {
      if (this.busy || this.countdown === null) return;
      this.countdown -= 0.25;
      if (this.countdown <= 0) {
        this.countdown = 0;
        void this.expirePlanning();
      } else {
        this.hud.setPhaseLabel(
          `Round ${this.engine.round} · Planning · ${Math.ceil(this.countdown)}s`,
        );
      }
    }, 250);
  }

  private stopCountdown(): void {
    if (this.countdownTimer !== null) {
      window.clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    this.countdown = null;
  }

  private advanceSelection(): void {
    const view = this.engine.visibleStateFor("human");
    const orders = new Map(
      (view.planning?.ownOrders ?? []).map((o) => [o.shipId, o]),
    );
    const next = view.ownShips.find((s) => !s.destroyed && !orders.has(s.id));
    if (next) this.selectedShipId = next.id;
  }

  private async submitOrders(): Promise<void> {
    if (this.busy || this.engine.phase !== "planning") return;
    const resolution = this.engine.submitOrders("human");
    if (resolution) await this.animateResolution(resolution);
  }

  private async expirePlanning(): Promise<void> {
    if (this.busy || this.engine.phase !== "planning") return;
    this.log.unshift("Planning time expired — standing orders resolve.");
    const resolution = this.engine.expirePlanning();
    if (resolution) await this.animateResolution(resolution);
  }

  private async animateResolution(resolution: CombatResolution): Promise<void> {
    this.busy = true;
    this.stopCountdown();
    this.status = "Resolving…";
    this.refresh();

    const viewBefore = this.engine.visibleStateFor("human");
    const shots = resolution.attacks.map((attack) => {
      const friendly = attack.attacker === "human";
      const ship = friendly
        ? viewBefore.ownShips.find((s) => s.id === attack.shipId)
        : undefined;
      const from = ship?.pivotCell
        ? cellToWorld(ship.pivotCell, this.engine.config)
        : cellToWorld(attack.target, this.engine.config).add(
            // Enemy launch point offset toward the enemy side; the
            // actual firing pivot stays hidden.
            new THREE.Vector3(4, 5, -12),
          );
      return {
        from,
        target: attack.target,
        friendly,
        hit: attack.hitCells.length > 0 || attack.friendlyCells.length > 0,
      };
    });
    this.sound.launch();
    const volley = this.scene.effects.playVolley(shots);
    window.setTimeout(
      () => this.sound.impact(shots.some((shot) => shot.hit)),
      620,
    );
    await volley;

    for (const explosion of resolution.explosions) {
      this.sound.explosion();
      await this.scene.effects.playExplosion(
        explosion.center,
        explosion.radius,
        explosion.owner === "human",
      );
    }

    this.recordLog(resolution);
    this.busy = false;
    if (this.engine.phase === "finished") {
      this.selected = null;
      this.hovered = null;
      if (this.engine.outcome === "human") this.sound.victory();
      else if (this.engine.outcome === "ai") this.sound.defeat();
      this.status =
        this.engine.outcome === "human"
          ? "Enemy fleet destroyed. Victory."
          : this.engine.outcome === "ai"
            ? "Your fleet was destroyed."
            : "Both fleets destroyed in the same round.";
      this.refresh();
    } else {
      this.beginPlanningRound();
    }
  }

  private recordLog(resolution: CombatResolution): void {
    const lines: string[] = [];
    for (const attack of resolution.attacks) {
      const hits = attack.hitCells.length;
      if (attack.attacker === "human") {
        lines.push(
          hits > 0
            ? `Your blast at ${formatCoord(attack.target)} hit ${hits} cell${hits === 1 ? "" : "s"}.`
            : `Your blast at ${formatCoord(attack.target)} missed.`,
        );
        if (attack.friendlyCells.length > 0) {
          lines.push(
            `Friendly fire: your blast caught ${attack.friendlyCells.length} of your own cells.`,
          );
        }
      } else {
        lines.push(
          attack.friendlyCells.length > 0 || hits > 0
            ? `Enemy blast at ${formatCoord(attack.target)} struck your fleet.`
            : `Enemy blast at ${formatCoord(attack.target)} missed.`,
        );
      }
    }
    const view = this.engine.visibleStateFor("human");
    for (const explosion of resolution.explosions) {
      if (explosion.owner === "human") {
        const ship = view.ownShips.find((s) => s.id === explosion.shipId);
        lines.push(`Your ${ship?.name ?? "ship"} exploded (radius ${explosion.radius}).`);
      } else {
        lines.push(`An enemy ship exploded (radius ${explosion.radius}).`);
      }
    }
    this.log = [...lines.reverse(), ...this.log].slice(0, 14);
  }

  private newGame(): void {
    this.stopCountdown();
    this.engine = new BattlefieldEngine();
    this.ai = new SimultaneousAI(this.difficulty);
    this.ai.planDeployment(this.engine);
    this.log = [];
    this.busy = false;
    this.selected = null;
    this.status = "Select a ship, then a pivot cell in your zone.";
    this.selectFirstUnplaced();
    this.scene.cameraController.reset();
    this.refresh();
  }

  // ---------- input ----------

  private onSelectCell(rawCell: Vec3): void {
    if (this.busy) return;
    const cell = snapToIntersection(rawCell, this.planes);
    if (this.engine.phase === "deployment") {
      // Clicking a placed ship selects it for repositioning.
      const view = this.engine.visibleStateFor("human");
      const clickedShip = view.ownShips.find((s) =>
        s.cells.some((c) => coordKey(c) === coordKey(cell)),
      );
      if (clickedShip && clickedShip.id !== this.selectedShipId) {
        this.selectedShipId = clickedShip.id;
        this.selected = null;
      } else {
        this.selected = cell;
      }
      this.refresh();
      return;
    }
    if (this.engine.phase === "planning") {
      const view = this.engine.visibleStateFor("human");
      const clickedShip = view.ownShips.find(
        (s) =>
          !s.destroyed &&
          s.cells.some((c) => coordKey(c) === coordKey(cell)),
      );
      // Clicking own ship selects it, unless it is already selected
      // (then the click is a target order, friendly fire included).
      if (clickedShip && clickedShip.id !== this.selectedShipId) {
        this.selectedShipId = clickedShip.id;
        this.refresh();
        return;
      }
      if (this.selectedShipId) {
        const result = this.engine.setOrder("human", {
          shipId: this.selectedShipId,
          type: "attack",
          target: cell,
        });
        if (result.ok) {
          this.sound.orderSet();
          this.selected = cell;
          this.advanceSelection();
        }
      }
      this.refresh();
    }
  }

  private onKey(event: KeyboardEvent): void {
    if (event.key === "r" || event.key === "R") {
      const axes: Axis[] = ["x", "y", "z"];
      this.orientation = axes[(axes.indexOf(this.orientation) + 1) % 3]!;
      this.refresh();
    } else if (["w", "a", "s", "d", "c", "v"].includes(event.key.toLowerCase())) {
      // WS moves Y, AD moves X, C/V moves Z: together they focus
      // a single cell at the three planes' intersection.
      // W/S move Y toward/away from the enemy, A/D move X
      // left/right, C/V move Z down/up.
      const moves: Record<string, [Axis, number]> = {
        w: ["y", 1],
        s: ["y", -1],
        a: ["x", -1],
        d: ["x", 1],
        c: ["z", -1],
        v: ["z", 1],
      };
      const [axis, delta] = moves[event.key.toLowerCase()]!;
      const dims = {
        x: this.engine.config.board.width,
        y: this.engine.config.board.height,
        z: this.engine.config.board.depth,
      };
      const plane = this.planes.find((p) => p.axis === axis)!;
      const current = plane.value ?? Math.floor(dims[axis] / 2);
      plane.value = Math.max(0, Math.min(current + delta, dims[axis] - 1));
      this.hovered = this.focusedCell();
      this.refresh();
    } else if (event.key === " ") {
      event.preventDefault();
      const focus = this.focusedCell();
      if (focus) this.onSelectCell(focus);
    } else if (event.key === "Escape") {
      this.selected = null;
      this.scene.cameraController.unfocus();
      this.refresh();
    } else if (event.key === "Enter") {
      if (this.engine.phase === "deployment") this.confirmPlacement();
      else if (this.engine.phase === "planning") void this.submitOrders();
    }
  }

  // ---------- rendering ----------

  private presentation(): BattlefieldPresentation {
    const view = this.engine.visibleStateFor("human");
    const preview = this.deploymentPreview();
    let previewShip = null;
    if (preview.anchor && this.selectedShipId) {
      const ship = view.ownShips.find((s) => s.id === this.selectedShipId);
      const definition = this.engine.config.fleet.find(
        (d) => d.id === ship?.definitionId,
      );
      if (ship && definition) {
        const cells = footprintWorldCells(
          definition.footprint,
          preview.anchor,
          orientationAlong(this.orientation),
        );
        previewShip = {
          ...ship,
          position: preview.anchor,
          pivotCell: preview.anchor,
          orientation: orientationAlong(this.orientation),
          cells,
          damagedCells: [],
        };
      }
    }

    let blast: Vec3[] = [];
    let friendlyWarning: Vec3[] = [];
    if (this.engine.phase === "planning" && this.hovered && !this.busy) {
      const previewBlast = this.engine.previewBlast("human", this.hovered);
      blast = previewBlast.cells;
      friendlyWarning = previewBlast.friendlyCells;
    }

    return {
      ...EMPTY_PRESENTATION,
      planes: this.planes,
      hovered: this.hovered,
      selected: this.selected ?? this.focusedCell(),
      selectedShipId: this.selectedShipId,
      previewCells: preview.cells,
      previewValid: preview.valid,
      previewShip,
      blastCells: blast,
      friendlyWarningCells: friendlyWarning,
      orderTargets: (this.engine.phase === "planning" ? (view.planning?.ownOrders ?? []) : [])
        .filter((o) => o.type === "attack")
        .map((o) => ({
          shipId: o.shipId,
          target: (o as { target: Vec3 }).target,
        })),
    };
  }

  private refresh(renderHud = true): void {
    const view = this.engine.visibleStateFor("human");
    this.scene.sync(view, this.presentation());
    if (!renderHud) {
      this.hud.setCoord(this.hovered, this.selected);
      return;
    }
    const preview = this.deploymentPreview();
    let planningPreview: string | null = null;
    let planningPreviewOk = true;
    if (this.engine.phase === "planning" && this.hovered) {
      const blast = this.engine.previewBlast("human", this.hovered);
      planningPreview =
        blast.friendlyShipIds.length > 0
          ? `Warning: blast at ${formatCoord(this.hovered)} catches your ${blast.friendlyShipIds
              .map((id) => view.ownShips.find((s) => s.id === id)?.name ?? id)
              .join(", ")}.`
          : `Blast preview at ${formatCoord(this.hovered)} (3×3×3). Click to order selected ship.`;
      planningPreviewOk = blast.friendlyShipIds.length === 0;
    }

    const orders = new Map(
      (view.planning?.ownOrders ?? []).map((o) => [o.shipId, o]),
    );
    const model: HudModel = {
      phase: this.busy
        ? "resolving"
        : this.engine.phase === "deployment"
          ? "deployment"
          : this.engine.phase === "planning"
            ? "planning"
            : "finished",
      status: this.status,
      round: this.busy && this.engine.phase === "planning" ? this.engine.round - 1 : this.engine.round,
      countdownSeconds: this.countdown,
      ships: view.ownShips.map((ship) => {
        const order = orders.get(ship.id);
        return {
          id: ship.id,
          name: ship.name,
          cells: ship.maxHealth,
          health: ship.health,
          maxHealth: ship.maxHealth,
          placed: ship.position !== null,
          destroyed: ship.destroyed,
          orderLabel: order
            ? order.type === "attack"
              ? `Attack ${formatCoord(order.target)}`
              : "Hold"
            : null,
        };
      }),
      selectedShipId: this.selectedShipId,
      orientation: this.orientation,
      previewMessage:
        this.engine.phase === "deployment" ? preview.message : planningPreview,
      previewOk:
        this.engine.phase === "deployment" ? preview.valid : planningPreviewOk,
      canConfirmPlacement: preview.valid && preview.anchor !== null,
      canStartBattle: this.engine.readyToStart(),
      difficulty: this.difficulty,
      enemyShipsDestroyed: view.enemyShipsDestroyed,
      enemyShipsTotal: this.engine.config.fleet.length,
      log: this.log,
      planes: this.planes,
      boardDims: {
        x: this.engine.config.board.width,
        y: this.engine.config.board.height,
        z: this.engine.config.board.depth,
      },
      outcome: this.engine.outcome,
      soundOn: this.sound.enabled,
    };
    this.hud.render(model);
    this.hud.setCoord(this.hovered, this.selected);
  }
}

new App();
