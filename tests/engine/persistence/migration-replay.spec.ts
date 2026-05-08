import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { inflate } from "pako";
import { describe, expect, it } from "vitest";

import { createSim, type Sim } from "../../../src/engine/ecs";
import type { SaveFileHeader } from "../../../src/engine/persistence";
import {
  CURRENT_SAVE_SCHEMA_VERSION,
  deserializeSnapshotSave,
  unframeSave,
} from "../../../src/engine/persistence";
import type { SnapshotState } from "../../../src/engine/snapshot";

interface SaveFixture {
  readonly format: "unsettled-save-fixture/v1";
  readonly fixtureVersion: number;
  readonly description: string;
  readonly replayTicks: number;
  readonly header: SaveFileHeader;
  readonly payloadBase64: string;
  readonly saveBytesBase64: string;
}

const FIXTURE_DIR = join(process.cwd(), "tests", "fixtures", "saves");
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const FIXTURES = readSaveFixtures();

describe("save migration replay fixtures", () => {
  it("has one fixture per save schema version", () => {
    expect(FIXTURES.map((fixture) => fixture.header.saveSchemaVersion)).toEqual(
      Array.from({ length: CURRENT_SAVE_SCHEMA_VERSION }, (_unused, index) => index + 1),
    );
  });

  it.each(FIXTURES)(
    "migrates committed v$fixtureVersion payload, runs replay ticks, and produces deterministic bytes",
    (fixture) => {
      expect(fixture.format).toBe("unsettled-save-fixture/v1");
      expect(fixture.fixtureVersion).toBe(fixture.header.saveSchemaVersion);

      const saveBytes = bytesFromBase64(fixture.saveBytesBase64);
      const payloadBytes = bytesFromBase64(fixture.payloadBase64);
      const framed = unframeSave(saveBytes);
      expect(framed.header).toEqual(fixture.header);
      expect(Array.from(framed.compressedPayload)).toEqual(Array.from(payloadBytes));
      expect(readPayloadSummary(payloadBytes)).toEqual({
        contentVersion: fixture.header.contentVersion,
        tick: fixture.header.tick,
        citizens: 2,
      });

      const first = deserializeSnapshotSave(saveBytes);
      const second = deserializeSnapshotSave(saveBytes);

      expect(first.header.saveSchemaVersion).toBe(CURRENT_SAVE_SCHEMA_VERSION);
      expect(first.migrationSteps).toHaveLength(
        CURRENT_SAVE_SCHEMA_VERSION - fixture.header.saveSchemaVersion,
      );

      const firstBytes = runFromMigratedSave(first.snapshot, fixture.replayTicks);
      const secondBytes = runFromMigratedSave(second.snapshot, fixture.replayTicks);
      expect(Array.from(firstBytes)).toEqual(Array.from(secondBytes));
    },
  );
});

function readSaveFixtures(): readonly SaveFixture[] {
  return readdirSync(FIXTURE_DIR)
    .filter((fileName) => /^v\d+\.snapshot\.json$/.test(fileName))
    .map((fileName) => {
      const fixture = JSON.parse(
        readFileSync(join(FIXTURE_DIR, fileName), "utf8"),
      ) as SaveFixture;
      return fixture;
    })
    .sort((left, right) => left.header.saveSchemaVersion - right.header.saveSchemaVersion);
}

function runFromMigratedSave(snapshot: SnapshotState, ticks: number): Uint8Array {
  const sim: Sim = createSim({ snapshot, autonomousJobs: false, defaultStockpile: false });
  try {
    for (let tick = 0; tick < ticks; tick += 1) sim.tickOnce();
    return sim.takeSnapshot().bytes;
  } finally {
    sim.dispose();
  }
}

function bytesFromBase64(encoded: string): Uint8Array {
  return Uint8Array.from(Buffer.from(encoded, "base64"));
}

function readPayloadSummary(payloadBytes: Uint8Array): {
  readonly contentVersion: string;
  readonly tick: number;
  readonly citizens: number;
} {
  const body = JSON.parse(TEXT_DECODER.decode(inflate(payloadBytes))) as {
    readonly contentVersion?: unknown;
    readonly citizens?: readonly unknown[];
    readonly tick?: unknown;
  };
  return {
    contentVersion: typeof body.contentVersion === "string" ? body.contentVersion : "",
    tick: Number.isInteger(body.tick) ? (body.tick as number) : -1,
    citizens: Array.isArray(body.citizens) ? body.citizens.length : -1,
  };
}
