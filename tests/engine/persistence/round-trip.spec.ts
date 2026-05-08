import { deflate } from "pako";
import { describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";
import {
  CURRENT_CODEC_VERSION,
  CURRENT_SAVE_SCHEMA_VERSION,
  deserializeSnapshotSave,
  frameSave,
  PersistenceError,
  type SaveFileHeader,
  type SerializedSaveBody,
  serializeSnapshot,
  snapshotToSaveBody,
  stableStringify,
} from "../../../src/engine/persistence";
import { checksumBytes } from "../../../src/engine/persistence/checksum";
import type { SnapshotState } from "../../../src/engine/snapshot";
import { TICKS_PER_MONTH } from "../../../src/runtime/calendar";

describe("save serializer", () => {
  it("round-trips and reserializes to identical bytes", () => {
    const sim = createSim({ seed: 42n, contentVersion: "base@0.0.0", autonomousJobs: false });
    try {
      for (let tick = 0; tick < 25; tick += 1) sim.tickOnce();
      const bytes = serializeSnapshot(sim.takeSnapshot().state);
      const decoded = deserializeSnapshotSave(bytes);
      const reserialized = serializeSnapshot(decoded.snapshot);
      expect(Array.from(reserialized)).toEqual(Array.from(bytes));
    } finally {
      sim.dispose();
    }
  });

  it("round-trips synthetic seeded buildings, jobs, and reservations", () => {
    const sim = createSim({ seed: 22n, contentVersion: "base@0.0.0", autonomousJobs: false });
    try {
      const fixture = seededBuildingJobReservationFixture(sim.takeSnapshot().state);
      const bytes = serializeSnapshot(fixture);
      const decoded = deserializeSnapshotSave(bytes);

      expect(decoded.snapshot.runtime.buildings).toEqual(fixture.runtime.buildings);
      expect(decoded.snapshot.runtime.jobs).toEqual(fixture.runtime.jobs);
      expect(decoded.snapshot.runtime.reservations).toEqual(fixture.runtime.reservations);
      expect(Array.from(serializeSnapshot(decoded.snapshot))).toEqual(Array.from(bytes));
    } finally {
      sim.dispose();
    }
  });

  it("rejects checksum tampering", () => {
    const sim = createSim({ seed: 1n, autonomousJobs: false });
    try {
      const bytes = serializeSnapshot(sim.takeSnapshot().state);
      bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 0xff;
      expect(() => deserializeSnapshotSave(bytes)).toThrow(PersistenceError);
      expect(() => deserializeSnapshotSave(bytes)).toThrow(/checksum/i);
    } finally {
      sim.dispose();
    }
  });

  it("migrates pre-calendar v2 saves to schema v3 defaults", () => {
    const sim = createSim({ seed: 9n, autonomousJobs: false });
    try {
      const snapshot = sim.takeSnapshot().state;
      const body = snapshotToSaveBody(snapshot);
      const oldBody = {
        ...body,
        tick: TICKS_PER_MONTH * 7 + 33,
        calendar: null,
        environment: null,
        citizens: body.citizens.map((citizen) => ({ ...citizen, cold: undefined })),
        citizenNeeds: body.citizenNeeds.map((needs) => ({
          citizenId: needs.citizenId,
          hunger: needs.hunger,
        })),
      } as unknown as SerializedSaveBody;
      const decoded = deserializeSnapshotSave(frameBody(oldBody, 2));

      expect(decoded.header.saveSchemaVersion).toBe(CURRENT_SAVE_SCHEMA_VERSION);
      expect(decoded.snapshot.runtime.calendar).toEqual({
        year: 1,
        month: 1,
        week: 1,
        day: 1,
        dayOfMonth: 1,
        dayOfYear: 1,
        hour: 0,
        season: "Spring",
      });
      expect(decoded.snapshot.runtime.environment).toEqual({
        temperatureC: 8,
        tileHeatC: 8,
        coldWarningEmitted: false,
      });
      expect(decoded.snapshot.runtime.citizenNeeds.every((needs) => needs.cold === 0)).toBe(true);
      expect(decoded.snapshot.runtime.citizenNeeds.every((needs) => needs.health === 8)).toBe(true);
      expect(
        decoded.migrationSteps.map((step) => `${step.fromVersion}->${step.toVersion}`),
      ).toEqual(["2->3", "3->4", "4->5", "5->6", "6->7", "7->8", "8->9", "9->10"]);
    } finally {
      sim.dispose();
    }
  });

  it("rejects unknown newer save versions", () => {
    const sim = createSim({ seed: 10n, autonomousJobs: false });
    try {
      const body = snapshotToSaveBody(sim.takeSnapshot().state);
      expect(() => deserializeSnapshotSave(frameBody(body, 99))).toThrow(/newer than supported/);
    } finally {
      sim.dispose();
    }
  });
});

function seededBuildingJobReservationFixture(base: SnapshotState): SnapshotState {
  const citizenId = base.citizens[0]?.id ?? 1;
  return {
    ...base,
    runtime: {
      ...base.runtime,
      buildings: [
        {
          id: 3,
          defId: "building.timber_cottage",
          x: 14,
          y: 17,
          rotation: 0,
          w: 2,
          h: 2,
          state: "placing",
          progress: 25,
          laborDone: 0,
          laborRequired: 200,
          capacity: 4,
          occupantIds: [],
          deliveryTileX: 14,
          deliveryTileY: 16,
          footprintTiles: [
            { x: 14, y: 17 },
            { x: 15, y: 17 },
            { x: 14, y: 18 },
            { x: 15, y: 18 },
          ],
          buildCost: [{ resourceId: "resource.log", required: 8, delivered: 2 }],
          reservations: [
            {
              id: 1,
              resourceId: "resource.log",
              required: 8,
              delivered: 2,
              sourceZoneId: 1,
              sourceSlotIndex: 0,
              status: "reserved",
            },
          ],
        },
      ],
      jobs: [
        {
          id: 9,
          kind: "buildHaul",
          status: "claimed",
          priority: 80,
          claimedBy: citizenId,
          createdTick: 4,
          buildingId: 3,
          reservationId: 1,
          zoneId: 1,
          slotIndex: 0,
          resourceId: "resource.log",
          fromTileX: 12,
          fromTileY: 12,
          toTileX: 14,
          toTileY: 16,
        },
      ],
      reservations: [
        { key: "building:3:material:1", ownerJobId: 9 },
        { key: "slot:1:0", ownerJobId: 9 },
      ],
      citizenWork: base.runtime.citizenWork.map((work) =>
        work.citizenId === citizenId
          ? {
              ...work,
              currentJobId: 9,
              stage: "toSource",
              pathTargetX: 12,
              pathTargetY: 12,
              pathRequestedTick: 5,
            }
          : work,
      ),
    },
  };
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
