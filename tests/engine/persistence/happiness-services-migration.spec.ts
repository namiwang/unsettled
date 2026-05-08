import { describe, expect, it } from "vitest";

import { applyHappinessServiceDefaults } from "../../../src/engine/persistence/migrations/v9-to-v10";
import type { SerializedSaveBody } from "../../../src/engine/persistence/serialize";

const BASE_BODY: SerializedSaveBody = {
  tick: 10,
  contentVersion: "0.15.3",
  world: { width: 2, height: 2, terrain: [0, 0, 0, 0] },
  citizens: [
    {
      id: 1,
      tileX: 0,
      tileY: 0,
      prevTileX: 0,
      prevTileY: 0,
      state: 0,
      facing: 0,
      pathStep: 0,
      targetTileX: 0,
      targetTileY: 0,
      stuckCount: 0,
      ticksAtLastTile: 0,
      path: [],
    },
  ],
  resourceNodes: [],
  looseItems: [],
  zones: [],
  buildings: [],
  households: [
    {
      id: 1,
      address: { buildingId: 1 },
      memberIds: [1],
      inventory: [],
      happiness: 10,
      grief: [],
    },
  ],
  rngDraws: 0,
  jobs: [],
  reservations: [],
  calendar: null,
  environment: null,
  citizenHomes: [],
  citizenNeeds: [{ citizenId: 1, hunger: 0, cold: 0 }],
  citizenIdentities: [{ citizenId: 1, name: "Ada", ageYears: 2, lifeStage: "adult" }],
  citizenCarry: [],
  citizenWork: [],
  notifications: [],
  notificationSnoozes: [],
  populationStats: null,
};

describe("happiness services save migration", () => {
  it("adds v10 defaults for citizen and household service state", () => {
    const migrated = applyHappinessServiceDefaults(BASE_BODY);

    expect(migrated.citizens[0]?.happiness).toBe(7);
    expect(migrated.citizens[0]?.clothingDurability).toBe(48);
    expect(migrated.citizenNeeds[0]?.spiritualSatisfaction).toBe(0);
    expect(migrated.citizenIdentities[0]?.educated).toBe(false);
    expect(migrated.households[0]?.diet).toEqual([]);
    expect(migrated.households[0]?.aleHappinessUntil).toBeNull();
    expect(migrated.graphStats).toEqual({
      samples: [],
      lastSampleMonth: -1,
      lastGoodsByResource: null,
      lastDeathsByCause: null,
    });
  });

  it("clamps existing values into gameplay ranges", () => {
    const migrated = applyHappinessServiceDefaults({
      ...BASE_BODY,
      citizens: [{ ...BASE_BODY.citizens[0]!, happiness: 22, clothingDurability: -5 }],
      citizenNeeds: [{ ...BASE_BODY.citizenNeeds[0]!, happiness: -3, spiritualSatisfaction: 18 }],
      citizenIdentities: [{ ...BASE_BODY.citizenIdentities[0]!, schoolAttendanceDays: -2 }],
    });

    expect(migrated.citizens[0]?.happiness).toBe(10);
    expect(migrated.citizens[0]?.clothingDurability).toBe(0);
    expect(migrated.citizenNeeds[0]?.happiness).toBe(0);
    expect(migrated.citizenNeeds[0]?.spiritualSatisfaction).toBe(10);
    expect(migrated.citizenIdentities[0]?.schoolAttendanceDays).toBe(0);
  });
});
