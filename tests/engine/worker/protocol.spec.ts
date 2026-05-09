import { describe, expect, it } from "vitest";

import {
  estimatePayloadBytes,
  parseMainToWorkerMessage,
  parseWorkerToMainMessage,
  snapshotHash,
  tryParseMainToWorkerMessage,
} from "../../../src/engine/worker";
import { TEST_CONTENT_BUNDLE } from "./helpers";

describe("worker protocol", () => {
  it("parses valid init and tickReport messages through Effect Schema", () => {
    const init = parseMainToWorkerMessage({
      type: "init",
      msgId: 1,
      seed: 42n,
      contentBundle: TEST_CONTENT_BUNDLE,
      contentVersion: "base@0.0.0",
    });
    expect(init.type).toBe("init");

    const positions = new Float32Array(2048);
    const report = parseWorkerToMainMessage({
      type: "tickReport",
      msgId: 0,
      tick: 1,
      tps: 4,
      paused: false,
      speed: 1,
      simMs: 0.1,
      calendar: {
        year: 1,
        month: 1,
        week: 1,
        day: 1,
        dayOfMonth: 1,
        dayOfYear: 1,
        hour: 0,
        season: "Spring",
      },
      environment: { temperatureC: 8, tileHeatC: 8, coldWarningEmitted: false },
      positions,
      count: 0,
      citizens: [],
      diagnostics: {
        pathRequests: 0,
        servicedThisTick: 0,
        cacheHits: 0,
        cacheMisses: 0,
        cacheHitRate: 0,
        queueDepth: 0,
        abandonedOverNodes: 0,
        nodesSearchedLastTick: 0,
      },
      latestNotification: {
        id: 1,
        kind: "cold",
        eventKind: "system",
        warningKind: null,
        severity: "yellow",
        citizenId: null,
        buildingId: null,
        tileX: null,
        tileY: null,
        tick: 1,
        message: "temperature below freezing (-2°C)",
      },
      notifications: [],
      warnings: [],
      resourceNodes: [],
      terrainDeltas: [
        {
          id: 0,
          chunkX: 0,
          chunkY: 0,
          minX: 0,
          minY: 0,
          maxX: 2,
          maxY: 1,
          cells: new Uint8Array([0, 2]),
        },
      ],
      looseItems: [],
      stockpiles: [],
      buildings: [],
      households: [],
      populationStats: emptyPopulationStats(),
      jobs: [],
      trade: emptyTradeState(),
      cropOptions: [{ id: "crop.grain", name: "Grain" }],
      resourceLimits: [],
    });
    expect(report.type).toBe("tickReport");
    if (report.type === "tickReport") expect(report.terrainDeltas[0]?.cells).toHaveLength(2);
    expect(estimatePayloadBytes(report)).toBeGreaterThanOrEqual(positions.byteLength);
  });

  it("accepts signed bornAt values and lifecycle fields in tick reports", () => {
    const report = parseWorkerToMainMessage({
      type: "tickReport",
      msgId: 0,
      tick: 1,
      tps: 4,
      paused: false,
      speed: 1,
      simMs: 0.1,
      calendar: {
        year: 1,
        month: 1,
        week: 1,
        day: 1,
        dayOfMonth: 1,
        dayOfYear: 1,
        hour: 0,
        season: "Spring",
      },
      environment: { temperatureC: 8, tileHeatC: 8, coldWarningEmitted: false },
      positions: new Float32Array(2048),
      count: 1,
      citizens: [
        {
          id: 1,
          name: "Ada",
          ageYears: 2,
          lifeStage: "adult",
          partnerId: null,
          householdId: null,
          parentIds: null,
          bornAt: -40320,
          lifespanYears: 16,
          deceasedAt: null,
          deathCause: null,
          corpseUntil: null,
          pregnant: false,
          gestationStart: null,
          lastBirth: null,
          followCitizenId: null,
          toolDurability: 24,
          tileX: 1,
          tileY: 1,
          prevTileX: 1,
          prevTileY: 1,
          state: 0,
          facing: 0,
          path: new Uint8Array(),
          pathStep: 0,
          targetTileX: 1,
          targetTileY: 1,
          stuckCount: 0,
          ticksAtLastTile: 0,
          homeId: null,
          atHome: false,
          hunger: 17,
          cold: 0,
          hungerAccumulator: 0,
          starvationQuarters: 0,
          coldQuarters: 0,
          health: 8,
          healthDrivers: [],
          sick: false,
          sickStart: null,
          sickDurationTicks: 0,
          treatedAt: null,
          treatmentsReceived: 0,
          carryResourceId: null,
          carryCount: 0,
          currentJobId: null,
          professionId: "profession.laborer",
        },
      ],
      diagnostics: {
        pathRequests: 0,
        servicedThisTick: 0,
        cacheHits: 0,
        cacheMisses: 0,
        cacheHitRate: 0,
        queueDepth: 0,
        abandonedOverNodes: 0,
        nodesSearchedLastTick: 0,
      },
      latestNotification: null,
      notifications: [],
      warnings: [],
      resourceNodes: [],
      looseItems: [],
      stockpiles: [],
      buildings: [],
      households: [
        {
          id: 1,
          address: { buildingId: 1 },
          memberIds: [],
          inventory: [],
          happiness: 10,
          grief: [],
        },
      ],
      populationStats: emptyPopulationStats(),
      jobs: [],
      trade: emptyTradeState(),
      cropOptions: [{ id: "crop.grain", name: "Grain" }],
      resourceLimits: [],
    });

    expect(report.type).toBe("tickReport");
    if (report.type === "tickReport") expect(report.citizens[0]?.bornAt).toBe(-40320);
  });

  it("parses Phase 4.2 recipe snapshots, market hauls, and chain recipes", () => {
    const report = parseWorkerToMainMessage({
      type: "tickReport",
      msgId: 0,
      tick: 1,
      tps: 4,
      paused: false,
      speed: 1,
      simMs: 0.1,
      calendar: {
        year: 1,
        month: 1,
        week: 1,
        day: 1,
        dayOfMonth: 1,
        dayOfYear: 1,
        hour: 0,
        season: "Spring",
      },
      environment: { temperatureC: 8, tileHeatC: 8, coldWarningEmitted: false },
      positions: new Float32Array(2048),
      count: 0,
      citizens: [],
      diagnostics: {
        pathRequests: 0,
        servicedThisTick: 0,
        cacheHits: 0,
        cacheMisses: 0,
        cacheHitRate: 0,
        queueDepth: 0,
        abandonedOverNodes: 0,
        nodesSearchedLastTick: 0,
      },
      latestNotification: null,
      notifications: [],
      warnings: [],
      resourceNodes: [],
      looseItems: [],
      stockpiles: [],
      buildings: [
        {
          id: 1,
          defId: "building.sawmill",
          name: "Sawmill",
          x: 4,
          y: 4,
          rotation: 0,
          w: 3,
          h: 3,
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
          internalInventory: [{ resourceId: "resource.log", count: 2 }],
          internalCapacity: 20,
          recipe: {
            recipeId: "recipe.planks_from_logs",
            inputs: [{ resourceId: "resource.log", count: 2 }],
            outputs: [{ resourceId: "resource.plank", count: 4 }],
            workTicks: 60,
            professionId: "profession.woodcutter",
          },
          stockBreakdown: [],
          fuelOnHand: 0,
          fuelCapacity: 0,
          productionProgress: 50,
          cropPhase: null,
          radius: 0,
          cutWithinRadius: false,
          status: "planks ready",
          deliveryTileX: 4,
          deliveryTileY: 3,
          footprintTiles: [{ x: 4, y: 4 }],
          buildCost: [],
          reservations: [],
        },
        {
          id: 2,
          defId: "building.market",
          name: "Market",
          x: 8,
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
          workerCapacity: 1,
          assignedWorkers: 1,
          internalInventory: [{ resourceId: "resource.tool", count: 1 }],
          internalCapacity: 16,
          recipe: null,
          stockBreakdown: [{ category: "Tools", count: 1 }],
          fuelOnHand: 0,
          fuelCapacity: 0,
          productionProgress: 0,
          cropPhase: null,
          radius: 16,
          cutWithinRadius: false,
          status: null,
          deliveryTileX: 8,
          deliveryTileY: 3,
          footprintTiles: [{ x: 8, y: 4 }],
          buildCost: [],
          reservations: [],
        },
      ],
      households: [],
      populationStats: emptyPopulationStats(),
      jobs: [
        {
          id: 1,
          kind: "buildingHaul",
          status: "pending",
          priority: 6,
          claimedBy: null,
          createdTick: 1,
          mode: "market",
          resourceId: "resource.tool",
          amount: 1,
          fromEndpoint: "building",
          fromZoneId: null,
          fromSlotIndex: null,
          fromBuildingId: 1,
          fromTileX: 4,
          fromTileY: 3,
          toEndpoint: "building",
          toZoneId: null,
          toSlotIndex: null,
          toBuildingId: 2,
          toTileX: 8,
          toTileY: 3,
        },
        {
          id: 2,
          kind: "workplaceWork",
          status: "pending",
          priority: 5,
          claimedBy: null,
          createdTick: 1,
          buildingId: 1,
          workSlot: 0,
          recipe: "toolmaker",
          workTileX: 4,
          workTileY: 3,
          outputResourceId: "resource.tool",
          outputCount: 1,
          plantTileX: null,
          plantTileY: null,
          workTicks: 90,
        },
      ],
      trade: emptyTradeState(),
      cropOptions: [{ id: "crop.grain", name: "Grain" }],
      resourceLimits: [{ resourceId: "resource.plank", cap: 100, total: 4, atLimit: false }],
    });

    expect(report.type).toBe("tickReport");
    if (report.type === "tickReport") {
      expect(report.buildings[0]?.recipe?.outputs).toEqual([
        { resourceId: "resource.plank", count: 4 },
      ]);
      expect(report.buildings[1]?.stockBreakdown).toEqual([{ category: "Tools", count: 1 }]);
      expect(report.jobs.map((job) => job.kind)).toEqual(["buildingHaul", "workplaceWork"]);
    }
  });

  it("parses Phase 4.4 health resources, treatment jobs, and no-herbs warnings", () => {
    const report = parseWorkerToMainMessage({
      type: "tickReport",
      msgId: 0,
      tick: 1,
      tps: 4,
      paused: false,
      speed: 1,
      simMs: 0.1,
      calendar: {
        year: 1,
        month: 1,
        week: 1,
        day: 1,
        dayOfMonth: 1,
        dayOfYear: 1,
        hour: 0,
        season: "Spring",
      },
      environment: { temperatureC: 8, tileHeatC: 8, coldWarningEmitted: false },
      positions: new Float32Array(2048),
      count: 0,
      citizens: [],
      diagnostics: {
        pathRequests: 0,
        servicedThisTick: 0,
        cacheHits: 0,
        cacheMisses: 0,
        cacheHitRate: 0,
        queueDepth: 0,
        abandonedOverNodes: 0,
        nodesSearchedLastTick: 0,
      },
      latestNotification: {
        id: 1,
        kind: "no-herbs",
        eventKind: "warning",
        warningKind: "no-herbs",
        severity: "orange",
        citizenId: null,
        buildingId: 1,
        tileX: 4,
        tileY: 4,
        tick: 1,
        message: "healers need herbs",
      },
      notifications: [],
      warnings: [
        {
          id: 1,
          kind: "no-herbs",
          eventKind: "warning",
          warningKind: "no-herbs",
          severity: "orange",
          citizenId: null,
          buildingId: 1,
          tileX: 4,
          tileY: 4,
          tick: 1,
          message: "healers need herbs",
        },
      ],
      resourceNodes: [
        {
          id: 1,
          kind: "herb",
          tileX: 8,
          tileY: 8,
          hits: 1,
          maxHits: 1,
          dropResource: "resource.herbs",
          dropCount: 1,
          createdTick: 1,
          matureTick: null,
        },
      ],
      looseItems: [],
      stockpiles: [],
      buildings: [],
      households: [],
      populationStats: emptyPopulationStats(),
      jobs: [
        {
          id: 1,
          kind: "treat",
          status: "pending",
          priority: 104,
          claimedBy: null,
          createdTick: 1,
          buildingId: 1,
          patientCitizenId: 2,
          resourceId: "resource.herbs",
          fromEndpoint: "stockpile",
          fromZoneId: 1,
          fromSlotIndex: 0,
          fromBuildingId: null,
          fromTileX: 2,
          fromTileY: 2,
          toTileX: 6,
          toTileY: 6,
        },
      ],
      trade: emptyTradeState(),
      cropOptions: [],
      resourceLimits: [],
    });

    expect(report.type).toBe("tickReport");
    if (report.type === "tickReport") {
      expect(report.resourceNodes[0]?.kind).toBe("herb");
      expect(report.jobs[0]?.kind).toBe("treat");
      expect(report.warnings[0]?.kind).toBe("no-herbs");
    }
  });

  it("rejects malformed messages with field-level protocol errors", () => {
    const parsed = tryParseMainToWorkerMessage({
      type: "setSpeed",
      msgId: 9,
      multiplier: 3,
    });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.msgId).toBe(9);
      expect(parsed.error).toContain("multiplier");
    }
  });

  it("parses Phase 2.2 place and demolish commands", () => {
    const place = parseMainToWorkerMessage({
      type: "applyInput",
      msgId: 20,
      input: { kind: "placeBuilding", defId: "building.timber_cottage", x: 4, y: 5, rotation: 90 },
    });
    expect(place.type).toBe("applyInput");

    const demolish = parseMainToWorkerMessage({
      type: "applyInput",
      msgId: 21,
      input: { kind: "demolishBuilding", buildingId: 3 },
    });
    expect(demolish.type).toBe("applyInput");

    const invalid = tryParseMainToWorkerMessage({
      type: "applyInput",
      msgId: 22,
      input: { kind: "placeBuilding", defId: "building.timber_cottage", x: 0, y: 0, rotation: 45 },
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error).toContain("rotation");
  });

  it("parses Phase 4.3 trade and resource-limit commands", () => {
    const trade = parseMainToWorkerMessage({
      type: "applyInput",
      msgId: 30,
      input: { kind: "trade", merchantId: 1, goodId: "trade.wheat_seed" },
    });
    expect(trade.type).toBe("applyInput");

    const limit = parseMainToWorkerMessage({
      type: "applyInput",
      msgId: 31,
      input: { kind: "setResourceLimit", resourceId: "resource.firewood", cap: 200 },
    });
    expect(limit.type).toBe("applyInput");
  });

  it("parses Phase 2.1 stockpile commands and rejects invalid flags", () => {
    const parsed = parseMainToWorkerMessage({
      type: "applyInput",
      msgId: 10,
      input: {
        kind: "createStockpile",
        zone: { x: 1, y: 2, w: 3, h: 4, acceptFlags: ["Wood", "Edible"] },
      },
    });
    expect(parsed.type).toBe("applyInput");

    const invalid = tryParseMainToWorkerMessage({
      type: "applyInput",
      msgId: 11,
      input: {
        kind: "setStockpileFlags",
        zoneId: 1,
        acceptFlags: ["Bogus"],
      },
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error).toContain("acceptFlags");
  });

  it("hashes snapshot bytes deterministically", () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    expect(snapshotHash(bytes)).toBe(snapshotHash(new Uint8Array([1, 2, 3, 4])));
    expect(snapshotHash(bytes)).not.toBe(snapshotHash(new Uint8Array([1, 2, 3, 5])));
  });
});

function emptyPopulationStats() {
  return {
    samples: [],
    currentMonthBirths: 0,
    currentMonthDeaths: 0,
    totalBirths: 0,
    totalDeaths: 0,
    deathsByCause: { oldAge: 0, cold: 0, starvation: 0, sickness: 0, accident: 0 },
    lastSampleMonth: -1,
  };
}

function emptyTradeState() {
  return {
    scheduler: [],
    merchants: [],
    unlockedCrops: [],
    lastResult: null,
    nextMerchantId: 1,
    nextResultId: 1,
  };
}
