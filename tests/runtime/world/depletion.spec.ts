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
import { TICKS_PER_MONTH } from "../../../src/runtime/calendar";
import { RESOURCE_FISH } from "../../../src/runtime/resources";
import { BUILDING_FISHER } from "../../../src/runtime/survival";
import {
  BIOME_CLIMATE_BAND_TEMPERATE,
  BiomeMap,
  createFishStockMap,
  createResourceNodeRegistry,
  createWorld,
  NATURAL_TREE_REGROWTH_INTERVAL_TICKS,
  runNaturalTreeRegrowth,
  Terrain,
  TILE_FOREST,
  TILE_GRASS,
  TILE_WATER,
  TREE_SAPLING_MATURE_TICKS,
  treeRegrowthStatus,
} from "../../../src/runtime/world";

const BASE_CONTENT: ContentBundle = {
  contentVersion: manifestJson.contentVersion,
  resources: resourcesJson as unknown as ResourceDef[],
  buildings: buildingsJson as unknown as BuildingDef[],
  professions: professionsJson as unknown as ProfessionDef[],
};

describe("depletion and regrowth", () => {
  it("depletes an over-cut forest and regrows one sapling on the 14-day window", () => {
    const terrain = new Terrain({ width: 3, height: 3 }, new Uint8Array(9).fill(TILE_FOREST));
    const world = createWorld({ seed: 21n, width: 3, height: 3, terrainCells: terrain.cells });
    const nodes = createResourceNodeRegistry(world);
    for (const tree of nodes.byKind("tree")) nodes.remove(tree.id);

    expect(nodes.countByKind("tree")).toBe(0);
    expect(nodes.countByKind("sapling")).toBe(0);

    const sapling = runNaturalTreeRegrowth({
      terrain,
      biome: temperateBiome(3, 3),
      nodes,
      tick: NATURAL_TREE_REGROWTH_INTERVAL_TICKS,
    });

    expect(sapling).toMatchObject({
      kind: "sapling",
      matureTick: NATURAL_TREE_REGROWTH_INTERVAL_TICKS + TREE_SAPLING_MATURE_TICKS,
    });
    expect(nodes.countByKind("sapling")).toBe(1);
    expect(nodes.matureSaplings(sapling!.matureTick!)).toBe(1);
    expect(nodes.countByKind("tree")).toBe(1);
  });

  it("reports the grass and forest regrowth window from biome conditions", () => {
    const terrain = new Terrain({ width: 2, height: 1 }, new Uint8Array([TILE_FOREST, TILE_GRASS]));
    const status = treeRegrowthStatus({
      terrain,
      biome: temperateBiome(2, 1),
      tileX: 1,
      tileY: 0,
      tick: 0,
    });

    expect(status).toMatchObject({
      eligible: true,
      daysUntilWindow: 14,
      fertility: 6,
      climate: "temperate",
    });
  });

  it("discovers water clusters, depletes fish stock, and recovers monthly", () => {
    const terrain = new Terrain(
      { width: 5, height: 3 },
      new Uint8Array([
        TILE_WATER,
        TILE_WATER,
        TILE_GRASS,
        TILE_GRASS,
        TILE_GRASS,
        TILE_GRASS,
        TILE_GRASS,
        TILE_GRASS,
        TILE_GRASS,
        TILE_GRASS,
        TILE_GRASS,
        TILE_GRASS,
        TILE_GRASS,
        TILE_GRASS,
        TILE_WATER,
      ]),
    );
    const fishStocks = createFishStockMap(terrain);

    expect(fishStocks.all()).toHaveLength(2);
    expect(fishStocks.getAtTile(0, 0)).toMatchObject({ id: 1, stock: 100, tileCount: 2 });
    expect(fishStocks.getAtTile(4, 2)).toMatchObject({ id: 2, stock: 100, tileCount: 1 });

    expect(fishStocks.depleteAtTile(1, 0, 12)).toBe(12);
    expect(fishStocks.getAtTile(0, 0)?.stock).toBe(88);
    expect(fishStocks.getAtTile(4, 2)?.stock).toBe(100);
    expect(fishStocks.recoverMonthly()).toBe(1);
    expect(fishStocks.getAtTile(0, 0)?.stock).toBe(89);
  });

  it("fisher work depletes an adjacent lake and a six-month pause recovers stock", () => {
    const sim = createSim({
      contentBundle: BASE_CONTENT,
      autonomousJobs: true,
      defaultStockpile: false,
      snapshot: fisherSnapshot(),
    });
    try {
      const waterTile = { x: 5, y: 6 };
      expect(sim.getWorld().fishStocks.getAtTile(waterTile.x, waterTile.y)?.stock).toBe(100);
      expect(sim.commandSetProfessionQuota("profession.fisher", 1)).toBe(true);

      runUntil(
        sim,
        () =>
          fishCount(sim) > 0 &&
          (sim.getWorld().fishStocks.getAtTile(waterTile.x, waterTile.y)?.stock ?? 100) < 100,
        1_000,
      );
      const depletedStock =
        sim.getWorld().fishStocks.getAtTile(waterTile.x, waterTile.y)?.stock ?? 0;
      expect(depletedStock).toBeLessThan(100);

      const fisher = sim.getBuildings().find((building) => building.defId === BUILDING_FISHER);
      expect(fisher).toBeDefined();
      expect(sim.commandSetBuildingWorkers(fisher!.id, 0)).toBe(true);

      runTicks(sim, TICKS_PER_MONTH * 6);
      expect(sim.getWorld().fishStocks.getAtTile(waterTile.x, waterTile.y)?.stock).toBe(
        Math.min(100, depletedStock + 6),
      );
    } finally {
      sim.dispose();
    }
  });
});

function temperateBiome(width: number, height: number): BiomeMap {
  const length = width * height;
  return new BiomeMap(
    { width, height },
    {
      climateBands: new Uint8Array(length).fill(BIOME_CLIMATE_BAND_TEMPERATE),
      fertility: new Uint8Array(length).fill(6),
      fauna: new Uint8Array(length).fill(5),
    },
  );
}

function fisherSnapshot(): SnapshotState {
  const width = 16;
  const height = 16;
  const base = createSim({
    seed: 515n,
    width,
    height,
    citizenCount: 1,
    contentBundle: BASE_CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  try {
    const terrain = new Uint8Array(width * height).fill(TILE_GRASS);
    terrain[6 * width + 5] = TILE_WATER;
    terrain[7 * width + 5] = TILE_WATER;
    const state = base.takeSnapshot().state;
    const citizen = state.citizens[0]!;
    return {
      ...state,
      terrain,
      citizens: [
        {
          ...citizen,
          tileX: 6,
          tileY: 5,
          prevTileX: 6,
          prevTileY: 5,
          targetTileX: 6,
          targetTileY: 5,
        },
      ],
      runtime: {
        ...state.runtime,
        resourceNodes: [],
        fishStocks: [],
        looseItems: [],
        stockpiles: [],
        buildings: [builtFisher()],
        jobs: [],
        reservations: [],
      },
    };
  } finally {
    base.dispose();
  }
}

function builtFisher(): SnapshotState["runtime"]["buildings"][number] {
  return {
    id: 1,
    defId: BUILDING_FISHER,
    name: "Fisher Pier",
    x: 6,
    y: 6,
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
    assignedWorkers: 1,
    internalInventory: [],
    internalCapacity: 125,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 0,
    cropPhase: null,
    radius: 0,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: 6,
    deliveryTileY: 5,
    footprintTiles: [
      { x: 6, y: 6 },
      { x: 7, y: 6 },
      { x: 6, y: 7 },
      { x: 7, y: 7 },
    ],
    buildCost: [],
    reservations: [],
  };
}

function fishCount(sim: Sim): number {
  return sim.getBuildings().reduce((total, building) => {
    return (
      total +
      building.internalInventory.reduce(
        (sum, line) => sum + (line.resourceId === RESOURCE_FISH ? line.count : 0),
        0,
      )
    );
  }, 0);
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
