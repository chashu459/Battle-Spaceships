import { allCoords, faceNeighbors } from "../../../game/GameConfig";
import { allPlacements } from "../../../game/Placement";
import { pickRandom } from "../../../game/rng";
import {
  coordKey,
  parseCoordKey,
  type PlayerView,
  type Rng,
  type Vec3,
} from "../../../game/types";
import type { TargetChooser } from "../../Player";

/**
 * Hunt-and-target AI, probability-density style:
 *
 * - Enumerates every placement of every remaining enemy ship length
 *   that is consistent with known misses/sunk cells.
 * - Hunt mode (no unresolved hits): scores unexplored cells by how
 *   many consistent placements cover them, restricted to one parity
 *   class (every ship of length >= 2 covers an even-parity cell, so
 *   this never skips a ship and roughly halves the search).
 * - Target mode (unresolved hits exist): only placements covering at
 *   least one unresolved hit count. That naturally prioritizes
 *   neighbors of hits and, once two hits line up, extensions of that
 *   line over perpendicular guesses (orientation inference).
 * - When a ship sinks its cells become "sunk" in the view, so its
 *   hits stop attracting fire and the AI returns to hunting.
 *
 * It sees only PlayerView: no hidden ship positions.
 */
export class HuntTargetStrategy implements TargetChooser {
  readonly id = "ai" as const;

  chooseTarget(view: PlayerView, rng: Rng): Vec3 {
    const knowledge = view.knowledge;
    const unexplored = allCoords().filter(
      (c) => knowledge[coordKey(c)] === undefined,
    );
    if (unexplored.length === 0) {
      throw new Error("HuntTargetStrategy: no targets left");
    }

    const unresolvedHits = Object.entries(knowledge)
      .filter(([, v]) => v === "hit")
      .map(([key]) => parseCoordKey(key));
    const hitKeys = new Set(unresolvedHits.map(coordKey));

    const scores = new Map<string, number>();
    for (const length of view.remainingShipLengths) {
      for (const placement of allPlacements(length)) {
        let coversHit = false;
        let consistent = true;
        for (const cell of placement.cells) {
          const known = knowledge[coordKey(cell)];
          if (known === "miss" || known === "sunk") {
            consistent = false;
            break;
          }
          if (known === "hit") coversHit = true;
        }
        if (!consistent) continue;
        if (hitKeys.size > 0 && !coversHit) continue;
        // Placements explaining more unresolved hits are likelier.
        const hitCount = placement.cells.filter((c) =>
          hitKeys.has(coordKey(c)),
        ).length;
        const weight = 1 + hitCount * hitCount;
        for (const cell of placement.cells) {
          const key = coordKey(cell);
          if (knowledge[key] === undefined) {
            scores.set(key, (scores.get(key) ?? 0) + weight);
          }
        }
      }
    }

    let candidates = unexplored.filter((c) => (scores.get(coordKey(c)) ?? 0) > 0);

    if (hitKeys.size === 0) {
      // Parity restriction while hunting (see class doc).
      const parity = candidates.filter((c) => (c.x + c.y + c.z) % 2 === 0);
      if (parity.length > 0) candidates = parity;
    } else if (candidates.length === 0) {
      // Defensive fallback: unresolved hits that no remaining placement
      // explains (e.g. touching ships) — shoot a neighbor of a hit.
      const neighbors = unresolvedHits
        .flatMap(faceNeighbors)
        .filter((c) => knowledge[coordKey(c)] === undefined);
      if (neighbors.length > 0) candidates = neighbors;
    }

    if (candidates.length === 0) candidates = unexplored;

    const best = Math.max(...candidates.map((c) => scores.get(coordKey(c)) ?? 0));
    const top = candidates.filter((c) => (scores.get(coordKey(c)) ?? 0) === best);
    return pickRandom(top, rng);
  }
}
