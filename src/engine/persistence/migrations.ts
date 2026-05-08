import { migrationV1ToV2 } from "./migrations/v1-to-v2";
import { migrationV2ToV3 } from "./migrations/v2-to-v3";
import { migrationV3ToV4 } from "./migrations/v3-to-v4";
import { migrationV4ToV5 } from "./migrations/v4-to-v5";
import { migrationV5ToV6 } from "./migrations/v5-to-v6";
import { migrationV6ToV7 } from "./migrations/v6-to-v7";
import { migrationV7ToV8 } from "./migrations/v7-to-v8";
import { migrationV8ToV9 } from "./migrations/v8-to-v9";
import { migrationV9ToV10 } from "./migrations/v9-to-v10";
import type { SerializedSaveBody } from "./serialize";
import { sortValue } from "./stableJson";
import type { MigrationStepLog, SaveFileHeader } from "./types";
import { CURRENT_SAVE_SCHEMA_VERSION, PersistenceError } from "./types";

export interface Migration {
  readonly from: number;
  readonly to: number;
  readonly message: string;
  apply(body: SerializedSaveBody): SerializedSaveBody;
}

export interface MigrationResult {
  readonly header: SaveFileHeader;
  readonly body: SerializedSaveBody;
  readonly steps: readonly MigrationStepLog[];
}

export const MIGRATIONS: readonly Migration[] = [
  migrationV1ToV2,
  migrationV2ToV3,
  migrationV3ToV4,
  migrationV4ToV5,
  migrationV5ToV6,
  migrationV6ToV7,
  migrationV7ToV8,
  migrationV8ToV9,
  migrationV9ToV10,
];

export function runMigrations(
  header: SaveFileHeader,
  body: SerializedSaveBody,
  targetVersion = CURRENT_SAVE_SCHEMA_VERSION,
): MigrationResult {
  if (!Number.isInteger(header.saveSchemaVersion) || header.saveSchemaVersion < 1) {
    throw new PersistenceError("unknown-version", "save schema version is missing or invalid");
  }
  if (header.saveSchemaVersion > targetVersion) {
    throw new PersistenceError(
      "unknown-version",
      `save schema version ${header.saveSchemaVersion} is newer than supported ${targetVersion}`,
    );
  }

  let version = header.saveSchemaVersion;
  let current = deepCopyBody(body);
  const steps: MigrationStepLog[] = [];
  while (version < targetVersion) {
    const migration = MIGRATIONS.find((candidate) => candidate.from === version);
    if (!migration || migration.to <= version || migration.to > targetVersion) {
      throw new PersistenceError(
        "unknown-version",
        `no migration path from save schema ${version} to ${targetVersion}`,
      );
    }
    current = deepCopyBody(migration.apply(deepCopyBody(current)));
    steps.push({
      fromVersion: migration.from,
      toVersion: migration.to,
      message: migration.message,
    });
    version = migration.to;
  }

  return {
    header: {
      ...header,
      saveSchemaVersion: targetVersion,
      ...(steps.length > 0 ? { tick: current.tick } : {}),
    },
    body: current,
    steps,
  };
}

function deepCopyBody(body: SerializedSaveBody): SerializedSaveBody {
  return JSON.parse(JSON.stringify(sortValue(body))) as SerializedSaveBody;
}
