import { describe, expect, it } from "vitest";

import buildingsJson from "../../../content/base/buildings.json";
import manifestJson from "../../../content/base/manifest.json";
import professionsJson from "../../../content/base/professions.json";
import resourcesJson from "../../../content/base/resources.json";
import type {
  BuildingDef,
  ContentBundle,
  ProfessionDef,
  ResourceDef,
} from "../../../src/engine/content/schema";
import { createSim, type Sim } from "../../../src/engine/ecs";
import type { SnapshotState } from "../../../src/engine/snapshot";
import type { BuildingSnapshot } from "../../../src/runtime/buildings";
import { TICKS_PER_DAY } from "../../../src/runtime/calendar";
import { TILE_GRASS, TILE_WATER } from "../../../src/runtime/world";

const BASE_CONTENT: ContentBundle = {
  contentVersion: manifestJson.contentVersion,
  resources: resourcesJson as unknown as ResourceDef[],
  buildings: buildingsJson as unknown as BuildingDef[],
  professions: professionsJson as unknown as ProfessionDef[],
};

describe("tornado and flood disasters", () => {
  it("damages buildings along a deterministic path and queues reduced repair jobs", () => {
    const first = runTornadoRepairReplay();
    const second = runTornadoRepairReplay();

    expect(first.report).toEqual(second.report);
    expect(Array.from(first.bytes)).toEqual(Array.from(second.bytes));
    expect(first.report?.damagedBuildingIds).toEqual([1]);
    expect(first.damaged.progress).toBeLessThan(100);
    expect(first.damaged.progress).toBeGreaterThanOrEqual(35);
    expect(first.damaged.status).toBe("tornado damaged");
    expect(first.missingLogsBeforeQueue).toBeGreaterThan(0);
    expect(first.repairJobKinds).toContain("buildHaul");
    expect(first.notifications.some((event) => event.message.includes("Tornado warning"))).toBe(
      true,
    );
    expect(first.notifications.some((event) => event.message.includes("Tornado crossed"))).toBe(
      true,
    );
  });

  it("temporarily floods low ground and ruins standing crops", () => {
    const sim = createSim({
      seed: 515n,
      contentBundle: BASE_CONTENT,
      citizenCount: 0,
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: floodCropSnapshot(),
    });
    try {
      expect(
        sim.commandTriggerFlood({ durationDays: 2, minX: 4, minY: 4, maxX: 7, maxY: 7 }),
      ).toBe(true);

      const field = sim.getBuilding(1);
      expect(field?.cropPhase).toBe("fallow");
      expect(field?.productionProgress).toBe(0);
      expect(field?.status).toBe("flood ruined crops");
      expect(sim.getFloodReports()[0]?.ruinedCropBuildingIds).toEqual([1]);
      expect(sim.getFloodStatus().active).toBe(true);
      expect(sim.getFloodedTiles().length).toBeGreaterThan(0);
      expect(sim.getNotifications().some((event) => event.kind === "flood")).toBe(true);

      runTicks(sim, TICKS_PER_DAY * 2);
      expect(sim.getFloodStatus().active).toBe(false);
      expect(sim.getFloodedTiles()).toHaveLength(0);
    } finally {
      sim.dispose();
    }
  });
});

function runTornadoRepairReplay(): {
  readonly report: ReturnType<Sim["getTornadoReports"]>[number] | undefined;
  readonly damaged: BuildingSnapshot;
  readonly missingLogsBeforeQueue: number;
  readonly repairJobKinds: readonly string[];
  readonly notifications: ReturnType<Sim["getNotifications"]>;
  readonly bytes: Uint8Array;
} {
  const sim = createSim({
    seed: 414n,
    contentBundle: BASE_CONTENT,
    citizenCount: 0,
    autonomousJobs: false,
    defaultStockpile: false,
    snapshot: tornadoRepairSnapshot(),
  });
  try {
    expect(
      sim.commandTriggerTornado({
        startX: 0,
        startY: 6,
        endX: 11,
        endY: 6,
        width: 2,
        severity: 10,
        targetTick: 0,
      }),
    ).toBe(true);

    const damaged = sim.getBuilding(1);
    expect(damaged).not.toBeNull();
    const missingLogsBeforeQueue =
      damaged?.buildCost.find((line) => line.resourceId === "resource.log")?.missing ?? 0;

    sim.tickOnce();
    const repairJobKinds = sim
      .getJobs()
      .filter((job) => {
        if (job.kind !== "buildHaul" && job.kind !== "labor") return false;
        return job.buildingId === 1;
      })
      .map((job) => job.kind);

    return {
      report: sim.getTornadoReports()[0],
      damaged: damaged!,
      missingLogsBeforeQueue,
      repairJobKinds,
      notifications: sim.getNotifications(),
      bytes: sim.takeSnapshot().bytes,
    };
  } finally {
    sim.dispose();
  }
}

function tornadoRepairSnapshot(): SnapshotState {
  const snapshot = baseSnapshot({ seed: 414n, width: 12, height: 12 });
  return {
    ...snapshot,
    terrain: new Uint8Array(12 * 12).fill(TILE_GRASS),
    runtime: {
      ...snapshot.runtime,
      resourceNodes: [],
      fishStocks: [],
      looseItems: [],
      stockpiles: [
        {
          id: 1,
          kind: "stockpile",
          x: 2,
          y: 2,
          w: 2,
          h: 2,
          acceptFlags: ["Construction"],
          reservedCount: 0,
          occupancy: 8,
          slots: [
            { resourceId: "resource.log", count: 8 },
            { resourceId: null, count: 0 },
            { resourceId: null, count: 0 },
            { resourceId: null, count: 0 },
          ],
        },
      ],
      buildings: [builtCottage()],
      jobs: [],
      reservations: [],
      notifications: [],
    },
  };
}

function floodCropSnapshot(): SnapshotState {
  const snapshot = baseSnapshot({ seed: 515n, width: 12, height: 12 });
  const terrain = new Uint8Array(12 * 12).fill(TILE_GRASS);
  terrain[5 * 12 + 3] = TILE_WATER;
  return {
    ...snapshot,
    terrain,
    runtime: {
      ...snapshot.runtime,
      resourceNodes: [],
      fishStocks: [],
      looseItems: [],
      stockpiles: [],
      buildings: [builtCropField()],
      jobs: [],
      reservations: [],
      notifications: [],
    },
  };
}

function baseSnapshot(options: {
  readonly seed: bigint;
  readonly width: number;
  readonly height: number;
}): SnapshotState {
  const sim = createSim({
    seed: options.seed,
    width: options.width,
    height: options.height,
    citizenCount: 0,
    contentBundle: BASE_CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  try {
    return sim.takeSnapshot().state;
  } finally {
    sim.dispose();
  }
}

function builtCottage(): BuildingSnapshot {
  return {
    id: 1,
    defId: "building.timber_cottage",
    name: "Timber Cottage",
    x: 6,
    y: 6,
    rotation: 0,
    w: 2,
    h: 2,
    state: "built",
    progress: 100,
    laborDone: 120,
    laborRequired: 120,
    capacity: 4,
    occupants: 0,
    occupantIds: [],
    householdId: null,
    overcrowded: false,
    workerCapacity: 0,
    assignedWorkers: 0,
    internalInventory: [],
    internalCapacity: 4,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 4,
    productionProgress: 0,
    cropPhase: null,
    radius: 0,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: 5,
    deliveryTileY: 6,
    footprintTiles: [
      { x: 6, y: 6 },
      { x: 7, y: 6 },
      { x: 6, y: 7 },
      { x: 7, y: 7 },
    ],
    buildCost: [
      {
        resourceId: "resource.log",
        required: 8,
        delivered: 8,
        reserved: 0,
        missing: 0,
      },
    ],
    reservations: [],
  };
}

function builtCropField(): BuildingSnapshot {
  return {
    id: 1,
    defId: "building.crop_field",
    name: "Crop Field",
    x: 4,
    y: 4,
    rotation: 0,
    w: 4,
    h: 4,
    state: "built",
    progress: 100,
    laborDone: 0,
    laborRequired: 0,
    capacity: 0,
    occupants: 0,
    occupantIds: [],
    householdId: null,
    overcrowded: false,
    workerCapacity: 4,
    assignedWorkers: 0,
    internalInventory: [],
    internalCapacity: 200,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 50,
    cropPhase: "growing",
    radius: 0,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: 4,
    deliveryTileY: 4,
    footprintTiles: [
      { x: 4, y: 4 },
      { x: 5, y: 4 },
      { x: 6, y: 4 },
      { x: 7, y: 4 },
      { x: 4, y: 5 },
      { x: 5, y: 5 },
      { x: 6, y: 5 },
      { x: 7, y: 5 },
      { x: 4, y: 6 },
      { x: 5, y: 6 },
      { x: 6, y: 6 },
      { x: 7, y: 6 },
      { x: 4, y: 7 },
      { x: 5, y: 7 },
      { x: 6, y: 7 },
      { x: 7, y: 7 },
    ],
    buildCost: [],
    reservations: [],
  };
}

function runTicks(sim: Sim, ticks: number): void {
  for (let tick = 0; tick < ticks; tick += 1) sim.tickOnce();
}
