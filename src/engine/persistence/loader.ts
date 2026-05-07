import { deserializeSnapshotSave } from "./deserialize";
import type { DecodedSave, MigrationLog, PersistenceAdapter } from "./types";
import { PersistenceError } from "./types";

export interface LoadSavedSnapshotOptions {
  readonly saveId: string;
  readonly snapshotId?: string;
  readonly now?: () => number;
}

export interface LoadAutosavedSnapshotOptions {
  readonly saveId?: string;
  readonly sequence?: number;
  readonly now?: () => number;
}

export async function loadSavedSnapshot(
  adapter: PersistenceAdapter,
  options: LoadSavedSnapshotOptions,
): Promise<DecodedSave> {
  const snapshot = await adapter.loadSnapshot(options.saveId, options.snapshotId);
  const decoded = deserializeSnapshotSave(snapshot.payload);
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
  const decoded = deserializeSnapshotSave(record.payload);
  await logMigrationSteps(adapter, {
    saveId: record.saveId,
    snapshotId: record.snapshotId,
    decoded,
    ...(options.now ? { now: options.now } : {}),
  });
  return decoded;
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
