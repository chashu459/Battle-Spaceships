import { describe, expect, it } from "vitest";
import { GameEngine } from "../src/game/GameEngine";
import { shipCells } from "../src/game/Ship";
import type { Vec3 } from "../src/game/types";

/** Engine with both fleets placed deterministically, battle started. */
function battleEngine(): GameEngine {
  const engine = new GameEngine({ seed: 99 });
  // Human fleet along y=0..4 rows; AI fleet is seeded-random, so tests
  // read its cells from authoritative state (tests may; AI may not).
  engine.placeShip("human", "human-carrier", { x: 0, y: 0, z: 0 }, "x");
  engine.placeShip("human", "human-battleship", { x: 0, y: 1, z: 0 }, "x");
  engine.placeShip("human", "human-cruiser", { x: 0, y: 2, z: 0 }, "x");
  engine.placeShip("human", "human-submarine", { x: 0, y: 3, z: 0 }, "x");
  engine.placeShip("human", "human-destroyer", { x: 0, y: 4, z: 0 }, "x");
  expect(engine.startBattle()).toBe(true);
  return engine;
}

function aiShipCells(engine: GameEngine, type: string): Vec3[] {
  const ship = engine.fleetOf("ai").find((s) => s.type === type)!;
  return shipCells(ship);
}

/** A cell guaranteed empty on the AI board. */
function emptyAiCell(engine: GameEngine, exclude: Vec3[] = []): Vec3 {
  const occupied = new Set(
    engine.fleetOf("ai").flatMap((s) => shipCells(s).map((c) => `${c.x},${c.y},${c.z}`)),
  );
  const excluded = new Set(exclude.map((c) => `${c.x},${c.y},${c.z}`));
  for (let x = 0; x < 8; x++)
    for (let y = 0; y < 8; y++)
      for (let z = 0; z < 4; z++) {
        const key = `${x},${y},${z}`;
        if (!occupied.has(key) && !excluded.has(key)) return { x, y, z };
      }
  throw new Error("no empty cell");
}

/** Human fires, then AI fires a guaranteed miss at the human board. */
function exchange(engine: GameEngine, target: Vec3, aiMiss: Vec3) {
  const result = engine.fire("human", target);
  if (engine.phase === "battle") {
    const aiResult = engine.fire("ai", aiMiss);
    expect(aiResult.ok).toBe(true);
  }
  return result;
}

describe("combat", () => {
  it("resolves miss, hit, and sunk; hit does not reveal ship type", () => {
    const engine = battleEngine();
    const destroyerCells = aiShipCells(engine, "destroyer");
    const misses: Vec3[] = [
      { x: 7, y: 7, z: 3 },
      { x: 7, y: 6, z: 3 },
      { x: 7, y: 5, z: 3 },
    ];

    const miss = exchange(engine, emptyAiCell(engine), misses[0]!);
    expect(miss).toMatchObject({ ok: true, record: { outcome: "miss", sunkShipType: null } });

    const hit = exchange(engine, destroyerCells[0]!, misses[1]!);
    expect(hit).toMatchObject({ ok: true, record: { outcome: "hit", sunkShipType: null } });
    const destroyer = engine.fleetOf("ai").find((s) => s.type === "destroyer")!;
    expect(destroyer.health).toBe(1);
    expect(destroyer.status).toBe("deployed");

    const sunk = exchange(engine, destroyerCells[1]!, misses[2]!);
    expect(sunk).toMatchObject({
      ok: true,
      record: { outcome: "sunk", sunkShipType: "destroyer" },
    });
    expect(destroyer.health).toBe(0);
    expect(destroyer.status).toBe("destroyed");
    // Both destroyer cells now read as "sunk" in human knowledge.
    const view = engine.viewFor("human");
    for (const cell of destroyerCells) {
      expect(view.knowledge[`${cell.x},${cell.y},${cell.z}`]).toBe("sunk");
    }
    expect(view.sunkShipTypes).toEqual(["destroyer"]);
    expect(view.remainingShipLengths).toEqual([5, 4, 3, 3]);
  });

  it("prevents repeated attacks, wrong turns, and out-of-bounds shots", () => {
    const engine = battleEngine();
    const target = emptyAiCell(engine);
    expect(engine.fire("ai", { x: 7, y: 7, z: 3 })).toMatchObject({
      ok: false,
      reason: "not-your-turn",
    });
    expect(engine.fire("human", { x: 8, y: 0, z: 0 })).toMatchObject({
      ok: false,
      reason: "out-of-bounds",
    });
    expect(engine.fire("human", target).ok).toBe(true);
    expect(engine.fire("ai", { x: 7, y: 7, z: 3 }).ok).toBe(true);
    expect(engine.fire("human", target)).toMatchObject({
      ok: false,
      reason: "already-targeted",
    });
    // Failed shots do not consume the turn.
    expect(engine.state.turn).toBe("human");
  });

  it("alternates turns with no bonus turn on a hit", () => {
    const engine = battleEngine();
    const cell = aiShipCells(engine, "carrier")[0]!;
    expect(engine.fire("human", cell)).toMatchObject({ ok: true, record: { outcome: "hit" } });
    expect(engine.state.turn).toBe("ai");
    expect(engine.state.turnsTaken).toBe(1);
  });

  it("cannot fire during deployment or start with an incomplete fleet", () => {
    const engine = new GameEngine({ seed: 5 });
    expect(engine.startBattle()).toBe(false);
    expect(engine.fire("human", { x: 0, y: 0, z: 0 })).toMatchObject({
      ok: false,
      reason: "wrong-phase",
    });
  });

  it("detects victory when the last enemy ship is destroyed", () => {
    const engine = battleEngine();
    const allAiCells = engine.fleetOf("ai").flatMap((s) => shipCells(s));
    // AI misses: human fleet occupies y<=4, x<=4, z=0; use far corner cells.
    const aiMisses: Vec3[] = [];
    for (let i = 0; i < allAiCells.length; i++) {
      aiMisses.push({ x: i % 8, y: 7, z: 3 - Math.floor(i / 8) });
    }
    let last;
    for (let i = 0; i < allAiCells.length; i++) {
      last = exchange(engine, allAiCells[i]!, aiMisses[i]!);
    }
    expect(last).toMatchObject({ ok: true, record: { outcome: "sunk" } });
    expect(engine.phase).toBe("finished");
    expect(engine.state.winner).toBe("human");
    expect(engine.fire("ai", { x: 0, y: 7, z: 0 })).toMatchObject({
      ok: false,
      reason: "game-over",
    });
  });

  it("seeded games are reproducible", () => {
    const run = () => {
      const engine = battleEngine();
      const cells = aiShipCells(engine, "cruiser");
      exchange(engine, cells[0]!, { x: 7, y: 7, z: 3 });
      return JSON.stringify(engine.state.log);
    };
    expect(run()).toBe(run());
  });
});
