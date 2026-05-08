import "fake-indexeddb/auto";

import { deflate } from "pako";
import { afterEach, describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";
import {
  createIndexedDbPersistenceAdapter,
  CURRENT_CODEC_VERSION,
  frameSave,
  loadSavedSnapshot,
  type SaveFileHeader,
  snapshotToSaveBody,
  stableStringify,
} from "../../../src/engine/persistence";
import { checksumBytes } from "../../../src/engine/persistence/checksum";

const adapters: ReturnType<typeof createIndexedDbPersistenceAdapter>[] = [];
let dbCounter = 0;

afterEach(async () => {
  await Promise.all(adapters.splice(0).map((adapter) => adapter.destroyForTest()));
});

describe("save migrations", () => {
  it("loads v1 saves through all migrations and audits the steps", async () => {
    const adapter = createAdapter();
    const sim = createSim({ seed: 9n, autonomousJobs: false });
    try {
      const body = snapshotToSaveBody(sim.takeSnapshot().state);
      const payload = frameBody(body, 1);
      await adapter.saveSnapshot(
        {
          saveId: "old-save",
          title: "Old Save",
          createdAt: 1,
          updatedAt: 1,
          saveSchemaVersion: 1,
          contentVersion: body.contentVersion,
          engineVersion: "test",
          activeSnapshotId: "snap-1",
          byteLength: payload.byteLength,
        },
        {
          saveId: "old-save",
          snapshotId: "snap-1",
          createdAt: 1,
          codecVersion: CURRENT_CODEC_VERSION,
          checksum: "unused",
          byteLength: payload.byteLength,
          payload,
        },
      );

      const decoded = await loadSavedSnapshot(adapter, {
        saveId: "old-save",
        now: () => 100,
      });

      expect(decoded.migrationSteps).toHaveLength(9);
      expect(decoded.snapshot.runtime.calendar).not.toBeNull();
      expect(decoded.snapshot.runtime.citizenNeeds[0]?.health).toBe(8);
      expect((await adapter.listMigrationLogs("old-save")).map((log) => log.message)).toEqual([
        "v1 -> v2 no-op save schema exercise",
        "v2 -> v3 calendar and cold defaults",
        "v3 -> v4 survival state defaults",
        "v4 -> v5 household records",
        "v5 -> v6 lifecycle and population stats",
        "v6 -> v7 citizen tool durability",
        "v7 -> v8 trade and resource limits",
        "v8 -> v9 health and sickness",
        "v9 -> v10 happiness services",
      ]);
    } finally {
      sim.dispose();
    }
  });
});

function createAdapter(): ReturnType<typeof createIndexedDbPersistenceAdapter> {
  const adapter = createIndexedDbPersistenceAdapter({ name: `unsettled-migration-${dbCounter++}` });
  adapters.push(adapter);
  return adapter;
}

function frameBody(
  body: ReturnType<typeof snapshotToSaveBody>,
  saveSchemaVersion: number,
): Uint8Array {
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
