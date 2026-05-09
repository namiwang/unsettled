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
import type { Rng } from "../../../src/engine/rng";
import type { SnapshotState } from "../../../src/engine/snapshot";
import type { BuildingSnapshot } from "../../../src/runtime/buildings";
import {
  createFireState,
  FIRE_WIND_STABLE_TICKS,
} from "../../../src/runtime/disasters/fire";
import {
  createCostGrid,
  Terrain,
  TILE_FOREST,
  TILE_GRASS,
  TILE_SAND,
  TILE_WATER,
} from "../../../src/runtime/world";

const BASE_CONTENT: ContentBundle = {
  contentVersion: manifestJson.contentVersion,
  resources: resourcesJson as unknown as ResourceDef[],
  buildings: buildingsJson as unknown as BuildingDef[],
  professions: professionsJson as unknown as ProfessionDef[],
};

describe("fire disaster", () => {
  it("spreads deterministically across 8-way neighbors with stable wind", () => {
    const terrain = new Terrain({ width: 3, height: 3 }, new Uint8Array(9).fill(TILE_GRASS));
    const costGrid = createCostGrid(terrain);
    const fires = createFireState();
    fires.ignite({ tileX: 1, tileY: 1, tick: 0, intensity: 6, cause: "lightning" });

    const result = fires.update({
      tick: 1,
      rng: alwaysSpreadRng(),
      terrain,
      costGrid,
      nodes: emptyNodes(),
      buildings: emptyBuildings(),
    });

    expect(result.spread).toHaveLength(1);
    expect(fires.getAtTile(2, 2)?.cause).toBe("spread");
    expect(fires.snapshot().wind.stableUntilTick).toBe(1 + FIRE_WIND_STABLE_TICKS);
  });

  it("replays fire spread with byte-equal snapshots for the same seed", () => {
    const first = runSpreadReplay(202503n);
    const second = runSpreadReplay(202503n);

    expect(first.fires.length).toBeGreaterThan(1);
    expect(first.fires).toEqual(second.fires);
    expect(Array.from(first.bytes)).toEqual(Array.from(second.bytes));
  });

  it("assigns bucket brigade jobs that reduce intensity and leave recoverable building damage", () => {
    const sim = createSim({
      contentBundle: BASE_CONTENT,
      autonomousJobs: true,
      defaultStockpile: false,
      snapshot: brigadeSnapshot(3),
    });
    try {
      expect(
        sim.commandIgniteFire({ tileX: 6, tileY: 6, intensity: 6, cause: "hearth" }),
      ).toBe(true);

      runUntil(sim, () => sim.getFires().length === 0, 220);

      const cottage = sim.getBuilding(1);
      expect(cottage).not.toBeNull();
      expect(cottage?.progress).toBeLessThan(100);
      expect(cottage?.progress).toBeGreaterThan(0);
      expect(sim.getJobs().some((job) => job.kind === "bucketBrigade" && job.status === "done"))
        .toBe(true);
      expect(sim.getNotifications().some((event) => event.message.includes("is burning"))).toBe(
        true,
      );
    } finally {
      sim.dispose();
    }
  });

  it("burns tree tiles out and can destroy unattended buildings", () => {
    const tree = createSim({
      contentBundle: BASE_CONTENT,
      citizenCount: 0,
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: treeSnapshot(),
    });
    try {
      expect(tree.commandIgniteFire({ tileX: 5, tileY: 5, intensity: 5, cause: "lightning" })).toBe(
        true,
      );
      tree.tickOnce();
      expect(tree.getResourceNodeAtTile(5, 5)).toBeNull();
      expect(tree.getWorld().terrain.get(5, 5)).toBe(TILE_GRASS);
    } finally {
      tree.dispose();
    }

    const building = createSim({
      contentBundle: BASE_CONTENT,
      citizenCount: 0,
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: brigadeSnapshot(0),
    });
    try {
      expect(
        building.commandIgniteFire({ tileX: 6, tileY: 6, intensity: 10, cause: "test" }),
      ).toBe(true);
      runUntil(building, () => building.getBuilding(1) === null, 220);
      expect(building.getNotifications().some((event) => event.message.includes("lost to fire")))
        .toBe(true);
    } finally {
      building.dispose();
    }
  });
});

function runSpreadReplay(seed: bigint): { readonly fires: ReturnType<Sim["getFires"]>; readonly bytes: Uint8Array } {
  const sim = createSim({
    seed,
    contentBundle: BASE_CONTENT,
    citizenCount: 0,
    autonomousJobs: false,
    defaultStockpile: false,
    snapshot: forestPatchSnapshot(seed),
  });
  try {
    expect(sim.commandIgniteFire({ tileX: 5, tileY: 5, intensity: 8, cause: "lightning" })).toBe(
      true,
    );
    runTicks(sim, 48);
    return { fires: sim.getFires(), bytes: sim.takeSnapshot().bytes };
  } finally {
    sim.dispose();
  }
}

function forestPatchSnapshot(seed: bigint): SnapshotState {
  const snapshot = baseSnapshot({ seed, width: 12, height: 12, citizenCount: 0 });
  const terrain = new Uint8Array(12 * 12).fill(TILE_GRASS);
  const resourceNodes = [];
  let id = 1;
  for (let tileY = 4; tileY <= 6; tileY += 1) {
    for (let tileX = 4; tileX <= 6; tileX += 1) {
      terrain[tileY * 12 + tileX] = TILE_FOREST;
      resourceNodes.push(treeNode(id, tileX, tileY));
      id += 1;
    }
  }
  return {
    ...snapshot,
    terrain,
    runtime: {
      ...snapshot.runtime,
      resourceNodes,
      fishStocks: [],
      looseItems: [],
      stockpiles: [],
      buildings: [],
      jobs: [],
      reservations: [],
      notifications: [],
    },
  };
}

function treeSnapshot(): SnapshotState {
  const snapshot = baseSnapshot({ seed: 404n, width: 12, height: 12, citizenCount: 0 });
  const terrain = new Uint8Array(12 * 12).fill(TILE_GRASS);
  terrain[5 * 12 + 5] = TILE_FOREST;
  return {
    ...snapshot,
    terrain,
    runtime: {
      ...snapshot.runtime,
      resourceNodes: [treeNode(1, 5, 5)],
      fishStocks: [],
      looseItems: [],
      stockpiles: [],
      buildings: [],
      jobs: [],
      reservations: [],
      notifications: [],
    },
  };
}

function brigadeSnapshot(citizenCount: number): SnapshotState {
  const snapshot = baseSnapshot({ seed: 303n, width: 12, height: 12, citizenCount });
  const terrain = new Uint8Array(12 * 12).fill(TILE_SAND);
  terrain[6 * 12 + 2] = TILE_WATER;
  return {
    ...snapshot,
    terrain,
    citizens: snapshot.citizens.map((citizen, index) => ({
      ...citizen,
      tileX: 4,
      tileY: 5 + index,
      prevTileX: 4,
      prevTileY: 5 + index,
      targetTileX: 4,
      targetTileY: 5 + index,
    })),
    runtime: {
      ...snapshot.runtime,
      resourceNodes: [],
      fishStocks: [],
      looseItems: [],
      stockpiles: [],
      buildings: [builtCottage()],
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
  readonly citizenCount: number;
}): SnapshotState {
  const sim = createSim({
    seed: options.seed,
    width: options.width,
    height: options.height,
    citizenCount: options.citizenCount,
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

function treeNode(id: number, tileX: number, tileY: number) {
  return {
    id,
    kind: "tree" as const,
    tileX,
    tileY,
    hits: 1,
    maxHits: 1,
    dropResource: "resource.log",
    dropCount: 1,
    createdTick: 0,
    matureTick: null,
  };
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

function alwaysSpreadRng(): Rng {
  let draws = 0;
  return {
    nextFloat01() {
      draws += 1;
      return 0;
    },
    nextU32() {
      draws += 1;
      return 0;
    },
    range(_min: number, max: number) {
      draws += 1;
      return max;
    },
    pick<T>(arr: readonly T[]) {
      draws += 1;
      return arr[arr.length - 1] as T;
    },
    chance() {
      draws += 1;
      return true;
    },
    drawCount() {
      return draws;
    },
    advance(count: number) {
      draws += Math.max(0, Math.trunc(count));
    },
  };
}

function emptyNodes() {
  return {
    getAtTile: () => null,
    remove: () => null,
  };
}

function emptyBuildings() {
  return {
    getAtTile: () => null,
    damageByFire: () => null,
    setStatus: () => undefined,
  };
}
