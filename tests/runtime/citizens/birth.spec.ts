import { describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";
import { HUNGER_DECAY_TICKS } from "../../../src/runtime/citizens";
import { GESTATION_TICKS } from "../../../src/runtime/households";
import { assignHomes, createHouseholdSim, householdContent, placeCottage, runTicks } from "../households/helpers";

describe("births", () => {
  it("spawns a child at gestation end, preserves parentage, and marks overcrowding", () => {
    const sim = restoreWithDuePregnancy();
    try {
      sim.tickOnce();
      const child = sim.getCitizens().find((citizen) => citizen.lifeStage === "child");
      expect(child).toBeDefined();
      expect(child?.parentIds).toEqual([1, 2]);
      expect(child?.bornAt).toBe(sim.getTick());
      expect(child?.currentJobId).toBeNull();
      expect(child?.householdId).toBe(1);
      expect(sim.getHousehold(1)?.memberIds).toEqual([1, 2, child!.id]);
      expect(sim.getBuildings()[0]?.overcrowded).toBe(true);
      expect(sim.getNotifications().some((event) => event.kind === "birth")).toBe(true);
    } finally {
      sim.dispose();
    }
  });

  it("uses a deterministic half-ration hunger curve for children", () => {
    const sim = restoreWithDuePregnancy();
    try {
      sim.tickOnce();
      const child = sim.getCitizens().find((citizen) => citizen.lifeStage === "child");
      const adult = sim.getCitizens().find((citizen) => citizen.lifeStage === "adult");
      expect(child).toBeDefined();
      expect(adult).toBeDefined();
      const childHunger = child!.hunger;
      const adultHunger = adult!.hunger;

      runTicks(sim, HUNGER_DECAY_TICKS * 2);

      expect(sim.getCitizen(child!.id)?.hunger).toBe(childHunger + 1);
      expect(sim.getCitizen(adult!.id)?.hunger).toBe(adultHunger + 2);
    } finally {
      sim.dispose();
    }
  });
});

function restoreWithDuePregnancy() {
  const setup = createHouseholdSim({ citizenCount: 2, capacity: 2 });
  try {
    placeCottage(setup);
    assignHomes(setup);
    const tick = setup.getTick();
    const snapshot = setup.takeSnapshot().state;
    return createSim({
      contentBundle: householdContent(2),
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: {
        ...snapshot,
        runtime: {
          ...snapshot.runtime,
          citizenIdentities: snapshot.runtime.citizenIdentities.map((identity) => ({
            ...identity,
            partnerId: identity.citizenId === 1 ? 2 : 1,
            pregnant: identity.citizenId === 1,
            gestationStart: identity.citizenId === 1 ? tick - GESTATION_TICKS + 1 : null,
          })),
        },
      },
    });
  } finally {
    setup.dispose();
  }
}