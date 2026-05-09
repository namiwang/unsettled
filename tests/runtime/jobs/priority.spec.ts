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
import { SICKNESS_DURATION_TICKS } from "../../../src/runtime/health";
import {
  canClaimJobForProfession,
  EMERGENCY_FIRE_PRIORITY,
  EMERGENCY_REPAIR_PRIORITY,
  EMERGENCY_TREATMENT_PRIORITY,
  isEmergencyJob,
  JobPriorityBand,
  type JobSnapshot,
} from "../../../src/runtime/jobs";
import { RESOURCE_GRAIN, RESOURCE_HERBS, RESOURCE_LOG } from "../../../src/runtime/resources";
import {
  BUILDING_CROP_FIELD,
  BUILDING_HEALER_HOUSE,
} from "../../../src/runtime/survival";
import { COST_GRASS, TILE_GRASS, TILE_SAND, TILE_WATER } from "../../../src/runtime/world";

const BASE_CONTENT: ContentBundle = {
  contentVersion: manifestJson.contentVersion,
  resources: resourcesJson as unknown as ResourceDef[],
  buildings: buildingsJson as unknown as BuildingDef[],
  professions: professionsJson as unknown as ProfessionDef[],
};

const PROFESSION_MAP = new Map(BASE_CONTENT.professions.map((profession) => [profession.id, profession]));

describe("emergency job priority", () => {
  it("marks emergency jobs with the emergency band and lets fallback-enabled adults respond", () => {
    const treat = treatmentJob();
    const normalHarvest = cropHarvestJob();

    expect(isEmergencyJob(treat)).toBe(true);
    expect(isEmergencyJob(normalHarvest)).toBe(false);
    expect(treat.priority).toBeGreaterThanOrEqual(JobPriorityBand.EMERGENCY);
    expect(
      canClaimJobForProfession(treat, "profession.farmer", PROFESSION_MAP, "fallback"),
    ).toBe(true);
    expect(
      canClaimJobForProfession(treat, "profession.student", PROFESSION_MAP, "fallback"),
    ).toBe(false);
  });

  it("preempts crop harvest for bucket brigade work and resumes harvest after the fire clears", () => {
    const sim = createSim({
      seed: 64256n,
      contentBundle: BASE_CONTENT,
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: harvestEmergencySnapshot({ citizenCount: 2 }),
    });
    try {
      expect(sim.commandSetProfessionQuota("profession.farmer", 2)).toBe(true);
      runUntil(sim, () => claimedCropHarvestJobs(sim).length === 2, 180);
      const preemptedJobIds = claimedCropHarvestJobs(sim).map((job) => job.id);

      expect(sim.commandIgniteFire({ tileX: 5, tileY: 7, intensity: 3, cause: "test" })).toBe(
        true,
      );
      sim.tickOnce();

      expect(
        preemptedJobIds.some((jobId) => sim.getJobs().find((job) => job.id === jobId)?.status === "failed"),
      ).toBe(true);
      expect(
        sim
          .getJobs()
          .some(
            (job) =>
              job.kind === "bucketBrigade" &&
              job.priority >= EMERGENCY_FIRE_PRIORITY &&
              (job.status === "claimed" || job.status === "done"),
          ),
      ).toBe(true);

      runUntil(sim, () => sim.getFires().length === 0, 260);
      runUntil(sim, () => cropStoredGrain(sim) > 0, 360);

      expect(cropStoredGrain(sim)).toBeGreaterThan(0);
      expect(sim.getBuilding(1)?.cropPhase).toBe("fallow");
      expect(sim.getJobs().some((job) => job.kind === "workplaceWork" && job.status === "done"))
        .toBe(true);
    } finally {
      sim.dispose();
    }
  });

  it("preempts a profession worker for emergency sick-care without a healer profession assignment", () => {
    const sim = createSim({
      seed: 64257n,
      contentBundle: BASE_CONTENT,
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: treatmentPreemptionSnapshot(),
    });
    try {
      expect(sim.commandSetProfessionQuota("profession.farmer", 2)).toBe(true);
      const patientId = sim.getCitizens()[1]!.id;
      runUntil(sim, () => claimedCropHarvestJobs(sim).length === 2, 180);
      const preemptedJobIds = claimedCropHarvestJobs(sim).map((job) => job.id);

      expect(sim.commandTriggerOutbreak({ citizenId: patientId, targetTick: sim.getTick() })).toBe(
        true,
      );
      sim.tickOnce();

      expect(
        preemptedJobIds.some((jobId) => sim.getJobs().find((job) => job.id === jobId)?.status === "failed"),
      ).toBe(true);
      expect(
        sim
          .getJobs()
          .some(
            (job) =>
              job.kind === "treat" &&
              job.patientCitizenId === patientId &&
              job.priority >= EMERGENCY_TREATMENT_PRIORITY &&
              (job.status === "claimed" || job.status === "done"),
          ),
      ).toBe(true);
    } finally {
      sim.dispose();
    }
  });

  it("queues tornado repair jobs in the emergency priority band", () => {
    const sim = createSim({
      seed: 64258n,
      contentBundle: BASE_CONTENT,
      citizenCount: 0,
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: repairPrioritySnapshot(),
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
      sim.tickOnce();

      const repairJobs = sim
        .getJobs()
        .filter((job) => (job.kind === "buildHaul" || job.kind === "labor") && job.buildingId === 1);
      expect(repairJobs.length).toBeGreaterThan(0);
      expect(repairJobs.every((job) => job.priority >= EMERGENCY_REPAIR_PRIORITY)).toBe(true);
    } finally {
      sim.dispose();
    }
  });

  it("drops carried resources safely during emergency preemption and retires stale emergencies", () => {
    const sim = createSim({
      seed: 64259n,
      contentBundle: BASE_CONTENT,
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: carriedHaulEmergencySnapshot(),
    });
    try {
      sim.tickOnce();

      expect(sim.getJobs().find((job) => job.id === 1)?.status).toBe("failed");
      expect(
        sim
          .getLooseItemsAtTile(6, 6)
          .some((item) => item.resourceId === RESOURCE_LOG && item.count === 1),
      ).toBe(true);
      expect(
        sim
          .getJobs()
          .some((job) => job.kind === "bucketBrigade" && (job.status === "claimed" || job.status === "done")),
      ).toBe(true);

    } finally {
      sim.dispose();
    }
  });

  it("retires stale pending emergency jobs instead of leaving them forever", () => {
    const sim = createSim({
      seed: 64260n,
      contentBundle: BASE_CONTENT,
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: staleEmergencySnapshot(),
    });
    try {
      sim.tickOnce();
      expect(sim.getJobs().find((job) => job.id === 1)?.status).toBe("failed");
    } finally {
      sim.dispose();
    }
  });
});

function treatmentJob(): JobSnapshot {
  return {
    id: 1,
    kind: "treat",
    status: "pending",
    priority: EMERGENCY_TREATMENT_PRIORITY,
    claimedBy: null,
    createdTick: 0,
    buildingId: 1,
    patientCitizenId: 2,
    resourceId: RESOURCE_HERBS,
    fromEndpoint: "stockpile",
    fromZoneId: 1,
    fromSlotIndex: 0,
    fromBuildingId: null,
    fromTileX: 1,
    fromTileY: 1,
    toTileX: 2,
    toTileY: 2,
  };
}

function cropHarvestJob(): JobSnapshot {
  return {
    id: 2,
    kind: "workplaceWork",
    status: "pending",
    priority: 58,
    claimedBy: null,
    createdTick: 0,
    buildingId: 1,
    workSlot: 0,
    recipe: "cropHarvest",
    workTileX: 5,
    workTileY: 6,
    outputResourceId: RESOURCE_GRAIN,
    outputCount: 20,
    plantTileX: null,
    plantTileY: null,
    workTicks: 80,
  };
}

function harvestEmergencySnapshot(input: { readonly citizenCount: number }): SnapshotState {
  const snapshot = baseSnapshot({ seed: 64256n, width: 16, height: 16, citizenCount: input.citizenCount });
  const terrain = new Uint8Array(16 * 16).fill(TILE_SAND);
  terrain[6 * 16 + 4] = TILE_WATER;
  return {
    ...snapshot,
    terrain,
    citizens: snapshot.citizens.map((citizen, index) => ({
      ...citizen,
      tileX: 5,
      tileY: 6 - index,
      prevTileX: 5,
      prevTileY: 6 - index,
      targetTileX: 5,
      targetTileY: 6 - index,
    })),
    runtime: {
      ...snapshot.runtime,
      resourceNodes: [],
      fishStocks: [],
      looseItems: [],
      stockpiles: [],
      buildings: [builtCropField({ assignedWorkers: input.citizenCount })],
      jobs: [],
      reservations: [],
      notifications: [],
    },
  };
}

function treatmentPreemptionSnapshot(): SnapshotState {
  const snapshot = harvestEmergencySnapshot({ citizenCount: 2 });
  return {
    ...snapshot,
    runtime: {
      ...snapshot.runtime,
      stockpiles: [stockpile(1, 4, 4, 2, 2, ["Health"], [{ resourceId: RESOURCE_HERBS, count: 1 }])],
      buildings: [
        builtCropField({ assignedWorkers: 2 }),
        builtWorkplace({
          id: 2,
          defId: BUILDING_HEALER_HOUSE,
          name: "Healer House",
          x: 9,
          y: 6,
          radius: 16,
          assignedWorkers: 1,
          internalCapacity: 25,
        }),
      ],
      citizenNeeds: snapshot.runtime.citizenNeeds.map((needs, index) =>
        index === 1
          ? {
              ...needs,
              sick: false,
              sickStart: null,
              sickDurationTicks: SICKNESS_DURATION_TICKS,
              treatedAt: null,
              treatmentsReceived: 0,
            }
          : needs,
      ),
    },
  };
}

function repairPrioritySnapshot(): SnapshotState {
  const snapshot = baseSnapshot({ seed: 64258n, width: 12, height: 12, citizenCount: 0 });
  return {
    ...snapshot,
    terrain: new Uint8Array(12 * 12).fill(TILE_GRASS),
    runtime: {
      ...snapshot.runtime,
      resourceNodes: [],
      fishStocks: [],
      looseItems: [],
      stockpiles: [stockpile(1, 2, 2, 2, 2, ["Construction"], [{ resourceId: RESOURCE_LOG, count: 8 }])],
      buildings: [builtCottage()],
      jobs: [],
      reservations: [],
      notifications: [],
    },
  };
}

function carriedHaulEmergencySnapshot(): SnapshotState {
  const snapshot = baseSnapshot({ seed: 64259n, width: 12, height: 12, citizenCount: 1 });
  const terrain = new Uint8Array(12 * 12).fill(TILE_GRASS);
  terrain[6 * 12 + 2] = TILE_WATER;
  const citizen = snapshot.citizens[0]!;
  return {
    ...snapshot,
    terrain,
    citizens: [
      {
        ...citizen,
        tileX: 6,
        tileY: 6,
        prevTileX: 6,
        prevTileY: 6,
        targetTileX: 8,
        targetTileY: 6,
      },
    ],
    runtime: {
      ...snapshot.runtime,
      resourceNodes: [],
      fishStocks: [],
      looseItems: [],
      stockpiles: [stockpile(1, 8, 6, 1, 1, ["Construction"], [])],
      buildings: [],
      jobs: [
        {
          id: 1,
          kind: "haul",
          status: "claimed",
          priority: 60,
          claimedBy: citizen.id,
          createdTick: 0,
          looseItemId: 1,
          zoneId: 1,
          slotIndex: 0,
          resourceId: RESOURCE_LOG,
          fromTileX: 4,
          fromTileY: 6,
          toTileX: 8,
          toTileY: 6,
        },
      ],
      reservations: [
        { key: "loose:1", ownerJobId: 1 },
        { key: "slot:1:0", ownerJobId: 1 },
      ],
      citizenCarry: [{ citizenId: citizen.id, resourceId: RESOURCE_LOG, count: 1 }],
      citizenWork: [
        {
          citizenId: citizen.id,
          currentJobId: 1,
          stage: "toDest",
          workTicksRemaining: 0,
          pathTargetX: 8,
          pathTargetY: 6,
          pathRequestedTick: 1,
        },
      ],
      fires: {
        nextFireId: 2,
        activeFires: [
          {
            id: 1,
            tileX: 6,
            tileY: 7,
            intensity: 3,
            startedTick: 0,
            updatedTick: 0,
            cause: "test",
            buildingId: null,
          },
        ],
        wind: { dx: 0, dy: -1, stableUntilTick: 100 },
      },
      notifications: [],
    },
  };
}

function staleEmergencySnapshot(): SnapshotState {
  const snapshot = baseSnapshot({ seed: 64260n, width: 12, height: 12, citizenCount: 1 });
  return {
    ...snapshot,
    terrain: new Uint8Array(12 * 12).fill(TILE_GRASS),
    runtime: {
      ...snapshot.runtime,
      resourceNodes: [],
      fishStocks: [],
      looseItems: [],
      stockpiles: [],
      buildings: [],
      jobs: [
        {
          id: 1,
          kind: "bucketBrigade",
          status: "pending",
          priority: EMERGENCY_FIRE_PRIORITY,
          claimedBy: null,
          createdTick: 0,
          fireId: 99,
          waterTileX: 2,
          waterTileY: 2,
          sourceTileX: 2,
          sourceTileY: 3,
          fireTileX: 6,
          fireTileY: 6,
          workTileX: 6,
          workTileY: 5,
        },
      ],
      reservations: [],
      fires: {
        nextFireId: 1,
        activeFires: [],
        wind: { dx: 0, dy: -1, stableUntilTick: 0 },
      },
      notifications: [],
    },
  };
}

function baseSnapshot(input: {
  readonly seed: bigint;
  readonly width: number;
  readonly height: number;
  readonly citizenCount: number;
}): SnapshotState {
  const sim = createSim({
    seed: input.seed,
    width: input.width,
    height: input.height,
    citizenCount: input.citizenCount,
    contentBundle: BASE_CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  try {
    sim.getWorld().terrain.cells.fill(TILE_GRASS);
    sim.getWorld().costGrid.cells.fill(COST_GRASS);
    return sim.takeSnapshot().state;
  } finally {
    sim.dispose();
  }
}

function builtCropField(input: { readonly assignedWorkers: number }): BuildingSnapshot {
  return {
    id: 1,
    defId: BUILDING_CROP_FIELD,
    name: "Crop Field",
    x: 6,
    y: 6,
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
    assignedWorkers: input.assignedWorkers,
    internalInventory: [],
    internalCapacity: 200,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 0,
    cropPhase: "harvestable",
    radius: 0,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: 5,
    deliveryTileY: 6,
    footprintTiles: [
      { x: 6, y: 6 },
      { x: 7, y: 6 },
      { x: 8, y: 6 },
      { x: 9, y: 6 },
      { x: 6, y: 7 },
      { x: 7, y: 7 },
      { x: 8, y: 7 },
      { x: 9, y: 7 },
      { x: 6, y: 8 },
      { x: 7, y: 8 },
      { x: 8, y: 8 },
      { x: 9, y: 8 },
      { x: 6, y: 9 },
      { x: 7, y: 9 },
      { x: 8, y: 9 },
      { x: 9, y: 9 },
    ],
    buildCost: [],
    reservations: [],
  };
}

function builtWorkplace(input: {
  readonly id: number;
  readonly defId: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly assignedWorkers: number;
  readonly internalCapacity: number;
}): BuildingSnapshot {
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
    progress: 100,
    laborDone: 0,
    laborRequired: 0,
    capacity: 0,
    occupants: 0,
    occupantIds: [],
    householdId: null,
    overcrowded: false,
    workerCapacity: 1,
    assignedWorkers: input.assignedWorkers,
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
        resourceId: RESOURCE_LOG,
        required: 8,
        delivered: 8,
        reserved: 0,
        missing: 0,
      },
    ],
    reservations: [],
  };
}

function stockpile(
  id: number,
  x: number,
  y: number,
  w: number,
  h: number,
  acceptFlags: readonly string[],
  items: readonly { readonly resourceId: string; readonly count: number }[],
): SnapshotState["runtime"]["stockpiles"][number] {
  return {
    id,
    kind: "stockpile",
    x,
    y,
    w,
    h,
    acceptFlags,
    reservedCount: 0,
    occupancy: items.length,
    slots: Array.from({ length: w * h }, (_, index) => ({
      resourceId: items[index]?.resourceId ?? null,
      count: items[index]?.count ?? 0,
    })),
  };
}

function claimedCropHarvestJobs(sim: Sim): Extract<JobSnapshot, { kind: "workplaceWork" }>[] {
  return sim
    .getJobs()
    .filter(
      (job): job is Extract<JobSnapshot, { kind: "workplaceWork" }> =>
        job.kind === "workplaceWork" && job.recipe === "cropHarvest" && job.status === "claimed",
    );
}

function cropStoredGrain(sim: Sim): number {
  return (
    sim
      .getBuilding(1)
      ?.internalInventory.find((line) => line.resourceId === RESOURCE_GRAIN)?.count ?? 0
  );
}

function runUntil(sim: Sim, predicate: () => boolean, maxTicks: number): void {
  for (let tick = 0; tick < maxTicks; tick += 1) {
    if (predicate()) return;
    sim.tickOnce();
  }
  expect(predicate()).toBe(true);
}
