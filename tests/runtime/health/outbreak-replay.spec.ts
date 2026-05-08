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
import { HEALTH_UPDATE_TICKS, SICKNESS_DURATION_TICKS } from "../../../src/runtime/health";
import { RESOURCE_HERBS } from "../../../src/runtime/resources";
import { BUILDING_HEALER_HOUSE } from "../../../src/runtime/survival";
import { COST_GRASS, TILE_GRASS } from "../../../src/runtime/world";

const BASE_CONTENT: ContentBundle = {
  contentVersion: manifestJson.contentVersion,
  resources: resourcesJson as unknown as ResourceDef[],
  buildings: buildingsJson as unknown as BuildingDef[],
  professions: professionsJson as unknown as ProfessionDef[],
};

const OUTBREAK_SEED = 144n;
const OUTBREAK_RNG_DRAWS = 60;
const INITIAL_HERBS = 2;

interface OutbreakReplayResult {
  readonly snapshotBytes: readonly number[];
  readonly sicknessEvents: readonly { readonly citizenId: number | null; readonly tick: number }[];
  readonly treatedCitizenId: number | null;
  readonly treatedAt: number | null;
  readonly treatedDurationTicks: number | null;
  readonly initialHerbs: number;
  readonly remainingHerbs: number;
}

describe("Phase 4.4 outbreak replay", () => {
  it("is same-seed stable and proves sickness, herb treatment, and reduced duration", () => {
    const first = runOutbreakReplay();
    const second = runOutbreakReplay();

    expect(second.snapshotBytes).toEqual(first.snapshotBytes);
    expect(second.sicknessEvents).toEqual(first.sicknessEvents);
    expect(first.sicknessEvents.length).toBeGreaterThanOrEqual(1);
    expect(first.sicknessEvents[0]).toMatchObject({ citizenId: 2, tick: HEALTH_UPDATE_TICKS });
    expect(first.treatedCitizenId).toBe(2);
    expect(first.treatedAt).not.toBeNull();
    expect(first.remainingHerbs).toBeLessThan(first.initialHerbs);
    expect(first.treatedDurationTicks).not.toBeNull();
    expect(first.treatedDurationTicks).toBeLessThan(SICKNESS_DURATION_TICKS);
  }, 10_000);
});

function runOutbreakReplay(): OutbreakReplayResult {
  const sim = createSim({
    contentBundle: BASE_CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
    snapshot: outbreakSnapshot(),
  });
  try {
    expect(sim.commandSetProfessionQuota("profession.healer", 1)).toBe(true);
    const initialHerbs = stockpileCount(sim, RESOURCE_HERBS);

    runUntil(
      sim,
      () => sim.getNotifications().some((notification) => notification.kind === "sick"),
      HEALTH_UPDATE_TICKS + 10,
    );
    runUntil(sim, () => sim.getCitizens().some((citizen) => citizen.treatmentsReceived > 0), 2_000);

    const treated = sim.getCitizens().find((citizen) => citizen.treatmentsReceived > 0) ?? null;
    return {
      snapshotBytes: Array.from(sim.takeSnapshot().bytes),
      sicknessEvents: sim
        .getNotifications()
        .filter((notification) => notification.kind === "sick")
        .map((notification) => ({ citizenId: notification.citizenId, tick: notification.tick })),
      treatedCitizenId: treated?.id ?? null,
      treatedAt: treated?.treatedAt ?? null,
      treatedDurationTicks: treated?.sickDurationTicks ?? null,
      initialHerbs,
      remainingHerbs: stockpileCount(sim, RESOURCE_HERBS),
    };
  } finally {
    sim.dispose();
  }
}

function outbreakSnapshot(): SnapshotState {
  const base = createSim({
    seed: OUTBREAK_SEED,
    width: 32,
    height: 32,
    citizenCount: 5,
    contentBundle: BASE_CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  try {
    base.getWorld().terrain.cells.fill(TILE_GRASS);
    base.getWorld().costGrid.cells.fill(COST_GRASS);
    const state = base.takeSnapshot().state;
    const healer = state.citizens[0]!;
    const buildingX = healer.tileX + 3;
    const buildingY = healer.tileY;
    const stockpileX = healer.tileX;
    const stockpileY = healer.tileY + 2;
    return {
      ...state,
      runtime: {
        ...state.runtime,
        rngDraws: OUTBREAK_RNG_DRAWS,
        resourceNodes: [],
        looseItems: [],
        stockpiles: [healthStockpile(1, stockpileX, stockpileY, 2, 2, INITIAL_HERBS)],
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
        notifications: [],
        notificationSnoozes: [],
        citizenNeeds: state.runtime.citizenNeeds.map((needs) => ({
          ...needs,
          hunger: 25,
          cold: 20,
          health: 8,
          healthDrivers: [],
          sick: false,
          sickStart: null,
          sickDurationTicks: 0,
          treatedAt: null,
          treatmentsReceived: 0,
        })),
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