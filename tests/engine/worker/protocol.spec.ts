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
      looseItems: [],
      stockpiles: [],
      buildings: [],
      households: [],
      populationStats: emptyPopulationStats(),
      jobs: [],
    });
    expect(report.type).toBe("tickReport");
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
      calendar: { year: 1, month: 1, week: 1, day: 1, dayOfMonth: 1, dayOfYear: 1, hour: 0, season: "Spring" },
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
      households: [{ id: 1, address: { buildingId: 1 }, memberIds: [], inventory: [], happiness: 10, grief: [] }],
      populationStats: emptyPopulationStats(),
      jobs: [],
    });

    expect(report.type).toBe("tickReport");
    if (report.type === "tickReport") expect(report.citizens[0]?.bornAt).toBe(-40320);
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
