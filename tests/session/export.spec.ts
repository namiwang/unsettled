import { describe, expect, it } from "vitest";

import { bootContent } from "../../src/engine/content/loader";
import { createSim } from "../../src/engine/ecs";
import { createSessionPlayer, snapshotBytesEqual } from "../../src/engine/session/player";
import type { SessionRecord } from "../../src/engine/session/recorder";
import {
  exportSessionRecord,
  importSessionFile,
  importSessionRecord,
  parseSessionFragment,
} from "../../src/engine/session/serialize";

describe("session export", () => {
  it("exports, imports, and replays to byte-equal snapshot bytes", () => {
    const input = { kind: "createStockpile" as const, zone: { x: 8, y: 8, w: 2, h: 2 } };
    const sim = createSim({ seed: 42n, contentVersion: "base@test", autonomousJobs: false });
    sim.applyCommand(input);
    for (let tick = 0; tick < 5; tick += 1) sim.tickOnce();
    const expected = sim.takeSnapshot();
    const record: SessionRecord = {
      version: 1,
      seed: "42",
      contentVersion: "base@test",
      startedTick: 0,
      finalTick: 5,
      inputs: [{ assignedTick: 1, order: 0, input }],
    };

    const exported = exportSessionRecord(record);
    const imported = importSessionRecord(exported.encoded);
    const replayed = createSessionPlayer({
      record: imported,
      simOptions: { autonomousJobs: false },
    }).playToEnd();

    expect(snapshotBytesEqual(expected, replayed)).toBe(true);
    expect(parseSessionFragment(exported.fragment)?.finalTick).toBe(5);
    expect(importSessionFile(exported.file.contents).finalTick).toBe(5);
    expect(exported.file.filename).toMatch(/\.session$/u);
    sim.dispose();
  });

  it("matches app-representative content defaults across export, import, and player replay", async () => {
    const boot = await bootContent();
    expect(boot.ok).toBe(true);
    if (!boot.ok) return;
    const contentVersion = `base@${boot.manifest.contentVersion}`;
    const input = { kind: "setQuarantine" as const, active: true };
    const sim = createSim({
      seed: 123n,
      contentVersion,
      contentBundle: boot.bundle,
    });
    sim.applyCommand(input);
    for (let tick = 0; tick < 12; tick += 1) sim.tickOnce();
    const expected = sim.takeSnapshot();
    const record: SessionRecord = {
      version: 1,
      seed: "123",
      contentVersion,
      startedTick: 0,
      finalTick: 12,
      inputs: [{ assignedTick: 1, order: 0, input }],
    };

    const exported = exportSessionRecord(record);
    const imported = importSessionRecord(exported.encoded);
    const fromFile = importSessionFile(exported.file.contents);
    const replayed = createSessionPlayer({
      record: imported,
      simOptions: { contentBundle: boot.bundle },
    }).playToEnd();
    const replayedFromFile = createSessionPlayer({
      record: fromFile,
      simOptions: { contentBundle: boot.bundle },
    }).playToEnd();

    expect(snapshotBytesEqual(expected, replayed)).toBe(true);
    expect(snapshotBytesEqual(expected, replayedFromFile)).toBe(true);
    sim.dispose();
  });

  it("warns when compressed session export crosses the URL threshold", () => {
    const record: SessionRecord = {
      version: 1,
      seed: "7",
      contentVersion: "base@test",
      startedTick: 0,
      finalTick: 1,
      inputs: Array.from({ length: 256 }, (_, order) => ({
        assignedTick: order + 1,
        order,
        input: {
          kind: "createStockpile" as const,
          zone: { x: order % 32, y: Math.trunc(order / 32), w: 1, h: 1 },
        },
      })),
    };
    const exported = exportSessionRecord(record, { warnAtBytes: 100, maxFragmentBytes: 1_000_000 });
    expect(exported.warnings.join("\n")).toContain("session export is");
  });
});
