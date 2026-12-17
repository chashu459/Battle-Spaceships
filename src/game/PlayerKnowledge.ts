import type { BattleConfig, Zone } from "./BattleConfig";
import {
  definitionOf,
  isShipDestroyed,
  shipHealth,
  shipWorldCells,
  shipsOf,
  type BattlefieldState,
  type KnowledgeState,
} from "./Battlefield";
import type { Orientation } from "./ShipFootprint";
import type { Order } from "./Planning";
import { coordKey, type PlayerId, type Vec3 } from "./types";

export type { KnowledgeState };

/** Record what a player has legitimately discovered about a cell. */
export function recordKnowledge(
  state: BattlefieldState,
  player: PlayerId,
  cell: Vec3,
  knowledge: KnowledgeState,
): void {
  state.knowledge[player][coordKey(cell)] = knowledge;
}

export function knowledgeAt(
  state: BattlefieldState,
  player: PlayerId,
  cell: Vec3,
): KnowledgeState | "unknown" {
  return state.knowledge[player][coordKey(cell)] ?? "unknown";
}

/** A friendly ship as its owner sees it: full position and damage. */
export interface VisibleShip {
  id: string;
  definitionId: string;
  name: string;
  /** Pivot (main engine) world coordinate; null while unplaced. */
  position: Vec3 | null;
  pivotCell: Vec3 | null;
  orientation: Orientation;
  cells: Vec3[];
  damagedCells: Vec3[];
  health: number;
  maxHealth: number;
  destroyed: boolean;
}

/**
 * Everything a player may legitimately see: their own fleet in full,
 * their discovered hit/miss knowledge, and public configuration.
 * Enemy ships are absent entirely — no positions, identities, shapes,
 * or health — so this is safe to hand to AI decision-making and to
 * the renderer. A hit marker says something was hit, never what.
 */
export interface VisiblePlanning {
  phase: "deployment" | "planning" | "finished";
  round: number;
  planningDurationSeconds: number;
  /** The viewer's own pending orders only. */
  ownOrders: Order[];
  ownSubmitted: boolean;
  outcome: PlayerId | "draw" | null;
}

export interface VisibleState {
  viewer: PlayerId;
  config: BattleConfig;
  ownDeploymentZone: Zone;
  ownShips: VisibleShip[];
  ownFleetDeployed: boolean;
  /** Discovered cells only; absent key = unknown. */
  knowledge: Readonly<Record<string, KnowledgeState>>;
  /** Enemy ships observed destroyed (explosions). Count only. */
  enemyShipsDestroyed: number;
  /** Filled in by BattlefieldEngine.visibleStateFor. */
  planning?: VisiblePlanning;
}

export function buildVisibleState(
  state: BattlefieldState,
  viewer: PlayerId,
): VisibleState {
  const ownShips: VisibleShip[] = shipsOf(state, viewer).map((ship) => {
    const definition = definitionOf(state.config, ship);
    const cells = shipWorldCells(state, ship);
    const damaged = new Set(ship.damagedCellIndices);
    return {
      id: ship.id,
      definitionId: ship.definitionId,
      name: definition.name,
      position: ship.position ? { ...ship.position } : null,
      pivotCell: ship.position ? { ...ship.position } : null,
      orientation: ship.orientation,
      cells,
      damagedCells: cells.filter((_, i) => damaged.has(i)),
      health: shipHealth(state, ship),
      maxHealth: definition.footprint.length,
      destroyed: isShipDestroyed(state, ship),
    };
  });

  return {
    viewer,
    config: state.config,
    ownDeploymentZone: state.config.deploymentZones[viewer],
    ownShips,
    ownFleetDeployed: ownShips.every((s) => s.position !== null),
    knowledge: { ...state.knowledge[viewer] },
    enemyShipsDestroyed: state.ships.filter(
      (s) => s.owner !== viewer && isShipDestroyed(state, s),
    ).length,
  };
}
