import { describe, expect, it } from "vitest";

import type { TraderDef } from "../../../src/engine/content/schema";
import { createRng } from "../../../src/engine/rng";
import type { BuildingSnapshot } from "../../../src/runtime/buildings";
import { TICKS_PER_DAY } from "../../../src/runtime/calendar";
import { createTradeManager, nextArrivalTick, TradeCatalog } from "../../../src/runtime/trade";

const STAY_TICKS = TICKS_PER_DAY * 30;
const TRADER: TraderDef = {
  id: "trader.test",
  schemaVersion: 1,
  contentVersion: "0.14.1",
  name: "Test Trader",
  firstArrivalTick: 6000,
  arrivalIntervalTicks: 14400,
  stayTicks: STAY_TICKS,
  stockSize: 2,
  goods: [
    {
      id: "trade.wheat_seed",
      resource: "resource.wheat_seed",
      count: 50,
      price: { resource: "resource.firewood", count: 30 },
      unlockCrop: { id: "crop.wheat", name: "Wheat" },
      livestock: false,
    },
    {
      id: "trade.goat_livestock",
      resource: "resource.goat_livestock",
      count: 2,
      price: { resource: "resource.tool", count: 4 },
      livestock: true,
    },
  ],
};

describe("trade manager", () => {
  it("schedules merchants at absolute ticks and expires them after thirty days", () => {
    const manager = createTradeManager(new TradeCatalog([TRADER]));
    const rng = createRng(7n);

    expect(nextArrivalTick(0, TRADER.firstArrivalTick, TRADER.arrivalIntervalTicks)).toBe(6000);
    manager.update({ tick: 5999, buildings: [traderDock()], rng });
    expect(manager.snapshot().merchants).toHaveLength(0);

    manager.update({ tick: 6000, buildings: [traderDock()], rng });
    const merchant = manager.snapshot().merchants[0];
    expect(merchant?.arrivalTick).toBe(6000);
    expect(merchant?.leaveTick).toBe(6000 + STAY_TICKS);
    expect(manager.snapshot().scheduler[0]?.targetTick).toBe(20400);

    manager.update({ tick: 6000 + STAY_TICKS, buildings: [traderDock()], rng });
    expect(manager.snapshot().merchants).toHaveLength(0);
  });

  it("completes barter, unlocks crop seeds, and rejects insufficient goods", () => {
    const manager = createTradeManager(new TradeCatalog([TRADER]));
    manager.update({ tick: 6000, buildings: [traderDock()], rng: createRng(3n) });
    const merchant = manager.snapshot().merchants[0]!;
    const wheat = merchant.goods.find((good) => good.goodId === "trade.wheat_seed")!;
    let firewood = 30;
    let dockedSeeds = 0;

    expect(
      manager.executeTrade(
        { merchantId: merchant.id, goodId: wheat.goodId },
        {
          tick: 6001,
          countResource: (resourceId) => (resourceId === "resource.firewood" ? firewood : 0),
          takeResource: (resourceId, count) => {
            if (resourceId !== "resource.firewood" || firewood < count) return false;
            firewood -= count;
            return true;
          },
          canStoreDock: () => true,
          storeDock: (_dockBuildingId, resourceId, count) => {
            if (resourceId !== "resource.wheat_seed") return false;
            dockedSeeds += count;
            return true;
          },
        },
      ),
    ).toBe(true);

    expect(firewood).toBe(0);
    expect(dockedSeeds).toBe(50);
    expect(manager.snapshot().unlockedCrops).toEqual([{ id: "crop.wheat", name: "Wheat" }]);
    expect(manager.snapshot().lastResult?.ok).toBe(true);

    const goat = manager
      .snapshot()
      .merchants[0]!.goods.find((good) => good.goodId === "trade.goat_livestock")!;
    expect(
      manager.executeTrade(
        { merchantId: merchant.id, goodId: goat.goodId },
        {
          tick: 6002,
          countResource: () => 0,
          takeResource: () => false,
          canStoreDock: () => true,
          storeDock: () => true,
        },
      ),
    ).toBe(false);
    expect(manager.snapshot().lastResult).toMatchObject({ ok: false });
  });
});

function traderDock(): BuildingSnapshot {
  return {
    id: 10,
    defId: "building.trader_dock",
    name: "Trader Dock",
    x: 4,
    y: 4,
    rotation: 0,
    w: 3,
    h: 3,
    state: "built",
    progress: 100,
    laborDone: 0,
    laborRequired: 0,
    capacity: 0,
    occupants: 0,
    occupantIds: [],
    householdId: null,
    overcrowded: false,
    workerCapacity: 1,
    assignedWorkers: 0,
    internalInventory: [],
    internalCapacity: 300,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 0,
    cropPhase: null,
    radius: 0,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: 4,
    deliveryTileY: 3,
    footprintTiles: [{ x: 4, y: 4 }],
    buildCost: [],
    reservations: [],
  };
}
