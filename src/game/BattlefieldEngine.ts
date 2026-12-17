import {
  DEFAULT_BATTLE_CONFIG,
  type BattleConfig,
} from "./BattleConfig";
import {
  allShipsDeployed,
  createBattlefieldState,
  findShipInstance,
  shipsOf,
  type BattlefieldState,
  type ShipInstance,
} from "./Battlefield";
import {
  randomizeFleetDeployment,
  randomizeUnplacedShips,
  validateDeployment,
  type DeploymentValidation,
} from "./Deployment";
import {
  buildVisibleState,
  type VisibleState,
} from "./PlayerKnowledge";
import { blastCells } from "./AreaAttack";
import {
  resolveAreaAttacks,
  validateAreaAttack,
  type AreaAttackOrder,
  type CombatResolution,
} from "./CombatResolver";
import { shipWorldCells } from "./Battlefield";
import { coordKey } from "./types";
import { createSeededRng } from "./rng";
import {
  validateOrder,
  type Order,
  type OrderValidation,
} from "./Planning";
import type { Orientation } from "./ShipFootprint";
import type { PlayerId, Rng, Vec3 } from "./types";

export interface BattlefieldEngineOptions {
  config?: BattleConfig;
  seed?: number;
  rng?: Rng;
}

export type BattlePhase = "deployment" | "planning" | "finished";

/**
 * Engine core for the simultaneous design: shared battlefield,
 * deployment, area combat, and simultaneous planning rounds.
 *
 * Planning: both players set/revise hidden orders (one per living
 * ship, default Hold), submit early or let the controller's timer
 * expire planning. Resolution is simultaneous; a ship destroyed in
 * the round still executes its committed attack. The engine owns no
 * wall clock — the UI/controller runs the countdown and calls
 * expirePlanning().
 *
 * The AI fleet is deployed randomly at construction under the same
 * zone/footprint rules as the human fleet.
 */
export class BattlefieldEngine {
  readonly state: BattlefieldState;
  private readonly rng: Rng;
  private placementHistory: string[] = [];
  private _phase: BattlePhase = "deployment";
  private _round = 0;
  private _outcome: PlayerId | "draw" | null = null;
  private orders: Record<PlayerId, Map<string, Order>> = {
    human: new Map(),
    ai: new Map(),
  };
  private submitted: Record<PlayerId, boolean> = { human: false, ai: false };
  private _lastResolution: CombatResolution | null = null;

  constructor(options: BattlefieldEngineOptions = {}) {
    this.state = createBattlefieldState(options.config ?? DEFAULT_BATTLE_CONFIG);
    this.rng = options.rng ?? createSeededRng(options.seed ?? Date.now());
    randomizeFleetDeployment(this.state, "ai", this.rng);
  }

  get config(): BattleConfig {
    return this.state.config;
  }

  shipsOf(owner: PlayerId): readonly ShipInstance[] {
    return shipsOf(this.state, owner);
  }

  get phase(): BattlePhase {
    return this._phase;
  }

  /** Current planning round (1-based once battle starts). */
  get round(): number {
    return this._round;
  }

  get outcome(): PlayerId | "draw" | null {
    return this._outcome;
  }

  get lastResolution(): CombatResolution | null {
    return this._lastResolution;
  }

  /** The only state a player (human UI or AI) may act on. Includes
   *  their own pending orders; never the opponent's. */
  visibleStateFor(player: PlayerId): VisibleState {
    const view = buildVisibleState(this.state, player);
    view.planning = {
      phase: this._phase,
      round: this._round,
      planningDurationSeconds: this.config.planningDurationSeconds,
      ownOrders: [...this.orders[player].values()].map((o) =>
        o.type === "attack" ? { ...o, target: { ...o.target } } : { ...o },
      ),
      ownSubmitted: this.submitted[player],
      outcome: this._outcome,
    };
    return view;
  }

  previewDeployment(
    shipId: string,
    position: Vec3,
    orientation: Orientation,
  ): DeploymentValidation {
    const ship = findShipInstance(this.state, shipId);
    if (!ship) {
      return {
        ok: false,
        reason: "unknown-ship",
        message: `Unknown ship: ${shipId}`,
        cells: [],
      };
    }
    return validateDeployment(this.state, ship, position, orientation);
  }

  placeShip(
    shipId: string,
    position: Vec3,
    orientation: Orientation,
  ): DeploymentValidation {
    const validation = this.previewDeployment(shipId, position, orientation);
    if (!validation.ok) return validation;
    const ship = findShipInstance(this.state, shipId) as ShipInstance;
    ship.position = { ...position };
    ship.orientation = orientation;
    if (ship.owner === "human") {
      this.placementHistory = this.placementHistory.filter((id) => id !== shipId);
      this.placementHistory.push(shipId);
    }
    return validation;
  }

  removeShip(shipId: string): boolean {
    const ship = findShipInstance(this.state, shipId);
    if (!ship || ship.position === null) return false;
    ship.position = null;
    this.placementHistory = this.placementHistory.filter((id) => id !== shipId);
    return true;
  }

  undoLastPlacement(): boolean {
    const shipId = this.placementHistory[this.placementHistory.length - 1];
    return shipId ? this.removeShip(shipId) : false;
  }

  resetDeployment(owner: PlayerId): void {
    for (const ship of shipsOf(this.state, owner)) {
      ship.position = null;
      ship.damagedCellIndices = [];
      ship.damageTaken = 0;
    }
    if (owner === "human") this.placementHistory = [];
  }

  randomizeRemaining(owner: PlayerId): boolean {
    const before = new Set(
      shipsOf(this.state, owner)
        .filter((s) => s.position !== null)
        .map((s) => s.id),
    );
    const ok = randomizeUnplacedShips(this.state, owner, this.rng);
    if (ok && owner === "human") {
      for (const ship of shipsOf(this.state, owner)) {
        if (!before.has(ship.id)) this.placementHistory.push(ship.id);
      }
    }
    return ok;
  }

  randomizeDeployment(owner: PlayerId): void {
    randomizeFleetDeployment(this.state, owner, this.rng);
    if (owner === "human") {
      this.placementHistory = shipsOf(this.state, owner).map((s) => s.id);
    }
  }

  /**
   * Blast preview for a player: affected cells plus their OWN ships
   * that would be caught in it (friendly-fire warning). Enemy
   * occupancy is never included.
   */
  previewBlast(
    player: PlayerId,
    target: Vec3,
  ): { cells: Vec3[]; friendlyShipIds: string[]; friendlyCells: Vec3[] } {
    const cells = blastCells(this.state.config, target);
    const cellKeys = new Set(cells.map(coordKey));
    const friendlyShipIds: string[] = [];
    const friendlyCells: Vec3[] = [];
    for (const ship of shipsOf(this.state, player)) {
      const caught = shipWorldCells(this.state, ship).filter((c) =>
        cellKeys.has(coordKey(c)),
      );
      if (caught.length > 0) {
        friendlyShipIds.push(ship.id);
        friendlyCells.push(...caught);
      }
    }
    return { cells, friendlyShipIds, friendlyCells };
  }

  validateAttack(target: Vec3) {
    return validateAreaAttack(this.state, target);
  }

  /** Resolve committed area attacks simultaneously (Phase D feeds this). */
  resolveAttacks(orders: readonly AreaAttackOrder[]): CombatResolution {
    return resolveAreaAttacks(this.state, orders);
  }


  /** Begin the battle: round 1 planning. Requires full deployment. */
  startBattle(): boolean {
    if (this._phase !== "deployment" || !this.readyToStart()) return false;
    this._phase = "planning";
    this._round = 1;
    this.clearPlanning();
    return true;
  }

  private clearPlanning(): void {
    this.orders = { human: new Map(), ai: new Map() };
    this.submitted = { human: false, ai: false };
  }

  /** Set or revise a ship's order. One order per ship; revisable
   *  until the player submits. */
  setOrder(player: PlayerId, order: Order): OrderValidation {
    if (this._phase !== "planning") {
      return { ok: false, reason: "not-planning", message: "Not in a planning phase." };
    }
    if (this.submitted[player]) {
      return {
        ok: false,
        reason: "already-submitted",
        message: "Orders are locked after submission.",
      };
    }
    const validation = validateOrder(this.state, player, order);
    if (!validation.ok) return validation;
    this.orders[player].set(
      order.shipId,
      order.type === "attack"
        ? { ...order, target: { ...order.target } }
        : { ...order },
    );
    return { ok: true };
  }

  clearOrder(player: PlayerId, shipId: string): boolean {
    if (this._phase !== "planning" || this.submitted[player]) return false;
    return this.orders[player].delete(shipId);
  }

  /** A player's own pending orders (never the opponent's). */
  ordersFor(player: PlayerId): Order[] {
    return [...this.orders[player].values()];
  }

  hasSubmitted(player: PlayerId): boolean {
    return this.submitted[player];
  }

  /**
   * Lock a player's orders. When both have submitted, the round
   * resolves immediately and the resolution is returned; otherwise
   * returns null and planning continues.
   */
  submitOrders(player: PlayerId): CombatResolution | null {
    if (this._phase !== "planning" || this.submitted[player]) return null;
    this.submitted[player] = true;
    if (this.submitted.human && this.submitted.ai) {
      return this.resolveRound();
    }
    return null;
  }

  /**
   * Planning timer expired (called by the controller): resolve with
   * whatever orders stand; ships without orders Hold.
   */
  expirePlanning(): CombatResolution | null {
    if (this._phase !== "planning") return null;
    this.submitted = { human: true, ai: true };
    return this.resolveRound();
  }

  private resolveRound(): CombatResolution {
    const attackOrders: AreaAttackOrder[] = [];
    for (const player of ["human", "ai"] as PlayerId[]) {
      for (const order of this.orders[player].values()) {
        if (order.type === "attack") {
          attackOrders.push({
            attacker: player,
            shipId: order.shipId,
            target: order.target,
          });
        }
      }
    }
    const resolution = resolveAreaAttacks(this.state, attackOrders);
    this._lastResolution = resolution;
    this._outcome = resolution.outcome;
    if (resolution.outcome) {
      this._phase = "finished";
    } else {
      this._round += 1;
      this.clearPlanning();
    }
    return resolution;
  }

  /** Both fleets fully deployed inside their zones. */
  readyToStart(): boolean {
    return (
      allShipsDeployed(this.state, "human") &&
      allShipsDeployed(this.state, "ai")
    );
  }
}

