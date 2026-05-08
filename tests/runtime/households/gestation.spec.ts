import { describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";
import { TICKS_PER_YEAR } from "../../../src/runtime/calendar";
import { assignHomes, createHouseholdSim, householdContent, placeCottage, runTicks, runUntil } from "./helpers";

describe("gestation", () => {
  it("starts pregnancy deterministically from the seeded sim stream", () => {
    const first = runPregnancyScenario(3n);
    const second = runPregnancyScenario(3n);

    expect(second.pregnancyTick).toBe(first.pregnancyTick);
    expect(first.pregnancyTick).not.toBeNull();
    expect(first.expectingCitizenId).toBe(1);
  });

  it("replays a 5-citizen seed for one sim year with marriage and birth", () => {
    const first = runFamilyReplay(3n);
    const second = runFamilyReplay(3n);

    expect(second.snapshotBytes).toEqual(first.snapshotBytes);
    expect(first.marriedAdults).toBeGreaterThanOrEqual(2);
    expect(first.children).toBeGreaterThanOrEqual(1);
  }, 10_000);
});

function runPregnancyScenario(seed: bigint): { readonly pregnancyTick: number | null; readonly expectingCitizenId: number | null } {
  const sim = createHouseholdSim({ seed, citizenCount: 2, capacity: 2 });
  try {
    placeCottage(sim);
    assignHomes(sim);
    runTicks(sim, 2_000);
    runUntil(sim, () => sim.getCitizens().some((citizen) => citizen.pregnant), TICKS_PER_YEAR);
    const expecting = sim.getCitizens().find((citizen) => citizen.pregnant) ?? null;
    const pregnancyEvent = sim.getNotifications().find((event) => event.kind === "pregnancy") ?? null;
    return { pregnancyTick: pregnancyEvent?.tick ?? null, expectingCitizenId: expecting?.id ?? null };
  } finally {
    sim.dispose();
  }
}

function runFamilyReplay(seed: bigint): {
  readonly snapshotBytes: readonly number[];
  readonly marriedAdults: number;
  readonly children: number;
} {
  const setup = createHouseholdSim({ seed, citizenCount: 5, capacity: 6 });
  try {
    placeCottage(setup);
    assignHomes(setup);
    const snapshot = setup.takeSnapshot().state;
    const sim = createSim({
      contentBundle: householdContent(6),
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: {
        ...snapshot,
        runtime: {
          ...snapshot.runtime,
          citizenNeeds: snapshot.runtime.citizenNeeds.map((needs) => ({
            ...needs,
            hunger: 0,
            cold: 0,
          })),
        },
      },
    });
    try {
      runTicks(sim, TICKS_PER_YEAR);
      return {
        snapshotBytes: Array.from(sim.takeSnapshot().bytes),
        marriedAdults: sim.getCitizens().filter((citizen) => citizen.partnerId !== null).length,
        children: sim.getCitizens().filter((citizen) => citizen.lifeStage === "child").length,
      };
    } finally {
      sim.dispose();
    }
  } finally {
    setup.dispose();
  }
}