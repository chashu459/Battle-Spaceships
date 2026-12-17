import { buildPlayerView, createGameState } from "./Board";
import { allDeployed, findShip } from "./Fleet";
import {
  randomizeFleet,
  randomizeUnplaced,
  validatePlacement,
  type PlacementValidation,
} from "./Placement";
import { createSeededRng } from "./rng";
import { resolveAction } from "./actions/ActionResolver";
import type { ActionResult } from "./actions/types";
import type {
  Axis,
  GameState,
  PlayerId,
  PlayerView,
  Rng,
  Ship,
  Vec3,
} from "./types";

export interface GameEngineOptions {
  /** Seed for AI deployment (and any engine-side randomness). */
  seed?: number;
  rng?: Rng;
}

/**
 * Owns authoritative state and every legal mutation of it.
 * Rendering/UI read state and call these methods; they never mutate
 * state directly. The AI fleet is deployed randomly at construction
 * using the same placement rules as the human fleet.
 */
export class GameEngine {
  readonly state: GameState;
  private readonly rng: Rng;
  /** Ship ids in human placement order, for undo. Deployment UI state. */
  private placementHistory: string[] = [];

  constructor(options: GameEngineOptions = {}) {
    this.state = createGameState();
    this.rng = options.rng ?? createSeededRng(options.seed ?? Date.now());
    randomizeFleet(this.state.players.ai.fleet, this.rng);
  }

  get phase() {
    return this.state.phase;
  }

  fleetOf(player: PlayerId): readonly Ship[] {
    return this.state.players[player].fleet;
  }

  viewFor(player: PlayerId): PlayerView {
    return buildPlayerView(this.state, player);
  }

  /** Preview validation for the deployment UI; does not mutate. */
  previewPlacement(
    player: PlayerId,
    shipId: string,
    anchor: Vec3,
    orientation: Axis,
  ): PlacementValidation {
    const ship = findShip(this.state.players[player].fleet, shipId);
    if (!ship) {
      return {
        ok: false,
        reason: "unknown-ship",
        message: `Unknown ship: ${shipId}`,
        cells: [],
      };
    }
    return validatePlacement(
      this.state.players[player].fleet,
      ship.length,
      anchor,
      orientation,
      shipId,
    );
  }

  placeShip(
    player: PlayerId,
    shipId: string,
    anchor: Vec3,
    orientation: Axis,
  ): PlacementValidation {
    if (this.state.phase !== "deployment") {
      return {
        ok: false,
        reason: "wrong-phase",
        message: "Deployment is already complete.",
        cells: [],
      };
    }
    const validation = this.previewPlacement(player, shipId, anchor, orientation);
    if (!validation.ok) return validation;
    const ship = findShip(this.state.players[player].fleet, shipId) as Ship;
    ship.anchor = { ...anchor };
    ship.orientation = orientation;
    ship.status = "deployed";
    if (player === "human") {
      this.placementHistory = this.placementHistory.filter((id) => id !== shipId);
      this.placementHistory.push(shipId);
    }
    return validation;
  }

  removeShip(player: PlayerId, shipId: string): boolean {
    if (this.state.phase !== "deployment") return false;
    const ship = findShip(this.state.players[player].fleet, shipId);
    if (!ship || ship.anchor === null) return false;
    ship.anchor = null;
    ship.status = "unplaced";
    this.placementHistory = this.placementHistory.filter((id) => id !== shipId);
    return true;
  }

  /** Undo the human's most recent manual/random placement. */
  undoLastPlacement(): boolean {
    const shipId = this.placementHistory[this.placementHistory.length - 1];
    if (!shipId) return false;
    return this.removeShip("human", shipId);
  }

  resetDeployment(player: PlayerId): void {
    if (this.state.phase !== "deployment") return;
    for (const ship of this.state.players[player].fleet) {
      ship.anchor = null;
      ship.status = "unplaced";
      ship.health = ship.maxHealth;
    }
    if (player === "human") this.placementHistory = [];
  }

  /** Randomize only the ships the player has not placed yet. */
  randomizeRemaining(player: PlayerId): boolean {
    if (this.state.phase !== "deployment") return false;
    const before = new Set(
      this.state.players[player].fleet
        .filter((s) => s.anchor !== null)
        .map((s) => s.id),
    );
    const ok = randomizeUnplaced(this.state.players[player].fleet, this.rng);
    if (ok && player === "human") {
      for (const ship of this.state.players[player].fleet) {
        if (!before.has(ship.id)) this.placementHistory.push(ship.id);
      }
    }
    return ok;
  }

  /** Replace the player's whole deployment with a random one. */
  randomizeDeployment(player: PlayerId): void {
    if (this.state.phase !== "deployment") return;
    randomizeFleet(this.state.players[player].fleet, this.rng);
    if (player === "human") {
      this.placementHistory = this.state.players[player].fleet.map((s) => s.id);
    }
  }

  canStartBattle(): boolean {
    return (
      this.state.phase === "deployment" &&
      allDeployed(this.state.players.human.fleet) &&
      allDeployed(this.state.players.ai.fleet)
    );
  }

  startBattle(): boolean {
    if (!this.canStartBattle()) return false;
    this.state.phase = "battle";
    this.state.turn = "human";
    return true;
  }

  fire(player: PlayerId, target: Vec3): ActionResult {
    return resolveAction(this.state, { type: "fire", player, target });
  }
}
