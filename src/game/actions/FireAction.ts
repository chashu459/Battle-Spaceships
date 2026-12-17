import { resolveFire } from "../Combat";
import type { GameState } from "../types";
import type { ActionResult, GameAction } from "./types";

export type FireAction = Extract<GameAction, { type: "fire" }>;

export function executeFire(state: GameState, action: FireAction): ActionResult {
  return resolveFire(state, action.player, action.target);
}
