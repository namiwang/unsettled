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
import { TICKS_PER_DAY } from "../../../src/runtime/calendar";
import { QUARANTINE_AUTO_END_TICKS } from "../../../src/runtime/policies/quarantine";
import { TILE_GRASS } from "../../../src/runtime/world";

const BASE_CONTENT: ContentBundle = {
  contentVersion: manifestJson.contentVersion,
  resources: resourcesJson as unknown as ResourceDef[],
  buildings: buildingsJson as unknown as BuildingDef[],
  professions: professionsJson as unknown as ProfessionDef[],
};

describe("disease outbreak and quarantine", () => {
  it("triggers an outbreak and spreads faster without quarantine", () => {
    const withoutQuarantine = runOutbreakReplay({ quarantine: false });
    const withQuarantine = runOutbreakReplay({ quarantine: true });

    expect(withoutQuarantine.notifications.some((event) => event.kind === "outbreak")).toBe(true);
    expect(withoutQuarantine.sick).toBeGreaterThan(1);
    expect(withoutQuarantine.sick).toBeGreaterThan(withQuarantine.sick);
    expect(withQuarantine.homePositions).toBe(withQuarantine.population);
  });

  it("auto-ends quarantine after seven days with no new sickness", () => {
    const sim = createSim({
      seed: 404n,
      contentBundle: BASE_CONTENT,
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: outbreakSnapshot({ citizenCount: 1 }),
    });
    try {
      expect(sim.commandSetQuarantine(true)).toBe(true);
      expect(sim.commandTriggerOutbreak({ citizenId: 1 })).toBe(true);
      runTicks(sim, QUARANTINE_AUTO_END_TICKS);

      expect(sim.getQuarantineStatus().active).toBe(false);
      expect(sim.getQuarantineStatus().endedTick).toBe(QUARANTINE_AUTO_END_TICKS);
      expect(sim.getNotifications().some((event) => event.message.includes("no new sickness"))).toBe(
        true,
      );
    } finally {
      sim.dispose();
    }
  });

  it("cancels non-essential jobs under quarantine and sends citizens home", () => {
    const sim = createSim({
      seed: 505n,
      contentBundle: BASE_CONTENT,
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: claimedChopSnapshot(),
    });
    try {
      expect(sim.commandSetQuarantine(true)).toBe(true);
      sim.tickOnce();

      expect(sim.getJobs().find((job) => job.id === 1)?.status).toBe("failed");
      const citizen = sim.getCitizen(1);
      expect(citizen?.currentJobId).toBeNull();
      expect(citizen?.targetTileX).toBe(2);
      expect(citizen?.targetTileY).toBe(2);
    } finally {
      sim.dispose();
    }
  });
});

function runOutbreakReplay(options: { readonly quarantine: boolean }): {
  readonly sick: number;
  readonly population: number;
  readonly homePositions: number;
  readonly notifications: ReturnType<Sim["getNotifications"]>;
} {
  const sim = createSim({
    seed: 202504n,
    contentBundle: BASE_CONTENT,
    autonomousJobs: false,
    defaultStockpile: false,
    snapshot: outbreakSnapshot({ citizenCount: 10 }),
  });
  try {
    if (options.quarantine) {
      expect(sim.commandSetQuarantine(true)).toBe(true);
      runTicks(sim, TICKS_PER_DAY);
    }
    expect(sim.commandTriggerOutbreak({ citizenId: 1 })).toBe(true);
    runTicks(sim, TICKS_PER_DAY * 8);
    const citizens = sim.getCitizens();
    return {
      sick: citizens.filter((citizen) => citizen.sick).length,
      population: citizens.length,
      homePositions: citizens.filter((citizen) => {
        const home = citizen.homeId === null ? null : sim.getBuilding(citizen.homeId);
        return home?.deliveryTileX === citizen.tileX && home.deliveryTileY === citizen.tileY;
      }).length,
      notifications: sim.getNotifications(),
    };
  } finally {
    sim.dispose();
  }
}

function outbreakSnapshot(options: { readonly citizenCount: number }): SnapshotState {
  const snapshot = baseSnapshot({
    seed: 606n,
    width: 32,
    height: 32,
    citizenCount: options.citizenCount,
  });
  const homeTiles = [
    { x: 2, y: 2 },
    { x: 16, y: 2 },
    { x: 29, y: 2 },
    { x: 2, y: 16 },
    { x: 16, y: 16 },
    { x: 29, y: 16 },
    { x: 2, y: 29 },
    { x: 16, y: 29 },
    { x: 29, y: 29 },
    { x: 8, y: 24 },
  ];
  const terrain = new Uint8Array(32 * 32).fill(TILE_GRASS);
  const citizens = snapshot.citizens.map((citizen, index) => ({
    ...citizen,
    tileX: 10 + (index % 2),
    tileY: 10 + Math.trunc(index / 2),
    prevTileX: 10 + (index % 2),
    prevTileY: 10 + Math.trunc(index / 2),
    targetTileX: 10 + (index % 2),
    targetTileY: 10 + Math.trunc(index / 2),
    state: 0,
    pathStep: 0,
    path: new Uint8Array(),
  }));
  return {
    ...snapshot,
    terrain,
    citizens,
    runtime: {
      ...snapshot.runtime,
      resourceNodes: [],
      looseItems: [],
      stockpiles: [],
      buildings: citizens.map((citizen, index) =>
        builtHome(index + 1, homeTiles[index]?.x ?? 2, homeTiles[index]?.y ?? 2, citizen.id),
      ),
      households: [],
      jobs: [],
      reservations: [],
      notifications: [],
      notificationSnoozes: [],
      citizenHomes: citizens.map((citizen, index) => ({
        citizenId: citizen.id,
        homeId: index + 1,
        householdId: index + 1,
        atHome: false,
        homelessWarningDay: -1,
      })),
      citizenNeeds: snapshot.runtime.citizenNeeds.map((needs) => ({
        ...needs,
        hunger: 0,
        cold: 0,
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
}

function claimedChopSnapshot(): SnapshotState {
  const snapshot = outbreakSnapshot({ citizenCount: 1 });
  return {
    ...snapshot,
    runtime: {
      ...snapshot.runtime,
      resourceNodes: [
        {
          id: 1,
          kind: "tree",
          tileX: 12,
          tileY: 10,
          hits: 1,
          maxHits: 1,
          dropResource: "resource.log",
          dropCount: 1,
          createdTick: 0,
          matureTick: null,
        },
      ],
      jobs: [
        {
          id: 1,
          kind: "chop",
          status: "claimed",
          priority: 50,
          claimedBy: 1,
          createdTick: 0,
          nodeId: 1,
          workTileX: 11,
          workTileY: 10,
        },
      ],
      reservations: [{ key: "node:1", ownerJobId: 1 }],
      citizenWork: snapshot.runtime.citizenWork.map((work) =>
        work.citizenId === 1
          ? {
              ...work,
              currentJobId: 1,
              stage: "toNode",
              pathTargetX: 11,
              pathTargetY: 10,
              pathRequestedTick: 0,
            }
          : work,
      ),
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

function builtHome(
  id: number,
  deliveryTileX: number,
  deliveryTileY: number,
  citizenId: number,
): SnapshotState["runtime"]["buildings"][number] {
  return {
    id,
    defId: "building.timber_cottage",
    name: "Timber Cottage",
    x: deliveryTileX + 1,
    y: deliveryTileY,
    rotation: 0,
    w: 2,
    h: 2,
    state: "built",
    progress: 100,
    laborDone: 120,
    laborRequired: 120,
    capacity: 1,
    occupants: 1,
    occupantIds: [citizenId],
    householdId: id,
    overcrowded: false,
    workerCapacity: 0,
    assignedWorkers: 0,
    internalInventory: [],
    internalCapacity: 4,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 0,
    cropPhase: null,
    radius: 0,
    cutWithinRadius: false,
    status: null,
    deliveryTileX,
    deliveryTileY,
    footprintTiles: [
      { x: deliveryTileX + 1, y: deliveryTileY },
      { x: deliveryTileX + 2, y: deliveryTileY },
      { x: deliveryTileX + 1, y: deliveryTileY + 1 },
      { x: deliveryTileX + 2, y: deliveryTileY + 1 },
    ],
    buildCost: [],
    reservations: [],
  };
}

function runTicks(sim: Sim, ticks: number): void {
  for (let tick = 0; tick < ticks; tick += 1) sim.tickOnce();
}
