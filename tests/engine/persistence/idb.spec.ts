import "fake-indexeddb/auto";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createIndexedDbPersistenceAdapter,
  CURRENT_CODEC_VERSION,
  CURRENT_SAVE_SCHEMA_VERSION,
  type PersistenceError,
  type SaveMeta,
  type SnapshotPayload,
} from "../../../src/engine/persistence";

let dbCounter = 0;
const adapters: ReturnType<typeof createIndexedDbPersistenceAdapter>[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(adapters.splice(0).map((adapter) => adapter.destroyForTest()));
});

describe("IndexedDbPersistenceAdapter", () => {
  it("opens all stores and round-trips typed records", async () => {
    const adapter = createAdapter();
    const meta = saveMeta("save-a", 10);
    const snapshot = snapshotPayload("save-a", "snap-a");

    await adapter.saveSnapshot(meta, snapshot, {
      saveId: meta.saveId,
      dataUrl: "data:image/png;base64,AA==",
      updatedAt: meta.updatedAt,
    });
    await adapter.putSetting({ key: "volume", value: { music: 0.5 }, updatedAt: 11 });
    await adapter.putAutosave({
      saveId: "autosave",
      sequence: 0,
      snapshotId: "auto-0",
      title: "Autosave 1",
      createdAt: 12,
      saveSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
      contentVersion: "base@0.0.0",
      engineVersion: "test",
      codecVersion: CURRENT_CODEC_VERSION,
      checksum: "abc",
      byteLength: 3,
      payload: new Uint8Array([1, 2, 3]),
    });
    await adapter.putMigrationLog({
      migrationId: "m1",
      saveId: "save-a",
      snapshotId: "snap-a",
      fromVersion: 1,
      toVersion: 2,
      createdAt: 13,
      message: "ok",
    });

    expect(await adapter.getSaveMeta("save-a")).toEqual(meta);
    expect(await adapter.loadSnapshot("save-a")).toEqual(snapshot);
    expect(await adapter.getThumbnail("save-a")).toMatchObject({ saveId: "save-a" });
    expect(await adapter.getSetting("volume")).toMatchObject({ key: "volume" });
    expect(await adapter.listAutosaves("autosave")).toHaveLength(1);
    expect(await adapter.listMigrationLogs("save-a")).toHaveLength(1);
  });

  it("lists saves newest first", async () => {
    const adapter = createAdapter();
    await adapter.putSaveMeta(saveMeta("old", 10));
    await adapter.putSaveMeta(saveMeta("new", 20));

    expect((await adapter.listSaves()).map((save) => save.saveId)).toEqual(["new", "old"]);
  });

  it("deleting a save cascades snapshot, thumbnail, autosave, and migration records", async () => {
    const adapter = createAdapter();
    await adapter.saveSnapshot(saveMeta("save-a", 10), snapshotPayload("save-a", "snap-a"), {
      saveId: "save-a",
      dataUrl: "data:image/png;base64,AA==",
      updatedAt: 10,
    });
    await adapter.putAutosave({
      saveId: "save-a",
      sequence: 0,
      snapshotId: "auto-0",
      title: "Autosave",
      createdAt: 10,
      saveSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
      contentVersion: "base@0.0.0",
      engineVersion: "test",
      codecVersion: CURRENT_CODEC_VERSION,
      checksum: "abc",
      byteLength: 3,
      payload: new Uint8Array([1, 2, 3]),
    });
    await adapter.putMigrationLog({
      migrationId: "m1",
      saveId: "save-a",
      snapshotId: "snap-a",
      fromVersion: 1,
      toVersion: 2,
      createdAt: 10,
      message: "ok",
    });

    await adapter.deleteSave("save-a");

    expect(await adapter.getSaveMeta("save-a")).toBeNull();
    expect(await adapter.getSnapshot("save-a", "snap-a")).toBeNull();
    expect(await adapter.getThumbnail("save-a")).toBeNull();
    expect(await adapter.listAutosaves("save-a")).toHaveLength(0);
    expect(await adapter.listMigrationLogs("save-a")).toHaveLength(0);
  });

  it("surfaces quota failures as typed persistence errors", async () => {
    const adapter = createAdapter();
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    await expect(adapter.putSaveMeta(saveMeta("save-a", 10))).rejects.toMatchObject({
      code: "quota-exceeded",
      name: "PersistenceError",
    } satisfies Partial<PersistenceError>);
  });
});

function createAdapter(): ReturnType<typeof createIndexedDbPersistenceAdapter> {
  const adapter = createIndexedDbPersistenceAdapter({ name: `unsettled-test-${dbCounter++}` });
  adapters.push(adapter);
  return adapter;
}

function saveMeta(saveId: string, updatedAt: number): SaveMeta {
  return {
    saveId,
    title: saveId,
    createdAt: updatedAt,
    updatedAt,
    saveSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
    contentVersion: "base@0.0.0",
    engineVersion: "test",
    activeSnapshotId: "snap-a",
    byteLength: 3,
    thumbnailId: saveId,
  };
}

function snapshotPayload(saveId: string, snapshotId: string): SnapshotPayload {
  return {
    saveId,
    snapshotId,
    createdAt: 10,
    codecVersion: CURRENT_CODEC_VERSION,
    checksum: "abc",
    byteLength: 3,
    payload: new Uint8Array([1, 2, 3]),
  };
}
