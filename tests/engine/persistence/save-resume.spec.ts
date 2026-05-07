import { describe, expect, it } from "vitest";

import type { ContentBundle } from "../../../src/engine/content/schema";
import { createSim, type Sim } from "../../../src/engine/ecs";
import { deserializeSnapshotSave, serializeSnapshot } from "../../../src/engine/persistence";

const PHASE_CONTENT: ContentBundle = {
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
  buildings: [],
  professions: [],
};

describe("save-resume smoke", () => {
  it("save at tick 500, load, and run to 1000 matches uninterrupted bytes", () => {
    const uninterrupted = createSim({
      seed: 12345n,
      contentVersion: "base@0.0.0",
      autonomousJobs: false,
    });
    const interrupted = createSim({
      seed: 12345n,
      contentVersion: "base@0.0.0",
      autonomousJobs: false,
    });
    try {
      for (let tick = 0; tick < 1_000; tick += 1) uninterrupted.tickOnce();
      for (let tick = 0; tick < 500; tick += 1) interrupted.tickOnce();

      const saved = serializeSnapshot(interrupted.takeSnapshot().state);
      const decoded = deserializeSnapshotSave(saved);
      interrupted.dispose();

      const resumed = createSim({ snapshot: decoded.snapshot, autonomousJobs: false });
      try {
        for (let tick = 500; tick < 1_000; tick += 1) resumed.tickOnce();
        expect(Array.from(resumed.takeSnapshot().bytes)).toEqual(
          Array.from(uninterrupted.takeSnapshot().bytes),
        );
      } finally {
        resumed.dispose();
      }
    } finally {
      uninterrupted.dispose();
    }
  });

  it("preserves active work path requests across save-resume", () => {
    const uninterrupted = createActiveWorkSim();
    const interrupted = createActiveWorkSim();
    try {
      startChopPathRequest(uninterrupted);
      startChopPathRequest(interrupted);

      const saved = serializeSnapshot(interrupted.takeSnapshot().state);
      const decoded = deserializeSnapshotSave(saved);
      interrupted.dispose();

      const resumed = createSim({
        snapshot: decoded.snapshot,
        contentBundle: PHASE_CONTENT,
        autonomousJobs: false,
      });
      try {
        runTicks(uninterrupted, 20);
        runTicks(resumed, 20);
        expect(Array.from(resumed.takeSnapshot().bytes)).toEqual(
          Array.from(uninterrupted.takeSnapshot().bytes),
        );
      } finally {
        resumed.dispose();
      }
    } finally {
      uninterrupted.dispose();
    }
  });
});

function createActiveWorkSim(): Sim {
  const sim = createSim({
    seed: 7n,
    width: 64,
    height: 64,
    citizenCount: 1,
    contentBundle: PHASE_CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  return sim;
}

function startChopPathRequest(sim: Sim): void {
  const citizen = sim.getCitizens()[0];
  expect(citizen).toBeDefined();
  const tree = sim
    .getResourceNodes()
    .filter((node) => node.kind === "tree" && distance(node.tileX, node.tileY, citizen!.tileX, citizen!.tileY) > 8)
    .sort(
      (left, right) =>
        distance(left.tileX, left.tileY, citizen!.tileX, citizen!.tileY) -
          distance(right.tileX, right.tileY, citizen!.tileX, citizen!.tileY) ||
        left.id - right.id,
    )[0];
  expect(tree).toBeDefined();
  expect(sim.commandEnqueueChop(tree!.id)).toBe(true);
  sim.tickOnce();

  const snapshot = sim.takeSnapshot().state;
  const activeWork = snapshot.runtime.citizenWork.find((work) => work.currentJobId !== null);
  expect(activeWork?.pathRequestedTick).toBeGreaterThan(0);
  expect(snapshot.runtime.jobs.some((job) => job.kind === "chop" && job.status === "claimed")).toBe(true);
  expect(snapshot.runtime.reservations.length).toBeGreaterThan(0);
}

function runTicks(sim: Sim, ticks: number): void {
  for (let tick = 0; tick < ticks; tick += 1) sim.tickOnce();
}

function distance(leftX: number, leftY: number, rightX: number, rightY: number): number {
  return Math.abs(leftX - rightX) + Math.abs(leftY - rightY);
}
