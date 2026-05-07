import { describe, expect, it } from "vitest";

import { applyLifecycleDefaults } from "../../../src/engine/persistence/migrations/v5-to-v6";
import type { SerializedSaveBody } from "../../../src/engine/persistence/serialize";
import { TICKS_PER_YEAR } from "../../../src/runtime/calendar";

describe("lifecycle save migration", () => {
  it("adds lifecycle counters, grief arrays, signed bornAt defaults, and population stats", () => {
    const migrated = applyLifecycleDefaults(preLifecycleBody());

    expect(migrated.households[0]?.grief).toEqual([]);
    expect(migrated.citizenNeeds[0]).toMatchObject({
      hungerAccumulator: 0,
      starvationQuarters: 0,
      coldQuarters: 0,
    });
    expect(migrated.citizenIdentities[0]).toMatchObject({
      bornAt: 3 * TICKS_PER_YEAR - 2 * TICKS_PER_YEAR,
      lifespanYears: null,
      deceasedAt: null,
      deathCause: null,
      corpseUntil: null,
    });
    expect(migrated.populationStats).toMatchObject({
      samples: [],
      totalBirths: 0,
      totalDeaths: 0,
      deathsByCause: { oldAge: 0, cold: 0, starvation: 0, sickness: 0, accident: 0 },
      lastSampleMonth: -1,
    });
  });
});

function preLifecycleBody(): SerializedSaveBody {
  return {
    tick: 3 * TICKS_PER_YEAR,
    contentVersion: "0.11.0",
    world: { width: 4, height: 4, terrain: Array.from({ length: 16 }, () => 0) },
    citizens: [],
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
      },
    ],
    rngDraws: 0,
    jobs: [],
    reservations: [],
    calendar: null,
    environment: null,
    citizenHomes: [{ citizenId: 1, homeId: 1, householdId: 1, atHome: false }],
    citizenNeeds: [{ citizenId: 1, hunger: 17, cold: 0 }],
    citizenIdentities: [{ citizenId: 1, name: "Ada", ageYears: 2, lifeStage: "adult" }],
    citizenCarry: [],
    citizenWork: [],
    notifications: [],
    notificationSnoozes: [],
  };
}