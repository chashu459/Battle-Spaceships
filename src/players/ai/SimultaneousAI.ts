import type { BattlefieldEngine } from "../../game/BattlefieldEngine";
import type { CombatResolution } from "../../game/CombatResolver";
import { createSeededRng } from "../../game/rng";
import type { Rng } from "../../game/types";
import { planDeployment } from "./DeploymentPlanner";
import {
  planTargetingOrders,
  type SimultaneousDifficulty,
} from "./TargetingPlanner";

export type { SimultaneousDifficulty };

/**
 * Simultaneous-mode AI opponent, two components:
 * 1. DeploymentPlanner — spread fleet, avoid explosion chains.
 * 2. TargetingPlanner — sweep-first area targeting from visible
 *    state only.
 *
 * planRound should be called at planning-round start: orders are
 * computed from a visible-state snapshot and submitted immediately,
 * so the AI provably cannot react to the human's pending orders.
 */
export class SimultaneousAI {
  readonly difficulty: SimultaneousDifficulty;
  private readonly rng: Rng;

  constructor(
    difficulty: SimultaneousDifficulty = "sweep",
    seed?: number,
    rng?: Rng,
  ) {
    this.difficulty = difficulty;
    this.rng = rng ?? createSeededRng(seed ?? Date.now());
  }

  /** Replace the AI fleet deployment with a spread-out layout. */
  planDeployment(engine: BattlefieldEngine): void {
    const placements = planDeployment(engine.config, "ai", this.rng);
    engine.resetDeployment("ai");
    for (const placement of placements) {
      const result = engine.placeShip(
        placement.shipId,
        placement.position,
        placement.orientation,
      );
      if (!result.ok) {
        throw new Error(`AI deployment failed: ${result.message}`);
      }
    }
  }

  /**
   * Plan and submit this round's orders. Returns the resolution if
   * the human had already submitted, otherwise null.
   */
  planRound(engine: BattlefieldEngine): CombatResolution | null {
    const view = engine.visibleStateFor("ai");
    for (const order of planTargetingOrders(view, this.difficulty, this.rng)) {
      engine.setOrder("ai", order);
    }
    return engine.submitOrders("ai");
  }
}
