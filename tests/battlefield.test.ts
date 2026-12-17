import { describe, expect, it } from "vitest";
import {
  DEFAULT_BATTLE_CONFIG,
  isInZone,
  type BattleConfig,
} from "../src/game/BattleConfig";
import {
  buildOccupancy,
  createBattlefieldState,
  isShipDestroyed,
  shipHealth,
  shipWorldCells,
  shipsOf,
} from "../src/game/Battlefield";
import { BattlefieldEngine } from "../src/game/BattlefieldEngine";
import { applyDamageToCells } from "../src/game/DamageSystem";
import { validateDeployment } from "../src/game/Deployment";
import {
  knowledgeAt,
  recordKnowledge,
} from "../src/game/PlayerKnowledge";
import { createSeededRng } from "../src/game/rng";
import type { ShipDefinition } from "../src/game/ShipDefinition";
import {
  allOrientations,
  footprintWorldCells,
  isValidOrientation,
  orientationAlong,
} from "../src/game/ShipFootprint";
import { coordKey, type Vec3 } from "../src/game/types";

const key = (c: Vec3) => coordKey(c);

describe("config and footprint definitions", () => {
  it("defaults to 14x14x6, opposite zones, 17-cell fleet, 3x3x3 blast, 30s planning", () => {
    const config = DEFAULT_BATTLE_CONFIG;
    expect(config.board).toEqual({ width: 14, height: 14, depth: 6 });
    expect(config.board.width * config.board.height * config.board.depth).toBe(1176);
    expect(config.deploymentZones.human.max.x).toBe(4);
    expect(config.deploymentZones.ai.min.x).toBe(9);
    expect(config.fleet.map((s) => s.footprint.length)).toEqual([5, 4, 3, 3, 2]);
    expect(config.blast).toEqual({ width: 3, height: 3, depth: 3 });
    expect(config.planningDurationSeconds).toBe(30);
  });

  it("supports irregular 2-D and 3-D footprints", () => {
    const tee: ShipDefinition = {
      id: "tee",
      name: "Tee",
      pivot: { x: 0, y: 0, z: 0 },
      explosionRadius: 1,
      footprint: [
        { x: 0, y: 0, z: 0 },
        { x: 1, y: 0, z: 0 },
        { x: 2, y: 0, z: 0 },
        { x: 1, y: 1, z: 0 },
      ],
    };
    const tower: ShipDefinition = {
      id: "tower",
      name: "Tower",
      pivot: { x: 0, y: 0, z: 0 },
      explosionRadius: 1,
      footprint: [
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 1 },
        { x: 0, y: 1, z: 1 },
        { x: 1, y: 1, z: 1 },
      ],
    };
    const config: BattleConfig = { ...DEFAULT_BATTLE_CONFIG, fleet: [tee, tower] };
    const engine = new BattlefieldEngine({ config, seed: 4 });
    // AI fleet (tee + tower) deployed validly inside its zone.
    for (const ship of engine.shipsOf("ai")) {
      expect(ship.position).not.toBeNull();
      for (const cell of shipWorldCells(engine.state, ship)) {
        expect(isInZone(config.deploymentZones.ai, cell)).toBe(true);
      }
    }
    expect(buildOccupancy(engine.state).size).toBe(8);
  });
});

describe("orientation and transformed footprints", () => {
  it("has 24 proper rotations, all valid", () => {
    const orientations = allOrientations();
    expect(orientations).toHaveLength(24);
    for (const o of orientations) expect(isValidOrientation(o)).toBe(true);
  });

  it("rotates footprint coordinates correctly", () => {
    const footprint: Vec3[] = [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
      { x: 1, y: 1, z: 0 },
    ];
    // Along Y: local +X -> world +Y, local +Y -> world -X.
    expect(
      footprintWorldCells(footprint, { x: 2, y: 3, z: 1 }, orientationAlong("y")),
    ).toEqual([
      { x: 2, y: 3, z: 1 },
      { x: 2, y: 4, z: 1 },
      { x: 2, y: 5, z: 1 },
      { x: 1, y: 4, z: 1 },
    ]);
    // Along Z: local +X -> world +Z.
    expect(
      footprintWorldCells(footprint, { x: 0, y: 0, z: 0 }, orientationAlong("z")),
    ).toEqual([
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 1 },
      { x: 0, y: 0, z: 2 },
      { x: 0, y: 1, z: 1 },
    ]);
  });
});

describe("deployment validation", () => {
  it("carrier fits along X only exactly spanning the 5-wide zone", () => {
    const engine = new BattlefieldEngine({ seed: 1 });
    // Pivot at x=2: cells span x 0..4, exactly the zone.
    expect(
      engine.previewDeployment("human-carrier", { x: 2, y: 0, z: 0 }, orientationAlong("x")).ok,
    ).toBe(true);
    // Pivot at x=3: cells span x 1..5, one past the zone.
    const alongX = engine.previewDeployment(
      "human-carrier",
      { x: 3, y: 0, z: 0 },
      orientationAlong("x"),
    );
    expect(alongX).toMatchObject({ ok: false, reason: "outside-deployment-zone" });
    expect(
      engine.previewDeployment("human-carrier", { x: 0, y: 2, z: 0 }, orientationAlong("y")).ok,
    ).toBe(true);
    expect(
      engine.previewDeployment("human-carrier", { x: 0, y: 0, z: 2 }, orientationAlong("z")).ok,
    ).toBe(true);
  });

  it("rejects contested space, enemy zone, out-of-bounds, and overlap", () => {
    const engine = new BattlefieldEngine({ seed: 1 });
    expect(
      engine.previewDeployment("human-destroyer", { x: 6, y: 0, z: 0 }, orientationAlong("y")),
    ).toMatchObject({ ok: false, reason: "outside-deployment-zone" });
    expect(
      engine.previewDeployment("human-destroyer", { x: 9, y: 0, z: 0 }, orientationAlong("y")),
    ).toMatchObject({ ok: false, reason: "outside-deployment-zone" });
    expect(
      engine.previewDeployment("human-destroyer", { x: 0, y: 13, z: 0 }, orientationAlong("y")),
    ).toMatchObject({ ok: false, reason: "out-of-bounds" });

    expect(
      engine.placeShip("human-carrier", { x: 0, y: 2, z: 0 }, orientationAlong("y")).ok,
    ).toBe(true);
    expect(
      engine.previewDeployment("human-destroyer", { x: 0, y: 2, z: 0 }, orientationAlong("x")),
    ).toMatchObject({ ok: false, reason: "overlap" });
    // Touching is allowed.
    expect(
      engine.previewDeployment("human-destroyer", { x: 1, y: 1, z: 0 }, orientationAlong("y")).ok,
    ).toBe(true);
  });

  it("manual placement, undo, reset, randomize-remaining", () => {
    const engine = new BattlefieldEngine({ seed: 7 });
    engine.placeShip("human-carrier", { x: 0, y: 2, z: 0 }, orientationAlong("y"));
    expect(engine.readyToStart()).toBe(false);
    expect(engine.undoLastPlacement()).toBe(true);
    expect(engine.shipsOf("human").every((s) => s.position === null)).toBe(true);

    engine.placeShip("human-carrier", { x: 0, y: 2, z: 0 }, orientationAlong("y"));
    expect(engine.randomizeRemaining("human")).toBe(true);
    expect(engine.readyToStart()).toBe(true);
    const carrier = engine.shipsOf("human").find((s) => s.definitionId === "carrier")!;
    expect(carrier.position).toEqual({ x: 0, y: 2, z: 0 });

    engine.resetDeployment("human");
    expect(engine.readyToStart()).toBe(false);
  });
});

describe("shared occupancy and randomized deployment", () => {
  it("both fleets share one occupancy map with no overlaps, inside zones", () => {
    for (let seed = 0; seed < 50; seed++) {
      const engine = new BattlefieldEngine({ seed });
      engine.randomizeDeployment("human");
      const occupancy = buildOccupancy(engine.state);
      expect(occupancy.size).toBe(34); // 17 + 17, no overlap
      for (const entry of occupancy.values()) {
        const zone = DEFAULT_BATTLE_CONFIG.deploymentZones[entry.owner];
        expect(isInZone(zone, entry.cell)).toBe(true);
      }
      expect(engine.readyToStart()).toBe(true);
    }
  });

  it("seeded deployment is reproducible and varies across seeds", () => {
    const layout = (seed: number) => {
      const engine = new BattlefieldEngine({ seed });
      engine.randomizeDeployment("human");
      return engine.state.ships
        .map((s) => `${s.id}:${s.position ? key(s.position) : "-"}:${shipWorldCells(engine.state, s).map(key).sort().join(",")}`)
        .join("|");
    };
    expect(layout(42)).toBe(layout(42));
    expect(layout(42)).not.toBe(layout(43));
  });

  it("overlap across fleets is prevented by shared occupancy", () => {
    // Zones are disjoint in the default config, so construct a state
    // with overlapping zones to prove occupancy is truly shared.
    const config: BattleConfig = {
      ...DEFAULT_BATTLE_CONFIG,
      deploymentZones: {
        human: { min: { x: 0, y: 0, z: 0 }, max: { x: 13, y: 13, z: 5 } },
        ai: { min: { x: 0, y: 0, z: 0 }, max: { x: 13, y: 13, z: 5 } },
      },
    };
    const state = createBattlefieldState(config);
    const human = shipsOf(state, "human")[0]!;
    const ai = shipsOf(state, "ai")[0]!;
    human.position = { x: 5, y: 5, z: 2 };
    human.orientation = orientationAlong("y");
    const validation = validateDeployment(
      state,
      ai,
      { x: 5, y: 6, z: 2 },
      orientationAlong("x"),
    );
    expect(validation).toMatchObject({ ok: false, reason: "overlap" });
  });
});

describe("per-cell damage and derived health", () => {
  it("damages friendly and enemy cells, once per cell, health derived", () => {
    const engine = new BattlefieldEngine({ seed: 3 });
    engine.randomizeDeployment("human");
    const humanShip = engine.shipsOf("human")[0]!;
    const aiShip = engine.shipsOf("ai")[0]!;
    const humanCells = shipWorldCells(engine.state, humanShip);
    const aiCells = shipWorldCells(engine.state, aiShip);

    // Damage stacks per instance: the duplicate cell damages twice.
    const damaged = applyDamageToCells(engine.state, [
      humanCells[0]!,
      humanCells[0]!,
      aiCells[0]!,
      aiCells[1]!,
      { x: 5, y: 5, z: 2 }, // empty contested space
    ]);
    expect(damaged).toHaveLength(4);
    expect(shipHealth(engine.state, humanShip)).toBe(
      humanCells.length - 2,
    );
    expect(shipHealth(engine.state, aiShip)).toBe(aiCells.length - 2);

    // Hitting an already-destroyed cell still damages the ship.
    expect(applyDamageToCells(engine.state, [humanCells[0]!])).toHaveLength(1);
    expect(shipHealth(engine.state, humanShip)).toBe(humanCells.length - 3);

    // Destroy the human ship with further damage instances.
    const rest = applyDamageToCells(engine.state, humanCells);
    expect(rest[rest.length - 1]?.shipDestroyed).toBe(true);
    expect(isShipDestroyed(engine.state, humanShip)).toBe(true);
    expect(shipHealth(engine.state, humanShip)).toBe(0);
  });
});

describe("player knowledge and visible state", () => {
  it("knowledge is per-player: unknown / miss / hit, isolated", () => {
    const engine = new BattlefieldEngine({ seed: 5 });
    const cell = { x: 9, y: 4, z: 2 };
    expect(knowledgeAt(engine.state, "human", cell)).toBe("unknown");
    recordKnowledge(engine.state, "human", cell, "hit");
    recordKnowledge(engine.state, "human", { x: 9, y: 5, z: 2 }, "miss");
    expect(knowledgeAt(engine.state, "human", cell)).toBe("hit");
    expect(knowledgeAt(engine.state, "ai", cell)).toBe("unknown");
    expect(engine.visibleStateFor("ai").knowledge).toEqual({});
  });

  it("visible state contains own fleet but no enemy ship information", () => {
    const engine = new BattlefieldEngine({ seed: 9 });
    engine.randomizeDeployment("human");
    const view = engine.visibleStateFor("human");

    expect(view.ownShips).toHaveLength(5);
    expect(view.ownFleetDeployed).toBe(true);
    expect(Object.keys(view).sort()).toEqual(
      ["config", "enemyShipsDestroyed", "knowledge", "ownDeploymentZone", "ownFleetDeployed", "ownShips", "planning", "viewer"].sort(),
    );

    // No enemy ship id, position, or occupied cell appears anywhere
    // in the serialized view (config fleet definitions are public
    // class data, not positions).
    const serialized = JSON.stringify(view);
    for (const enemy of engine.shipsOf("ai")) {
      expect(serialized).not.toContain(enemy.id);
      for (const cell of shipWorldCells(engine.state, enemy)) {
        expect(serialized).not.toContain(
          `"x":${cell.x},"y":${cell.y},"z":${cell.z}`,
        );
      }
    }
    // Knowledge starts empty even though the enemy fleet is deployed.
    expect(view.knowledge).toEqual({});
  });

  it("visible state reflects own damage without exposing enemy damage", () => {
    const engine = new BattlefieldEngine({ seed: 11 });
    engine.randomizeDeployment("human");
    const humanShip = engine.shipsOf("human")[0]!;
    const aiShip = engine.shipsOf("ai")[0]!;
    applyDamageToCells(engine.state, [
      shipWorldCells(engine.state, humanShip)[0]!,
      shipWorldCells(engine.state, aiShip)[0]!,
    ]);
    const view = engine.visibleStateFor("human");
    const own = view.ownShips.find((s) => s.id === humanShip.id)!;
    expect(own.damagedCells).toHaveLength(1);
    expect(own.health).toBe(own.maxHealth - 1);
    expect(JSON.stringify(view)).not.toContain(aiShip.id);
  });

  it("seeded RNG drives deployment deterministically via injected rng", () => {
    const a = new BattlefieldEngine({ rng: createSeededRng(123) });
    const b = new BattlefieldEngine({ rng: createSeededRng(123) });
    const positions = (e: BattlefieldEngine) =>
      e.shipsOf("ai").map((s) => (s.position ? key(s.position) : "-")).join("|");
    expect(positions(a)).toBe(positions(b));
  });
});
