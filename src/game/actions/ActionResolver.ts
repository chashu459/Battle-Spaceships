import type { GameState } from "../types";
import { executeFire } from "./FireAction";
import type { ActionResult, GameAction } from "./types";

/** Central dispatch: every game action is validated/resolved here. */
export function resolveAction(state: GameState, action: GameAction): ActionResult {
  switch (action.type) {
    case "fire":
      return executeFire(state, action);
  }
}
