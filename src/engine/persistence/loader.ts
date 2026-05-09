import { deserializeSnapshotSave } from "./deserialize";
import { applySnapshotDiff } from "./diff";
import { checkSavePackCompatibility } from "./packCompatibility";
import type {
  AutosaveRecord,
  DecodedSave,
  MigrationLog,
  PersistenceAdapter,
  SavePackReference,
} from "./types";
import { PersistenceError } from "./types";

export interface LoadSavedSnapshotOptions {
  readonly saveId: string;
  readonly snapshotId?: string;
  readonly now?: () => number;
  readonly installedPacks?: readonly SavePackReference[];
  readonly allowMajorPackVersionMismatch?: boolean;
}

export interface LoadAutosavedSnapshotOptions {
  readonly saveId?: string;
  readonly sequence?: number;
  readonly now?: () => number;
  readonly installedPacks?: readonly SavePackReference[];
  readonly allowMajorPackVersionMismatch?: boolean;
}

export async function loadSavedSnapshot(
  adapter: PersistenceAdapter,
  options: LoadSavedSnapshotOptions,
): Promise<DecodedSave> {
  const snapshot = await adapter.loadSnapshot(options.saveId, options.snapshotId);
  const decoded = deserializeSnapshotSave(snapshot.payload);
  await checkDecodedSavePacks(adapter, decoded, options);
  await logMigrationSteps(adapter, {
    saveId: options.saveId,
    snapshotId: snapshot.snapshotId,
    decoded,
    ...(options.now ? { now: options.now } : {}),
  });
  return decoded;
}

export async function loadAutosavedSnapshot(
  adapter: PersistenceAdapter,
  options: LoadAutosavedSnapshotOptions = {},
): Promise<DecodedSave> {
  const autosaves = await adapter.listAutosaves(options.saveId);
  const record =
    options.sequence === undefined
      ? (autosaves[0] ?? null)
      : (autosaves.find((candidate) => candidate.sequence === options.sequence) ?? null);
  if (!record) throw new PersistenceError("not-found", "autosave was not found");
  const payload = autosavePayloadForRecord(record, autosaves);
  const decoded = deserializeSnapshotSave(payload);
  await checkDecodedSavePacks(adapter, decoded, options);
  await logMigrationSteps(adapter, {
    saveId: record.saveId,
    snapshotId: record.snapshotId,
    decoded,
    ...(options.now ? { now: options.now } : {}),
  });
  return decoded;
}

function autosavePayloadForRecord(
  record: AutosaveRecord,
  autosaves: readonly AutosaveRecord[],
): Uint8Array {
  if ((record.kind ?? "full") !== "diff") return record.payload;
  const base = autosaves.find(
    (candidate) =>
      candidate.snapshotId === record.baseSnapshotId && (candidate.kind ?? "full") === "full",
  );
  if (!base) throw new PersistenceError("not-found", "autosave diff base snapshot was not found");
  return applySnapshotDiff(base.payload, record.payload);
}

async function checkDecodedSavePacks(
  adapter: PersistenceAdapter,
  decoded: DecodedSave,
  options: {
    readonly installedPacks?: readonly SavePackReference[];
    readonly allowMajorPackVersionMismatch?: boolean;
  },
): Promise<void> {
  if (decoded.header.packs.length === 0) return;
  const installedPacks = options.installedPacks ?? (await adapter.listPacks());
  checkSavePackCompatibility(decoded.header.packs, installedPacks, {
    ...(options.allowMajorPackVersionMismatch !== undefined
      ? { allowMajorVersionMismatch: options.allowMajorPackVersionMismatch }
      : {}),
  });
}

async function logMigrationSteps(
  adapter: PersistenceAdapter,
  options: {
    readonly saveId: string;
    readonly snapshotId: string;
    readonly now?: () => number;
    readonly decoded: DecodedSave;
  },
): Promise<void> {
  const now = options.now ?? Date.now;
  for (const step of options.decoded.migrationSteps) {
    const createdAt = now();
    const log: MigrationLog = {
      migrationId: `${options.saveId}:${options.snapshotId}:${step.fromVersion}-${step.toVersion}:${createdAt}`,
      saveId: options.saveId,
      snapshotId: options.snapshotId,
      fromVersion: step.fromVersion,
      toVersion: step.toVersion,
      createdAt,
      message: step.message,
    };
    await adapter.putMigrationLog(log);
  }
}
