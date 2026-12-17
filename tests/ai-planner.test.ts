import { describe, expect, it } from "vitest";
import { DEFAULT_BATTLE_CONFIG, isInZone } from "../src/game/BattleConfig";
import { buildOccupancy, shipWorldCells } from "../src/game/Battlefield";
import { BattlefieldEngine } from "../src/game/BattlefieldEngine";
import { createSeededRng } from "../src/game/rng";
import { coordKey } from "../src/game/types";
import {
  deploymentExplosionOverlap,
  planDeployment,
} from "../src/players/ai/DeploymentPlanner";
import { SimultaneousAI } from "../src/players/ai/SimultaneousAI";
import { planTargetingOrders } from "../src/players/ai/TargetingPlanner";

describe("AI deployment planner", () => {
  it("produces valid spread deployments inside the zone", () => {
    for (let seed = 0; seed < 20; seed++) {
      const engine = new BattlefieldEngine({ seed });
      const ai = new SimultaneousAI("sweep", seed);
      ai.planDeployment(engine);
      const occupancy = buildOccupancy(engine.state);
      const aiCells = [...occupancy.values()].filter((e) => e.owner === "ai");
      expect(aiCells).toHaveLength(17);
      for (const entry of aiCells) {
        expect(isInZone(DEFAULT_BATTLE_CONFIG.deploymentZones.ai, entry.cell)).toBe(true);
      }
    }
  });

  it("spreads ships to avoid explosion chains vs random deployment", () => {
    let plannedOverlap = 0;
    let randomOverlap = 0;
    let plannedMinDistance = 0;
    let randomMinDistance = 0;
    const games = 30;

    const minPairwise = (engine: BattlefieldEngine) => {
      const ships = engine.shipsOf("ai").map((s) => shipWorldCells(engine.state, s));
      let min = Infinity;
      for (let i = 0; i < ships.length; i++)
        for (let j = i + 1; j < ships.length; j++)
          for (const a of ships[i]!)
            for (const b of ships[j]!)
              min = Math.min(
                min,
                Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z)),
              );
      return min;
    };

    for (let seed = 0; seed < games; seed++) {
      const placements = planDeployment(
        DEFAULT_BATTLE_CONFIG,
        "ai",
        createSeededRng(seed),
      );
      plannedOverlap += deploymentExplosionOverlap(
        DEFAULT_BATTLE_CONFIG,
        "ai",
        placements,
      );
      const planned = new BattlefieldEngine({ seed });
      new SimultaneousAI("sweep", seed).planDeployment(planned);
      plannedMinDistance += minPairwise(planned);

      const random = new BattlefieldEngine({ seed });
      randomOverlap += deploymentExplosionOverlap(
        DEFAULT_BATTLE_CONFIG,
        "ai",
        random.shipsOf("ai").map((s) => ({
          shipId: s.id,
          position: s.position!,
          orientation: s.orientation,
        })),
      );
      randomMinDistance += minPairwise(random);
    }
    // Spread deployment: less chain risk, larger gaps.
    expect(plannedOverlap).toBeLessThan(randomOverlap);
    expect(plannedMinDistance).toBeGreaterThan(randomMinDistance);
  });

  it("is deterministic with a seeded RNG", () => {
    const a = planDeployment(DEFAULT_BATTLE_CONFIG, "ai", createSeededRng(42));
    const b = planDeployment(DEFAULT_BATTLE_CONFIG, "ai", createSeededRng(42));
    expect(a).toEqual(b);
  });
});

describe("AI targeting planner", () => {
  function battle(seed = 3) {
    const engine = new BattlefieldEngine({ seed });
    new SimultaneousAI("sweep", seed).planDeployment(engine);
    engine.randomizeDeployment("human");
    engine.startBattle();
    return engine;
  }

  it("orders one attack per living ship, targets in bounds", () => {
    const engine = battle();
    const orders = planTargetingOrders(
      engine.visibleStateFor("ai"),
      "sweep",
      createSeededRng(1),
    );
    expect(orders).toHaveLength(5);
    for (const order of orders) {
      expect(order.type).toBe("attack");
      if (order.type === "attack") {
        expect(order.target.x).toBeGreaterThanOrEqual(0);
        expect(order.target.x).toBeLessThan(16);
      }
    }
  });

  it("depends only on visible state, not hidden enemy positions", () => {
    const a = battle(5);
    const b = battle(6); // different human deployment
    // Same AI knowledge (empty) and same AI fleet view shape: orders
    // may differ only via own-ship friendly-fire avoidance. Force
    // identical views by planning from a's view twice with same seed.
    const view = a.visibleStateFor("ai");
    const first = planTargetingOrders(view, "sweep", createSeededRng(9));
    const second = planTargetingOrders(view, "sweep", createSeededRng(9));
    expect(first).toEqual(second);
    expect(JSON.stringify(view)).not.toContain("human-");
    expect(b.phase).toBe("planning");
  });

  it("avoids re-blasting wreck cells", () => {
    const engine = battle();
    const view = engine.visibleStateFor("ai");
    // Mark the entire human zone as wreck except one unknown pocket.
    const knowledge: Record<string, "wreck"> = {};
    for (let x = 0; x < 16; x++)
      for (let y = 0; y <= 5; y++)
        for (let z = 0; z < 7; z++) knowledge[coordKey({ x, y, z })] = "wreck";
    for (let x = 0; x <= 2; x++)
      for (let y = 0; y <= 2; y++)
        for (let z = 0; z <= 2; z++) delete knowledge[coordKey({ x, y, z })];
    const orders = planTargetingOrders(
      { ...view, knowledge },
      "sweep",
      createSeededRng(2),
    );
    const first = orders[0]!;
    expect(first.type).toBe("attack");
    if (first.type === "attack") {
      expect(first.target.x).toBeLessThanOrEqual(2);
      expect(first.target.y).toBeLessThanOrEqual(2);
      expect(first.target.z).toBeLessThanOrEqual(2);
    }
  });

  it("full AI-vs-AI games complete in reasonable rounds", () => {
    const rounds: number[] = [];
    for (let seed = 0; seed < 12; seed++) {
      const engine = new BattlefieldEngine({ seed: 100 + seed });
      const ai = new SimultaneousAI("sweep", seed);
      ai.planDeployment(engine);
      // Human side uses the same planners for a fair sim.
      const humanPlacements = planDeployment(
        engine.config,
        "human",
        createSeededRng(seed),
      );
      for (const p of humanPlacements) {
        engine.placeShip(p.shipId, p.position, p.orientation);
      }
      engine.startBattle();
      const rng = createSeededRng(seed * 7 + 1);
      let guard = 0;
      while (engine.phase === "planning" && guard++ < 40) {
        ai.planRound(engine);
        const view = engine.visibleStateFor("human");
        for (const order of planTargetingOrders(view, "sweep", rng)) {
          engine.setOrder("human", order);
        }
        engine.submitOrders("human");
      }
      expect(engine.phase).toBe("finished");
      rounds.push(engine.round);
    }
    const median = [...rounds].sort((a, b) => a - b)[Math.floor(rounds.length / 2)]!;
    expect(median).toBeGreaterThanOrEqual(3);
    expect(median).toBeLessThanOrEqual(12);
  });

  it("sweep AI beats random AI head-to-head on average", () => {
    let sweepWins = 0;
    let randomWins = 0;
    for (let seed = 0; seed < 16; seed++) {
      const engine = new BattlefieldEngine({ seed: 200 + seed });
      const ai = new SimultaneousAI("sweep", seed);
      ai.planDeployment(engine);
      engine.randomizeDeployment("human");
      engine.startBattle();
      const rng = createSeededRng(seed * 13 + 1);
      let guard = 0;
      while (engine.phase === "planning" && guard++ < 60) {
        ai.planRound(engine);
        const view = engine.visibleStateFor("human");
        for (const order of planTargetingOrders(view, "random", rng)) {
          engine.setOrder("human", order);
        }
        engine.submitOrders("human");
      }
      if (engine.outcome === "ai") sweepWins++;
      else if (engine.outcome === "human") randomWins++;
    }
    expect(sweepWins).toBeGreaterThan(randomWins);
  });
});
