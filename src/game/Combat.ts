import { isInBounds } from "./GameConfig";
import { allDestroyed, occupiedCells } from "./Fleet";
import { shipCells } from "./Ship";
import {
  coordKey,
  opponentOf,
  type GameState,
  type PlayerId,
  type ShotRecord,
  type Vec3,
} from "./types";
import type { ActionResult } from "./actions/types";

/**
 * Resolve one standard attack. Mutates authoritative state on success;
 * on failure the state is untouched. Strict alternation: a hit does
 * not grant a bonus turn (one attack per turn).
 */
export function resolveFire(
  state: GameState,
  attacker: PlayerId,
  target: Vec3,
): ActionResult {
  if (state.phase === "finished") {
    return { ok: false, reason: "game-over", message: "The battle is over." };
  }
  if (state.phase !== "battle") {
    return {
      ok: false,
      reason: "wrong-phase",
      message: "Fleets are still deploying.",
    };
  }
  if (state.turn !== attacker) {
    return { ok: false, reason: "not-your-turn", message: "Not your turn." };
  }
  if (!isInBounds(target)) {
    return {
      ok: false,
      reason: "out-of-bounds",
      message: "Target is outside the battlefield.",
    };
  }

  const attackerState = state.players[attacker];
  const key = coordKey(target);
  if (attackerState.shotsFired[key] !== undefined) {
    return {
      ok: false,
      reason: "already-targeted",
      message: "That coordinate has already been attacked.",
    };
  }

  const defender = opponentOf(attacker);
  const defenderFleet = state.players[defender].fleet;
  const hitShip = occupiedCells(defenderFleet).get(key) ?? null;

  state.turnsTaken += 1;
  let record: ShotRecord;

  if (!hitShip) {
    attackerState.shotsFired[key] = "miss";
    record = {
      attacker,
      target: { ...target },
      outcome: "miss",
      sunkShipType: null,
      turn: state.turnsTaken,
    };
  } else {
    hitShip.health -= 1;
    if (hitShip.health <= 0) {
      hitShip.health = 0;
      hitShip.status = "destroyed";
      // Every cell of the ship was already hit; upgrade them to "sunk"
      // so the attacker can tell resolved hits from unresolved ones.
      for (const cell of shipCells(hitShip)) {
        attackerState.shotsFired[coordKey(cell)] = "sunk";
      }
      record = {
        attacker,
        target: { ...target },
        outcome: "sunk",
        sunkShipType: hitShip.type,
        turn: state.turnsTaken,
      };
    } else {
      attackerState.shotsFired[key] = "hit";
      record = {
        attacker,
        target: { ...target },
        outcome: "hit",
        sunkShipType: null,
        turn: state.turnsTaken,
      };
    }
  }

  state.log.push(record);

  if (allDestroyed(defenderFleet)) {
    state.phase = "finished";
    state.winner = attacker;
  } else {
    state.turn = defender;
  }

  return { ok: true, record };
}
