import { describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";
import { loadSnapshot } from "../../../src/engine/snapshot";
import { assignHomes, createHouseholdSim, householdContent, placeCottage } from "./helpers";

describe("households", () => {
  it("creates one household per cottage and assigns first occupants as members", () => {
    const sim = createHouseholdSim({ citizenCount: 4, capacity: 4 });
    try {
      placeCottage(sim);
      assignHomes(sim);

      const building = sim.getBuildings()[0];
      expect(building?.householdId).not.toBeNull();
      expect(building?.occupantIds).toEqual([1, 2, 3, 4]);

      const households = sim.getHouseholds();
      expect(households).toHaveLength(1);
      expect(households[0]).toMatchObject({
        address: { buildingId: building!.id },
        memberIds: [1, 2, 3, 4],
        inventory: [],
        happiness: 10,
      });
    } finally {
      sim.dispose();
    }
  });

  it("preserves household membership across snapshot load", () => {
    const sim = createHouseholdSim({ citizenCount: 3, capacity: 4 });
    try {
      placeCottage(sim);
      assignHomes(sim);
      const snapshot = loadSnapshot(sim.takeSnapshot().bytes);

      const restored = createSim({
        contentBundle: householdContent(4),
        autonomousJobs: false,
        defaultStockpile: false,
        snapshot,
      });
      try {
        expect(restored.getHouseholds()).toEqual(sim.getHouseholds());
        expect(restored.getBuildings()[0]?.householdId).toBe(sim.getBuildings()[0]?.householdId);
        expect(restored.getCitizens().map((citizen) => citizen.householdId)).toEqual([1, 1, 1]);
      } finally {
        restored.dispose();
      }
    } finally {
      sim.dispose();
    }
  });
});