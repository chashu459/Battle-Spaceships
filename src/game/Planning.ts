import { isValidTarget } from "./AreaAttack";
import {
  findShipInstance,
  isShipDestroyed,
  type BattlefieldState,
} from "./Battlefield";
import type { PlayerId, Vec3 } from "./types";

/**
 * Simultaneous planning orders. Each living ship gets at most one
 * order per round; ships without an explicit order default to Hold.
 * Orders are revisable until the player submits, hidden from the
 * opponent until resolution, and validated at submission time (and
 * on every revision, so the UI gets immediate feedback).
 */
export type Order =
  | { shipId: string; type: "attack"; target: Vec3 }
  | { shipId: string; type: "hold" };

export type OrderFailure =
  | "not-planning"
  | "already-submitted"
  | "unknown-ship"
  | "not-your-ship"
  | "ship-destroyed"
  | "target-out-of-bounds";

export type OrderValidation =
  | { ok: true }
  | { ok: false; reason: OrderFailure; message: string };

export function validateOrder(
  state: BattlefieldState,
  player: PlayerId,
  order: Order,
): OrderValidation {
  const ship = findShipInstance(state, order.shipId);
  if (!ship) {
    return { ok: false, reason: "unknown-ship", message: `Unknown ship: ${order.shipId}` };
  }
  if (ship.owner !== player) {
    return { ok: false, reason: "not-your-ship", message: "That ship is not yours to command." };
  }
  if (ship.position === null || isShipDestroyed(state, ship)) {
    return { ok: false, reason: "ship-destroyed", message: "Destroyed ships cannot receive orders." };
  }
  if (order.type === "attack" && !isValidTarget(state.config, order.target)) {
    return {
      ok: false,
      reason: "target-out-of-bounds",
      message: "Target is outside the battlefield.",
    };
  }
  return { ok: true };
}
