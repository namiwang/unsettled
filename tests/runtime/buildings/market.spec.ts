import { describe, expect, it } from "vitest";

import type { BuildingDef, ContentBundle, ProfessionDef, ResourceDef } from "../../../src/engine/content/schema";
import { createSim, type Sim } from "../../../src/engine/ecs";
import type { SnapshotState } from "../../../src/engine/snapshot";
import type { BuildingSnapshot } from "../../../src/runtime/buildings";
import { COST_GRASS } from "../../../src/runtime/world";

const RESOURCES: ResourceDef[] = [
  resource("resource.berry", "Berry", ["Edible", "Fruit"]),
  resource("resource.firewood", "Firewood", ["Fuel", "WoodFuel"]),
  resource("resource.tool", "Tool", ["Tool"]),
];

const PROFESSIONS: ProfessionDef[] = [
  profession("profession.laborer", "Laborer", ["buildingHaul"]),
  profession("profession.vendor", "Vendor", ["buildingHaul"]),
];

const BUILDINGS: BuildingDef[] = [
  storageBuilding("building.forager", "Forager", 2, 2, ["Edible", "Fruit"], ["workplace", "forager"]),
  {
    ...storageBuilding("building.market", "Market", 4, 4, ["Edible", "Fuel", "WoodFuel", "Tool"], ["storage", "market", "workplace"]),
    work: { default: 0, min: 0, max: 1, allowCountChange: true },
    serviceRadius: 16,
  },
];

const CONTENT: ContentBundle = {
  contentVersion: "0.13.3",
  resources: RESOURCES,
  buildings: BUILDINGS,
  professions: PROFESSIONS,
};

describe("market vendor jobs", () => {
  it("vendor cycles deliver producer stock to the market", () => {
    const base = createSim({ seed: 12n, width: 32, height: 32, citizenCount: 1, contentBundle: CONTENT, autonomousJobs: false, defaultStockpile: false });
    let sim: Sim | null = null;
    try {
      base.getWorld().costGrid.cells.fill(COST_GRASS);
      const seeded = seedMarketSnapshot(base.takeSnapshot().state);
      sim = createSim({ contentBundle: CONTENT, snapshot: seeded, autonomousJobs: false, defaultStockpile: false });
      sim.getWorld().costGrid.cells.fill(COST_GRASS);

      runUntil(sim, () => marketCount(sim!, "resource.berry") > 0, 500);

      const market = sim.getBuildings().find((building) => building.defId === "building.market")!;
      expect(marketCount(sim, "resource.berry")).toBe(1);
      expect(sim.getJobs().some((job) => job.kind === "buildingHaul" && job.mode === "market" && job.status === "done")).toBe(true);
      expect(market.stockBreakdown).toEqual([{ category: "Food", count: 1 }]);
    } finally {
      sim?.dispose();
      base.dispose();
    }
  });
});

function seedMarketSnapshot(base: SnapshotState): SnapshotState {
  const citizen = base.citizens[0]!;
  const producer = builtBuilding({
    id: 1,
    defId: "building.forager",
    name: "Forager",
    x: 10,
    y: 10,
    w: 2,
    h: 2,
    deliveryTileX: 10,
    deliveryTileY: 9,
    internalInventory: [{ resourceId: "resource.berry", count: 1 }],
    internalCapacity: 20,
  });
  const market = builtBuilding({
    id: 2,
    defId: "building.market",
    name: "Market",
    x: 14,
    y: 10,
    w: 4,
    h: 4,
    deliveryTileX: 14,
    deliveryTileY: 9,
    internalInventory: [],
    internalCapacity: 16,
    workerCapacity: 1,
    assignedWorkers: 1,
    radius: 16,
  });

  return {
    ...base,
    citizens: base.citizens.map((entry) =>
      entry.id === citizen.id
        ? {
            ...entry,
            tileX: producer.deliveryTileX,
            tileY: producer.deliveryTileY,
            prevTileX: producer.deliveryTileX,
            prevTileY: producer.deliveryTileY,
            targetTileX: producer.deliveryTileX,
            targetTileY: producer.deliveryTileY,
            path: new Uint8Array(),
            pathStep: 0,
          }
        : entry,
    ),
    runtime: {
      ...base.runtime,
      buildings: [producer, market],
      citizenIdentities: base.runtime.citizenIdentities.map((identity) =>
        identity.citizenId === citizen.id
          ? { ...identity, professionId: "profession.vendor", toolDurability: 24 }
          : identity,
      ),
      citizenWork: base.runtime.citizenWork.map((work) =>
        work.citizenId === citizen.id
          ? {
              ...work,
              currentJobId: null,
              stage: "idle",
              workTicksRemaining: 0,
              pathTargetX: -1,
              pathTargetY: -1,
              pathRequestedTick: 0,
            }
          : work,
      ),
      citizenCarry: base.runtime.citizenCarry.map((carry) =>
        carry.citizenId === citizen.id ? { ...carry, resourceId: null, count: 0 } : carry,
      ),
      reservations: [],
      jobs: [],
      professions: { quotas: [{ professionId: "profession.vendor", target: 1, current: 1 }] },
    },
  };
}

function builtBuilding(input: {
  readonly id: number;
  readonly defId: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly deliveryTileX: number;
  readonly deliveryTileY: number;
  readonly internalInventory: BuildingSnapshot["internalInventory"];
  readonly internalCapacity: number;
  readonly workerCapacity?: number;
  readonly assignedWorkers?: number;
  readonly radius?: number;
}): BuildingSnapshot {
  const footprintTiles = Array.from({ length: input.w * input.h }, (_, index) => ({
    x: input.x + (index % input.w),
    y: input.y + Math.trunc(index / input.w),
  }));
  return {
    id: input.id,
    defId: input.defId,
    name: input.name,
    x: input.x,
    y: input.y,
    rotation: 0,
    w: input.w,
    h: input.h,
    state: "built",
    progress: 100,
    laborDone: 0,
    laborRequired: 0,
    capacity: 0,
    occupants: 0,
    occupantIds: [],
    householdId: null,
    overcrowded: false,
    workerCapacity: input.workerCapacity ?? 0,
    assignedWorkers: input.assignedWorkers ?? 0,
    internalInventory: input.internalInventory,
    internalCapacity: input.internalCapacity,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 0,
    cropPhase: null,
    radius: input.radius ?? 0,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: input.deliveryTileX,
    deliveryTileY: input.deliveryTileY,
    footprintTiles,
    buildCost: [],
    reservations: [],
  };
}

function marketCount(sim: Sim, resourceId: string): number {
  const market = sim.getBuildings().find((building) => building.defId === "building.market");
  return market?.internalInventory.find((line) => line.resourceId === resourceId)?.count ?? 0;
}

function runUntil(sim: Sim, predicate: () => boolean, maxTicks: number): void {
  for (let tick = 0; tick < maxTicks; tick += 1) {
    if (predicate()) return;
    sim.tickOnce();
  }
  expect(predicate()).toBe(true);
}

function resource(id: string, name: string, flags: ResourceDef["flags"]): ResourceDef {
  return { id, schemaVersion: 1, contentVersion: "0.13.3", name, flags, subFlags: [], stackSize: 50, weight: 1 };
}

function profession(id: string, name: string, jobs: ProfessionDef["jobs"]): ProfessionDef {
  return { id, schemaVersion: 1, contentVersion: "0.13.3", name, jobs, yield: { base: 1 }, requiredAge: "adult", fallbackToLaborer: true };
}

function storageBuilding(
  id: string,
  name: string,
  w: number,
  h: number,
  flags: readonly string[],
  tags: readonly string[],
): BuildingDef {
  return {
    id,
    schemaVersion: 1,
    contentVersion: "0.13.3",
    name,
    footprint: { w, h, tiles: [], allowedTerrain: ["grass", "forest"] },
    build: { workRequired: 0, buildRequirement: [] },
    work: { default: 0, min: 0, max: 0, allowCountChange: true },
    storage: { flags: [...flags], volumeLimit: 20 },
    capacity: 0,
    depth: 1,
    decorationOffsets: [],
    tags: [...tags],
  };
}
