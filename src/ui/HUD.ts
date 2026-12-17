import type { Axis, Phase, PlayerId, Vec3 } from "../game/types";
import type { AIDifficulty } from "../players/ai/AIPlayer";
import { formatCoord } from "../rendering/coordinates";

export interface ShipRow {
  id: string;
  label: string;
  length: number;
  health: number;
  placed: boolean;
  destroyed: boolean;
  selected: boolean;
}

export interface HudModel {
  phase: Phase;
  turn: PlayerId;
  winner: PlayerId | null;
  view: PlayerId;
  depth: number | null;
  busy: boolean;
  status: string;
  selected: Vec3 | null;
  difficulty: AIDifficulty;
  orientation: Axis;
  previewMessage: string | null;
  previewValid: boolean | null;
  canConfirmPlacement: boolean;
  canStartBattle: boolean;
  canFire: boolean;
  humanFleet: ShipRow[];
  enemySunk: string[];
  enemyRemaining: number[];
  log: string[];
}

export interface HudCallbacks {
  onView: (view: PlayerId) => void;
  onDepth: (depth: number | null) => void;
  onResetCamera: () => void;
  onSelectShip: (shipId: string) => void;
  onOrientation: (axis: Axis) => void;
  onConfirmPlacement: () => void;
  onUndo: () => void;
  onResetDeployment: () => void;
  onRandomizeRemaining: () => void;
  onRandomizeAll: () => void;
  onStartBattle: () => void;
  onFire: () => void;
  onNewGame: () => void;
  onDifficulty: (difficulty: AIDifficulty) => void;
}

/**
 * DOM HUD over the full-viewport canvas: status pill, battlefield
 * toggle, depth selector, contextual deployment/combat panel, fleet
 * status, combat log, coordinate badge. Renders from a view model;
 * never mutates game state.
 */
export class HUD {
  private readonly root: HTMLElement;
  private coordEl: HTMLElement | null = null;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    root.addEventListener("click", (e) => {
      const target = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
      if (!target || target.hasAttribute("disabled")) return;
      const action = target.dataset.action!;
      const value = target.dataset.value;
      switch (action) {
        case "view": callbacks.onView(value as PlayerId); break;
        case "depth": callbacks.onDepth(value === "all" ? null : Number(value)); break;
        case "reset-camera": callbacks.onResetCamera(); break;
        case "select-ship": callbacks.onSelectShip(value!); break;
        case "orientation": callbacks.onOrientation(value as Axis); break;
        case "confirm-placement": callbacks.onConfirmPlacement(); break;
        case "undo": callbacks.onUndo(); break;
        case "reset-deployment": callbacks.onResetDeployment(); break;
        case "randomize-remaining": callbacks.onRandomizeRemaining(); break;
        case "randomize-all": callbacks.onRandomizeAll(); break;
        case "start-battle": callbacks.onStartBattle(); break;
        case "fire": callbacks.onFire(); break;
        case "new-game": callbacks.onNewGame(); break;
      }
    });
    root.addEventListener("change", (e) => {
      const target = e.target as HTMLSelectElement;
      if (target.dataset.action === "difficulty") {
        callbacks.onDifficulty(target.value as AIDifficulty);
      }
    });
  }

  setCoord(hovered: Vec3 | null, selected: Vec3 | null): void {
    if (!this.coordEl) return;
    const shown = hovered ?? selected;
    const same =
      hovered && selected &&
      hovered.x === selected.x && hovered.y === selected.y && hovered.z === selected.z;
    this.coordEl.textContent = shown
      ? `${formatCoord(shown)}${selected && hovered && !same ? `  ·  selected ${formatCoord(selected)}` : ""}`
      : "hover a cell";
  }

  render(model: HudModel): void {
    const phaseLabel =
      model.phase === "deployment"
        ? "Deployment"
        : model.phase === "finished"
          ? model.winner === "human"
            ? "Victory"
            : "Defeat"
          : model.turn === "human"
            ? "Your turn"
            : "Enemy turn";

    const depthButtons = ["all", "0", "1", "2", "3"]
      .map((value) => {
        const active =
          value === "all" ? model.depth === null : model.depth === Number(value);
        const label = value === "all" ? "All layers" : `Z${value}`;
        return `<button class="seg ${active ? "active" : ""}" data-action="depth" data-value="${value}">${label}</button>`;
      })
      .join("");

    const panel =
      model.phase === "deployment"
        ? this.deploymentPanel(model)
        : this.combatPanel(model);

    const banner =
      model.phase === "finished"
        ? `<div class="banner">
             <h2>${model.winner === "human" ? "Enemy fleet destroyed" : "Your fleet has fallen"}</h2>
             <button class="primary" data-action="new-game">New game</button>
           </div>`
        : "";

    this.root.innerHTML = `
      <header class="pill top-left">
        <span class="title">Space Battleship</span>
        <span class="sep"></span>
        <span class="phase">${phaseLabel}</span>
      </header>

      <nav class="pill top-right">
        <button class="seg ${model.view === "human" ? "active" : ""}" data-action="view" data-value="human">Your Fleet</button>
        <button class="seg enemy ${model.view === "ai" ? "active" : ""}" data-action="view" data-value="ai">Enemy Sector</button>
        <span class="sep"></span>
        <button class="seg" data-action="reset-camera" title="Reset camera">⌂</button>
      </nav>

      <aside class="panel">${panel}</aside>

      <div class="pill depth-bar">
        <span class="depth-label">Depth</span>${depthButtons}
      </div>

      <div class="pill coord-badge" id="coord-badge">hover a cell</div>
      <div class="hint">drag orbit · scroll zoom · click select · right-click cancel · double-click focus · 1–4 depth · R rotate · Tab switch</div>
      ${banner}
    `;
    this.coordEl = this.root.querySelector("#coord-badge");
  }

  private deploymentPanel(model: HudModel): string {
    const ships = model.humanFleet
      .map(
        (ship) => `
        <button class="ship-row ${ship.selected ? "selected" : ""} ${ship.placed ? "placed" : ""}"
                data-action="select-ship" data-value="${ship.id}">
          <span>${ship.label}</span>
          <span class="ship-meta">${"▮".repeat(ship.length)} ${ship.placed ? "deployed" : "awaiting"}</span>
        </button>`,
      )
      .join("");
    const orientations = (["x", "y", "z"] as Axis[])
      .map(
        (axis) =>
          `<button class="seg ${model.orientation === axis ? "active" : ""}" data-action="orientation" data-value="${axis}">${axis.toUpperCase()}${axis === "x" ? " →" : axis === "y" ? " ↑" : " ⤢"}</button>`,
      )
      .join("");
    const preview = model.previewMessage
      ? `<p class="preview ${model.previewValid ? "ok" : "bad"}">${model.previewMessage}</p>`
      : `<p class="preview">Select a ship, click an anchor cell, choose orientation.</p>`;

    return `
      <h3>Deploy your fleet</h3>
      <div class="ship-list">${ships}</div>
      <div class="row"><span class="row-label">Orientation</span>${orientations}</div>
      ${preview}
      <button class="primary" data-action="confirm-placement" ${model.canConfirmPlacement ? "" : "disabled"}>Confirm placement</button>
      <div class="row wrap">
        <button data-action="undo">Undo</button>
        <button data-action="reset-deployment">Reset</button>
        <button data-action="randomize-remaining">Randomize remaining</button>
        <button data-action="randomize-all">Randomize all</button>
      </div>
      <div class="row">
        <span class="row-label">Enemy AI</span>
        <select data-action="difficulty">
          <option value="hunt-target" ${model.difficulty === "hunt-target" ? "selected" : ""}>Hunt-and-target</option>
          <option value="random" ${model.difficulty === "random" ? "selected" : ""}>Random</option>
        </select>
      </div>
      <button class="primary start" data-action="start-battle" ${model.canStartBattle ? "" : "disabled"}>Start battle</button>
      <p class="status">${model.status}</p>
    `;
  }

  private combatPanel(model: HudModel): string {
    const fleet = model.humanFleet
      .map(
        (ship) => `
        <div class="fleet-row ${ship.destroyed ? "destroyed" : ""}">
          <span>${ship.label}</span>
          <span class="hp">${"▮".repeat(ship.health)}${"▯".repeat(ship.length - ship.health)}</span>
        </div>`,
      )
      .join("");
    const log = model.log
      .slice(-8)
      .map((entry) => `<li>${entry}</li>`)
      .join("");
    const targetLabel = model.selected
      ? `Target ${formatCoord(model.selected)}`
      : "Select a target in the Enemy Sector";

    return `
      <h3>${model.phase === "finished" ? "Battle over" : "Combat"}</h3>
      <p class="status">${model.status}</p>
      <p class="target">${targetLabel}</p>
      <button class="primary fire" data-action="fire" ${model.canFire ? "" : "disabled"}>Fire</button>
      <h4>Your fleet</h4>
      <div class="fleet-list">${fleet}</div>
      <h4>Enemy fleet</h4>
      <p class="enemy-info">
        ${model.enemySunk.length ? `Destroyed: ${model.enemySunk.join(", ")}<br>` : ""}
        Remaining lengths: ${model.enemyRemaining.join(", ") || "none"}
      </p>
      <h4>Combat log</h4>
      <ul class="log">${log || "<li>No shots fired yet.</li>"}</ul>
      <button data-action="new-game">New game</button>
    `;
  }
}
