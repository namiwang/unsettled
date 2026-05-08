import { describe, expect, it } from "vitest";

import buildingsJson from "../../../content/base/buildings.json";
import manifestJson from "../../../content/base/manifest.json";
import professionsJson from "../../../content/base/professions.json";
import resourcesJson from "../../../content/base/resources.json";
import type { BuildingDef, ContentBundle, ProfessionDef, ResourceDef } from "../../../src/engine/content/schema";
import { createSim, type Sim } from "../../../src/engine/ecs";
import type { SnapshotState } from "../../../src/engine/snapshot";
import { TICKS_PER_DAY } from "../../../src/runtime/calendar";
import { SICKNESS_DURATION_TICKS } from "../../../src/runtime/health";
import { RESOURCE_HERBS } from "../../../src/runtime/resources";
import { BUILDING_HEALER_HOUSE } from "../../../src/runtime/survival";
import { COST_GRASS, TILE_GRASS } from "../../../src/runtime/world";

const BASE_CONTENT: ContentBundle = {
  contentVersion: manifestJson.contentVersion,
  resources: resourcesJson as unknown as ResourceDef[],
  buildings: buildingsJson as unknown as BuildingDef[],
  professions: professionsJson as unknown as ProfessionDef[],
};

describe("treatment jobs", () => {
  it("fetches one herb and halves a sick citizen's remaining duration", () => {
    const sim = createSim({
      contentBundle: BASE_CONTENT,
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: healerSnapshot({ herbs: 1 }),
    });
    try {
      expect(sim.commandSetProfessionQuota("profession.healer", 1)).toBe(true);
      const patientId = sim.getCitizens()[1]!.id;

      runUntil(sim, () => sim.getCitizen(patientId)?.treatedAt !== null, 3_000);

      const treated = sim.getCitizen(patientId)!;
      expect(treated.treatedAt).not.toBeNull();
      expect(treated.sickDurationTicks).toBeLessThan(SICKNESS_DURATION_TICKS);
      expect(stockpileCount(sim, RESOURCE_HERBS)).toBe(0);
      expect(sim.getJobs().some((job) => job.kind === "treat" && job.status === "done")).toBe(
        true,
      );
    } finally {
      sim.dispose();
    }
  });

  it("surfaces missing herbs when a staffed healer has a sick patient", () => {
    const sim = createSim({
      contentBundle: BASE_CONTENT,
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: healerSnapshot({ herbs: 0 }),
    });
    try {
      expect(sim.commandSetProfessionQuota("profession.healer", 1)).toBe(true);
      runUntil(sim, () => sim.getBuilding(1)?.status === "missing herbs", 120);
      runUntil(
        sim,
        () => sim.getWarnings().some((warning) => warning.kind === "no-herbs"),
        TICKS_PER_DAY + 10,
      );
    } finally {
      sim.dispose();
    }
  });
});

function healerSnapshot(input: { readonly herbs: number }): SnapshotState {
  const seed = 88n;
  const base = createSim({
    seed,
    width: 32,
    height: 32,
    citizenCount: 2,
    contentBundle: BASE_CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  try {
    base.getWorld().terrain.cells.fill(TILE_GRASS);
    base.getWorld().costGrid.cells.fill(COST_GRASS);
    const state = base.takeSnapshot().state;
    const healer = state.citizens[0]!;
    const patient = state.citizens[1]!;
    const buildingX = healer.tileX + 3;
    const buildingY = healer.tileY;
    const stockpileX = healer.tileX;
    const stockpileY = healer.tileY + 2;
    return {
      ...state,
      runtime: {
        ...state.runtime,
        resourceNodes: [],
        looseItems: [],
        stockpiles: [healthStockpile(1, stockpileX, stockpileY, 2, 2, input.herbs)],
        buildings: [
          builtWorkplace({
            id: 1,
            defId: BUILDING_HEALER_HOUSE,
            name: "Healer House",
            x: buildingX,
            y: buildingY,
            radius: 16,
            internalCapacity: 25,
          }),
        ],
        jobs: [],
        reservations: [],
        citizenNeeds: state.runtime.citizenNeeds.map((needs) =>
          needs.citizenId === patient.id
            ? {
                ...needs,
                health: 5,
                healthDrivers: [],
                sick: true,
                sickStart: 0,
                sickDurationTicks: SICKNESS_DURATION_TICKS,
                treatedAt: null,
                treatmentsReceived: 0,
              }
            : needs,
        ),
      },
    };
  } finally {
    base.dispose();
  }
}

function builtWorkplace(input: {
  readonly id: number;
  readonly defId: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly internalCapacity: number;
}): SnapshotState["runtime"]["buildings"][number] {
  return {
    id: input.id,
    defId: input.defId,
    name: input.name,
    x: input.x,
    y: input.y,
    rotation: 0,
    w: 2,
    h: 2,
    state: "built",
    progress: 1,
    laborDone: 0,
    laborRequired: 0,
    capacity: 0,
    occupants: 0,
    occupantIds: [],
    householdId: null,
    overcrowded: false,
    workerCapacity: 1,
    assignedWorkers: 1,
    internalInventory: [],
    internalCapacity: input.internalCapacity,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 0,
    cropPhase: null,
    radius: input.radius,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: input.x,
    deliveryTileY: input.y - 1,
    footprintTiles: [
      { x: input.x, y: input.y },
      { x: input.x + 1, y: input.y },
      { x: input.x, y: input.y + 1 },
      { x: input.x + 1, y: input.y + 1 },
    ],
    buildCost: [],
    reservations: [],
  };
}

function healthStockpile(
  id: number,
  x: number,
  y: number,
  w: number,
  h: number,
  herbs: number,
): SnapshotState["runtime"]["stockpiles"][number] {
  return {
    id,
    kind: "stockpile",
    x,
    y,
    w,
    h,
    acceptFlags: ["Health"],
    reservedCount: 0,
    occupancy: herbs > 0 ? 1 : 0,
    slots: Array.from({ length: w * h }, (_, index) => ({
      resourceId: index === 0 && herbs > 0 ? RESOURCE_HERBS : null,
      count: index === 0 ? herbs : 0,
    })),
  };
}

function stockpileCount(sim: Sim, resourceId: string): number {
  return sim.getStockpiles().reduce((total, zone) => {
    return (
      total +
      zone.slots.reduce(
        (slotTotal, slot) => slotTotal + (slot.resourceId === resourceId ? slot.count : 0),
        0,
      )
    );
  }, 0);
}

function runUntil(sim: Sim, predicate: () => boolean, maxTicks: number): void {
  for (let tick = 0; tick < maxTicks; tick += 1) {
    if (predicate()) return;
    sim.tickOnce();
  }
  expect(predicate()).toBe(true);
}