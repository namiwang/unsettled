import { deflate } from "pako";
import { describe, expect, it } from "vitest";

import { createSim, type Sim } from "../../../src/engine/ecs";
import {
  CURRENT_CODEC_VERSION,
  CURRENT_SAVE_SCHEMA_VERSION,
  deserializeSnapshotSave,
  frameSave,
  type SaveFileHeader,
  type SerializedSaveBody,
  serializeSnapshot,
  snapshotToSaveBody,
  stableStringify,
} from "../../../src/engine/persistence";
import { checksumBytes } from "../../../src/engine/persistence/checksum";
import { TICKS_PER_MONTH } from "../../../src/runtime/calendar";

const NONZERO_PRE_CALENDAR_TICK = TICKS_PER_MONTH * 7 + 33;
const RUN_TICKS = 240;

describe("pre-calendar save migration", () => {
  it("loads nonzero-tick v2 saves at default calendar, then round-trips and resumes byte-stably", () => {
    const fixtureBytes = createPreCalendarV2Save();
    const firstDecoded = deserializeSnapshotSave(fixtureBytes);
    expect(firstDecoded.header.saveSchemaVersion).toBe(CURRENT_SAVE_SCHEMA_VERSION);
    expect(firstDecoded.header.tick).toBe(0);
    expect(firstDecoded.snapshot.tick).toBe(0);
    expect(firstDecoded.snapshot.runtime.calendar).toEqual({
      year: 1,
      month: 1,
      week: 1,
      day: 1,
      dayOfMonth: 1,
      dayOfYear: 1,
      hour: 0,
      season: "Spring",
    });
    expect(firstDecoded.snapshot.runtime.environment).toEqual({
      temperatureC: 8,
      tileHeatC: 8,
      coldWarningEmitted: false,
    });
    expect(firstDecoded.snapshot.runtime.citizenNeeds.every((needs) => needs.cold === 0)).toBe(
      true,
    );
    expect(firstDecoded.snapshot.runtime.citizenNeeds.every((needs) => needs.health === 8)).toBe(
      true,
    );
    expect(
      firstDecoded.migrationSteps.map((step) => `${step.fromVersion}->${step.toVersion}`),
    ).toEqual(["2->3", "3->4", "4->5", "5->6", "6->7", "7->8", "8->9", "9->10"]);

    const loaded = createSim({ snapshot: firstDecoded.snapshot, autonomousJobs: false });
    try {
      expect(loaded.getTick()).toBe(0);
      expect(loaded.getCalendar()).toEqual(firstDecoded.snapshot.runtime.calendar);
      expect(loaded.getEnvironment()).toEqual(firstDecoded.snapshot.runtime.environment);
      expect(loaded.getCitizens().every((citizen) => citizen.cold === 0)).toBe(true);

      const savedAfterLoad = serializeSnapshot(loaded.takeSnapshot().state);
      const decodedReload = deserializeSnapshotSave(savedAfterLoad);
      expect(decodedReload.migrationSteps).toHaveLength(0);
      expect(Array.from(serializeSnapshot(decodedReload.snapshot))).toEqual(
        Array.from(savedAfterLoad),
      );

      const reloaded = createSim({ snapshot: decodedReload.snapshot, autonomousJobs: false });
      const fresh = createSim({
        snapshot: deserializeSnapshotSave(fixtureBytes).snapshot,
        autonomousJobs: false,
      });
      try {
        runTicks(reloaded, RUN_TICKS);
        runTicks(fresh, RUN_TICKS);
        expect(Array.from(reloaded.takeSnapshot().bytes)).toEqual(
          Array.from(fresh.takeSnapshot().bytes),
        );
      } finally {
        reloaded.dispose();
        fresh.dispose();
      }
    } finally {
      loaded.dispose();
    }
  });
});

function createPreCalendarV2Save(): Uint8Array {
  const sim = createSim({ seed: 9n, autonomousJobs: false });
  try {
    const body = snapshotToSaveBody(sim.takeSnapshot().state);
    const preCalendarBody = stripCalendarFields({
      ...body,
      tick: NONZERO_PRE_CALENDAR_TICK,
    });
    return frameBody(preCalendarBody, 2);
  } finally {
    sim.dispose();
  }
}

function stripCalendarFields(body: SerializedSaveBody): SerializedSaveBody {
  return {
    ...body,
    calendar: null,
    environment: null,
    citizens: body.citizens.map(({ cold: _cold, ...citizen }) => citizen),
    citizenNeeds: body.citizenNeeds.map(({ cold: _cold, ...needs }) => needs),
  } as unknown as SerializedSaveBody;
}

function frameBody(body: SerializedSaveBody, saveSchemaVersion: number): Uint8Array {
  const bodyBytes = new TextEncoder().encode(stableStringify(body));
  const compressed = deflate(bodyBytes, { level: 6 });
  const header: SaveFileHeader = {
    saveSchemaVersion,
    contentVersion: body.contentVersion,
    engineVersion: "test",
    codecVersion: CURRENT_CODEC_VERSION,
    packs: [],
    tick: body.tick,
    seed: "9",
    checksum: checksumBytes(compressed),
    byteLength: compressed.byteLength,
  };
  return frameSave(header, compressed);
}

function runTicks(sim: Sim, ticks: number): void {
  for (let tick = 0; tick < ticks; tick += 1) sim.tickOnce();
}
