import { TICKS_PER_MONTH } from "../../runtime/calendar";
import type { SimSnapshot } from "../snapshot";
import { checksumBytes } from "./checksum";
import { unframeSave } from "./deserialize";
import { createSnapshotDiff } from "./diff";
import { normalizeSavePackReferences } from "./packCompatibility";
import { serializeSnapshot } from "./serialize";
import {
  AUTOSAVE_SLOT_COUNT,
  type AutosaveRecord,
  CURRENT_CODEC_VERSION,
  CURRENT_SAVE_SCHEMA_VERSION,
  type PersistenceAdapter,
  type SavePackReference,
} from "./types";

export const AUTOSAVE_SAVE_ID = "autosave";
export const AUTOSAVE_INTERVAL_TICKS = TICKS_PER_MONTH;

export async function writeAutosave(
  adapter: PersistenceAdapter,
  snapshot: SimSnapshot,
  tick: number,
  now = Date.now(),
  packs: readonly SavePackReference[] = [],
): Promise<AutosaveRecord> {
  const sequence = autosaveSequenceForTick(tick);
  const savePacks = normalizeSavePackReferences(packs);
  const fullPayload = serializeSnapshot(snapshot.state, { packs: savePacks });
  const fullHeader = unframeSave(fullPayload).header;
  const existingAutosaves = await adapter.listAutosaves(AUTOSAVE_SAVE_ID);
  const baseAutosave = latestFullAutosave(existingAutosaves);
  const diff =
    sequence !== 0 && baseAutosave ? createSnapshotDiff(baseAutosave.payload, fullPayload) : null;
  const payload = diff?.payload ?? fullPayload;
  const checksum = diff?.info.targetChecksum ?? checksumBytes(payload);
  const diffFields =
    diff && baseAutosave
      ? {
          baseSnapshotId: baseAutosave.snapshotId,
          baseChecksum: diff.info.baseChecksum,
          fullByteLength: diff.info.targetByteLength,
        }
      : {};
  const compressionFields = {
    ...(fullHeader.codecName !== undefined ? { codecName: fullHeader.codecName } : {}),
    ...(fullHeader.uncompressedByteLength !== undefined
      ? { uncompressedByteLength: fullHeader.uncompressedByteLength }
      : {}),
    ...(fullHeader.legacyByteLength !== undefined
      ? { legacyByteLength: fullHeader.legacyByteLength }
      : {}),
  };
  const record: AutosaveRecord = {
    saveId: AUTOSAVE_SAVE_ID,
    sequence,
    snapshotId: `autosave-${sequence}-${snapshot.state.tick}`,
    title: `Autosave ${sequence + 1}`,
    createdAt: now,
    saveSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
    contentVersion: snapshot.state.contentVersion,
    engineVersion: typeof __ENGINE_VERSION__ !== "undefined" ? __ENGINE_VERSION__ : "unknown",
    codecVersion: CURRENT_CODEC_VERSION,
    checksum,
    byteLength: payload.byteLength,
    packs: savePacks,
    kind: diff ? "diff" : "full",
    ...diffFields,
    ...compressionFields,
    payload,
  };
  await adapter.putAutosave(record);
  await pruneAutosaves(adapter, AUTOSAVE_SAVE_ID, AUTOSAVE_SLOT_COUNT);
  return record;
}

function latestFullAutosave(records: readonly AutosaveRecord[]): AutosaveRecord | null {
  return (
    records
      .filter((record) => (record.kind ?? "full") === "full")
      .sort((left, right) => right.createdAt - left.createdAt)[0] ?? null
  );
}

export async function pruneAutosaves(
  adapter: PersistenceAdapter,
  saveId = AUTOSAVE_SAVE_ID,
  keep = AUTOSAVE_SLOT_COUNT,
): Promise<void> {
  const records = await adapter.listAutosaves(saveId);
  for (const record of records.slice(keep)) {
    await adapter.deleteAutosave(record.saveId, record.sequence);
  }
}

export function shouldAutosaveTick(lastAutosaveMonth: number, tick: number): boolean {
  if (tick < AUTOSAVE_INTERVAL_TICKS) return false;
  return Math.floor(tick / AUTOSAVE_INTERVAL_TICKS) > lastAutosaveMonth;
}

export function autosaveSequenceForTick(tick: number): number {
  const monthIndex = Math.max(1, Math.floor(tick / AUTOSAVE_INTERVAL_TICKS));
  return (monthIndex - 1) % AUTOSAVE_SLOT_COUNT;
}
