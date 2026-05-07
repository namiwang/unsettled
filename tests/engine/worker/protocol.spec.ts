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
      latestNotification: null,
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

  it("hashes snapshot bytes deterministically", () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    expect(snapshotHash(bytes)).toBe(snapshotHash(new Uint8Array([1, 2, 3, 4])));
    expect(snapshotHash(bytes)).not.toBe(snapshotHash(new Uint8Array([1, 2, 3, 5])));
  });
});
