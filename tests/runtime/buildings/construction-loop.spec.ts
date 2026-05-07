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
    {
      id: "resource.berry",
      schemaVersion: 1,
      contentVersion: "0.6.8",
      name: "Berry",
      flags: ["Edible", "Fruit"],
      subFlags: ["Fruit"],
      stackSize: 100,
      weight: 1,
    },
  ],
  buildings: [
    {
      id: "building.timber_cottage",
      schemaVersion: 1,
      contentVersion: "0.6.8",
      name: "Timber Cottage",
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
      build: { workRequired: 200, buildRequirement: [{ resource: "resource.log", count: 8 }] },
      capacity: 4,
      depth: 2,
      decorationOffsets: [],
      tags: ["housing"],
    },
  ],
  professions: [],
};

describe("construction loop", () => {
  it("builds multiple cottages, assigns homes, and snapshots deterministically", () => {
    const first = runConstructionScenario();
    const second = runConstructionScenario();

    expect(Array.from(second.bytes)).toEqual(Array.from(first.bytes));
    expect(first.builtCottages).toBe(2);
    expect(first.assignedHomes).toBe(5);
    expect(first.doneBuildHauls).toBeGreaterThanOrEqual(16);
    expect(first.doneLaborJobs).toBeGreaterThan(0);
  });

  it("demolishes a construction site, clears reservations, and refunds delivered materials", () => {
    const sim = createConstructionSim();
    try {
      stockLogs(sim, 8);
      const site = findBuildSite(sim);
      expect(sim.commandPlaceBuilding({ defId: "building.timber_cottage", x: site.x, y: site.y, rotation: 0 })).toBe(true);
      runUntil(sim, () => deliveredLogs(sim) >= 8, 2_000);
      const building = sim.getBuildings()[0];
      expect(building).toBeDefined();
      expect(sim.commandDemolishBuilding(building!.id)).toBe(true);
      expect(sim.getBuildings()).toHaveLength(0);
      expect(sim.getReservations().filter((reservation) => reservation.key.includes("building"))).toHaveLength(0);
      expect(looseCount(sim, "resource.log")).toBeGreaterThanOrEqual(4);
    } finally {
      sim.dispose();
    }
  });
});

function runConstructionScenario() {
  const sim = createConstructionSim();
  try {
    stockLogs(sim, 16);
    const firstSite = findBuildSite(sim);
    expect(sim.commandPlaceBuilding({ defId: "building.timber_cottage", x: firstSite.x, y: firstSite.y, rotation: 0 })).toBe(true);
    const secondSite = findBuildSite(sim);
    expect(sim.commandPlaceBuilding({ defId: "building.timber_cottage", x: secondSite.x, y: secondSite.y, rotation: 0 })).toBe(true);
    runUntil(sim, () => sim.getBuildings().filter((building) => building.state === "built").length === 2, 5_000);
    runUntil(sim, () => sim.getCitizens().every((citizen) => citizen.homeId !== null), 200);
    runUntil(sim, () => sim.getCitizens().some((citizen) => citizen.atHome), 1_200);
    runTicks(sim, 1_000);
    return {
      bytes: sim.takeSnapshot().bytes,
      builtCottages: sim.getBuildings().filter((building) => building.state === "built").length,
      assignedHomes: sim.getCitizens().filter((citizen) => citizen.homeId !== null).length,
      doneBuildHauls: sim.getJobs().filter((job) => job.kind === "buildHaul" && job.status === "done").length,
      doneLaborJobs: sim.getJobs().filter((job) => job.kind === "labor" && job.status === "done").length,
    };
  } finally {
    sim.dispose();
  }
}

function createConstructionSim(): Sim {
  const sim = createSim({
    seed: 7n,
    width: 64,
    height: 64,
    citizenCount: 5,
    contentBundle: CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  sim.getWorld().costGrid.cells.fill(COST_GRASS);
  const citizen = sim.getCitizens()[0];
  expect(citizen).toBeDefined();
  expect(sim.commandCreateStockpile({ x: citizen!.tileX + 2, y: citizen!.tileY + 2, w: 4, h: 4 })).toBe(true);
  return sim;
}

function stockLogs(sim: Sim, count: number): void {
  const citizen = sim.getCitizens()[0];
  expect(citizen).toBeDefined();
  const trees = sim
    .getResourceNodes()
    .filter((node) => node.kind === "tree")
    .sort(
      (left, right) =>
        distance(left.tileX, left.tileY, citizen!.tileX, citizen!.tileY) -
          distance(right.tileX, right.tileY, citizen!.tileX, citizen!.tileY) ||
        left.id - right.id,
    )
    .slice(0, count);
  expect(trees.length).toBe(count);
  for (const tree of trees) expect(sim.commandEnqueueChop(tree.id)).toBe(true);
  runUntil(sim, () => stockpileCount(sim, "resource.log") >= count, 4_000);
}

function findBuildSite(sim: Sim): { x: number; y: number } {
  const citizen = sim.getCitizens()[0];
  expect(citizen).toBeDefined();
  for (let radius = 0; radius < 24; radius++) {
    for (let offsetY = -radius; offsetY <= radius; offsetY++) {
      for (let offsetX = -radius; offsetX <= radius; offsetX++) {
        if (Math.max(Math.abs(offsetX), Math.abs(offsetY)) !== radius) continue;
        const x = citizen!.tileX + offsetX;
        const y = citizen!.tileY + offsetY;
        const validation = sim.validateBuildingPlacement({ defId: "building.timber_cottage", x, y, rotation: 0 });
        if (validation.ok) return { x, y };
      }
    }
  }
  throw new Error("no build site found");
}

function deliveredLogs(sim: Sim): number {
  return sim.getBuildings().reduce((total, building) => {
    const line = building.buildCost.find((cost) => cost.resourceId === "resource.log");
    return total + (line?.delivered ?? 0);
  }, 0);
}

function stockpileCount(sim: Sim, resourceId: string): number {
  return sim.getStockpiles().reduce((total, zone) => {
    return (
      total +
      zone.slots.reduce((slotTotal, slot) => {
        return slot.resourceId === resourceId ? slotTotal + slot.count : slotTotal;
      }, 0)
    );
  }, 0);
}

function looseCount(sim: Sim, resourceId: string): number {
  return sim.getLooseItems().reduce((total, item) => total + (item.resourceId === resourceId ? item.count : 0), 0);
}

function runTicks(sim: Sim, ticks: number): void {
  for (let tick = 0; tick < ticks; tick += 1) sim.tickOnce();
}

function runUntil(sim: Sim, predicate: () => boolean, maxTicks: number): void {
  for (let tick = 0; tick < maxTicks; tick += 1) {
    if (predicate()) return;
    sim.tickOnce();
  }
  expect(predicate()).toBe(true);
}

function distance(leftX: number, leftY: number, rightX: number, rightY: number): number {
  return Math.abs(leftX - rightX) + Math.abs(leftY - rightY);
}
