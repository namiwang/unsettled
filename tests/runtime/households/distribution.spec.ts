import { describe, expect, it } from "vitest";

import type { BuildingSnapshot } from "../../../src/runtime/buildings";
import {
  selectHouseholdPullSource,
  stockBreakdownForInventory,
} from "../../../src/runtime/households";
import { createResourceCatalog } from "../../../src/runtime/resources";

const catalog = createResourceCatalog();

describe("market distribution", () => {
  it("prefers an in-range market over fallback storage", () => {
    const source = selectHouseholdPullSource(
      [
        building(1, "building.granary", 1, 0, [{ resourceId: "resource.berry", count: 1 }]),
        building(2, "building.market", 3, 0, [{ resourceId: "resource.berry", count: 1 }], 16),
      ],
      catalog,
      { x: 0, y: 0 },
      "food",
    );

    expect(source).toMatchObject({ source: "market", buildingId: 2, resourceId: "resource.berry" });
  });

  it("falls back to stock/storage buildings when markets are out of range", () => {
    const source = selectHouseholdPullSource(
      [
        building(1, "building.granary", 1, 0, [{ resourceId: "resource.berry", count: 1 }]),
        building(2, "building.market", 20, 0, [{ resourceId: "resource.berry", count: 1 }], 4),
      ],
      catalog,
      { x: 0, y: 0 },
      "food",
    );

    expect(source).toMatchObject({ source: "building", buildingId: 1 });
  });

  it("selects the nearest in-range market and ties by lower building id", () => {
    const nearest = selectHouseholdPullSource(
      [
        building(5, "building.market", 6, 0, [{ resourceId: "resource.firewood", count: 1 }], 16),
        building(4, "building.market", 2, 0, [{ resourceId: "resource.firewood", count: 1 }], 16),
      ],
      catalog,
      { x: 0, y: 0 },
      "fuel",
    );
    const tied = selectHouseholdPullSource(
      [
        building(7, "building.market", 2, 0, [{ resourceId: "resource.firewood", count: 1 }], 16),
        building(6, "building.market", 0, 2, [{ resourceId: "resource.firewood", count: 1 }], 16),
      ],
      catalog,
      { x: 0, y: 0 },
      "fuel",
    );

    expect(nearest).toMatchObject({ source: "market", buildingId: 4 });
    expect(tied).toMatchObject({ source: "market", buildingId: 6 });
  });

  it("groups market stock by resource category", () => {
    expect(
      stockBreakdownForInventory(
        [
          { resourceId: "resource.berry", count: 3 },
          { resourceId: "resource.firewood", count: 2 },
          { resourceId: "resource.tool", count: 1 },
        ],
        catalog,
      ),
    ).toEqual([
      { category: "Food", count: 3 },
      { category: "Fuel", count: 2 },
      { category: "Tools", count: 1 },
    ]);
  });
});

function building(
  id: number,
  defId: string,
  x: number,
  y: number,
  internalInventory: BuildingSnapshot["internalInventory"],
  radius = 0,
): BuildingSnapshot {
  return {
    id,
    defId,
    name: defId,
    x,
    y,
    rotation: 0,
    w: 1,
    h: 1,
    state: "built",
    progress: 100,
    laborDone: 0,
    laborRequired: 0,
    capacity: 0,
    occupants: 0,
    occupantIds: [],
    householdId: null,
    overcrowded: false,
    workerCapacity: 0,
    assignedWorkers: 0,
    internalInventory,
    internalCapacity: 100,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 0,
    cropPhase: null,
    radius,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: x,
    deliveryTileY: y,
    footprintTiles: [{ x, y }],
    buildCost: [],
    reservations: [],
  };
}
