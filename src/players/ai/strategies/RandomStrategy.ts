import { allCoords } from "../../../game/GameConfig";
import { pickRandom } from "../../../game/rng";
import { coordKey, type PlayerView, type Rng, type Vec3 } from "../../../game/types";
import type { TargetChooser } from "../../Player";

/** Easy AI: uniform random unexplored cell, never repeats a shot. */
export class RandomStrategy implements TargetChooser {
  readonly id = "ai" as const;

  chooseTarget(view: PlayerView, rng: Rng): Vec3 {
    const unexplored = allCoords().filter(
      (c) => view.knowledge[coordKey(c)] === undefined,
    );
    if (unexplored.length === 0) throw new Error("RandomStrategy: no targets left");
    return pickRandom(unexplored, rng);
  }
}
