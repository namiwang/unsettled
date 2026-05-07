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
      jobs: [],
    });
    expect(report.type).toBe("tickReport");
    expect(estimatePayloadBytes(report)).toBeGreaterThanOrEqual(positions.byteLength);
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
