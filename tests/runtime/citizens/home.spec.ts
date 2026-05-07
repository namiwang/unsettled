import { describe, expect, it } from "vitest";

import type { ContentBundle } from "../../../src/engine/content/schema";
import { createSim, type Sim } from "../../../src/engine/ecs";
import { COST_GRASS } from "../../../src/runtime/world";

const CONTENT: ContentBundle = {
  contentVersion: "0.6.8",
  resources: [
    {
      id: "resource.log",
      schemaVersion: 1,
      contentVersion: "0.6.8",
      name: "Log",
      flags: ["Wood", "Construction"],
      subFlags: [],
      stackSize: 50,
      weight: 1,
    },
  ],
  buildings: [
    {
      id: "building.test_cottage",
      schemaVersion: 1,
      contentVersion: "0.6.8",
      name: "Test Cottage",
      footprint: {
        w: 2,
        h: 2,
        tiles: [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ],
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

describe("citizen homes", () => {
  it("keeps housed idle citizens from claiming new jobs during the night stub", () => {
    const sim = createHomeSim();
    try {
      const site = findBuildSite(sim);
      expect(sim.commandPlaceBuilding({ defId: "building.test_cottage", x: site.x, y: site.y, rotation: 0 })).toBe(true);
      const tree = sim.getResourceNodes().find((node) => node.kind === "tree");
      expect(tree).toBeDefined();
      expect(sim.commandEnqueueChop(tree!.id)).toBe(true);

      sim.tickOnce();

      const citizen = sim.getCitizens()[0];
      expect(citizen).toBeDefined();
      expect(citizen!.homeId).not.toBeNull();
      expect(citizen!.currentJobId).toBeNull();
      expect(sim.getJobs().some((job) => job.kind === "chop" && job.status === "claimed")).toBe(false);
    } finally {
      sim.dispose();
    }
  });
});

function createHomeSim(): Sim {
  const sim = createSim({
    seed: 7n,
    width: 64,
    height: 64,
    citizenCount: 1,
    contentBundle: CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  sim.getWorld().costGrid.cells.fill(COST_GRASS);
  return sim;
}

function findBuildSite(sim: Sim): { x: number; y: number } {
  const citizen = sim.getCitizens()[0];
  expect(citizen).toBeDefined();
  for (let radius = 1; radius < 16; radius++) {
    for (let offsetY = -radius; offsetY <= radius; offsetY++) {
      for (let offsetX = -radius; offsetX <= radius; offsetX++) {
        if (Math.max(Math.abs(offsetX), Math.abs(offsetY)) !== radius) continue;
        const x = citizen!.tileX + offsetX;
        const y = citizen!.tileY + offsetY;
        const validation = sim.validateBuildingPlacement({ defId: "building.test_cottage", x, y, rotation: 0 });
        if (validation.ok) return { x, y };
      }
    }
  }
  throw new Error("no build site found");
}