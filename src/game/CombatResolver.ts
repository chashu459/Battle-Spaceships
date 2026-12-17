import { blastCells, isValidTarget, radiusCells } from "./AreaAttack";
import {
  buildOccupancy,
  definitionOf,
  findShipInstance,
  isShipDestroyed,
  shipsOf,
  shipWorldCells,
  type BattlefieldState,
} from "./Battlefield";
import { applyDamageToCells, type CellDamage } from "./DamageSystem";
import { coordKey, type PlayerId, type Vec3 } from "./types";

export interface AreaAttackOrder {
  attacker: PlayerId;
  /** Ship firing, when known (Phase D orders). Not needed to resolve. */
  shipId?: string;
  target: Vec3;
}

export interface AttackOutcome {
  attacker: PlayerId;
  shipId: string | null;
  target: Vec3;
  blastCells: Vec3[];
  /** Enemy-occupied blast cells: what the attacker learns as hits. */
  hitCells: Vec3[];
  /** Empty blast cells: what the attacker learns as misses. */
  missCells: Vec3[];
  /** Attacker's own occupied blast cells (friendly-fire warning data). */
  friendlyCells: Vec3[];
}

export interface ShipExplosion {
  shipId: string;
  owner: PlayerId;
  /** Pivot coordinate the explosion is centered on. */
  center: Vec3;
  radius: number;
  cells: Vec3[];
  damaged: CellDamage[];
}

export interface CombatResolution {
  attacks: AttackOutcome[];
  /** Damage instances across all attacks; stacking means a cell
   *  caught by multiple blasts appears multiple times. */
  damaged: CellDamage[];
  /** Chain-reaction explosions, in deterministic wave order. */
  explosions: ShipExplosion[];
  /** Ships destroyed by this resolution (internal detail; the
   *  player-facing log reports counts, never enemy identity). */
  destroyedShipIds: string[];
  outcome: PlayerId | "draw" | null;
}

export type AttackValidation =
  | { ok: true }
  | { ok: false; reason: "target-out-of-bounds"; message: string };

export function validateAreaAttack(
  state: BattlefieldState,
  target: Vec3,
): AttackValidation {
  if (!isValidTarget(state.config, target)) {
    return {
      ok: false,
      reason: "target-out-of-bounds",
      message: "Target is outside the battlefield.",
    };
  }
  return { ok: true };
}

export function fleetDestroyed(
  state: BattlefieldState,
  owner: PlayerId,
): boolean {
  const ships = shipsOf(state, owner);
  return ships.length > 0 && ships.every((s) => isShipDestroyed(state, s));
}

export function battleOutcome(
  state: BattlefieldState,
): PlayerId | "draw" | null {
  const humanGone = fleetDestroyed(state, "human");
  const aiGone = fleetDestroyed(state, "ai");
  if (humanGone && aiGone) return "draw";
  if (aiGone) return "human";
  if (humanGone) return "ai";
  return null;
}

/**
 * Resolve a batch of area attacks SIMULTANEOUSLY:
 * - Occupancy and knowledge are read from the pre-resolution
 *   snapshot, so every committed attack fires even if its ship is
 *   destroyed in the same batch, and processing order cannot matter.
 * - Damage stacks: a ship caught by multiple simultaneous attacks
 *   is damaged multiple times, friendly and enemy alike.
 * - A destroyed ship explodes: a volume centered on its pivot with
 *   radius determined by ship type, damaging every occupied cell in
 *   it. Ships destroyed by an explosion explode in turn (chain
 *   reaction), each ship exploding at most once, in deterministic
 *   waves so order cannot matter.
 * - Each attacker learns hit (enemy-occupied) / miss (empty) for
 *   their blast cells. Their own ships' cells are not recorded as
 *   knowledge — they are already visible to them — and no ship
 *   identity, shape, or health is revealed.
 *
 * Throws on an invalid target; validate orders before resolution
 * (Phase D planning does this at submission).
 */
export function resolveAreaAttacks(
  state: BattlefieldState,
  orders: readonly AreaAttackOrder[],
): CombatResolution {
  for (const order of orders) {
    const validation = validateAreaAttack(state, order.target);
    if (!validation.ok) {
      throw new Error(`Invalid area attack target: ${validation.message}`);
    }
  }

  const occupancy = buildOccupancy(state); // pre-resolution snapshot
  const attacks: AttackOutcome[] = orders.map((order) => {
    const cells = blastCells(state.config, order.target);
    const hitCells: Vec3[] = [];
    const missCells: Vec3[] = [];
    const friendlyCells: Vec3[] = [];
    for (const cell of cells) {
      const entry = occupancy.get(coordKey(cell));
      if (!entry) missCells.push(cell);
      else if (entry.owner === order.attacker) friendlyCells.push(cell);
      else hitCells.push(cell);
    }
    return {
      attacker: order.attacker,
      shipId: order.shipId ?? null,
      target: { ...order.target },
      blastCells: cells,
      hitCells,
      missCells,
      friendlyCells,
    };
  });

  const destroyedBefore = new Set(
    state.ships.filter((s) => isShipDestroyed(state, s)).map((s) => s.id),
  );
  const damaged = applyDamageToCells(
    state,
    attacks.flatMap((a) => a.blastCells),
  );

  // Chain reactions: newly destroyed ships explode around their
  // pivot; ships they destroy explode in the next wave.
  const explosions: ShipExplosion[] = [];
  const exploded = new Set<string>();
  let wave = !state.config.chainReactions
    ? []
    : state.ships
    .filter((s) => isShipDestroyed(state, s) && !destroyedBefore.has(s.id))
    .map((s) => s.id)
    .sort();
  while (wave.length > 0) {
    const nextWave: string[] = [];
    for (const shipId of wave) {
      if (exploded.has(shipId)) continue;
      exploded.add(shipId);
      const ship = findShipInstance(state, shipId);
      if (!ship || !ship.position) continue;
      const radius = definitionOf(state.config, ship).explosionRadius;
      const cells = radiusCells(state.config, ship.position, radius);
      const explosionDamage = applyDamageToCells(state, cells);
      explosions.push({
        shipId,
        owner: ship.owner,
        center: { ...ship.position },
        radius,
        cells,
        damaged: explosionDamage,
      });
      for (const d of explosionDamage) {
        if (d.shipDestroyed && !exploded.has(d.shipId)) {
          nextWave.push(d.shipId);
        }
      }
    }
    wave = [...new Set(nextWave)].sort();
  }

  // Explosions are observed by both players: occupied cells in the
  // volume become hit knowledge for whoever doesn't own them.
  for (const explosion of explosions) {
    for (const player of ["human", "ai"] as PlayerId[]) {
      const knowledge = state.knowledge[player];
      for (const cell of explosion.cells) {
        const entry = occupancy.get(coordKey(cell));
        if (!entry) {
          if (!knowledge[coordKey(cell)]) {
            knowledge[coordKey(cell)] = "miss";
          }
        } else if (entry.owner !== player && knowledge[coordKey(cell)] !== "wreck") {
          knowledge[coordKey(cell)] = "hit";
        }
      }
    }
  }

  for (const attack of attacks) {
    const knowledge = state.knowledge[attack.attacker];
    for (const cell of attack.missCells) {
      // Known hit/wreck is never downgraded to a miss.
      if (!knowledge[coordKey(cell)]) {
        knowledge[coordKey(cell)] = "miss";
      }
    }
    for (const cell of attack.hitCells) {
      if (knowledge[coordKey(cell)] !== "wreck") {
        knowledge[coordKey(cell)] = "hit";
      }
    }
  }

  // A ship that explodes is known destroyed: the opponent learns
  // its cells are wreckage (not its type), so they stop targeting it.
  const destroyedShipIds = state.ships
    .filter((s) => isShipDestroyed(state, s) && !destroyedBefore.has(s.id))
    .map((s) => s.id);
  for (const shipId of destroyedShipIds) {
    const ship = findShipInstance(state, shipId);
    if (!ship) continue;
    const opponent = ship.owner === "human" ? "ai" : "human";
    for (const cell of shipWorldCells(state, ship)) {
      state.knowledge[opponent][coordKey(cell)] = "wreck";
    }
  }

  return {
    attacks,
    damaged,
    explosions,
    destroyedShipIds,
    outcome: battleOutcome(state),
  };
}

/** Single-attack convenience wrapper over the simultaneous batch. */
export function resolveAreaAttack(
  state: BattlefieldState,
  attacker: PlayerId,
  target: Vec3,
  shipId?: string,
): CombatResolution {
  return resolveAreaAttacks(state, [{ attacker, target, shipId }]);
}

