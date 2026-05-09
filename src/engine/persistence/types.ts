import type { ContentPackRecord } from "../../content/packs/types";
import type { SnapshotState } from "../snapshot";
export type { ContentPackRecord } from "../../content/packs/types";

export const PERSISTENCE_DB_NAME = "unsettled";
export const PERSISTENCE_DB_VERSION = 2;
export const CURRENT_SAVE_SCHEMA_VERSION = 10;
export const CURRENT_CODEC_VERSION = 2;
export const AUTOSAVE_SLOT_COUNT = 3;

export type PersistenceErrorCode =
  | "blocked"
  | "checksum-mismatch"
  | "decode"
  | "missing-pack"
  | "not-found"
  | "pack-version-mismatch"
  | "quota-exceeded"
  | "unsupported-codec"
  | "unknown-version";

export class PersistenceError extends Error {
  readonly code: PersistenceErrorCode;

  constructor(code: PersistenceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PersistenceError";
    this.code = code;
  }
}

export interface SaveFileHeader {
  readonly saveSchemaVersion: number;
  readonly contentVersion: string;
  readonly engineVersion: string;
  readonly codecVersion: number;
  readonly packs: readonly SavePackReference[];
  readonly tick: number;
  readonly seed: string;
  readonly checksum: string;
  readonly byteLength: number;
  readonly codecName?: string;
  readonly uncompressedByteLength?: number;
  readonly legacyByteLength?: number;
}

export interface SavePackReference {
  readonly id: string;
  readonly version: string;
}

export interface SaveMeta {
  readonly saveId: string;
  readonly title: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly saveSchemaVersion: number;
  readonly contentVersion: string;
  readonly engineVersion: string;
  readonly activeSnapshotId: string;
  readonly byteLength: number;
  readonly codecVersion?: number;
  readonly codecName?: string;
  readonly uncompressedByteLength?: number;
  readonly legacyByteLength?: number;
  readonly packs?: readonly SavePackReference[];
  readonly thumbnailId?: string;
}

export interface SnapshotPayload {
  readonly saveId: string;
  readonly snapshotId: string;
  readonly createdAt: number;
  readonly codecVersion: number;
  readonly checksum: string;
  readonly byteLength: number;
  readonly payload: Uint8Array;
}

export interface AutosaveRecord {
  readonly saveId: string;
  readonly sequence: number;
  readonly snapshotId: string;
  readonly title: string;
  readonly createdAt: number;
  readonly saveSchemaVersion: number;
  readonly contentVersion: string;
  readonly engineVersion: string;
  readonly codecVersion: number;
  readonly checksum: string;
  readonly byteLength: number;
  readonly packs?: readonly SavePackReference[];
  readonly kind?: "full" | "diff";
  readonly baseSnapshotId?: string;
  readonly baseChecksum?: string;
  readonly fullByteLength?: number;
  readonly codecName?: string;
  readonly uncompressedByteLength?: number;
  readonly legacyByteLength?: number;
  readonly payload: Uint8Array;
}

export interface SettingsRecord<T = unknown> {
  readonly key: string;
  readonly value: T;
  readonly updatedAt: number;
}

export interface Thumbnail {
  readonly saveId: string;
  readonly dataUrl: string;
  readonly updatedAt: number;
}

export interface MigrationLog {
  readonly migrationId: string;
  readonly saveId?: string;
  readonly snapshotId?: string;
  readonly fromVersion: number;
  readonly toVersion: number;
  readonly createdAt: number;
  readonly message: string;
}

export interface MigrationStepLog {
  readonly fromVersion: number;
  readonly toVersion: number;
  readonly message: string;
}

export interface DecodedSave {
  readonly header: SaveFileHeader;
  readonly snapshot: SnapshotState;
  readonly migrationSteps: readonly MigrationStepLog[];
}

export interface PersistenceAdapter {
  putPack(pack: ContentPackRecord): Promise<void>;
  getPack(packId: string): Promise<ContentPackRecord | null>;
  listPacks(): Promise<ContentPackRecord[]>;
  deletePack(packId: string): Promise<void>;
  putSaveMeta(meta: SaveMeta): Promise<void>;
  getSaveMeta(saveId: string): Promise<SaveMeta | null>;
  listSaves(): Promise<SaveMeta[]>;
  deleteSave(saveId: string): Promise<void>;
  putSnapshot(snapshot: SnapshotPayload): Promise<void>;
  getSnapshot(saveId: string, snapshotId: string): Promise<SnapshotPayload | null>;
  listSnapshots(saveId: string): Promise<SnapshotPayload[]>;
  deleteSnapshot(saveId: string, snapshotId: string): Promise<void>;
  saveSnapshot(meta: SaveMeta, snapshot: SnapshotPayload, thumbnail?: Thumbnail): Promise<void>;
  loadSnapshot(saveId: string, snapshotId?: string): Promise<SnapshotPayload>;
  putAutosave(record: AutosaveRecord): Promise<void>;
  listAutosaves(saveId?: string): Promise<AutosaveRecord[]>;
  deleteAutosave(saveId: string, sequence: number): Promise<void>;
  putSetting<T>(record: SettingsRecord<T>): Promise<void>;
  getSetting<T = unknown>(key: string): Promise<SettingsRecord<T> | null>;
  putThumbnail(thumbnail: Thumbnail): Promise<void>;
  getThumbnail(saveId: string): Promise<Thumbnail | null>;
  putMigrationLog(log: MigrationLog): Promise<void>;
  listMigrationLogs(saveId?: string): Promise<MigrationLog[]>;
  estimateUsage(): Promise<{ usage?: number; quota?: number }>;
  requestPersistence(): Promise<boolean>;
}

export function isPersistenceError(error: unknown): error is PersistenceError {
  return error instanceof PersistenceError;
}

export function toPersistenceError(
  error: unknown,
  fallbackCode: PersistenceErrorCode = "decode",
): PersistenceError {
  if (error instanceof PersistenceError) return error;
  const name = readErrorName(error);
  const message = error instanceof Error ? error.message : String(error);
  if (name === "QuotaExceededError") {
    return new PersistenceError("quota-exceeded", message || "storage quota exceeded", {
      cause: error,
    });
  }
  if (name === "VersionError" || name === "InvalidStateError" || name === "AbortError") {
    return new PersistenceError(fallbackCode, message || "IndexedDB operation failed", {
      cause: error,
    });
  }
  return new PersistenceError(fallbackCode, message || "persistence operation failed", {
    cause: error,
  });
}

function readErrorName(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const name = (error as { name?: unknown }).name;
  return typeof name === "string" ? name : null;
}
