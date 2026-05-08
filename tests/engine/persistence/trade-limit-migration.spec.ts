import { describe, expect, it } from "vitest";

import { applyTradeAndLimitDefaults } from "../../../src/engine/persistence/migrations/v7-to-v8";
import type { SerializedSaveBody } from "../../../src/engine/persistence/serialize";

describe("v7 to v8 trade and limit migration", () => {
  it("adds durable defaults for trade scheduler and resource caps", () => {
    const migrated = applyTradeAndLimitDefaults(baseBody());

    expect(migrated.trade).toEqual({
      scheduler: [],
      merchants: [],
      unlockedCrops: [],
      lastResult: null,
      nextMerchantId: 1,
      nextResultId: 1,
    });
    expect(migrated.resourceLimits).toEqual({ limits: [] });
  });
});

function baseBody(): SerializedSaveBody {
  return {
    tick: 0,
    contentVersion: "base@0.13.3",
    world: { width: 1, height: 1, terrain: [0] },
    citizens: [],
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
    citizenIdentities: [],
    citizenCarry: [],
    citizenWork: [],
    notifications: [],
    notificationSnoozes: [],
    populationStats: null,
  };
}
