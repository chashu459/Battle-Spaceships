import { blastCells } from "../../game/AreaAttack";
import type { Order } from "../../game/Planning";
import type { VisibleState } from "../../game/PlayerKnowledge";
import { coordKey, type Rng, type Vec3 } from "../../game/types";

export type SimultaneousDifficulty = "random" | "sweep";

interface Candidate {
  target: Vec3;
  cellKeys: string[];
}

const candidateCache = new Map<string, Candidate[]>();

function candidatesFor(view: VisibleState): Candidate[] {
  const config = view.config;
  const enemyZone =
    config.deploymentZones[view.viewer === "human" ? "ai" : "human"];
  const cacheKey = JSON.stringify([config.board, config.blast, enemyZone]);
  const cached = candidateCache.get(cacheKey);
  if (cached) return cached;
  const candidates: Candidate[] = [];
  const minX = Math.max(0, enemyZone.min.x - 1);
  const maxX = Math.min(config.board.width - 1, enemyZone.max.x + 1);
  const minY = Math.max(0, enemyZone.min.y - 1);
  const maxY = Math.min(config.board.height - 1, enemyZone.max.y + 1);
  const minZ = Math.max(0, enemyZone.min.z - 1);
  const maxZ = Math.min(config.board.depth - 1, enemyZone.max.z + 1);
  for (let x = minX; x <= maxX; x++)
    for (let y = minY; y <= maxY; y++)
      for (let z = minZ; z <= maxZ; z++) {
        const target = { x, y, z };
        candidates.push({
          target,
          cellKeys: blastCells(config, target).map(coordKey),
        });
      }
  candidateCache.set(cacheKey, candidates);
  return candidates;
}

/**
 * AI targeting component. Plans one Attack order per living ship
 * from the player's VisibleState ONLY — no hidden enemy positions,
 * no opponent orders.
 *
 * Sweep strategy (balance-sim derived): score blast centers by
 * unknown-cell coverage first, with known hits as a small capped
 * bonus (0.5) and wreck/miss cells worth nothing, so the AI keeps
 * exploring instead of re-blasting destroyed ships. Cells already
 * covered by a previously chosen blast this round score nothing,
 * which spreads fire; blasts catching friendly ships are heavily
 * penalized. Candidate centers cover the enemy deployment zone
 * expanded by one cell (ships deploy there; blasts may center
 * anywhere, but searching elsewhere is wasted).
 */
export function planTargetingOrders(
  view: VisibleState,
  difficulty: SimultaneousDifficulty,
  rng: Rng,
): Order[] {
  const config = view.config;
  const enemyZone =
    config.deploymentZones[view.viewer === "human" ? "ai" : "human"];
  const living = view.ownShips.filter((s) => !s.destroyed && s.position);
  const ownCells = new Set(view.ownShips.flatMap((s) => s.cells.map(coordKey)));
  const covered = new Set<string>();
  const orders: Order[] = [];

  const candidates = candidatesFor(view);

  for (const ship of living) {
    let target: Vec3;
    if (difficulty === "random") {
      target = {
        x: enemyZone.min.x + Math.floor(rng() * (enemyZone.max.x - enemyZone.min.x + 1)),
        y: enemyZone.min.y + Math.floor(rng() * (enemyZone.max.y - enemyZone.min.y + 1)),
        z: enemyZone.min.z + Math.floor(rng() * (enemyZone.max.z - enemyZone.min.z + 1)),
      };
    } else {
      let best: Vec3 | null = null;
      let bestScore = -Infinity;
      for (const candidate of candidates) {
        let score = rng() * 0.01;
        for (const key of candidate.cellKeys) {
          if (covered.has(key)) continue;
          if (ownCells.has(key)) score -= 5;
          const knowledge = view.knowledge[key];
          if (knowledge === undefined) score += 1;
          else if (knowledge === "hit") score += 0.5;
          // miss / wreck: no value
        }
        if (score > bestScore) {
          bestScore = score;
          best = candidate.target;
        }
      }
      target = best as Vec3;
    }
    for (const cell of blastCells(config, target)) covered.add(coordKey(cell));
    orders.push({ shipId: ship.id, type: "attack", target });
  }
  return orders;
}
