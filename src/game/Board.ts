import { FLEET_SPECS } from "./GameConfig";
import { createFleet } from "./Fleet";
import type {
  GameState,
  PlayerId,
  PlayerView,
  ShipType,
} from "./types";

/** Fresh authoritative state in the deployment phase. Human moves first. */
export function createGameState(): GameState {
  return {
    phase: "deployment",
    turn: "human",
    turnsTaken: 0,
    winner: null,
    players: {
      human: { id: "human", fleet: createFleet("human"), shotsFired: {} },
      ai: { id: "ai", fleet: createFleet("ai"), shotsFired: {} },
    },
    log: [],
  };
}

/**
 * Build the restricted view a player may act on. Enemy ship positions
 * are never copied into the view: only the viewer's own shot knowledge,
 * destroyed ship types, and the public remaining fleet lengths.
 */
export function buildPlayerView(state: GameState, viewer: PlayerId): PlayerView {
  const sunkShipTypes: ShipType[] = state.log
    .filter((r) => r.attacker === viewer && r.sunkShipType !== null)
    .map((r) => r.sunkShipType as ShipType);

  const remaining = FLEET_SPECS.map((s) => s.length);
  for (const type of sunkShipTypes) {
    const spec = FLEET_SPECS.find((s) => s.type === type);
    if (!spec) continue;
    const idx = remaining.indexOf(spec.length);
    if (idx >= 0) remaining.splice(idx, 1);
  }

  return {
    viewer,
    phase: state.phase,
    turn: state.turn,
    knowledge: { ...state.players[viewer].shotsFired },
    sunkShipTypes,
    remainingShipLengths: remaining,
  };
}
