import "./styles/main.css";
import { FLEET_SPECS } from "./game/GameConfig";
import { GameEngine } from "./game/GameEngine";
import type { PlacementValidation } from "./game/Placement";
import type {
  Axis,
  PlayerId,
  Ship,
  ShotRecord,
  Vec3,
} from "./game/types";
import { InputController } from "./controllers/InputController";
import type { CameraPose } from "./controllers/CameraController";
import { AIPlayer, type AIDifficulty } from "./players/ai/AIPlayer";
import { cellToWorld, formatCoord } from "./rendering/coordinates";
import { SceneManager } from "./rendering/SceneManager";
import { HUD, type HudModel } from "./ui/HUD";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

function shipLabel(type: string): string {
  return FLEET_SPECS.find((s) => s.type === type)?.label ?? type;
}

/**
 * Application controller: owns presentation state (active battlefield,
 * depth layer, hover/selection, deployment preview, per-view camera
 * poses) and sequences turns/animations. All rules go through
 * GameEngine; all drawing goes through SceneManager/HUD.
 */
class App {
  private engine = new GameEngine();
  private ai: AIPlayer;
  private difficulty: AIDifficulty = "hunt-target";
  private readonly scene: SceneManager;
  private readonly hud: HUD;

  private view: PlayerId = "human";
  private depth: number | null = null;
  private hovered: Vec3 | null = null;
  private selected: Vec3 | null = null;
  private selectedShipId: string | null = null;
  private orientation: Axis = "x";
  private busy = false;
  private status = "Deploy your fleet, or randomize and start.";
  private poses: Record<PlayerId, CameraPose | null> = { human: null, ai: null };

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement) {
    this.ai = new AIPlayer(this.difficulty);
    this.scene = new SceneManager(canvas);
    this.hud = new HUD(hudRoot, {
      onView: (view) => this.switchView(view),
      onDepth: (depth) => {
        this.depth = depth;
        this.sync();
      },
      onResetCamera: () => this.scene.cameraController.reset(),
      onSelectShip: (shipId) => {
        this.selectedShipId = shipId;
        const ship = this.engine.fleetOf("human").find((s) => s.id === shipId);
        if (ship?.anchor) {
          this.selected = { ...ship.anchor };
          this.orientation = ship.orientation;
        }
        this.sync();
      },
      onOrientation: (axis) => {
        this.orientation = axis;
        this.sync();
      },
      onConfirmPlacement: () => this.confirmPlacement(),
      onUndo: () => {
        if (this.engine.undoLastPlacement()) this.status = "Placement undone.";
        this.afterDeploymentChange();
      },
      onResetDeployment: () => {
        this.engine.resetDeployment("human");
        this.status = "Deployment cleared.";
        this.afterDeploymentChange();
      },
      onRandomizeRemaining: () => {
        this.status = this.engine.randomizeRemaining("human")
          ? "Remaining ships deployed at random."
          : "No valid completion from current placements.";
        this.afterDeploymentChange();
      },
      onRandomizeAll: () => {
        this.engine.randomizeDeployment("human");
        this.status = "Fleet deployed at random. Adjust or start battle.";
        this.afterDeploymentChange();
      },
      onStartBattle: () => this.startBattle(),
      onFire: () => void this.fire(),
      onNewGame: () => this.newGame(),
      onDifficulty: (difficulty) => {
        this.difficulty = difficulty;
        this.ai = new AIPlayer(difficulty);
        this.status = `Enemy AI: ${difficulty === "random" ? "Random" : "Hunt-and-target"}.`;
        this.sync();
      },
    });

    new InputController(
      canvas,
      (x, y) => this.scene.pickCell(x, y, this.depth),
      {
        onHover: (cell) => {
          this.hovered = cell;
          this.syncScene();
          this.hud.setCoord(this.hovered, this.selected);
        },
        onSelect: (cell) => {
          if (this.busy) return;
          this.selected = cell;
          this.sync();
        },
        onCancel: () => {
          this.selected = null;
          this.sync();
        },
        onFocus: (cell) => this.scene.cameraController.focusOn(cellToWorld(cell)),
        onRoll: (delta) => this.scene.cameraController.roll(delta),
        onInteractStart: () => this.scene.cameraController.cancelTransition(),
      },
    );

    window.addEventListener("keydown", (e) => this.onKey(e));
    this.selectFirstUnplaced();
    this.sync();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key >= "1" && e.key <= "4") {
      this.depth = Number(e.key) - 1;
      this.sync();
    } else if (e.key === "0") {
      this.depth = null;
      this.sync();
    } else if (e.key === "r" || e.key === "R") {
      const axes: Axis[] = ["x", "y", "z"];
      this.orientation = axes[(axes.indexOf(this.orientation) + 1) % 3]!;
      this.sync();
    } else if (e.key === "Tab") {
      e.preventDefault();
      this.switchView(this.view === "human" ? "ai" : "human");
    } else if (e.key === "Escape") {
      this.selected = null;
      this.scene.cameraController.unfocus();
      this.sync();
    } else if (e.key === "Enter") {
      if (this.engine.phase === "deployment") this.confirmPlacement();
      else void this.fire();
    }
  }

  private selectFirstUnplaced(): void {
    const unplaced = this.engine.fleetOf("human").find((s) => s.anchor === null);
    this.selectedShipId = unplaced?.id ?? this.selectedShipId;
  }

  private afterDeploymentChange(): void {
    this.selectFirstUnplaced();
    this.selected = null;
    this.sync();
  }

  private preview(): {
    validation: PlacementValidation | null;
    ghost: Ship | null;
  } {
    if (this.engine.phase !== "deployment" || !this.selectedShipId) {
      return { validation: null, ghost: null };
    }
    const anchor = this.selected ?? this.hovered;
    if (!anchor) return { validation: null, ghost: null };
    const validation = this.engine.previewPlacement(
      "human",
      this.selectedShipId,
      anchor,
      this.orientation,
    );
    const ship = this.engine.fleetOf("human").find((s) => s.id === this.selectedShipId);
    const ghost: Ship | null = ship
      ? { ...ship, anchor: { ...anchor }, orientation: this.orientation }
      : null;
    return { validation, ghost };
  }

  private confirmPlacement(): void {
    if (!this.selectedShipId || !this.selected) return;
    const result = this.engine.placeShip(
      "human",
      this.selectedShipId,
      this.selected,
      this.orientation,
    );
    if (!result.ok) {
      this.status = result.message;
      this.sync();
      return;
    }
    const ship = this.engine.fleetOf("human").find((s) => s.id === this.selectedShipId);
    this.status = `${ship ? shipLabel(ship.type) : "Ship"} deployed at ${formatCoord(this.selected)}.`;
    this.selected = null;
    this.selectFirstUnplaced();
    if (this.engine.canStartBattle()) {
      this.status = "Fleet deployed. Start the battle when ready.";
    }
    this.sync();
  }

  private startBattle(): void {
    if (!this.engine.startBattle()) return;
    this.selected = null;
    this.status = "Battle stations. Select a target in the Enemy Sector.";
    this.switchView("ai");
  }

  private switchView(view: PlayerId): void {
    if (view === this.view) {
      this.sync();
      return;
    }
    this.poses[this.view] = this.scene.cameraController.pose();
    this.view = view;
    const pose = this.poses[view];
    if (pose) this.scene.cameraController.goToPose(pose);
    this.sync();
  }

  private logLines(): string[] {
    return this.engine.state.log.map((record) => this.describeShot(record));
  }

  private describeShot(record: ShotRecord): string {
    const coord = formatCoord(record.target);
    if (record.attacker === "human") {
      if (record.outcome === "miss") return `Your shot at ${coord} missed.`;
      if (record.outcome === "hit") return `Direct hit at ${coord}!`;
      return `Enemy ${shipLabel(record.sunkShipType ?? "")} destroyed at ${coord}!`;
    }
    if (record.outcome === "miss") return `Enemy shot at ${coord} missed.`;
    if (record.outcome === "hit") return `Your vessel was hit at ${coord}!`;
    return `Your ${shipLabel(record.sunkShipType ?? "")} was destroyed at ${coord}!`;
  }

  private async fire(): Promise<void> {
    if (
      this.busy ||
      this.engine.phase !== "battle" ||
      this.engine.state.turn !== "human" ||
      !this.selected
    ) {
      return;
    }
    if (this.view !== "ai") this.switchView("ai");
    const target = this.selected;
    const result = this.engine.fire("human", target);
    if (!result.ok) {
      this.status = result.message;
      this.sync();
      return;
    }
    this.busy = true;
    this.selected = null;
    this.status = `Firing at ${formatCoord(target)}…`;
    this.syncHud();
    await this.scene.effects.playShot(target, result.record.outcome, false);
    this.status = this.describeShot(result.record);
    this.sync();

    if (this.isFinished()) {
      this.busy = false;
      this.sync();
      return;
    }

    await delay(750);
    this.switchView("human");
    this.status = "Incoming enemy fire…";
    this.syncHud();
    await delay(650);

    const aiResult = this.ai.takeTurn(this.engine);
    if (aiResult.ok) {
      await this.scene.effects.playShot(
        aiResult.record.target,
        aiResult.record.outcome,
        true,
      );
      this.status = this.describeShot(aiResult.record);
    }
    this.sync();

    if (!this.isFinished()) {
      await delay(750);
      this.switchView("ai");
      this.status = "Your turn. Select a target.";
    }
    this.busy = false;
    this.sync();
  }

  private isFinished(): boolean {
    return this.engine.state.phase === "finished";
  }

  private newGame(): void {
    this.engine = new GameEngine();
    this.ai = new AIPlayer(this.difficulty);
    this.view = "human";
    this.depth = null;
    this.hovered = null;
    this.selected = null;
    this.orientation = "x";
    this.busy = false;
    this.poses = { human: null, ai: null };
    this.status = "Deploy your fleet, or randomize and start.";
    this.scene.cameraController.reset();
    this.selectFirstUnplaced();
    this.sync();
  }

  private syncScene(): void {
    const { validation, ghost } = this.preview();
    const inDeployment = this.engine.phase === "deployment" && this.view === "human";
    this.scene.sync(this.engine.state, {
      owner: this.view,
      depth: this.depth,
      hovered: this.hovered,
      selected: this.selected,
      previewCells: inDeployment && validation ? validation.cells : [],
      previewValid: inDeployment && validation ? validation.ok : null,
      previewShip: inDeployment ? ghost : null,
    });
  }

  private syncHud(): void {
    const { validation } = this.preview();
    const humanView = this.engine.viewFor("human");
    const model: HudModel = {
      phase: this.engine.phase,
      turn: this.engine.state.turn,
      winner: this.engine.state.winner,
      view: this.view,
      depth: this.depth,
      busy: this.busy,
      status: this.status,
      selected: this.selected,
      difficulty: this.difficulty,
      orientation: this.orientation,
      previewMessage:
        this.engine.phase !== "deployment"
          ? null
          : validation
            ? validation.ok
              ? `Valid placement at ${formatCoord(this.selected ?? this.hovered)} (${this.orientation.toUpperCase()}).`
              : validation.message
            : null,
      previewValid: validation ? validation.ok : null,
      canConfirmPlacement: Boolean(
        this.selectedShipId && this.selected && validation?.ok,
      ),
      canStartBattle: this.engine.canStartBattle(),
      canFire: Boolean(
        !this.busy &&
          this.engine.phase === "battle" &&
          this.engine.state.turn === "human" &&
          this.selected &&
          this.view === "ai",
      ),
      humanFleet: this.engine.fleetOf("human").map((ship) => ({
        id: ship.id,
        label: shipLabel(ship.type),
        length: ship.length,
        health: ship.health,
        placed: ship.anchor !== null,
        destroyed: ship.status === "destroyed",
        selected: ship.id === this.selectedShipId,
      })),
      enemySunk: humanView.sunkShipTypes.map(shipLabel),
      enemyRemaining: [...humanView.remainingShipLengths],
      log: this.logLines(),
    };
    this.hud.render(model);
    this.hud.setCoord(this.hovered, this.selected);
  }

  private sync(): void {
    this.syncScene();
    this.syncHud();
  }
}

const canvas = document.getElementById("scene") as HTMLCanvasElement;
const hudRoot = document.getElementById("hud") as HTMLElement;
new App(canvas, hudRoot);
