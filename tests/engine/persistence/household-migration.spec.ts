import { describe, expect, it } from "vitest";

import { applyHouseholdDefaults } from "../../../src/engine/persistence/migrations/v4-to-v5";
import type { SerializedSaveBody } from "../../../src/engine/persistence/serialize";

describe("household save migration", () => {
  it("wraps pre-household home assignments into household records", () => {
    const migrated = applyHouseholdDefaults(preHouseholdBody());
    const building = migrated.buildings[0] as { householdId?: number; overcrowded?: boolean };

    expect(migrated.households).toEqual([
      {
        id: 1,
        address: { buildingId: 1 },
        memberIds: [1, 2],
        inventory: [],
        happiness: 10,
        grief: [],
      },
    ]);
    expect(building.householdId).toBe(1);
    expect(building.overcrowded).toBe(false);
    expect(migrated.citizenHomes.map((home) => home.householdId)).toEqual([1, 1, null]);
    expect(migrated.citizenIdentities.map((identity) => identity.householdId)).toEqual([1, 1, null]);
  });
});

function preHouseholdBody(): SerializedSaveBody {
  return {
    tick: 0,
    contentVersion: "0.9.9",
    world: { width: 4, height: 4, terrain: Array.from({ length: 16 }, () => 0) },
    citizens: [],
    resourceNodes: [],
    looseItems: [],
    zones: [],
    buildings: [
      {
        id: 1,
        defId: "building.test_cottage",
        name: "Test Cottage",
        x: 1,
        y: 1,
        rotation: 0,
        w: 2,
        h: 2,
        state: "built",
        progress: 100,
        laborDone: 0,
        laborRequired: 0,
        capacity: 4,
        occupants: 2,
        occupantIds: [1, 2],
        workerCapacity: 0,
        assignedWorkers: 0,
        internalInventory: [],
        internalCapacity: 0,
        fuelOnHand: 0,
        fuelCapacity: 0,
        productionProgress: 0,
        cropPhase: null,
        radius: 0,
        cutWithinRadius: false,
        status: null,
        deliveryTileX: 1,
        deliveryTileY: 1,
        footprintTiles: [],
        buildCost: [],
        reservations: [],
      },
    ],
    households: [],
    rngDraws: 0,
    jobs: [],
    reservations: [],
    calendar: null,
    environment: null,
    citizenHomes: [
      { citizenId: 1, homeId: 1, atHome: false },
      { citizenId: 2, homeId: 1, atHome: false },
      { citizenId: 3, homeId: null, atHome: false },
    ],
    citizenNeeds: [
      { citizenId: 1, hunger: 17, cold: 0 },
      { citizenId: 2, hunger: 17, cold: 0 },
      { citizenId: 3, hunger: 17, cold: 0 },
    ],
    citizenIdentities: [
      { citizenId: 1, name: "Ada", ageYears: 2, lifeStage: "adult" },
      { citizenId: 2, name: "Bran", ageYears: 2, lifeStage: "adult" },
      { citizenId: 3, name: "Cora", ageYears: 2, lifeStage: "adult" },
    ],
    citizenCarry: [],
    citizenWork: [],
    notifications: [],
    notificationSnoozes: [],
  };
}