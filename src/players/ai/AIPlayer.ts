import type { GameEngine } from "../../game/GameEngine";
import { createSeededRng } from "../../game/rng";
import type { Rng } from "../../game/types";
import type { ActionResult } from "../../game/actions/types";
import type { TargetChooser } from "../Player";
import { HuntTargetStrategy } from "./strategies/HuntTargetStrategy";
import { RandomStrategy } from "./strategies/RandomStrategy";

export type AIDifficulty = "random" | "hunt-target";

export function createStrategy(difficulty: AIDifficulty): TargetChooser {
  return difficulty === "random"
    ? new RandomStrategy()
    : new HuntTargetStrategy();
}

/** Drives the AI side through the same public engine interface. */
export class AIPlayer {
  private readonly strategy: TargetChooser;
  private readonly rng: Rng;

  constructor(difficulty: AIDifficulty, options: { seed?: number; rng?: Rng } = {}) {
    this.strategy = createStrategy(difficulty);
    this.rng = options.rng ?? createSeededRng(options.seed ?? Date.now());
  }

  takeTurn(engine: GameEngine): ActionResult {
    const view = engine.viewFor("ai");
    const target = this.strategy.chooseTarget(view, this.rng);
    return engine.fire("ai", target);
  }
}
