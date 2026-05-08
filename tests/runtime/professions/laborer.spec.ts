import { describe, expect, it } from "vitest";

import type { ContentBundle, ProfessionDef } from "../../../src/engine/content/schema";
import { createSim, type Sim } from "../../../src/engine/ecs";
import { loadSnapshot } from "../../../src/engine/snapshot";
import { canClaimJobForProfession } from "../../../src/runtime/jobs/market";
import type { JobSnapshot } from "../../../src/runtime/jobs/types";
import { COST_GRASS } from "../../../src/runtime/world";

const PROFESSIONS: ProfessionDef[] = [
  profession("profession.laborer", "Laborer", ["chop", "gather", "haul", "labor", "buildHaul", "buildingHaul"]),
  profession("profession.woodcutter", "Woodcutter", ["chop", "workplaceWork"]),
  profession("profession.gatherer", "Gatherer", ["gather", "buildingGather"]),
  profession("profession.blacksmith", "Blacksmith", ["workplaceWork"]),
  { ...profession("profession.student", "Student", []), requiredAge: "child", fallbackToLaborer: false },
];

const PROFESSION_MAP = new Map(PROFESSIONS.map((entry) => [entry.id, entry]));

const CONTENT: ContentBundle = {
  contentVersion: "0.12.0",
  resources: [
    {
      id: "resource.log",
      schemaVersion: 1,
      contentVersion: "0.12.0",
      name: "Log",
      flags: ["Wood", "Construction"],
      subFlags: [],
      stackSize: 50,
      weight: 1,
    },
  ],
  buildings: [],
  professions: PROFESSIONS,
};

describe("laborer fallback", () => {
  it("allows laborers and fallback specialists to claim general work", () => {
    const chop = chopJob();
    const haul = haulJob();

    expect(canClaimJobForProfession(chop, "profession.laborer", PROFESSION_MAP, "fallback")).toBe(true);
    expect(canClaimJobForProfession(haul, null, PROFESSION_MAP, "fallback")).toBe(true);
    expect(canClaimJobForProfession(chop, "profession.blacksmith", PROFESSION_MAP, "fallback")).toBe(true);
    expect(canClaimJobForProfession(chop, "profession.student", PROFESSION_MAP, "fallback")).toBe(false);
  });

  it("keeps profession-locked workplace jobs out of laborer fallback", () => {
    const woodcutterWork = workplaceWorkJob("woodcutter");

    expect(canClaimJobForProfession(woodcutterWork, "profession.woodcutter", PROFESSION_MAP, "profession")).toBe(true);
    expect(canClaimJobForProfession(woodcutterWork, "profession.laborer", PROFESSION_MAP, "fallback")).toBe(false);
    expect(canClaimJobForProfession(woodcutterWork, "profession.blacksmith", PROFESSION_MAP, "fallback")).toBe(false);
  });

  it("lets a no-quota town complete starter chop and haul work as laborers", () => {
    const sim = createLaborerSim();
    try {
      const citizen = sim.getCitizens()[0];
      expect(citizen).toBeDefined();
      expect(sim.commandCreateStockpile({ x: citizen!.tileX, y: citizen!.tileY, w: 4, h: 4 })).toBe(true);

      const tree = nearestNode(sim, citizen!.tileX, citizen!.tileY, "tree");
      expect(tree).toBeDefined();
      expect(sim.commandEnqueueChop(tree!.id)).toBe(true);

      runUntil(sim, () => stockpileCount(sim, "resource.log") > 0, 1_200);
      expect(sim.getJobs().some((job) => job.kind === "chop" && job.status === "done")).toBe(true);
      expect(sim.getJobs().some((job) => job.kind === "haul" && job.status === "done")).toBe(true);
    } finally {
      sim.dispose();
    }
  });

  it("preserves quota assignment across save and load", () => {
    const source = createLaborerSim(3);
    try {
      expect(source.commandSetProfessionQuota("profession.woodcutter", 2)).toBe(true);
      const before = source.getCitizens().map((citizen) => [citizen.id, citizen.professionId] as const);
      const snapshot = source.takeSnapshot();
      const restored = createSim({
        contentBundle: CONTENT,
        snapshot: loadSnapshot(snapshot.bytes),
        autonomousJobs: false,
        defaultStockpile: false,
      });
      try {
        expect(restored.getProfessionQuotas().find((quota) => quota.professionId === "profession.woodcutter")).toMatchObject({
          target: 2,
          current: 2,
        });
        expect(restored.getCitizens().map((citizen) => [citizen.id, citizen.professionId] as const)).toEqual(before);
      } finally {
        restored.dispose();
      }
    } finally {
      source.dispose();
    }
  });
});

function profession(id: string, name: string, jobs: ProfessionDef["jobs"]): ProfessionDef {
  return {
    id,
    schemaVersion: 1,
    contentVersion: "0.12.0",
    name,
    jobs,
    yield: { base: 1 },
    requiredAge: "adult",
    fallbackToLaborer: true,
  };
}

function chopJob(): JobSnapshot {
  return {
    id: 1,
    kind: "chop",
    status: "pending",
    priority: 35,
    claimedBy: null,
    createdTick: 0,
    nodeId: 1,
    workTileX: 1,
    workTileY: 1,
  };
}

function haulJob(): JobSnapshot {
  return {
    id: 2,
    kind: "haul",
    status: "pending",
    priority: 60,
    claimedBy: null,
    createdTick: 0,
    looseItemId: 1,
    zoneId: 1,
    slotIndex: 0,
    resourceId: "resource.log",
    fromTileX: 1,
    fromTileY: 1,
    toTileX: 2,
    toTileY: 2,
  };
}

function workplaceWorkJob(recipe: "woodcutter"): JobSnapshot {
  return {
    id: 3,
    kind: "workplaceWork",
    status: "pending",
    priority: 58,
    claimedBy: null,
    createdTick: 0,
    buildingId: 1,
    workSlot: 0,
    recipe,
    workTileX: 1,
    workTileY: 1,
    outputResourceId: "resource.firewood",
    outputCount: 4,
    plantTileX: null,
    plantTileY: null,
    workTicks: 30,
  };
}

function createLaborerSim(citizenCount = 1): Sim {
  const sim = createSim({
    seed: 7n,
    width: 64,
    height: 64,
    citizenCount,
    contentBundle: CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  sim.getWorld().costGrid.cells.fill(COST_GRASS);
  return sim;
}

function nearestNode(sim: Sim, x: number, y: number, kind: "tree") {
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
    return total + zone.slots.reduce((slotTotal, slot) => slotTotal + (slot.resourceId === resourceId ? slot.count : 0), 0);
  }, 0);
}

function runUntil(sim: Sim, predicate: () => boolean, maxTicks: number): void {
  for (let i = 0; i < maxTicks; i += 1) {
    if (predicate()) return;
    sim.tickOnce();
  }
  expect(predicate()).toBe(true);
}