import { describe, expect, it } from "vitest";

import { applyToolDurabilityDefaults } from "../../../src/engine/persistence/migrations/v6-to-v7";
import type { SerializedSaveBody } from "../../../src/engine/persistence/serialize";

const BASE_BODY: SerializedSaveBody = {
  tick: 10,
  contentVersion: "0.12.0",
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
  households: [],
  rngDraws: 0,
  jobs: [],
  reservations: [],
  calendar: null,
  environment: null,
  citizenHomes: [],
  citizenNeeds: [],
  citizenIdentities: [{ citizenId: 1, name: "Ada", ageYears: 2, lifeStage: "adult" }],
  citizenCarry: [],
  citizenWork: [],
  notifications: [],
  notificationSnoozes: [],
  populationStats: null,
};

describe("tool durability save migration", () => {
  it("adds clamped default durability to serialized citizens and identity state", () => {
    const migrated = applyToolDurabilityDefaults(BASE_BODY);

    expect(migrated.citizens[0]?.toolDurability).toBe(24);
    expect(migrated.citizenIdentities[0]?.toolDurability).toBe(24);
  });

  it("clamps existing durability into the u8 gameplay range", () => {
    const migrated = applyToolDurabilityDefaults({
      ...BASE_BODY,
      citizens: [{ ...BASE_BODY.citizens[0]!, toolDurability: 99 }],
      citizenIdentities: [{ ...BASE_BODY.citizenIdentities[0]!, toolDurability: -2 }],
    });

    expect(migrated.citizens[0]?.toolDurability).toBe(24);
    expect(migrated.citizenIdentities[0]?.toolDurability).toBe(0);
  });
});
