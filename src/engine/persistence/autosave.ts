import { TICKS_PER_MONTH } from "../../runtime/calendar";
import type { SimSnapshot } from "../snapshot";
import { checksumBytes } from "./checksum";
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
  const payload = serializeSnapshot(snapshot.state, { packs: savePacks });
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
    checksum: checksumBytes(payload),
    byteLength: payload.byteLength,
    packs: savePacks,
    payload,
  };
  await adapter.putAutosave(record);
  await pruneAutosaves(adapter, AUTOSAVE_SAVE_ID, AUTOSAVE_SLOT_COUNT);
  return record;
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
