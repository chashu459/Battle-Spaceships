import type { PlayerId, PlayerView, Rng, Vec3 } from "../game/types";

/**
 * Anything that can choose a target from a restricted player view.
 * Human input and AI strategies both satisfy this shape; neither gets
 * access to authoritative enemy state.
 */
export interface TargetChooser {
  readonly id: PlayerId;
  chooseTarget(view: PlayerView, rng: Rng): Vec3;
}
