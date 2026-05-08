import { type DBSchema, deleteDB, type IDBPDatabase, openDB } from "idb";

import type {
  AutosaveRecord,
  ContentPackRecord,
  MigrationLog,
  PersistenceAdapter,
  SaveMeta,
  SettingsRecord,
  SnapshotPayload,
  Thumbnail,
} from "./types";
import {
  PERSISTENCE_DB_NAME,
  PERSISTENCE_DB_VERSION,
  PersistenceError,
  toPersistenceError,
} from "./types";

interface UnsettledDb extends DBSchema {
  packs: {
    key: string;
    value: ContentPackRecord;
    indexes: { id: string };
  };
  saves: {
    key: string;
    value: SaveMeta;
    indexes: { updatedAt: number };
  };
  snapshots: {
    key: [string, string];
    value: SnapshotPayload;
    indexes: { "by-save": string; createdAt: number };
  };
  autosaves: {
    key: [string, number];
    value: AutosaveRecord;
    indexes: { "by-save": string; createdAt: number };
  };
  settings: {
    key: string;
    value: SettingsRecord;
  };
  thumbnails: {
    key: string;
    value: Thumbnail;
  };
  migrations: {
    key: string;
    value: MigrationLog;
    indexes: { "by-save": string; createdAt: number };
  };
}

export interface IndexedDbPersistenceOptions {
  readonly name?: string;
  readonly version?: number;
  readonly blockedTimeoutMs?: number;
}

export class IndexedDbPersistenceAdapter implements PersistenceAdapter {
  private dbPromise: Promise<IDBPDatabase<UnsettledDb>> | null = null;

  constructor(private readonly options: IndexedDbPersistenceOptions = {}) {}

  async putPack(pack: ContentPackRecord): Promise<void> {
    await this.run(() => this.db().then((db) => db.put("packs", pack)));
  }

  async getPack(packId: string): Promise<ContentPackRecord | null> {
    return this.run(async () =>
      (await this.db()).get("packs", packId).then((value) => value ?? null),
    );
  }

  async listPacks(): Promise<ContentPackRecord[]> {
    return this.run(async () => {
      const packs = await (await this.db()).getAll("packs");
      return packs.sort((left, right) => left.id.localeCompare(right.id));
    });
  }

  async deletePack(packId: string): Promise<void> {
    await this.run(() => this.db().then((db) => db.delete("packs", packId)));
  }

  async putSaveMeta(meta: SaveMeta): Promise<void> {
    await this.run(() => this.db().then((db) => db.put("saves", meta)));
  }

  async getSaveMeta(saveId: string): Promise<SaveMeta | null> {
    return this.run(async () =>
      (await this.db()).get("saves", saveId).then((value) => value ?? null),
    );
  }

  async listSaves(): Promise<SaveMeta[]> {
    return this.run(async () => {
      const saves = await (await this.db()).getAll("saves");
      return saves.sort(
        (left, right) =>
          right.updatedAt - left.updatedAt || right.saveId.localeCompare(left.saveId),
      );
    });
  }

  async deleteSave(saveId: string): Promise<void> {
    await this.run(async () => {
      const db = await this.db();
      const tx = db.transaction(
        ["saves", "snapshots", "autosaves", "thumbnails", "migrations"],
        "readwrite",
      );
      const snapshotKeys = await tx.objectStore("snapshots").index("by-save").getAllKeys(saveId);
      for (const key of snapshotKeys) await tx.objectStore("snapshots").delete(key);
      const autosaveKeys = await tx.objectStore("autosaves").index("by-save").getAllKeys(saveId);
      for (const key of autosaveKeys) await tx.objectStore("autosaves").delete(key);
      const migrationKeys = await tx.objectStore("migrations").index("by-save").getAllKeys(saveId);
      for (const key of migrationKeys) await tx.objectStore("migrations").delete(key);
      await tx.objectStore("thumbnails").delete(saveId);
      await tx.objectStore("saves").delete(saveId);
      await tx.done;
    });
  }

  async putSnapshot(snapshot: SnapshotPayload): Promise<void> {
    await this.run(() => this.db().then((db) => db.put("snapshots", snapshot)));
  }

  async getSnapshot(saveId: string, snapshotId: string): Promise<SnapshotPayload | null> {
    return this.run(async () =>
      (await this.db()).get("snapshots", [saveId, snapshotId]).then((value) => value ?? null),
    );
  }

  async listSnapshots(saveId: string): Promise<SnapshotPayload[]> {
    return this.run(async () => {
      const snapshots = await (await this.db()).getAllFromIndex("snapshots", "by-save", saveId);
      return snapshots.sort((left, right) => right.createdAt - left.createdAt);
    });
  }

  async deleteSnapshot(saveId: string, snapshotId: string): Promise<void> {
    await this.run(() => this.db().then((db) => db.delete("snapshots", [saveId, snapshotId])));
  }

  async saveSnapshot(
    meta: SaveMeta,
    snapshot: SnapshotPayload,
    thumbnail?: Thumbnail,
  ): Promise<void> {
    await this.run(async () => {
      const db = await this.db();
      const stores = thumbnail ? ["saves", "snapshots", "thumbnails"] : ["saves", "snapshots"];
      const tx = db.transaction(stores as ["saves", "snapshots", "thumbnails"], "readwrite");
      await tx.objectStore("snapshots").put(snapshot);
      await tx.objectStore("saves").put(meta);
      if (thumbnail) await tx.objectStore("thumbnails").put(thumbnail);
      await tx.done;
    });
  }

  async loadSnapshot(saveId: string, snapshotId?: string): Promise<SnapshotPayload> {
    return this.run(async () => {
      const meta = await this.getSaveMeta(saveId);
      if (!meta) throw new PersistenceError("not-found", `save ${saveId} was not found`);
      const id = snapshotId ?? meta.activeSnapshotId;
      const snapshot = await this.getSnapshot(saveId, id);
      if (!snapshot) throw new PersistenceError("not-found", `snapshot ${id} was not found`);
      return snapshot;
    });
  }

  async putAutosave(record: AutosaveRecord): Promise<void> {
    await this.run(() => this.db().then((db) => db.put("autosaves", record)));
  }

  async listAutosaves(saveId?: string): Promise<AutosaveRecord[]> {
    return this.run(async () => {
      const db = await this.db();
      const records = saveId
        ? await db.getAllFromIndex("autosaves", "by-save", saveId)
        : await db.getAll("autosaves");
      return records.sort((left, right) => right.createdAt - left.createdAt);
    });
  }

  async deleteAutosave(saveId: string, sequence: number): Promise<void> {
    await this.run(() => this.db().then((db) => db.delete("autosaves", [saveId, sequence])));
  }

  async putSetting<T>(record: SettingsRecord<T>): Promise<void> {
    await this.run(() => this.db().then((db) => db.put("settings", record)));
  }

  async getSetting<T = unknown>(key: string): Promise<SettingsRecord<T> | null> {
    return this.run(async () =>
      (await this.db())
        .get("settings", key)
        .then((value) => (value as SettingsRecord<T> | undefined) ?? null),
    );
  }

  async putThumbnail(thumbnail: Thumbnail): Promise<void> {
    await this.run(() => this.db().then((db) => db.put("thumbnails", thumbnail)));
  }

  async getThumbnail(saveId: string): Promise<Thumbnail | null> {
    return this.run(async () =>
      (await this.db()).get("thumbnails", saveId).then((value) => value ?? null),
    );
  }

  async putMigrationLog(log: MigrationLog): Promise<void> {
    await this.run(() => this.db().then((db) => db.put("migrations", log)));
  }

  async listMigrationLogs(saveId?: string): Promise<MigrationLog[]> {
    return this.run(async () => {
      const db = await this.db();
      const logs = saveId
        ? await db.getAllFromIndex("migrations", "by-save", saveId)
        : await db.getAll("migrations");
      return logs.sort((left, right) => right.createdAt - left.createdAt);
    });
  }

  async estimateUsage(): Promise<{ usage?: number; quota?: number }> {
    if (typeof navigator === "undefined" || !navigator.storage?.estimate) return {};
    return navigator.storage.estimate();
  }

  async requestPersistence(): Promise<boolean> {
    if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
    return navigator.storage.persist();
  }

  async destroyForTest(): Promise<void> {
    const db = this.dbPromise ? await this.dbPromise.catch(() => null) : null;
    db?.close();
    this.dbPromise = null;
    await deleteDB(this.options.name ?? PERSISTENCE_DB_NAME);
  }

  private async db(): Promise<IDBPDatabase<UnsettledDb>> {
    if (!this.dbPromise) this.dbPromise = openUnsettledDb(this.options);
    return this.dbPromise;
  }

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw toPersistenceError(error);
    }
  }
}

export function createIndexedDbPersistenceAdapter(
  options: IndexedDbPersistenceOptions = {},
): IndexedDbPersistenceAdapter {
  return new IndexedDbPersistenceAdapter(options);
}

async function openUnsettledDb(
  options: IndexedDbPersistenceOptions,
): Promise<IDBPDatabase<UnsettledDb>> {
  let blocked = false;
  const openPromise = openDB<UnsettledDb>(
    options.name ?? PERSISTENCE_DB_NAME,
    options.version ?? PERSISTENCE_DB_VERSION,
    {
      upgrade(db) {
        if (!db.objectStoreNames.contains("packs")) {
          const store = db.createObjectStore("packs", { keyPath: "id" });
          store.createIndex("id", "id", { unique: true });
        }
        if (!db.objectStoreNames.contains("saves")) {
          const store = db.createObjectStore("saves", { keyPath: "saveId" });
          store.createIndex("updatedAt", "updatedAt");
        }
        if (!db.objectStoreNames.contains("snapshots")) {
          const store = db.createObjectStore("snapshots", { keyPath: ["saveId", "snapshotId"] });
          store.createIndex("by-save", "saveId");
          store.createIndex("createdAt", "createdAt");
        }
        if (!db.objectStoreNames.contains("autosaves")) {
          const store = db.createObjectStore("autosaves", { keyPath: ["saveId", "sequence"] });
          store.createIndex("by-save", "saveId");
          store.createIndex("createdAt", "createdAt");
        }
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("thumbnails")) {
          db.createObjectStore("thumbnails", { keyPath: "saveId" });
        }
        if (!db.objectStoreNames.contains("migrations")) {
          const store = db.createObjectStore("migrations", { keyPath: "migrationId" });
          store.createIndex("by-save", "saveId");
          store.createIndex("createdAt", "createdAt");
        }
      },
      blocked() {
        blocked = true;
      },
    },
  );
  const blockedTimeoutMs = options.blockedTimeoutMs ?? 1_500;
  const blockedPromise = new Promise<never>((_, reject) => {
    setTimeout(() => {
      if (blocked) reject(new PersistenceError("blocked", "another tab is upgrading saves"));
    }, blockedTimeoutMs);
  });
  return Promise.race([openPromise, blockedPromise]);
}
