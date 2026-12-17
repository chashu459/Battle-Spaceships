import { describe, expect, it } from "vitest";
import { shipHealth, shipWorldCells } from "../src/game/Battlefield";
import { BattlefieldEngine } from "../src/game/BattlefieldEngine";
import { applyDamageToCells } from "../src/game/DamageSystem";
import { orientationAlong } from "../src/game/ShipFootprint";

function battleEngine(seed = 3): BattlefieldEngine {
  const engine = new BattlefieldEngine({ seed });
  engine.randomizeDeployment("human");
  expect(engine.startBattle()).toBe(true);
  return engine;
}

describe("planning lifecycle", () => {
  it("cannot start before deployment completes", () => {
    const engine = new BattlefieldEngine({ seed: 1 });
    expect(engine.phase).toBe("deployment");
    expect(engine.startBattle()).toBe(false);
    engine.randomizeDeployment("human");
    expect(engine.startBattle()).toBe(true);
    expect(engine.phase).toBe("planning");
    expect(engine.round).toBe(1);
    expect(engine.startBattle()).toBe(false);
  });

  it("orders: set, revise, one per ship, clear, default hold", () => {
    const engine = battleEngine();
    const ship = engine.shipsOf("human")[0]!;
    expect(
      engine.setOrder("human", { shipId: ship.id, type: "attack", target: { x: 11, y: 5, z: 2 } }).ok,
    ).toBe(true);
    // Revision replaces, does not add.
    expect(
      engine.setOrder("human", { shipId: ship.id, type: "attack", target: { x: 10, y: 5, z: 2 } }).ok,
    ).toBe(true);
    expect(engine.ordersFor("human")).toHaveLength(1);
    expect(engine.ordersFor("human")[0]).toMatchObject({ target: { x: 10, y: 5, z: 2 } });
    expect(engine.setOrder("human", { shipId: ship.id, type: "hold" }).ok).toBe(true);
    expect(engine.clearOrder("human", ship.id)).toBe(true);
    expect(engine.ordersFor("human")).toHaveLength(0);
  });

  it("validation: own living ships only, in-bounds targets", () => {
    const engine = battleEngine();
    const own = engine.shipsOf("human")[0]!;
    const enemy = engine.shipsOf("ai")[0]!;
    expect(
      engine.setOrder("human", { shipId: enemy.id, type: "hold" }),
    ).toMatchObject({ ok: false, reason: "not-your-ship" });
    expect(
      engine.setOrder("human", { shipId: "nope", type: "hold" }),
    ).toMatchObject({ ok: false, reason: "unknown-ship" });
    expect(
      engine.setOrder("human", { shipId: own.id, type: "attack", target: { x: 16, y: 0, z: 0 } }),
    ).toMatchObject({ ok: false, reason: "target-out-of-bounds" });
    // Unrestricted targeting: own zone and contested space are fine.
    expect(
      engine.setOrder("human", { shipId: own.id, type: "attack", target: { x: 0, y: 0, z: 0 } }).ok,
    ).toBe(true);
    expect(
      engine.setOrder("human", { shipId: own.id, type: "attack", target: { x: 5, y: 5, z: 2 } }).ok,
    ).toBe(true);

    // Destroyed ships cannot receive orders next round.
    applyDamageToCells(
      engine.state,
      Array.from({ length: 10 }, () => shipWorldCells(engine.state, own)[0]!),
    );
    expect(shipHealth(engine.state, own)).toBe(0);
    engine.expirePlanning();
    expect(
      engine.setOrder("human", { shipId: own.id, type: "hold" }),
    ).toMatchObject({ ok: false, reason: "ship-destroyed" });
  });

  it("pending orders are hidden from the opponent's visible state", () => {
    const engine = battleEngine();
    const aiShip = engine.shipsOf("ai")[0]!;
    engine.setOrder("ai", {
      shipId: aiShip.id,
      type: "attack",
      target: { x: 1, y: 1, z: 1 },
    });
    const humanView = engine.visibleStateFor("human");
    expect(humanView.planning?.ownOrders).toEqual([]);
    expect(JSON.stringify(humanView.planning)).not.toContain(aiShip.id);
    const aiView = engine.visibleStateFor("ai");
    expect(aiView.planning?.ownOrders).toHaveLength(1);
    expect(aiView.planning?.round).toBe(1);
    expect(aiView.planning?.planningDurationSeconds).toBe(120);
  });

  it("early submission by both resolves immediately and advances the round", () => {
    const engine = battleEngine();
    const humanShip = engine.shipsOf("human")[0]!;
    const aiShip = engine.shipsOf("ai")[0]!;
    engine.setOrder("human", {
      shipId: humanShip.id,
      type: "attack",
      target: aiShip.position!,
    });
    expect(engine.submitOrders("human")).toBeNull();
    expect(engine.round).toBe(1);
    // Locked after submission.
    expect(
      engine.setOrder("human", { shipId: humanShip.id, type: "hold" }),
    ).toMatchObject({ ok: false, reason: "already-submitted" });

    const resolution = engine.submitOrders("ai");
    expect(resolution).not.toBeNull();
    expect(resolution!.damaged.some((d) => d.owner === "ai")).toBe(true);
    expect(engine.round).toBe(2);
    expect(engine.phase).toBe("planning");
    expect(engine.ordersFor("human")).toEqual([]);
    expect(engine.hasSubmitted("human")).toBe(false);
    expect(engine.lastResolution).toBe(resolution);
  });

  it("timeout resolves with standing orders; unordered ships hold", () => {
    const engine = battleEngine();
    const aiShip = engine.shipsOf("ai")[0]!;
    const humanShip = engine.shipsOf("human")[0]!;
    engine.setOrder("human", {
      shipId: humanShip.id,
      type: "attack",
      target: aiShip.position!,
    });
    const resolution = engine.expirePlanning();
    expect(resolution).not.toBeNull();
    expect(resolution!.attacks).toHaveLength(1);
    expect(engine.round).toBe(2);
  });

  it("a ship destroyed in resolution still executes its committed attack", () => {
    const engine = new BattlefieldEngine({ seed: 1 });
    // Park one ship per side facing each other; others hold.
    engine.resetDeployment("ai");
    engine.placeShip("ai-destroyer", { x: 11, y: 5, z: 2 }, orientationAlong("y"));
    engine.randomizeRemaining("ai");
    engine.placeShip("human-destroyer", { x: 2, y: 5, z: 2 }, orientationAlong("y"));
    engine.randomizeRemaining("human");
    expect(engine.startBattle()).toBe(true);

    // Both destroyers (2 health) blast each other's pivot twice via
    // two ships each: destroyer + cruiser orders.
    const orders: Array<["human" | "ai", string, { x: number; y: number; z: number }]> = [
      ["human", "human-destroyer", { x: 11, y: 5, z: 2 }],
      ["human", "human-cruiser", { x: 11, y: 5, z: 2 }],
      ["ai", "ai-destroyer", { x: 2, y: 5, z: 2 }],
      ["ai", "ai-cruiser", { x: 2, y: 5, z: 2 }],
    ];
    for (const [player, shipId, target] of orders) {
      expect(engine.setOrder(player, { shipId, type: "attack", target }).ok).toBe(true);
    }
    engine.submitOrders("human");
    const resolution = engine.submitOrders("ai")!;
    // Both destroyers died, and both sides' attacks landed.
    expect(resolution.destroyedShipIds).toContain("human-destroyer");
    expect(resolution.destroyedShipIds).toContain("ai-destroyer");
    expect(resolution.attacks).toHaveLength(4);
  });

  it("game over: outcome set, phase finished, no further orders", () => {
    const engine = battleEngine(23);
    // Every human ship blasts AI cells each round until fleet dies.
    let guard = 0;
    while (engine.phase === "planning" && guard++ < 30) {
      const aiCells = engine
        .shipsOf("ai")
        .flatMap((s) => shipWorldCells(engine.state, s));
      engine.shipsOf("human").forEach((ship, i) => {
        const target = aiCells[(guard * 5 + i) % aiCells.length]!;
        engine.setOrder("human", { shipId: ship.id, type: "attack", target });
      });
      engine.submitOrders("human");
      engine.submitOrders("ai");
    }
    expect(engine.phase).toBe("finished");
    expect(engine.outcome).toBe("human");
    const ship = engine.shipsOf("human")[0]!;
    expect(engine.setOrder("human", { shipId: ship.id, type: "hold" })).toMatchObject({
      ok: false,
      reason: "not-planning",
    });
    expect(engine.expirePlanning()).toBeNull();
  });
});
