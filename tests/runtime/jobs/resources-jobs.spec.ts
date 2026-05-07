import { describe, expect, it } from "vitest";

import type { ContentBundle } from "../../../src/engine/content/schema";
import { createSim, type Sim } from "../../../src/engine/ecs";
import { COST_GRASS } from "../../../src/runtime/world";

const PHASE_CONTENT: ContentBundle = {
  contentVersion: "0.5.8",
  resources: [
    {
      id: "resource.log",
      schemaVersion: 1,
      contentVersion: "0.5.8",
      name: "Log",
      flags: ["Wood", "Construction"],
      subFlags: [],
      stackSize: 50,
      weight: 1,
    },
    {
      id: "resource.berry",
      schemaVersion: 1,
      contentVersion: "0.5.8",
      name: "Berry",
      flags: ["Edible", "Fruit"],
      subFlags: ["Fruit"],
      stackSize: 100,
      weight: 1,
    },
  ],
  buildings: [],
  professions: [],
};

describe("resource jobs", () => {
  it("runs the starter chop/gather/haul/eat loop autonomously", () => {
    const sim = createTestSim({ autonomousJobs: true, defaultStockpile: true });
    try {
      const citizen = sim.getCitizens()[0];
      expect(citizen).toBeDefined();
      runUntil(sim, () => stockpileCount(sim, "resource.log") > 0, 2_000);
      runUntil(sim, () => stockpileCount(sim, "resource.berry") > 0, 3_000);
      runUntil(sim, () => (sim.getCitizen(citizen!.id)?.hunger ?? 99) <= 5, 1_200);
      expect(sim.getJobs().some((job) => job.kind === "chop" && job.status === "done")).toBe(true);
      expect(sim.getJobs().some((job) => job.kind === "gather" && job.status === "done")).toBe(true);
      expect(sim.getJobs().some((job) => job.kind === "haul" && job.status === "done")).toBe(true);
      expect(sim.getJobs().some((job) => job.kind === "eat" && job.status === "done")).toBe(true);
    } finally {
      sim.dispose();
    }
  });

  it("chops, hauls, gathers, eats, and produces deterministic snapshots", () => {
    const first = runResourceLoop();
    const second = runResourceLoop();
    expect(Array.from(second.bytes)).toEqual(Array.from(first.bytes));
    expect(first.stockedLogs).toBeGreaterThan(0);
    expect(first.stockedBerries).toBeGreaterThan(0);
    expect(first.hunger).toBeLessThanOrEqual(5);
    expect(first.activeHauls).toBeLessThanOrEqual(1);
  });
});

function runResourceLoop() {
  const sim = createTestSim();
  try {
    const citizen = sim.getCitizens()[0];
    expect(citizen).toBeDefined();
    expect(sim.commandCreateStockpile({ x: citizen!.tileX, y: citizen!.tileY, w: 4, h: 4 })).toBe(true);

    const tree = nearestNode(sim, citizen!.tileX, citizen!.tileY, "tree");
    expect(tree).toBeDefined();
    expect(sim.commandEnqueueChop(tree!.id)).toBe(true);
    runUntil(sim, () => stockpileCount(sim, "resource.log") > 0, 900);
    const activeHauls = sim.getJobs().filter((job) => job.kind === "haul" && job.status === "claimed").length;

    const berryBush = nearestNode(sim, citizen!.tileX, citizen!.tileY, "berryBush");
    expect(berryBush).toBeDefined();
    expect(sim.commandEnqueueGather(berryBush!.id)).toBe(true);
    runUntil(sim, () => stockpileCount(sim, "resource.berry") > 0, 3_000);
    runUntil(sim, () => (sim.getCitizen(citizen!.id)?.hunger ?? 99) <= 5, 1_200);

    return {
      bytes: sim.takeSnapshot().bytes,
      stockedLogs: stockpileCount(sim, "resource.log"),
      stockedBerries: stockpileCount(sim, "resource.berry"),
      hunger: sim.getCitizen(citizen!.id)?.hunger ?? 99,
      activeHauls,
    };
  } finally {
    sim.dispose();
  }
}

function createTestSim(options: { autonomousJobs?: boolean; defaultStockpile?: boolean } = {}): Sim {
  const sim = createSim({
    seed: 7n,
    width: 64,
    height: 64,
    citizenCount: 1,
    contentBundle: PHASE_CONTENT,
    autonomousJobs: options.autonomousJobs ?? false,
    defaultStockpile: options.defaultStockpile ?? false,
  });
  sim.getWorld().costGrid.cells.fill(COST_GRASS);
  return sim;
}

function nearestNode(sim: Sim, x: number, y: number, kind: "tree" | "berryBush") {
  return sim
    .getResourceNodes()
    .filter((node) => node.kind === kind)
    .sort((a, b) => distance(a.tileX, a.tileY, x, y) - distance(b.tileX, b.tileY, x, y) || a.id - b.id)[0];
}

function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.abs(ax - bx) + Math.abs(ay - by);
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

function runUntil(sim: Sim, predicate: () => boolean, maxTicks: number): void {
  for (let i = 0; i < maxTicks; i += 1) {
    if (predicate()) return;
    sim.tickOnce();
  }
  expect(predicate()).toBe(true);
}
