import { describe, expect, it } from "vitest";

import type {
  BuildingDef,
  ContentBundle,
  RawMaterialFlag,
  ResourceDef,
} from "../../../src/engine/content/schema";
import { createSim, type Sim } from "../../../src/engine/ecs";
import { loadSnapshot } from "../../../src/engine/snapshot";
import { TICKS_PER_DAY, TICKS_PER_MONTH } from "../../../src/runtime/calendar";
import { RESOURCE_FIREWOOD, RESOURCE_GRAIN, RESOURCE_LOG } from "../../../src/runtime/resources";
import { BUILDING_FISHER } from "../../../src/runtime/survival";
import { firstTickBelowTemperatureC, TILE_WATER } from "../../../src/runtime/world";

const CONTENT_VERSION = "0.9.9";
const CONTENT: ContentBundle = {
  contentVersion: CONTENT_VERSION,
  resources: [
    resource("resource.log", "Log", ["Wood", "Construction"]),
    resource("resource.berry", "Berry", ["Edible", "Fruit"]),
    resource("resource.firewood", "Firewood", ["Fuel", "WoodFuel"]),
    resource("resource.fish", "Fish", ["Edible", "Protein"]),
    resource("resource.grain", "Grain", ["Edible", "Grain"]),
  ],
  buildings: [
    building("building.cottage", "Cottage", 2, 2, ["housing"], { capacity: 4, storage: 10 }),
    building("building.woodcutter", "Woodcutter", 2, 2, ["workplace", "woodcutter"], {
      workers: 1,
      storage: 16,
    }),
    building("building.forager", "Forager", 2, 2, ["workplace", "forager"], {
      workers: 1,
      storage: 16,
    }),
    building(
      "building.fisher",
      "Fisher",
      2,
      2,
      ["workplace", "fisher", "requires-water-adjacent"],
      { workers: 1, storage: 16 },
    ),
    building("building.forester", "Forester", 2, 2, ["workplace", "forester"], {
      workers: 1,
      storage: 4,
    }),
    building("building.crop_field", "Crop Field", 4, 4, ["workplace", "crop-field"], {
      workers: 1,
      storage: 120,
    }),
    building("building.granary", "Granary", 3, 3, ["storage", "granary"], { storage: 200 }),
  ],
  professions: [],
};

describe("survival prototype", () => {
  it("runs woodcutter logistics and produces firewood deterministically", () => {
    const first = runWoodcutterScenario();
    const second = runWoodcutterScenario();

    expect(second.snapshotBytes).toEqual(first.snapshotBytes);
    expect(first.firewood).toBeGreaterThan(0);
    expect(first.doneWork).toBeGreaterThan(0);
  });

  it("pauses production at resource caps and resumes below the cap", () => {
    const sim = createSurvivalSim();
    try {
      createStarterStockpile(sim);
      stockLogs(sim, 2);
      placeBuilding(sim, "building.woodcutter");
      expect(sim.commandSetResourceLimit(RESOURCE_FIREWOOD, 0)).toBe(true);
      runTicks(sim, 120);
      const capped = sim
        .getBuildings()
        .find((building) => building.defId === "building.woodcutter");
      expect(capped?.status).toBe("at limit: firewood");
      expect(resourceCount(sim, RESOURCE_FIREWOOD)).toBe(0);

      expect(sim.commandSetResourceLimit(RESOURCE_FIREWOOD, null)).toBe(true);
      runUntil(sim, () => resourceCount(sim, RESOURCE_FIREWOOD) > 0, 2_000);
      expect(resourceCount(sim, RESOURCE_FIREWOOD)).toBeGreaterThan(0);
    } finally {
      sim.dispose();
    }
  });

  it("enforces fisher water adjacency and produces food near water", () => {
    const sim = createSurvivalSim();
    try {
      const drySite = findSite(sim, "building.woodcutter", (x, y) => !hasAdjacentWater(sim, x, y));
      expect(
        sim.validateBuildingPlacement({
          defId: BUILDING_FISHER,
          x: drySite.x,
          y: drySite.y,
          rotation: 0,
        }).ok,
      ).toBe(false);
      sim.getWorld().terrain.set(drySite.x - 1, drySite.y, TILE_WATER);

      expect(
        sim.commandPlaceBuilding({
          defId: BUILDING_FISHER,
          x: drySite.x,
          y: drySite.y,
          rotation: 0,
        }),
      ).toBe(true);
      runUntil(sim, () => resourceCount(sim, "resource.fish") > 0, 1_500);
      expect(resourceCount(sim, "resource.fish")).toBeGreaterThan(0);
    } finally {
      sim.dispose();
    }
  });

  it("gathers forage, plants saplings, matures trees, and harvests crop fields", () => {
    const ecology = createSurvivalSim();
    try {
      placeBuilding(ecology, "building.forager");
      placeBuilding(ecology, "building.forester");

      runUntil(ecology, () => resourceCount(ecology, "resource.berry") > 0, 2_500);
      runUntil(
        ecology,
        () => ecology.getResourceNodes().some((node) => node.kind === "sapling"),
        2_500,
      );
      const sapling = ecology.getResourceNodes().find((node) => node.kind === "sapling");
      expect(sapling?.matureTick).not.toBeNull();
      const treeCount = ecology.getResourceNodes().filter((node) => node.kind === "tree").length;
      const matured = restoreAtTick(ecology, sapling!.matureTick! - 1);
      try {
        matured.tickOnce();
        expect(
          matured.getResourceNodes().filter((node) => node.kind === "tree").length,
        ).toBeGreaterThan(treeCount);
      } finally {
        matured.dispose();
      }
    } finally {
      ecology.dispose();
    }

    const crop = createSurvivalSim();
    try {
      placeBuilding(crop, "building.crop_field");
      const autumn = restoreAtTick(crop, TICKS_PER_MONTH * 7 - 1);
      try {
        autumn.tickOnce();
        runUntil(autumn, () => resourceCount(autumn, RESOURCE_GRAIN) > 0, 1_500);
        expect(resourceCount(autumn, RESOURCE_GRAIN)).toBeGreaterThan(0);
      } finally {
        autumn.dispose();
      }
    } finally {
      crop.dispose();
    }
  });

  it("persists warning snoozes and resumes survival state with parity", () => {
    const source = createSurvivalSim({ defaultStockpile: false });
    try {
      runTicks(source, TICKS_PER_DAY);
      expect(source.getWarnings().some((warning) => warning.warningKind === "low-food")).toBe(true);
      expect(source.commandSnoozeWarning("low-food")).toBe(true);
      const snapshot = source.takeSnapshot();
      const continuous = createSim({
        contentBundle: CONTENT,
        snapshot: loadSnapshot(snapshot.bytes),
        autonomousJobs: true,
        defaultStockpile: false,
      });
      const restored = createSim({
        contentBundle: CONTENT,
        snapshot: loadSnapshot(snapshot.bytes),
        autonomousJobs: true,
        defaultStockpile: false,
      });
      try {
        runTicks(continuous, 400);
        runTicks(restored, 400);
        expect(
          restored.getWarnings().filter((warning) => warning.warningKind === "low-food"),
        ).toHaveLength(1);
        expect(Array.from(restored.takeSnapshot().bytes)).toEqual(
          Array.from(continuous.takeSnapshot().bytes),
        );
      } finally {
        continuous.dispose();
        restored.dispose();
      }
    } finally {
      source.dispose();
    }
  });

  it("expires warning snoozes after thirty in-game days", () => {
    const sim = createSurvivalSim({ defaultStockpile: false });
    try {
      runTicks(sim, TICKS_PER_DAY);
      expect(
        sim.getWarnings().filter((warning) => warning.warningKind === "low-food"),
      ).toHaveLength(1);
      expect(sim.commandSnoozeWarning("low-food")).toBe(true);
      runTicks(sim, TICKS_PER_DAY * 29);
      expect(
        sim.getWarnings().filter((warning) => warning.warningKind === "low-food"),
      ).toHaveLength(1);
      runTicks(sim, TICKS_PER_DAY);
      expect(
        sim.getWarnings().filter((warning) => warning.warningKind === "low-food"),
      ).toHaveLength(2);
    } finally {
      sim.dispose();
    }
  });

  it("emits explicit no-fuel warnings for empty homes in freezing weather", () => {
    const setup = createSurvivalSim({ defaultStockpile: false });
    try {
      placeBuilding(setup, "building.cottage");
      const firstColdTick = firstTickBelowTemperatureC(0) ?? TICKS_PER_MONTH * 9;
      const warningTick = Math.ceil(firstColdTick / TICKS_PER_DAY) * TICKS_PER_DAY;
      const winter = restoreAtTick(setup, warningTick - 1);
      try {
        winter.tickOnce();
        expect(winter.getWarnings().some((warning) => warning.warningKind === "no-fuel")).toBe(
          true,
        );
      } finally {
        winter.dispose();
      }
    } finally {
      setup.dispose();
    }
  });

  it("does not classify the first freezing temperature event as a low-fuel warning in empty sims", () => {
    const setup = createSurvivalSim({ citizenCount: 0, defaultStockpile: false });
    try {
      const firstColdTick = firstTickBelowTemperatureC(0) ?? TICKS_PER_MONTH * 9;
      const winter = restoreAtTick(setup, firstColdTick - 1);
      try {
        winter.tickOnce();
        expect(winter.getNotifications().some((notification) => notification.kind === "cold")).toBe(
          true,
        );
        expect(winter.getWarnings().some((warning) => warning.warningKind === "low-fuel")).toBe(
          false,
        );
      } finally {
        winter.dispose();
      }
    } finally {
      setup.dispose();
    }
  });

  it("attaches source references to daily survival warnings", () => {
    const setup = createSurvivalSim({ defaultStockpile: false });
    try {
      placeBuilding(setup, "building.cottage");
      const firstColdTick = firstTickBelowTemperatureC(0) ?? TICKS_PER_MONTH * 9;
      const warningTick = Math.ceil(firstColdTick / TICKS_PER_DAY) * TICKS_PER_DAY;
      const winter = restoreAtTick(setup, warningTick - 1);
      try {
        winter.tickOnce();
        const lowFood = winter.getWarnings().find((warning) => warning.warningKind === "low-food");
        const noFuel = winter.getWarnings().find((warning) => warning.warningKind === "no-fuel");
        const homeless = winter.getWarnings().find((warning) => warning.warningKind === "homeless");

        expect(lowFood?.citizenId).not.toBeNull();
        expect(noFuel?.buildingId).not.toBeNull();
        expect(noFuel?.tileX).not.toBeNull();
        expect(noFuel?.tileY).not.toBeNull();
        expect(homeless?.citizenId).not.toBeNull();
      } finally {
        winter.dispose();
      }
    } finally {
      setup.dispose();
    }
  });
});

function runWoodcutterScenario(): {
  readonly snapshotBytes: readonly number[];
  readonly firewood: number;
  readonly doneWork: number;
} {
  const sim = createSurvivalSim();
  try {
    createStarterStockpile(sim);
    stockLogs(sim, 2);
    placeBuilding(sim, "building.woodcutter");
    runUntil(sim, () => resourceCount(sim, RESOURCE_FIREWOOD) > 0, 4_000);
    runTicks(sim, 300);
    return {
      snapshotBytes: Array.from(sim.takeSnapshot().bytes),
      firewood: resourceCount(sim, RESOURCE_FIREWOOD),
      doneWork: sim.getJobs().filter((job) => job.kind === "workplaceWork" && job.status === "done")
        .length,
    };
  } finally {
    sim.dispose();
  }
}

function restoreAtTick(sim: Sim, tick: number): Sim {
  const snapshot = sim.takeSnapshot().state;
  return createSim({
    contentBundle: CONTENT,
    autonomousJobs: true,
    defaultStockpile: false,
    snapshot: {
      ...snapshot,
      tick,
      runtime: {
        ...snapshot.runtime,
        calendar: null,
        environment: null,
      },
    },
  });
}

function createSurvivalSim(
  options: { readonly defaultStockpile?: boolean; readonly citizenCount?: number } = {},
): Sim {
  return createSim({
    seed: 11n,
    width: 48,
    height: 48,
    citizenCount: options.citizenCount ?? 5,
    contentBundle: CONTENT,
    autonomousJobs: true,
    defaultStockpile: options.defaultStockpile ?? true,
  });
}

function createStarterStockpile(sim: Sim): void {
  const citizen = sim.getCitizens()[0];
  expect(citizen).toBeDefined();
  expect(
    sim.commandCreateStockpile({ x: citizen!.tileX + 2, y: citizen!.tileY + 2, w: 4, h: 4 }),
  ).toBe(true);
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
          distance(right.tileX, right.tileY, citizen!.tileX, citizen!.tileY) || left.id - right.id,
    )
    .slice(0, count);
  expect(trees.length).toBe(count);
  for (const tree of trees) expect(sim.commandEnqueueChop(tree.id)).toBe(true);
  runUntil(sim, () => resourceCount(sim, RESOURCE_LOG) >= count, 4_000);
}

function placeBuilding(sim: Sim, defId: string): void {
  const site = findSite(sim, defId, () => true);
  expect(sim.commandPlaceBuilding({ defId, x: site.x, y: site.y, rotation: 0 })).toBe(true);
}

function findSite(
  sim: Sim,
  defId: string,
  predicate: (x: number, y: number) => boolean,
): { readonly x: number; readonly y: number } {
  const citizen = sim.getCitizens()[0];
  expect(citizen).toBeDefined();
  for (let radius = 1; radius < 28; radius += 1) {
    for (let offsetY = -radius; offsetY <= radius; offsetY += 1) {
      for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
        if (Math.max(Math.abs(offsetX), Math.abs(offsetY)) !== radius) continue;
        const x = citizen!.tileX + offsetX;
        const y = citizen!.tileY + offsetY;
        if (!predicate(x, y)) continue;
        const validation = sim.validateBuildingPlacement({ defId, x, y, rotation: 0 });
        if (validation.ok) return { x, y };
      }
    }
  }
  throw new Error("no site found for " + defId);
}

function hasAdjacentWater(sim: Sim, x: number, y: number): boolean {
  const terrain = sim.getWorld().terrain;
  for (let tileY = y; tileY < y + 2; tileY += 1) {
    for (let tileX = x; tileX < x + 2; tileX += 1) {
      for (const adjacent of [
        { x: tileX - 1, y: tileY },
        { x: tileX + 1, y: tileY },
        { x: tileX, y: tileY - 1 },
        { x: tileX, y: tileY + 1 },
      ]) {
        if (
          adjacent.x < 0 ||
          adjacent.y < 0 ||
          adjacent.x >= terrain.width ||
          adjacent.y >= terrain.height
        )
          continue;
        if (terrain.get(adjacent.x, adjacent.y) === TILE_WATER) return true;
      }
    }
  }
  return false;
}

function resourceCount(sim: Sim, resourceId: string): number {
  const stockpileCount = sim.getStockpiles().reduce((total, zone) => {
    return (
      total +
      zone.slots.reduce((slotTotal, slot) => {
        return slot.resourceId === resourceId ? slotTotal + slot.count : slotTotal;
      }, 0)
    );
  }, 0);
  const buildingCount = sim.getBuildings().reduce((total, building) => {
    return (
      total +
      building.internalInventory.reduce(
        (sum, line) => sum + (line.resourceId === resourceId ? line.count : 0),
        0,
      )
    );
  }, 0);
  return stockpileCount + buildingCount;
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

function resource(id: string, name: string, flags: readonly RawMaterialFlag[]): ResourceDef {
  return {
    id,
    schemaVersion: 1,
    contentVersion: CONTENT_VERSION,
    name,
    flags: [...flags],
    subFlags: [],
    stackSize: 100,
    weight: 1,
  };
}

function building(
  id: string,
  name: string,
  w: number,
  h: number,
  tags: readonly string[],
  options: {
    readonly capacity?: number;
    readonly workers?: number;
    readonly storage?: number;
  } = {},
): BuildingDef {
  return {
    id,
    schemaVersion: 1,
    contentVersion: CONTENT_VERSION,
    name,
    footprint: { w, h, tiles: [], allowedTerrain: ["grass", "forest"] },
    build: { workRequired: 0, buildRequirement: [] },
    work: {
      default: options.workers ?? 0,
      min: 0,
      max: options.workers ?? 0,
      allowCountChange: true,
    },
    storage: {
      flags: ["Edible", "Fuel", "Wood", "Construction"],
      volumeLimit: options.storage ?? 0,
    },
    capacity: options.capacity ?? 0,
    depth: h,
    decorationOffsets: [],
    tags: [...tags],
  };
}

function distance(leftX: number, leftY: number, rightX: number, rightY: number): number {
  return Math.abs(leftX - rightX) + Math.abs(leftY - rightY);
}
