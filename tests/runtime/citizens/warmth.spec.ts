import { describe, expect, it } from "vitest";

import type { ContentBundle } from "../../../src/engine/content/schema";
import { createSim, type Sim } from "../../../src/engine/ecs";
import { TICKS_PER_MONTH } from "../../../src/runtime/calendar";
import { COLD_UPDATE_TICKS } from "../../../src/runtime/citizens";
import { COST_GRASS, firstTickBelowTemperatureC, TILE_GRASS } from "../../../src/runtime/world";

const WINTER_START_TICK = TICKS_PER_MONTH * 9;
const FIRST_COLD_TICK = firstTickBelowTemperatureC(0) ?? WINTER_START_TICK;

const WARMING_HUT_CONTENT: ContentBundle = {
  contentVersion: "0.7.2",
  resources: [],
  buildings: [
    {
      id: "building.warming_hut",
      schemaVersion: 1,
      contentVersion: "0.7.2",
      name: "Warming Hut",
      footprint: {
        w: 1,
        h: 1,
        tiles: [[0, 0]],
        allowedTerrain: ["grass", "forest"],
      },
      build: { workRequired: 0, buildRequirement: [] },
      capacity: 1,
      depth: 1,
      decorationOffsets: [],
      tags: ["housing"],
    },
  ],
  professions: [],
};

describe("citizen cold", () => {
  it("pushes all homeless citizens toward freezing in the first winter", () => {
    const setup = createSim({
      seed: 11n,
      width: 32,
      height: 32,
      citizenCount: 5,
      autonomousJobs: false,
      defaultStockpile: false,
    });
    const sim = restoreAtTick(setup, FIRST_COLD_TICK - 1);
    setup.dispose();
    try {
      advanceToTick(sim, FIRST_COLD_TICK + 20 * COLD_UPDATE_TICKS);
      expect(sim.getCitizens()).toHaveLength(5);
      expect(sim.getCitizens().every((citizen) => citizen.cold >= 18)).toBe(true);
    } finally {
      sim.dispose();
    }
  });

  it("recovers cold while standing inside a built building footprint", () => {
    const setup = createSim({
      seed: 12n,
      width: 32,
      height: 32,
      citizenCount: 1,
      contentBundle: WARMING_HUT_CONTENT,
      autonomousJobs: false,
      defaultStockpile: false,
    });
    setup.getWorld().terrain.cells.fill(TILE_GRASS);
    setup.getWorld().costGrid.cells.fill(COST_GRASS);
    const sim = restoreAtTick(setup, FIRST_COLD_TICK - 1, WARMING_HUT_CONTENT);
    setup.dispose();
    try {
      advanceToTick(sim, FIRST_COLD_TICK + 6 * COLD_UPDATE_TICKS);
      const citizen = sim.getCitizens()[0];
      expect(citizen).toBeDefined();
      expect(citizen!.cold).toBeGreaterThanOrEqual(5);

      expect(
        sim.commandPlaceBuilding({
          defId: "building.warming_hut",
          x: citizen!.tileX,
          y: citizen!.tileY,
          rotation: 0,
        }),
      ).toBe(true);
      const before = sim.getCitizen(citizen!.id)?.cold ?? 0;
      advanceToTick(sim, sim.getTick() + COLD_UPDATE_TICKS);
      expect(sim.getCitizen(citizen!.id)?.cold).toBe(Math.max(0, before - 2));
    } finally {
      sim.dispose();
    }
  });
});

function advanceToTick(sim: Sim, targetTick: number): void {
  while (sim.getTick() < targetTick) sim.tickOnce();
}

function restoreAtTick(sim: Sim, tick: number, contentBundle?: ContentBundle): Sim {
  const snapshot = sim.takeSnapshot().state;
  return createSim({
    ...(contentBundle ? { contentBundle } : {}),
    autonomousJobs: false,
    defaultStockpile: false,
    snapshot: {
      ...snapshot,
      tick,
      runtime: {
        ...snapshot.runtime,
        calendar: null,
        environment: null,
      },
    },
  });
}
