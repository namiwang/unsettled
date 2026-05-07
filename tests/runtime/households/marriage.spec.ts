import { describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";
import { TICKS_PER_MONTH } from "../../../src/runtime/calendar";
import { assignHomes, createHouseholdSim, householdContent, placeCottage, runTicks } from "./helpers";

describe("marriage pairing", () => {
  it("pairs eligible adults deterministically once per month", () => {
    const sim = createHouseholdSim({ citizenCount: 4, capacity: 4 });
    try {
      placeCottage(sim);
      assignHomes(sim);

      runTicks(sim, TICKS_PER_MONTH - sim.getTick());
      expect(partnerPairs(sim)).toEqual(["1-2"]);
      expect(sim.getNotifications().filter((event) => event.kind === "wedding")).toHaveLength(1);

      runTicks(sim, TICKS_PER_MONTH);
      expect(partnerPairs(sim)).toEqual(["1-2", "3-4"]);
    } finally {
      sim.dispose();
    }
  });

  it("emits a housing-full warning when no cottage capacity exists", () => {
    const sim = createHouseholdSim({ citizenCount: 2, capacity: 2 });
    try {
      runTicks(sim, TICKS_PER_MONTH);
      expect(sim.getCitizens().every((citizen) => citizen.partnerId === null)).toBe(true);
      expect(sim.getWarnings().some((warning) => warning.warningKind === "housing-full")).toBe(true);
    } finally {
      sim.dispose();
    }
  });

  it("rejects sibling pairings by shared parent ids", () => {
    const setup = createHouseholdSim({ citizenCount: 2, capacity: 2 });
    try {
      placeCottage(setup);
      assignHomes(setup);
      const snapshot = setup.takeSnapshot().state;
      const siblingSnapshot = {
        ...snapshot,
        runtime: {
          ...snapshot.runtime,
          citizenIdentities: snapshot.runtime.citizenIdentities.map((identity) => ({
            ...identity,
            parentIds: [99, 100],
          })),
        },
      };
      const sim = createSim({
        contentBundle: householdContent(2),
        autonomousJobs: false,
        defaultStockpile: false,
        snapshot: siblingSnapshot,
      });
      try {
        runTicks(sim, TICKS_PER_MONTH - sim.getTick());
        expect(sim.getCitizens().every((citizen) => citizen.partnerId === null)).toBe(true);
        expect(sim.getNotifications().some((event) => event.kind === "wedding")).toBe(false);
      } finally {
        sim.dispose();
      }
    } finally {
      setup.dispose();
    }
  });
});

function partnerPairs(sim: ReturnType<typeof createHouseholdSim>): string[] {
  return sim
    .getCitizens()
    .filter((citizen) => citizen.partnerId !== null && citizen.id < citizen.partnerId)
    .map((citizen) => `${citizen.id}-${citizen.partnerId}`)
    .sort();
}