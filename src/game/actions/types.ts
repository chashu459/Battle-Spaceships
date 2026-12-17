import type { PlayerId, ShotRecord, Vec3 } from "../types";

/**
 * A validated game action. Only "fire" exists in the initial game;
 * future mechanics (move, scan, bombardment, ...) join this union and
 * get a case in ActionResolver, each defining its own parameters,
 * validation, execution, and result. No placeholder classes.
 */
export type GameAction = {
  type: "fire";
  player: PlayerId;
  target: Vec3;
};

export type ActionFailureReason =
  | "wrong-phase"
  | "not-your-turn"
  | "out-of-bounds"
  | "already-targeted"
  | "game-over";

export type ActionResult =
  | { ok: true; record: ShotRecord }
  | { ok: false; reason: ActionFailureReason; message: string };
