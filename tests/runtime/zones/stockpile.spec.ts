import { describe, expect, it } from "vitest";

import { createResourceCatalog } from "../../../src/runtime/resources";
import { createStockpileRegistry } from "../../../src/runtime/zones";

describe("stockpile zones", () => {
  it("prevents overlap and routes by resource flags", () => {
    const catalog = createResourceCatalog();
    const stockpiles = createStockpileRegistry(16, 16);
    const first = stockpiles.create({ x: 2, y: 2, w: 3, h: 3, acceptFlags: ["Wood"] });
    expect(first).not.toBeNull();
    expect(stockpiles.create({ x: 3, y: 3, w: 2, h: 2 })).toBeNull();

    const woodSlot = stockpiles.findStorageSlot(
      "resource.log",
      catalog,
      () => false,
      { x: 0, y: 0 },
    );
    const foodSlot = stockpiles.findStorageSlot(
      "resource.berry",
      catalog,
      () => false,
      { x: 0, y: 0 },
    );
    expect(woodSlot).not.toBeNull();
    expect(foodSlot).toBeNull();
  });

  it("fills slots to capacity and then rejects extra stock", () => {
    const catalog = createResourceCatalog();
    const stockpiles = createStockpileRegistry(8, 8);
    const zone = stockpiles.create({ x: 0, y: 0, w: 1, h: 1, acceptFlags: ["Wood"] });
    expect(zone).not.toBeNull();
    expect(stockpiles.store(zone!.id, 0, "resource.log", 50, catalog)).toBe(true);
    expect(stockpiles.store(zone!.id, 0, "resource.log", 1, catalog)).toBe(false);
  });

  it("accepts planks anywhere Wood is accepted", () => {
    const catalog = createResourceCatalog();
    const stockpiles = createStockpileRegistry(8, 8);
    const zone = stockpiles.create({ x: 0, y: 0, w: 1, h: 1, acceptFlags: ["Wood"] });

    expect(zone).not.toBeNull();
    expect(stockpiles.store(zone!.id, 0, "resource.plank", 4, catalog)).toBe(true);
    expect(stockpiles.peekSlot(zone!.id, 0)).toEqual({ resourceId: "resource.plank", count: 4 });
  });
});
