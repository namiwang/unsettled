import "fake-indexeddb/auto";

import { afterEach, describe, expect, it } from "vitest";

import type { ContentPackRecord } from "../../../src/content";
import { createSim } from "../../../src/engine/ecs";
import {
  createIndexedDbPersistenceAdapter,
  CURRENT_CODEC_VERSION,
  deserializeSnapshotSave,
  loadSavedSnapshot,
  type SavePackReference,
  serializeSnapshot,
  unframeSave,
} from "../../../src/engine/persistence";

const REQUIRED_PACK: SavePackReference = { id: "pack.maritime", version: "1.0.0" };

const adapters: ReturnType<typeof createIndexedDbPersistenceAdapter>[] = [];
let dbCounter = 0;

afterEach(async () => {
  await Promise.all(adapters.splice(0).map((adapter) => adapter.destroyForTest()));
});

describe("pack-aware saves", () => {
  it("records active packs in the framed save header", () => {
    const bytes = createSaveBytes([REQUIRED_PACK]);
    const header = unframeSave(bytes).header;

    expect(header.packs).toEqual([REQUIRED_PACK]);
    expect(deserializeSnapshotSave(bytes).header.packs).toEqual([REQUIRED_PACK]);
  });

  it("rejects a save when a required pack is missing", async () => {
    const adapter = createAdapter();
    await storeSave(adapter, createSaveBytes([REQUIRED_PACK]));

    await expect(loadSavedSnapshot(adapter, { saveId: "pack-save" })).rejects.toMatchObject({
      code: "missing-pack",
      missingPacks: [REQUIRED_PACK],
    });
    await expect(loadSavedSnapshot(adapter, { saveId: "pack-save" })).rejects.toThrow(
      "this save needs pack pack.maritime v1.0.0; install?",
    );
  });

  it("allows minor version mismatches for installed packs", async () => {
    const adapter = createAdapter();
    await storeSave(adapter, createSaveBytes([REQUIRED_PACK]));
    await adapter.putPack(packRecord("pack.maritime", "1.4.0"));

    const decoded = await loadSavedSnapshot(adapter, { saveId: "pack-save" });

    expect(decoded.header.packs).toEqual([REQUIRED_PACK]);
  });

  it("requires explicit confirmation for major version mismatches", async () => {
    const adapter = createAdapter();
    await storeSave(adapter, createSaveBytes([REQUIRED_PACK]));
    await adapter.putPack(packRecord("pack.maritime", "2.0.0"));

    await expect(loadSavedSnapshot(adapter, { saveId: "pack-save" })).rejects.toMatchObject({
      code: "pack-version-mismatch",
      majorVersionMismatches: [
        {
          required: REQUIRED_PACK,
          installed: { id: "pack.maritime", version: "2.0.0" },
        },
      ],
    });

    const decoded = await loadSavedSnapshot(adapter, {
      saveId: "pack-save",
      allowMajorPackVersionMismatch: true,
    });
    expect(decoded.header.packs).toEqual([REQUIRED_PACK]);
  });
});

function createAdapter(): ReturnType<typeof createIndexedDbPersistenceAdapter> {
  const adapter = createIndexedDbPersistenceAdapter({ name: `unsettled-pack-save-${dbCounter++}` });
  adapters.push(adapter);
  return adapter;
}

function createSaveBytes(packs: readonly SavePackReference[]): Uint8Array {
  const sim = createSim({ seed: 24n, contentVersion: "base@0.0.0", autonomousJobs: false });
  try {
    return serializeSnapshot(sim.takeSnapshot().state, { engineVersion: "test", packs });
  } finally {
    sim.dispose();
  }
}

async function storeSave(
  adapter: ReturnType<typeof createIndexedDbPersistenceAdapter>,
  payload: Uint8Array,
): Promise<void> {
  const header = unframeSave(payload).header;
  await adapter.saveSnapshot(
    {
      saveId: "pack-save",
      title: "Pack Save",
      createdAt: 1,
      updatedAt: 1,
      saveSchemaVersion: header.saveSchemaVersion,
      contentVersion: header.contentVersion,
      engineVersion: header.engineVersion,
      activeSnapshotId: "snapshot-1",
      byteLength: payload.byteLength,
      packs: header.packs,
    },
    {
      saveId: "pack-save",
      snapshotId: "snapshot-1",
      createdAt: 1,
      codecVersion: CURRENT_CODEC_VERSION,
      checksum: header.checksum,
      byteLength: payload.byteLength,
      payload,
    },
  );
}

function packRecord(id: string, version: string): ContentPackRecord {
  return {
    id,
    version,
    name: "Maritime Pack",
    manifest: {
      id,
      version,
      name: "Maritime Pack",
      content: {},
    },
    content: {
      resources: [],
      buildings: [],
      professions: [],
      scenarios: [],
    },
    atlases: [],
    byteLength: 0,
    unpackedByteLength: 0,
    fileCount: 1,
  };
}
