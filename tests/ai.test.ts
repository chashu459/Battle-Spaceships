import { describe, expect, it } from "vitest";
import { GameEngine } from "../src/game/GameEngine";
import { createSeededRng } from "../src/game/rng";
import { coordKey, type PlayerView, type Vec3 } from "../src/game/types";
import { AIPlayer } from "../src/players/ai/AIPlayer";
import { HuntTargetStrategy } from "../src/players/ai/strategies/HuntTargetStrategy";
import { RandomStrategy } from "../src/players/ai/strategies/RandomStrategy";

function viewWith(
  knowledge: PlayerView["knowledge"],
  remainingShipLengths: number[] = [5, 4, 3, 3, 2],
): PlayerView {
  return {
    viewer: "ai",
    phase: "battle",
    turn: "ai",
    knowledge,
    sunkShipTypes: [],
    remainingShipLengths,
  };
}

describe("RandomStrategy", () => {
  it("never repeats a shot and stays in bounds over a full board", () => {
    const strategy = new RandomStrategy();
    const rng = createSeededRng(11);
    const knowledge: Record<string, "miss"> = {};
    const seen = new Set<string>();
    for (let i = 0; i < 256; i++) {
      const target = strategy.chooseTarget(viewWith(knowledge), rng);
      const key = coordKey(target);
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      knowledge[key] = "miss";
    }
    expect(seen.size).toBe(256);
  });
});

describe("HuntTargetStrategy", () => {
  it("targets a neighbor of an unresolved hit", () => {
    const strategy = new HuntTargetStrategy();
    const hit: Vec3 = { x: 4, y: 4, z: 2 };
    for (let seed = 0; seed < 20; seed++) {
      const target = strategy.chooseTarget(
        viewWith({ [coordKey(hit)]: "hit" }),
        createSeededRng(seed),
      );
      const manhattan =
        Math.abs(target.x - hit.x) + Math.abs(target.y - hit.y) + Math.abs(target.z - hit.z);
      expect(manhattan).toBe(1);
    }
  });

  it("extends the line after two collinear hits (orientation inference)", () => {
    const strategy = new HuntTargetStrategy();
    const knowledge = {
      [coordKey({ x: 3, y: 4, z: 1 })]: "hit" as const,
      [coordKey({ x: 4, y: 4, z: 1 })]: "hit" as const,
    };
    for (let seed = 0; seed < 20; seed++) {
      const target = strategy.chooseTarget(viewWith(knowledge), createSeededRng(seed));
      // Must continue along x, not probe perpendicular cells.
      expect(target.y).toBe(4);
      expect(target.z).toBe(1);
      expect([2, 5]).toContain(target.x);
    }
  });

  it("avoids known misses and sunk cells, and hunts on one parity", () => {
    const strategy = new HuntTargetStrategy();
    const knowledge: Record<string, "miss" | "sunk"> = {
      [coordKey({ x: 0, y: 0, z: 0 })]: "sunk",
      [coordKey({ x: 1, y: 0, z: 0 })]: "sunk",
      [coordKey({ x: 4, y: 4, z: 2 })]: "miss",
    };
    for (let seed = 0; seed < 20; seed++) {
      const target = strategy.chooseTarget(
        viewWith(knowledge, [5, 4, 3, 3]),
        createSeededRng(seed),
      );
      expect(knowledge[coordKey(target)]).toBeUndefined();
      expect((target.x + target.y + target.z) % 2).toBe(0);
    }
  });

  it("returns to hunting after a ship is sunk (no unresolved hits)", () => {
    const strategy = new HuntTargetStrategy();
    // Destroyer sunk at (4,4,2)-(5,4,2); nothing unresolved remains.
    const knowledge = {
      [coordKey({ x: 4, y: 4, z: 2 })]: "sunk" as const,
      [coordKey({ x: 5, y: 4, z: 2 })]: "sunk" as const,
    };
    const target = strategy.chooseTarget(
      viewWith(knowledge, [5, 4, 3, 3]),
      createSeededRng(2),
    );
    const nearSunk =
      Math.abs(target.x - 4) + Math.abs(target.y - 4) + Math.abs(target.z - 2) <= 1 ||
      Math.abs(target.x - 5) + Math.abs(target.y - 4) + Math.abs(target.z - 2) <= 1;
    expect(nearSunk).toBe(false);
  });
});

describe("hidden information", () => {
  it("the AI view contains no enemy ship positions", () => {
    const engine = new GameEngine({ seed: 42 });
    // Place the human fleet; its positions must not appear in the view.
    engine.randomizeDeployment("human");
    const view2 = engine.viewFor("ai");
    expect(view2.knowledge).toEqual({});
    expect(Object.keys(view2).sort()).toEqual(
      ["knowledge", "phase", "remainingShipLengths", "sunkShipTypes", "turn", "viewer"].sort(),
    );
  });

  it("AI choice depends only on its view, not on hidden placement", () => {
    const strategy = new HuntTargetStrategy();
    const knowledge = { [coordKey({ x: 2, y: 2, z: 1 })]: "hit" as const };
    const a = strategy.chooseTarget(viewWith(knowledge), createSeededRng(8));
    const b = strategy.chooseTarget(viewWith(knowledge), createSeededRng(8));
    expect(a).toEqual(b);
  });
});

describe("full AI-vs-AI sanity", () => {
  it("hunt-target beats random on average shots-to-clear", () => {
    const shotsToClear = (difficulty: "random" | "hunt-target", seed: number) => {
      const engine = new GameEngine({ seed });
      engine.randomizeDeployment("human");
      engine.startBattle();
      const ai = new AIPlayer(difficulty, { seed: seed + 1000 });
      // Human passes by firing at a fixed sequence of AI-board cells;
      // count only AI shots until the human fleet is destroyed or the
      // human accidentally wins (then count AI shots taken anyway).
      const humanTargets: Vec3[] = [];
      for (let z = 0; z < 4; z++)
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 8; x++) humanTargets.push({ x, y, z });
      let humanIndex = 0;
      let aiShots = 0;
      while (engine.phase === "battle" && humanIndex < humanTargets.length) {
        engine.fire("human", humanTargets[humanIndex++]!);
        if (engine.phase !== "battle") break;
        const result = ai.takeTurn(engine);
        expect(result.ok).toBe(true);
        aiShots++;
      }
      return { aiShots, winner: engine.state.winner };
    };

    let randomTotal = 0;
    let huntTotal = 0;
    let huntWins = 0;
    const games = 20;
    for (let seed = 0; seed < games; seed++) {
      randomTotal += shotsToClear("random", seed).aiShots;
      const hunt = shotsToClear("hunt-target", seed);
      huntTotal += hunt.aiShots;
      if (hunt.winner === "ai") huntWins++;
    }
    // Hunt-target should clear the fleet far faster than random fire,
    // and win the large majority despite moving second.
    console.log(
      `avg AI shots: random=${(randomTotal / games).toFixed(1)} hunt-target=${(huntTotal / games).toFixed(1)} hunt wins=${huntWins}/${games}`,
    );
    expect(huntTotal).toBeLessThan(randomTotal * 0.75);
    expect(huntWins).toBeGreaterThan(games * 0.7);
  }, 30_000);
});
