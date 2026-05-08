import { describe, expect, it } from "vitest";

import buildingsJson from "../../content/base/buildings.json";
import manifestJson from "../../content/base/manifest.json";
import professionsJson from "../../content/base/professions.json";
import resourcesJson from "../../content/base/resources.json";
import type { BuildingDef, ContentBundle, ProfessionDef, ResourceDef } from "../../src/engine/content/schema";
import { createSim } from "../../src/engine/ecs";
import type { SnapshotState } from "../../src/engine/snapshot";
import { TICKS_PER_MONTH, TICKS_PER_YEAR } from "../../src/runtime/calendar";
import { workYieldModifier } from "../../src/runtime/jobs";
import { RESOURCE_BERRY, RESOURCE_FISH, RESOURCE_GRAIN, RESOURCE_VEGETABLE } from "../../src/runtime/resources";
import type { GraphStatsSample } from "../../src/runtime/stats";
import { COST_GRASS, TILE_GRASS } from "../../src/runtime/world";

const BASE_CONTENT: ContentBundle = {
  contentVersion: manifestJson.contentVersion,
  resources: resourcesJson as unknown as ResourceDef[],
  buildings: buildingsJson as unknown as BuildingDef[],
  professions: professionsJson as unknown as ProfessionDef[],
};

type SmokeBuilding = Readonly<{
  id: number;
  occupantIds: readonly number[];
  [key: string]: unknown;
}>;

describe("happiness services smoke", () => {
  it("proves a staffed, well-served 20-citizen colony outperforms poor service", () => {
    const poor = runServiceColony({ seed: 45n, wellServed: false, months: 24 });
    const well = runServiceColony({ seed: 45n, wellServed: true, months: 24 });
    const stable = runServiceColony({ seed: 46n, wellServed: true, months: 6 });
    const stableAgain = runServiceColony({ seed: 46n, wellServed: true, months: 6 });

    expect(stable.snapshotBytes).toEqual(stableAgain.snapshotBytes);
    expect(stable.graphSamples).toEqual(stableAgain.graphSamples);
    expect(stable.graphSamples).toHaveLength(6);
    expect(well.graphSamples).toHaveLength(24);
    expect(poor.graphSamples).toHaveLength(24);
    expect(well.latestHappiness).toBeGreaterThan(poor.latestHappiness);
    expect(well.workYield).toBeGreaterThan(poor.workYield);
    expect(well.educationAttendanceDays).toBeGreaterThan(poor.educationAttendanceDays);
    expect(well.spiritualSatisfaction).toBeGreaterThan(poor.spiritualSatisfaction);
    expect(well.latestFoodByCategory.Protein).toBeGreaterThan(0);
    expect(well.latestFoodByCategory.Fruit).toBeGreaterThan(0);
    expect(well.latestFoodByCategory.Vegetable).toBeGreaterThan(0);
    expect(well.latestFoodByCategory.Grain).toBeGreaterThan(0);
  }, 80_000);
});

function runServiceColony(options: {
  readonly seed: bigint;
  readonly wellServed: boolean;
  readonly months: number;
}): {
  readonly snapshotBytes: readonly number[];
  readonly graphSamples: readonly GraphStatsSample[];
  readonly latestHappiness: number;
  readonly latestFoodByCategory: GraphStatsSample["foodByCategory"];
  readonly workYield: number;
  readonly educationAttendanceDays: number;
  readonly spiritualSatisfaction: number;
} {
  const sim = createSim({
    contentBundle: BASE_CONTENT,
    contentVersion: `base@${BASE_CONTENT.contentVersion}`,
    autonomousJobs: false,
    defaultStockpile: false,
    snapshot: serviceColonySnapshot(options),
  });
  try {
    if (options.wellServed) {
      expect(sim.commandSetProfessionQuota("profession.teacher", 1)).toBe(true);
      expect(sim.commandSetProfessionQuota("profession.priest", 1)).toBe(true);
    }
    while (sim.getTick() < TICKS_PER_MONTH * options.months) sim.tickOnce();
    const graph = sim.getGraphStats();
    const latest = graph.samples[graph.samples.length - 1];
    const citizens = sim.getCitizens();
    const living = citizens.filter((citizen) => citizen.lifeStage !== "dead");
    const latestHappiness = latest?.happiness ?? 0;
    return {
      snapshotBytes: Array.from(sim.takeSnapshot().bytes),
      graphSamples: graph.samples,
      latestHappiness,
      latestFoodByCategory: latest?.foodByCategory ?? { Protein: 0, Fruit: 0, Vegetable: 0, Grain: 0 },
      workYield: workYieldModifier("adult", "notRequired", false, latestHappiness),
      educationAttendanceDays: living.reduce((sum, citizen) => sum + citizen.schoolAttendanceDays, 0),
      spiritualSatisfaction: living.reduce((sum, citizen) => sum + citizen.spiritualSatisfaction, 0),
    };
  } finally {
    sim.dispose();
  }
}

function serviceColonySnapshot(options: {
  readonly seed: bigint;
  readonly wellServed: boolean;
}): SnapshotState {
  const base = createSim({
    seed: options.seed,
    width: 48,
    height: 48,
    citizenCount: 20,
    contentBundle: BASE_CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  try {
    base.getWorld().terrain.cells.fill(TILE_GRASS);
    base.getWorld().costGrid.cells.fill(COST_GRASS);
    const state = base.takeSnapshot().state;
    const centerX = Math.trunc(state.width / 2);
    const centerY = Math.trunc(state.height / 2);
    const homes = Array.from({ length: 5 }, (_, index) =>
      builtBuilding({
        id: index + 1,
        defId: "building.timber_cottage",
        name: "Timber Cottage",
        x: centerX - 8 + index * 4,
        y: centerY + 5,
        w: 2,
        h: 2,
        capacity: 4,
        workerCapacity: 0,
        assignedWorkers: 0,
        radius: 0,
        internalCapacity: 4,
        fuelCapacity: 4,
        fuelOnHand: 4,
        householdId: index + 1,
        occupantIds: [index * 4 + 1, index * 4 + 2, index * 4 + 3, index * 4 + 4],
      }),
    );
    const serviceBuildings = [
      builtBuilding({ id: 20, defId: "building.school", name: "School", x: centerX - 4, y: centerY, w: 3, h: 3, workerCapacity: 1, assignedWorkers: 1, radius: 16, internalCapacity: 0 }),
      builtBuilding({ id: 21, defId: "building.chapel", name: "Chapel", x: centerX + 4, y: centerY, w: 3, h: 3, workerCapacity: 1, assignedWorkers: 1, radius: 16, internalCapacity: 0 }),
    ];

    return {
      ...state,
      runtime: {
        ...state.runtime,
        resourceNodes: [],
        looseItems: [],
        stockpiles: [starterStockpile(centerX - 4, centerY + 10)],
        buildings: [...homes, ...serviceBuildings],
        households: homes.map((home, index) => household(index + 1, home.id, home.occupantIds, options.wellServed)),
        jobs: [],
        reservations: [],
        notifications: [],
        notificationSnoozes: [],
        professions: { quotas: [] },
        citizenHomes: state.runtime.citizenHomes.map((home) => {
          const householdId = Math.floor((home.citizenId - 1) / 4) + 1;
          return {
            ...home,
            homeId: householdId,
            householdId,
            atHome: false,
          };
        }),
        citizenIdentities: state.runtime.citizenIdentities.map((identity) => {
          const child = identity.citizenId > 16;
          return {
            ...identity,
            ageYears: child ? 1 : 3,
            bornAt: child ? -TICKS_PER_YEAR : -TICKS_PER_YEAR * 3,
            lifeStage: child ? "child" : "adult",
            householdId: Math.floor((identity.citizenId - 1) / 4) + 1,
            clothingDurability: 48,
            schoolAttendanceDays: 0,
            schoolEligibleDays: 0,
            educated: false,
          };
        }),
        citizenNeeds: state.runtime.citizenNeeds.map((needs) => ({
          ...needs,
          hunger: 0,
          cold: 0,
          happiness: 5,
          happinessDrivers: [],
          spiritualSatisfaction: 0,
        })),
        populationStats: null,
        graphStats: null,
      },
    };
  } finally {
    base.dispose();
  }
}

function builtBuilding(input: {
  readonly id: number;
  readonly defId: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly capacity?: number;
  readonly workerCapacity: number;
  readonly assignedWorkers: number;
  readonly radius: number;
  readonly internalCapacity: number;
  readonly fuelCapacity?: number;
  readonly fuelOnHand?: number;
  readonly householdId?: number | null;
  readonly occupantIds?: readonly number[];
}): SmokeBuilding {
  const occupantIds = input.occupantIds ?? [];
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
    capacity: input.capacity ?? 0,
    occupants: occupantIds.length,
    occupantIds,
    householdId: input.householdId ?? null,
    overcrowded: false,
    workerCapacity: input.workerCapacity,
    assignedWorkers: input.assignedWorkers,
    internalInventory: [],
    internalCapacity: input.internalCapacity,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: input.fuelOnHand ?? 0,
    fuelCapacity: input.fuelCapacity ?? 0,
    productionProgress: 0,
    cropPhase: null,
    radius: input.radius,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: input.x,
    deliveryTileY: input.y - 1,
    footprintTiles: footprint(input.x, input.y, input.w, input.h),
    buildCost: [],
    reservations: [],
  };
}

function household(
  id: number,
  buildingId: number,
  memberIds: readonly number[],
  wellServed: boolean,
): SnapshotState["runtime"]["households"][number] {
  const diet = wellServed
    ? [
        { tick: 0, group: "Protein" as const },
        { tick: 0, group: "Fruit" as const },
        { tick: 0, group: "Vegetable" as const },
        { tick: 0, group: "Grain" as const },
      ]
    : [{ tick: 0, group: "Fruit" as const }];
  return {
    id,
    address: { buildingId },
    memberIds,
    inventory: [],
    happiness: 10,
    grief: [],
    diet,
    aleHappinessUntil: wellServed ? TICKS_PER_YEAR * 3 : null,
  };
}

function starterStockpile(x: number, y: number): SnapshotState["runtime"]["stockpiles"][number] {
  const resources = [
    [RESOURCE_BERRY, 300],
    [RESOURCE_FISH, 300],
    [RESOURCE_VEGETABLE, 300],
    [RESOURCE_GRAIN, 300],
  ] as const;
  const slots = Array.from({ length: 64 }, (_, index) => {
    const line = resources[index];
    return { resourceId: line?.[0] ?? null, count: line?.[1] ?? 0 };
  });
  return {
    id: 1,
    kind: "stockpile",
    x,
    y,
    w: 8,
    h: 8,
    acceptFlags: ["Wood", "Construction", "Fuel", "WoodFuel", "Edible", "Protein", "Fruit", "Vegetable", "Grain"],
    reservedCount: 0,
    occupancy: resources.length,
    slots,
  };
}

function footprint(
  x: number,
  y: number,
  w: number,
  h: number,
): readonly { readonly x: number; readonly y: number }[] {
  const tiles: { x: number; y: number }[] = [];
  for (let offsetY = 0; offsetY < h; offsetY += 1) {
    for (let offsetX = 0; offsetX < w; offsetX += 1) tiles.push({ x: x + offsetX, y: y + offsetY });
  }
  return tiles;
}
