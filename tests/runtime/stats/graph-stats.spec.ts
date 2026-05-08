import { describe, expect, it } from "vitest";

import { TICKS_PER_MONTH } from "../../../src/runtime/calendar";
import type { CitizenRenderSnapshot } from "../../../src/runtime/citizens";
import { createGraphStatsRegistry } from "../../../src/runtime/stats";

describe("graph stats", () => {
  it("stores a 60-month ring buffer with health, happiness, production, and deaths", () => {
    const stats = createGraphStatsRegistry();
    const citizens = [citizen(1, 8, 6), citizen(2, 10, 10)];

    for (let month = 1; month <= 61; month += 1) {
      stats.sample(month * TICKS_PER_MONTH, {
        citizens,
        foodByCategory: { Protein: month, Fruit: 0, Vegetable: 0, Grain: 0 },
        fuel: month * 2,
        goodsByResource: { "resource.berry": month, "resource.firewood": month * 4 },
        deathsByCause: {
          oldAge: 0,
          cold: 0,
          starvation: Math.floor(month / 10),
          sickness: 0,
          accident: 0,
        },
      });
    }

    const snapshot = stats.snapshot();
    expect(snapshot.samples).toHaveLength(60);
    expect(snapshot.samples[0]?.monthIndex).toBe(2);
    expect(snapshot.samples.at(-1)).toMatchObject({
      health: 9,
      happiness: 8,
      foodByCategory: { Protein: 61, Fruit: 0, Vegetable: 0, Grain: 0 },
      production: 5,
      productionByResource: { "resource.berry": 1, "resource.firewood": 4 },
      deathsByCause: { oldAge: 0, cold: 0, starvation: 0, sickness: 0, accident: 0 },
    });
    expect(snapshot.lastGoodsByResource).toEqual({
      "resource.berry": 61,
      "resource.firewood": 244,
    });
  });

  it("normalizes keyed graph maps with stable sorted resource keys", () => {
    const stats = createGraphStatsRegistry();
    const citizens = [citizen(1, 8, 8)];

    stats.sample(TICKS_PER_MONTH, {
      citizens,
      foodByCategory: { Protein: 1, Fruit: 2, Vegetable: 3, Grain: 4 },
      fuel: 5,
      goodsByResource: { "resource.log": 4, "resource.berry": 2 },
      deathsByCause: { oldAge: 1, cold: 0, starvation: 0, sickness: 0, accident: 0 },
    });
    stats.sample(TICKS_PER_MONTH * 2, {
      citizens,
      foodByCategory: { Protein: 2, Fruit: 2, Vegetable: 3, Grain: 4 },
      fuel: 5,
      goodsByResource: { "resource.log": 6, "resource.berry": 7 },
      deathsByCause: { oldAge: 1, cold: 1, starvation: 0, sickness: 0, accident: 1 },
    });

    const latest = stats.snapshot().samples.at(-1)!;
    expect(latest.food).toBe(11);
    expect(Object.keys(latest.productionByResource)).toEqual(["resource.berry", "resource.log"]);
    expect(latest.productionByResource).toEqual({ "resource.berry": 5, "resource.log": 2 });
    expect(latest.deathsByCause).toEqual({
      oldAge: 0,
      cold: 1,
      starvation: 0,
      sickness: 0,
      accident: 1,
    });
  });
});

function citizen(id: number, health: number, happiness: number): CitizenRenderSnapshot {
  return {
    id,
    name: "Citizen " + id,
    ageYears: 3,
    lifeStage: "adult",
    professionId: null,
    partnerId: null,
    householdId: null,
    parentIds: null,
    bornAt: null,
    lifespanYears: null,
    deceasedAt: null,
    deathCause: null,
    corpseUntil: null,
    pregnant: false,
    gestationStart: null,
    lastBirth: null,
    followCitizenId: null,
    toolDurability: 24,
    clothingDurability: 48,
    schoolAttendanceDays: 0,
    schoolEligibleDays: 0,
    educated: false,
    tileX: id,
    tileY: id,
    prevTileX: id,
    prevTileY: id,
    state: 0,
    facing: 0,
    path: new Uint8Array(),
    pathStep: 0,
    targetTileX: id,
    targetTileY: id,
    stuckCount: 0,
    ticksAtLastTile: 0,
    homeId: null,
    atHome: false,
    hunger: 0,
    cold: 0,
    hungerAccumulator: 0,
    starvationQuarters: 0,
    coldQuarters: 0,
    health,
    healthDrivers: [],
    sick: false,
    sickStart: null,
    sickDurationTicks: 0,
    treatedAt: null,
    treatmentsReceived: 0,
    happiness,
    happinessDrivers: [],
    spiritualSatisfaction: 0,
    carryResourceId: null,
    carryCount: 0,
    currentJobId: null,
  };
}
