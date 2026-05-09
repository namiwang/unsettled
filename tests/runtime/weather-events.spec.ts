import { describe, expect, it } from "vitest";

import buildingsJson from "../../content/base/buildings.json";
import manifestJson from "../../content/base/manifest.json";
import professionsJson from "../../content/base/professions.json";
import resourcesJson from "../../content/base/resources.json";
import type {
  BuildingDef,
  ContentBundle,
  ProfessionDef,
  ResourceDef,
} from "../../src/engine/content/schema";
import { createSim, type Sim } from "../../src/engine/ecs";
import type { SnapshotState } from "../../src/engine/snapshot";
import type { BuildingSnapshot } from "../../src/runtime/buildings";
import { TICKS_PER_DAY, TICKS_PER_MONTH } from "../../src/runtime/calendar";
import {
  createWeatherEventState,
  rollSeasonWeatherEventForSeed,
  type WeatherEventKind,
  weatherEventsStatusText,
  type WeatherStateSnapshot,
} from "../../src/runtime/calendar/weather-events";
import { RESOURCE_FISH, RESOURCE_GRAIN } from "../../src/runtime/resources";
import { BUILDING_CROP_FIELD, BUILDING_FISHER } from "../../src/runtime/survival";
import { TILE_GRASS, TILE_WATER } from "../../src/runtime/world";

const BASE_CONTENT: ContentBundle = {
  contentVersion: manifestJson.contentVersion,
  resources: resourcesJson as unknown as ResourceDef[],
  buildings: buildingsJson as unknown as BuildingDef[],
  professions: professionsJson as unknown as ProfessionDef[],
};

describe("weather events", () => {
  it("activates scheduled storm, drought, and hail effects", () => {
    const storm = createWeatherEventState(seasonRolledWeather());
    storm.scheduleEvent("storm", 0);
    storm.update({ tick: 0, rollSeasonalEvents: false });
    expect(storm.getActiveEvents(0).map((event) => event.kind)).toEqual(["storm"]);
    expect(storm.isFishingBlocked(0)).toBe(true);

    const drought = createWeatherEventState(seasonRolledWeather());
    drought.scheduleEvent("drought", 0);
    drought.update({ tick: 0, rollSeasonalEvents: false });
    expect(drought.temperatureModifierC(0)).toBe(5);
    expect(drought.cropYieldModifier(1, 0)).toBe(0.5);

    const hail = createWeatherEventState(seasonRolledWeather());
    hail.scheduleEvent("hail", 0);
    hail.update({
      tick: 0,
      cropBuildings: [builtCropField({ cropPhase: "growing" }), builtCropField({ id: 2 })],
      rollSeasonalEvents: false,
    });
    expect(hail.getActiveEvents(0).map((event) => event.kind)).toEqual(["hail"]);
    expect(hail.cropYieldModifier(1, 0)).toBe(0.8);
    expect(hail.cropYieldModifier(2, 0)).toBe(1);
  });

  it("rolls seasonal weather deterministically from the sim seed stream", () => {
    expect(rollFourSeasons(42n)).toEqual(rollFourSeasons(42n));
    expect(rollFourSeasons(99n)).toEqual(rollFourSeasons(99n));
    expect(rollSeasonWeatherEventForSeed(0n, 4, "Spring")).toBe("drought");
    const demoWeather = createWeatherEventState();
    const yearTwoSpring = TICKS_PER_MONTH * 12 + 1;
    demoWeather.update({ tick: yearTwoSpring, rollSeed: 0n });
    expect(demoWeather.getActiveEvents(yearTwoSpring).map((event) => event.kind)).toEqual([
      "drought",
    ]);
  });

  it("blocks fisher work during an active storm", () => {
    const sim = createSim({
      contentBundle: BASE_CONTENT,
      autonomousJobs: true,
      defaultStockpile: false,
      snapshot: fisherSnapshot(activeWeather("storm")),
    });
    try {
      expect(sim.getActiveWeatherEvents().map((event) => event.kind)).toEqual(["storm"]);
      expect(sim.getWeatherStatus()).toBe("Storm 3d");
      expect(sim.commandSetProfessionQuota("profession.fisher", 1)).toBe(true);

      runTicks(sim, 80);

      expect(fishCount(sim)).toBe(0);
      expect(
        sim.getJobs().some((job) => job.kind === "workplaceWork" && job.recipe === "fisher"),
      ).toBe(false);
      expect(sim.getBuildings().find((building) => building.defId === BUILDING_FISHER)?.status)
        .toBe("storm: fishing halted");
    } finally {
      sim.dispose();
    }
  });

  it("halves crop yield during drought and keeps the warm event visible in status", () => {
    const baseline = harvestGrain();
    const drought = harvestGrain(activeWeather("drought"));

    expect(drought.grain).toBe(Math.floor(baseline.grain * 0.5));
    expect(drought.temperatureC - baseline.temperatureC).toBe(5);
    expect(drought.status).toBe("Drought 84d");
  });

  it("applies hail damage to standing crop fields", () => {
    const baseline = harvestGrain();
    const hail = harvestGrain({
      ...activeWeather("hail"),
      cropDamage: [{ buildingId: 1, yieldPercent: 80 }],
    });

    expect(hail.grain).toBe(Math.floor(baseline.grain * 0.8));
    expect(hail.status).toBe("Hail 1d");
  });
});

function rollFourSeasons(seed: bigint): WeatherStateSnapshot {
  const weather = createWeatherEventState();
  for (const tick of [
    TICKS_PER_MONTH * 12 + 1,
    TICKS_PER_MONTH * 15,
    TICKS_PER_MONTH * 18,
    TICKS_PER_MONTH * 21,
  ]) {
    weather.update({ tick, rollSeed: seed });
  }
  return weather.snapshot();
}

function harvestGrain(weather: WeatherStateSnapshot = seasonRolledWeather()): {
  readonly grain: number;
  readonly temperatureC: number;
  readonly status: string | null;
} {
  const sim = createSim({
    contentBundle: BASE_CONTENT,
    autonomousJobs: true,
    defaultStockpile: false,
    snapshot: cropSnapshot(weather),
  });
  try {
    expect(sim.commandSetProfessionQuota("profession.farmer", 1)).toBe(true);
    const startingStatus = weatherEventsStatusText(sim.getActiveWeatherEvents(), sim.getTick());
    const startingTemperature = sim.getEnvironment().temperatureC;
    runUntil(sim, () => grainCount(sim) > 0, 400);
    return {
      grain: grainCount(sim),
      temperatureC: startingTemperature,
      status: startingStatus,
    };
  } finally {
    sim.dispose();
  }
}

function activeWeather(kind: WeatherEventKind): WeatherStateSnapshot {
  const endTick =
    kind === "drought"
      ? TICKS_PER_MONTH * 3
      : kind === "storm"
        ? TICKS_PER_DAY * 3
        : TICKS_PER_DAY;
  return {
    scheduler: [],
    activeEvents: [{ id: 1, kind, startTick: 0, endTick, seasonKey: 0 }],
    cropDamage: [],
    lastRolledSeasonKey: 0,
  };
}

function seasonRolledWeather(): WeatherStateSnapshot {
  return {
    scheduler: [],
    activeEvents: [],
    cropDamage: [],
    lastRolledSeasonKey: 0,
  };
}

function fisherSnapshot(weather: WeatherStateSnapshot): SnapshotState {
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
        weather,
      },
    };
  } finally {
    base.dispose();
  }
}

function cropSnapshot(weather: WeatherStateSnapshot): SnapshotState {
  const width = 16;
  const height = 16;
  const base = createSim({
    seed: 616n,
    width,
    height,
    citizenCount: 1,
    contentBundle: BASE_CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  try {
    const terrain = new Uint8Array(width * height).fill(TILE_GRASS);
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
        buildings: [builtCropField({ cropPhase: "harvestable" })],
        jobs: [],
        reservations: [],
        weather,
      },
    };
  } finally {
    base.dispose();
  }
}

function builtFisher(): BuildingSnapshot {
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

function builtCropField(
  overrides: Partial<Pick<BuildingSnapshot, "id" | "cropPhase">> = {},
): BuildingSnapshot {
  return {
    id: overrides.id ?? 1,
    defId: BUILDING_CROP_FIELD,
    name: "Crop Field",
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
    workerCapacity: 4,
    assignedWorkers: 1,
    internalInventory: [],
    internalCapacity: 200,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 0,
    cropPhase: overrides.cropPhase ?? "fallow",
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
  return countBuildingResource(sim, RESOURCE_FISH);
}

function grainCount(sim: Sim): number {
  return countBuildingResource(sim, RESOURCE_GRAIN);
}

function countBuildingResource(sim: Sim, resourceId: string): number {
  return sim.getBuildings().reduce((total, building) => {
    return (
      total +
      building.internalInventory.reduce(
        (sum, line) => sum + (line.resourceId === resourceId ? line.count : 0),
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
