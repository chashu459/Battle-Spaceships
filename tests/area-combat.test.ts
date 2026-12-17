import { describe, expect, it } from "vitest";
import { blastCells, isValidTarget } from "../src/game/AreaAttack";
import { DEFAULT_BATTLE_CONFIG } from "../src/game/BattleConfig";
import {
  pivotWorldCell,
  shipHealth,
  shipWorldCells,
} from "../src/game/Battlefield";
import { BattlefieldEngine } from "../src/game/BattlefieldEngine";
import {
  resolveAreaAttack,
  resolveAreaAttacks,
} from "../src/game/CombatResolver";
import { knowledgeAt } from "../src/game/PlayerKnowledge";
import {
  DEFAULT_FLEET,
  pivotIndex,
  validateShipDefinition,
} from "../src/game/ShipDefinition";
import {
  allOrientations,
  footprintWorldCells,
  orientationAlong,
} from "../src/game/ShipFootprint";
import { coordKey, type Vec3 } from "../src/game/types";

const keys = (cells: Vec3[]) => cells.map(coordKey).sort();

function deployedEngine(seed = 3): BattlefieldEngine {
  const engine = new BattlefieldEngine({ seed });
  engine.randomizeDeployment("human");
  return engine;
}

describe("pivot node", () => {
  it("every default ship has exactly one pivot cell at the local origin", () => {
    for (const definition of DEFAULT_FLEET) {
      expect(validateShipDefinition(definition)).toEqual([]);
      expect(definition.pivot).toEqual({ x: 0, y: 0, z: 0 });
      expect(definition.footprint[pivotIndex(definition)]).toEqual({
        x: 0,
        y: 0,
        z: 0,
      });
    }
    // Carrier footprint is centered on its pivot.
    expect(DEFAULT_FLEET[0]!.footprint.map((c) => c.x)).toEqual([-2, -1, 0, 1, 2]);
  });

  it("rejects definitions without exactly one pivot cell", () => {
    expect(
      validateShipDefinition({
        id: "bad",
        name: "Bad",
        pivot: { x: 0, y: 0, z: 0 },
        explosionRadius: 1,
        footprint: [{ x: 1, y: 0, z: 0 }],
      }).length,
    ).toBeGreaterThan(0);
    expect(
      validateShipDefinition({
        id: "bad2",
        name: "Bad2",
        pivot: { x: 1, y: 0, z: 0 },
        explosionRadius: 1,
        footprint: [{ x: 1, y: 0, z: 0 }],
      }).length,
    ).toBeGreaterThan(0);
  });

  it("rotation keeps the pivot fixed in all 24 orientations", () => {
    const pivotPosition = { x: 5, y: 5, z: 2 };
    for (const definition of DEFAULT_FLEET) {
      for (const orientation of allOrientations()) {
        const cells = footprintWorldCells(
          definition.footprint,
          pivotPosition,
          orientation,
        );
        expect(cells[pivotIndex(definition)]).toEqual(pivotPosition);
      }
    }
  });

  it("placement specifies the pivot world coordinate", () => {
    const engine = new BattlefieldEngine({ seed: 1 });
    const result = engine.placeShip(
      "human-carrier",
      { x: 1, y: 3, z: 2 },
      orientationAlong("y"),
    );
    expect(result.ok).toBe(true);
    const carrier = engine.shipsOf("human").find(
      (s) => s.definitionId === "carrier",
    )!;
    expect(pivotWorldCell(carrier)).toEqual({ x: 1, y: 3, z: 2 });
    expect(keys(shipWorldCells(engine.state, carrier))).toEqual(
      keys([
        { x: 1, y: 1, z: 2 },
        { x: 1, y: 2, z: 2 },
        { x: 1, y: 3, z: 2 },
        { x: 1, y: 4, z: 2 },
        { x: 1, y: 5, z: 2 },
      ]),
    );
    const view = engine.visibleStateFor("human");
    expect(view.ownShips.find((s) => s.id === carrier.id)?.pivotCell).toEqual({
      x: 1,
      y: 3,
      z: 2,
    });
  });
});

describe("blast geometry and targeting", () => {
  it("3x3x3 blast is 27 cells centered on the target", () => {
    const cells = blastCells(DEFAULT_BATTLE_CONFIG, { x: 5, y: 5, z: 2 });
    expect(cells).toHaveLength(27);
    expect(keys(cells)).toContain("4,4,1");
    expect(keys(cells)).toContain("6,6,3");
  });

  it("clips at boundaries without wrapping", () => {
    expect(blastCells(DEFAULT_BATTLE_CONFIG, { x: 0, y: 0, z: 0 })).toHaveLength(8);
    expect(blastCells(DEFAULT_BATTLE_CONFIG, { x: 15, y: 15, z: 6 })).toHaveLength(8);
    expect(blastCells(DEFAULT_BATTLE_CONFIG, { x: 0, y: 5, z: 2 })).toHaveLength(18);
    for (const cell of blastCells(DEFAULT_BATTLE_CONFIG, { x: 0, y: 0, z: 0 })) {
      expect(cell.x).toBeGreaterThanOrEqual(0);
    }
  });

  it("targeting is unrestricted: own zone, contested, enemy zone all valid", () => {
    for (const target of [
      { x: 0, y: 0, z: 0 },
      { x: 5, y: 5, z: 2 },
      { x: 15, y: 15, z: 6 },
    ]) {
      expect(isValidTarget(DEFAULT_BATTLE_CONFIG, target)).toBe(true);
    }
    expect(isValidTarget(DEFAULT_BATTLE_CONFIG, { x: 16, y: 0, z: 0 })).toBe(false);
    expect(isValidTarget(DEFAULT_BATTLE_CONFIG, { x: 0, y: 0, z: -1 })).toBe(false);
  });
});

describe("area attack resolution", () => {
  it("damages multiple cells of one ship and updates hit/miss knowledge", () => {
    const engine = deployedEngine();
    const aiShip = engine.shipsOf("ai")[0]!;
    const target = aiShip.position!;
    const result = resolveAreaAttack(engine.state, "human", target);

    const attack = result.attacks[0]!;
    expect(attack.hitCells.length).toBeGreaterThan(0);
    expect(attack.hitCells.length + attack.missCells.length).toBe(
      attack.blastCells.length,
    );
    for (const cell of attack.hitCells) {
      expect(knowledgeAt(engine.state, "human", cell)).toBe("hit");
    }
    for (const cell of attack.missCells) {
      expect(knowledgeAt(engine.state, "human", cell)).toBe("miss");
    }
    // The pivot cell was hit; ship lost health equal to its hit cells.
    expect(shipHealth(engine.state, aiShip)).toBeLessThan(5);
    // Knowledge reveals no identity: view still has no enemy ship data.
    expect(JSON.stringify(engine.visibleStateFor("human"))).not.toContain(aiShip.id);
  });

  it("friendly fire damages own ships; preview warns without leaking enemy", () => {
    const engine = deployedEngine();
    const ownShip = engine.shipsOf("human")[0]!;
    const target = ownShip.position!;

    const preview = engine.previewBlast("human", target);
    expect(preview.friendlyShipIds).toContain(ownShip.id);
    expect(preview.friendlyCells.length).toBeGreaterThan(0);
    for (const enemy of engine.shipsOf("ai")) {
      expect(preview.friendlyShipIds).not.toContain(enemy.id);
    }

    const healthBefore = shipHealth(engine.state, ownShip);
    const result = resolveAreaAttack(engine.state, "human", target);
    expect(shipHealth(engine.state, ownShip)).toBeLessThan(healthBefore);
    expect(result.attacks[0]!.friendlyCells.length).toBeGreaterThan(0);
    // Own cells are not recorded as hit/miss knowledge.
    expect(knowledgeAt(engine.state, "human", target)).toBe("unknown");
  });

  it("multiple simultaneous attacks stack damage on the same ship", () => {
    const engine = deployedEngine();
    const aiShip = engine.shipsOf("ai")[0]!; // carrier, 5 health
    const target = aiShip.position!;
    const single = deployedEngine();
    const singleResult = resolveAreaAttack(single.state, "human", target);
    const singleDamage = singleResult.damaged.filter(
      (d) => d.shipId === aiShip.id,
    ).length;
    expect(singleDamage).toBeGreaterThan(0);

    // Same blast three times at once: damage instances stack (until
    // the ship is destroyed, after which further damage is moot).
    const result = resolveAreaAttacks(engine.state, [
      { attacker: "human", target },
      { attacker: "human", target },
      { attacker: "human", target },
    ]);
    const stacked = result.damaged.filter((d) => d.shipId === aiShip.id);
    expect(stacked.length).toBeGreaterThan(singleDamage);
    expect(aiShip.damageTaken).toBe(stacked.length);
    expect(shipHealth(engine.state, aiShip)).toBe(
      Math.max(0, 5 - stacked.length),
    );
  });

  it("destroyed ship explodes with radius by type and can chain", () => {
    const engine = new BattlefieldEngine({ seed: 1 });
    // Two AI ships parked adjacent in their zone; human fleet far away.
    engine.placeShip("ai-destroyer", { x: 5, y: 11, z: 2 }, orientationAlong("x"));
    engine.placeShip("ai-cruiser", { x: 5, y: 10, z: 2 }, orientationAlong("x"));
    engine.randomizeRemaining("human");
    // Note: other AI ships unplaced; resolver only needs placed ones.
    const destroyer = engine.shipsOf("ai").find((s) => s.definitionId === "destroyer")!;
    const cruiser = engine.shipsOf("ai").find((s) => s.definitionId === "cruiser")!;
    const cruiserHealthBefore = shipHealth(engine.state, cruiser);

    // Two stacked blasts on the destroyer pivot destroy it (2 health,
    // blast covers both its cells); its radius-1 explosion then hits
    // the adjacent cruiser.
    const result = resolveAreaAttacks(engine.state, [
      { attacker: "human", target: { x: 5, y: 11, z: 2 } },
      { attacker: "human", target: { x: 5, y: 11, z: 2 } },
    ]);
    expect(result.destroyedShipIds).toContain(destroyer.id);
    const explosion = result.explosions.find((e) => e.shipId === destroyer.id);
    expect(explosion).toBeDefined();
    expect(explosion!.radius).toBe(1);
    expect(explosion!.center).toEqual({ x: 5, y: 11, z: 2 });
    expect(shipHealth(engine.state, cruiser)).toBeLessThan(cruiserHealthBefore);
    // The explosion tells the attacker the ship is destroyed: its
    // cells are wreck knowledge, and the destroyed count updates.
    for (const cell of shipWorldCells(engine.state, destroyer)) {
      expect(knowledgeAt(engine.state, "human", cell)).toBe("wreck");
    }
    expect(engine.visibleStateFor("human").enemyShipsDestroyed).toBeGreaterThanOrEqual(1);
    expect(engine.visibleStateFor("ai").enemyShipsDestroyed).toBe(0);
  });

  it("explosion radius is determined by ship type", () => {
    const radii = Object.fromEntries(
      DEFAULT_FLEET.map((d) => [d.id, d.explosionRadius]),
    );
    expect(radii).toEqual({
      carrier: 2,
      battleship: 2,
      cruiser: 1,
      submarine: 1,
      destroyer: 1,
    });
  });

  it("simultaneous resolution is order-independent and destroyed ships still fire", () => {
    const setup = () => {
      const engine = deployedEngine(17);
      const humanTarget = engine.shipsOf("ai")[0]!.position!;
      const aiTarget = engine.shipsOf("human")[0]!.position!;
      return { engine, humanTarget, aiTarget };
    };
    const a = setup();
    const b = setup();
    const ordersA = [
      { attacker: "human" as const, target: a.humanTarget },
      { attacker: "ai" as const, target: a.aiTarget },
    ];
    const resultA = resolveAreaAttacks(a.engine.state, ordersA);
    const resultB = resolveAreaAttacks(b.engine.state, [...ordersA].reverse());

    const snapshot = (e: BattlefieldEngine) =>
      e.state.ships
        .map((s) => `${s.id}:${[...s.damagedCellIndices].sort().join(",")}`)
        .join("|") +
      JSON.stringify(e.state.knowledge);
    expect(snapshot(a.engine)).toBe(snapshot(b.engine));
    expect(resultA.damaged.length).toBe(resultB.damaged.length);
    // Both sides took damage in the same resolution.
    expect(resultA.damaged.some((d) => d.owner === "ai")).toBe(true);
    expect(resultA.damaged.some((d) => d.owner === "human")).toBe(true);
  });

  it("destroying the whole enemy fleet wins; mutual destruction draws", () => {
    const engine = deployedEngine(23);
    // Blast every occupied AI cell (a pivot blast alone cannot reach
    // a carrier's ends, which sit 2 cells from the pivot).
    const orders = engine
      .shipsOf("ai")
      .flatMap((s) => shipWorldCells(engine.state, s))
      .map((target) => ({ attacker: "human" as const, target }));
    const outcome = resolveAreaAttacks(engine.state, orders).outcome;
    expect(outcome).toBe("human");

    const mutual = deployedEngine(23);
    const allOrders = [
      ...mutual
        .shipsOf("ai")
        .flatMap((s) => shipWorldCells(mutual.state, s))
        .map((target) => ({ attacker: "human" as const, target })),
      ...mutual
        .shipsOf("human")
        .flatMap((s) => shipWorldCells(mutual.state, s))
        .map((target) => ({ attacker: "ai" as const, target })),
    ];
    const mutualOutcome = resolveAreaAttacks(mutual.state, allOrders).outcome;
    expect(mutualOutcome).toBe("draw");
  });

  it("invalid target throws and changes nothing", () => {
    const engine = deployedEngine();
    expect(() =>
      resolveAreaAttack(engine.state, "human", { x: 99, y: 0, z: 0 }),
    ).toThrow();
    expect(engine.state.knowledge.human).toEqual({});
    expect(engine.validateAttack({ x: 99, y: 0, z: 0 }).ok).toBe(false);
  });
});
