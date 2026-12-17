import type { Axis, Vec3 } from "../game/types";
import { formatCoord } from "../rendering/coordinates";

export interface ShipRow {
  id: string;
  name: string;
  cells: number;
  health: number;
  maxHealth: number;
  placed: boolean;
  destroyed: boolean;
  /** Planning: current order summary, e.g. "Attack X9·Y5·Z2" / "Hold". */
  orderLabel: string | null;
}

export interface HudModel {
  phase: "deployment" | "planning" | "resolving" | "finished";
  status: string;
  round: number;
  countdownSeconds: number | null;
  ships: ShipRow[];
  selectedShipId: string | null;
  orientation: Axis;
  previewMessage: string | null;
  previewOk: boolean;
  canConfirmPlacement: boolean;
  canStartBattle: boolean;
  difficulty: "random" | "sweep";
  enemyShipsDestroyed: number;
  enemyShipsTotal: number;
  log: string[];
  /** Two independent targeting planes. */
  planes: Array<{ axis: Axis; value: number | null }>;
  boardDims: { x: number; y: number; z: number };
  outcome: "human" | "ai" | "draw" | null;
  soundOn: boolean;
}

export interface HudCallbacks {
  onSelectShip: (shipId: string) => void;
  onOrientation: (axis: Axis) => void;
  onConfirmPlacement: () => void;
  onUndo: () => void;
  onResetDeployment: () => void;
  onRandomize: () => void;
  onStartBattle: () => void;
  onHold: () => void;
  onSubmitOrders: () => void;
  onDifficulty: (difficulty: "random" | "sweep") => void;
  onPlaneValue: (slot: number, value: number | null) => void;
  onResetCamera: () => void;
  onNewGame: () => void;
  onToggleSound: () => void;
}

/**
 * DOM HUD: status pill, contextual panel (deployment / planning),
 * depth selector, coordinate badge, combat log, victory banner.
 * Renders from a view model; callbacks only, never mutates state.
 */
export class HUD {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;
  private coordEl: HTMLElement | null = null;
  private phaseEl: HTMLElement | null = null;
  private lastCoord = "";

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.root.addEventListener("click", (event) => {
      const target = (event.target as HTMLElement).closest<HTMLElement>(
        "[data-action]",
      );
      if (!target || target.hasAttribute("disabled")) return;
      const action = target.dataset.action!;
      const value = target.dataset.value;
      switch (action) {
        case "select-ship": this.callbacks.onSelectShip(value!); break;
        case "orientation": this.callbacks.onOrientation(value as Axis); break;
        case "confirm-placement": this.callbacks.onConfirmPlacement(); break;
        case "undo": this.callbacks.onUndo(); break;
        case "reset-deployment": this.callbacks.onResetDeployment(); break;
        case "randomize": this.callbacks.onRandomize(); break;
        case "start-battle": this.callbacks.onStartBattle(); break;
        case "hold": this.callbacks.onHold(); break;
        case "submit": this.callbacks.onSubmitOrders(); break;
        case "plane-toggle": {
          const slot = Number(target.dataset.slot);
          const isOff = target.dataset.value === "off";
          this.callbacks.onPlaneValue(
            slot,
            isOff ? Number(target.dataset.current) : null,
          );
          break;
        }
        case "plane-step": {
          const slot = Number(target.dataset.slot);
          const current = Number(target.dataset.current);
          this.callbacks.onPlaneValue(slot, current + Number(value));
          break;
        }
        case "reset-camera": this.callbacks.onResetCamera(); break;
        case "new-game": this.callbacks.onNewGame(); break;
        case "toggle-sound": this.callbacks.onToggleSound(); break;
      }
    });
    this.root.addEventListener("input", (event) => {
      const target = event.target as HTMLInputElement;
      if (target.dataset.action === "plane-slider") {
        this.callbacks.onPlaneValue(
          Number(target.dataset.slot),
          Number(target.value),
        );
      }
    });
    this.root.addEventListener("change", (event) => {
      const target = event.target as HTMLElement;
      if (target.dataset.action === "difficulty") {
        this.callbacks.onDifficulty(
          (target as HTMLSelectElement).value as "random" | "sweep",
        );
      }
    });
  }

  /** Update countdown text in place; full re-render would detach
   *  buttons mid-click. */
  setPhaseLabel(text: string): void {
    if (this.phaseEl && this.phaseEl.textContent !== text) {
      this.phaseEl.textContent = text;
    }
  }

  setCoord(hovered: Vec3 | null, selected: Vec3 | null): void {
    if (!this.coordEl) return;
    const text =
      hovered && selected && formatCoord(hovered) !== formatCoord(selected)
        ? `${formatCoord(hovered)} · selected ${formatCoord(selected)}`
        : formatCoord(selected ?? hovered);
    if (text === this.lastCoord) return;
    this.lastCoord = text;
    this.coordEl.textContent = text;
  }

  render(model: HudModel): void {
    const phaseLabel =
      model.phase === "deployment"
        ? "Deployment"
        : model.phase === "planning"
          ? `Round ${model.round} · Planning${model.countdownSeconds !== null ? ` · ${Math.ceil(model.countdownSeconds)}s` : ""}`
          : model.phase === "resolving"
            ? `Round ${model.round} · Resolving`
            : "Battle over";

    const shipRows = model.ships
      .map((ship) => {
        const meta =
          model.phase === "deployment"
            ? ship.placed
              ? "deployed"
              : "awaiting"
            : ship.destroyed
              ? "destroyed"
              : (ship.orderLabel ?? "Hold (default)");
        const hp =
          model.phase === "deployment"
            ? "●".repeat(ship.cells)
            : "●".repeat(ship.health) + "○".repeat(ship.maxHealth - ship.health);
        return `<button class="ship-row ${ship.id === model.selectedShipId ? "selected" : ""} ${ship.placed ? "placed" : ""}" data-action="select-ship" data-value="${ship.id}" ${ship.destroyed ? "disabled" : ""}>
          <span>${ship.name} <span class="ship-meta">${hp}</span></span>
          <span class="ship-meta">${meta}</span>
        </button>`;
      })
      .join("");

    const panel =
      model.phase === "deployment"
        ? `<div class="panel">
            <h3>Deploy your fleet</h3>
            <p class="status">${model.status}</p>
            <div class="ship-list">${shipRows}</div>
            <div class="row"><span class="row-label">Axis</span>
              ${(["x", "y", "z"] as Axis[])
                .map(
                  (axis) =>
                    `<button class="seg ${model.orientation === axis ? "active" : ""}" data-action="orientation" data-value="${axis}">${axis.toUpperCase()}${axis === "x" ? "→" : axis === "y" ? "↑" : "⤢"}</button>`,
                )
                .join("")}
              <span class="row-label">pivot = engine node</span>
            </div>
            ${model.previewMessage ? `<p class="preview ${model.previewOk ? "ok" : "bad"}">${model.previewMessage}</p>` : ""}
            <button class="primary" data-action="confirm-placement" ${model.canConfirmPlacement ? "" : "disabled"}>Confirm placement</button>
            <div class="row wrap">
              <button data-action="undo">Undo</button>
              <button data-action="reset-deployment">Reset</button>
              <button data-action="randomize">Randomize (spread)</button>
            </div>
            <div class="row"><span class="row-label">AI</span>
              <select data-action="difficulty">
                <option value="sweep" ${model.difficulty === "sweep" ? "selected" : ""}>Sweep (hard)</option>
                <option value="random" ${model.difficulty === "random" ? "selected" : ""}>Random (easy)</option>
              </select>
            </div>
            <button class="primary start" data-action="start-battle" ${model.canStartBattle ? "" : "disabled"}>Start battle</button>
          </div>`
        : `<div class="panel">
            <h3>${model.phase === "finished" ? "Battle over" : `Round ${model.round}`}</h3>
            <p class="status">${model.status}</p>
            <div class="ship-list">${shipRows}</div>
            ${
              model.phase === "planning"
                ? `<div class="row wrap">
                     <button data-action="hold">Hold selected ship</button>
                   </div>
                   ${model.previewMessage ? `<p class="preview ${model.previewOk ? "ok" : "bad"}">${model.previewMessage}</p>` : ""}
                   <button class="primary fire" data-action="submit">Submit orders</button>`
                : ""
            }
            <p class="enemy-info">Enemy ships destroyed: ${model.enemyShipsDestroyed} / ${model.enemyShipsTotal}</p>
            <h4>Combat log</h4>
            <ul class="log">${model.log.map((line) => `<li>${line}</li>`).join("")}</ul>
            <div class="row"><button data-action="new-game">New game</button></div>
          </div>`;

    const planeColors = ["#f87171", "#4ade80", "#60a5fa"];
    const planeControls = model.planes
      .map((plane, slot) => {
        const max = model.boardDims[plane.axis] - 1;
        const value = plane.value ?? Math.floor(max / 2);
        const color = planeColors[slot % planeColors.length];
        return `<span class="plane-control" style="--plane-color:${color}">
          <span class="plane-name">${plane.axis.toUpperCase()}</span>
          <button data-action="plane-step" data-slot="${slot}" data-current="${value}" data-value="-1" title="Move ${plane.axis.toUpperCase()} plane down">−</button>
          <input type="range" min="0" max="${max}" step="1" value="${value}" data-action="plane-slider" data-slot="${slot}" />
          <button data-action="plane-step" data-slot="${slot}" data-current="${value}" data-value="1" title="Move ${plane.axis.toUpperCase()} plane up">+</button>
          <span class="plane-value">${plane.value === null ? "off" : plane.value}</span>
          <button class="plane-toggle ${plane.value === null ? "" : "on"}" data-action="plane-toggle" data-slot="${slot}" data-current="${value}" data-value="${plane.value === null ? "off" : "on"}">${plane.value === null ? "On" : "Off"}</button>
        </span>`;
      })
      .join("");
    const focusLabel = model.planes.every((plane) => plane.value !== null)
      ? `Focus ${model.planes.map((plane) => `${plane.axis.toUpperCase()}${plane.value}`).join(" · ")}`
      : "Planes";

    const banner =
      model.phase === "finished" && model.outcome
        ? `<div class="banner"><h2>${
            model.outcome === "human"
              ? "Victory"
              : model.outcome === "ai"
                ? "Defeat"
                : "Mutual destruction — draw"
          }</h2><button class="primary" data-action="new-game">New game</button></div>`
        : "";

    this.root.innerHTML = `
      <div class="pill top-left"><span class="title">Space Battleship</span><span class="sep"></span><span class="phase">${phaseLabel}</span></div>
      <div class="pill top-right"><button data-action="toggle-sound" title="Toggle sound">${model.soundOn ? "♪ Sound" : "♪ Muted"}</button><button data-action="reset-camera" title="Reset camera">⌂ Camera</button></div>
      ${panel}
      <div class="pill coord-badge">—</div>
      <div class="pill depth-bar"><span class="depth-label">${focusLabel}</span>${planeControls}</div>
      <div class="hint">Drag tilt/turn · scroll zoom · right-drag pan · click select/target · R rotate ship · WS move Y (toward enemy) · AD move X · C/V move Z down/up · Space target focused cell · Enter confirm/submit · Esc cancel</div>
      ${banner}
    `;
    this.coordEl = this.root.querySelector(".coord-badge");
    this.phaseEl = this.root.querySelector(".phase");
    this.lastCoord = "";
  }
}
