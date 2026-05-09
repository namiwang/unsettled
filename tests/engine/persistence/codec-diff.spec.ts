import "fake-indexeddb/auto";

import { deflate } from "pako";
import { afterEach, describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";
import {
  applySnapshotDiff,
  AUTOSAVE_INTERVAL_TICKS,
  createIndexedDbPersistenceAdapter,
  createSnapshotDiff,
  CURRENT_CODEC_VERSION,
  deserializeSnapshotSave,
  frameSave,
  LEGACY_PAKO_CODEC_VERSION,
  loadAutosavedSnapshot,
  serializeSnapshot,
  snapshotToSaveBody,
  stableStringify,
  unframeSave,
  writeAutosave,
} from "../../../src/engine/persistence";
import { checksumBytes } from "../../../src/engine/persistence/checksum";
import type { SnapshotState } from "../../../src/engine/snapshot";

const adapters: ReturnType<typeof createIndexedDbPersistenceAdapter>[] = [];
let dbCounter = 0;

afterEach(async () => {
  await Promise.all(adapters.splice(0).map((adapter) => adapter.destroyForTest()));
});

describe("persistence codec v2 and autosave diffs", () => {
  it("writes codec v2 saves with size-inspector metadata and still loads pako codec v1", () => {
    const sim = createSim({ seed: 61n, autonomousJobs: false });
    try {
      const state = sim.takeSnapshot().state;
      const v2 = serializeSnapshot(state);
      const decoded = deserializeSnapshotSave(v2);
      expect(decoded.header.codecVersion).toBe(CURRENT_CODEC_VERSION);
      expect(decoded.header.codecName).toBe("zstd-fallback");
      expect(decoded.header.uncompressedByteLength).toBeGreaterThan(decoded.header.byteLength);
      expect(decoded.snapshot.tick).toBe(state.tick);

      const legacy = legacyPakoSave(state);
      const legacyDecoded = deserializeSnapshotSave(legacy);
      expect(legacyDecoded.header.codecVersion).toBe(LEGACY_PAKO_CODEC_VERSION);
      expect(legacyDecoded.snapshot.seed).toBe(state.seed);
    } finally {
      sim.dispose();
    }
  });

  it("creates whole-snapshot byte diffs that stitch back to the target save", () => {
    const sim = createSim({ seed: 62n, autonomousJobs: false });
    try {
      const base = serializeSnapshot(sim.takeSnapshot().state);
      sim.tickOnce();
      const target = serializeSnapshot(sim.takeSnapshot().state);

      const diff = createSnapshotDiff(base, target);
      expect(diff.info.targetByteLength).toBe(target.byteLength);
      expect(Array.from(applySnapshotDiff(base, diff.payload))).toEqual(Array.from(target));
    } finally {
      sim.dispose();
    }
  });

  it("keeps representative 384²/1500 codec-v2 saves under 60% of the legacy pako baseline", () => {
    const sim = createSim({
      seed: 65n,
      width: 384,
      height: 384,
      citizenCount: 1500,
      autonomousJobs: false,
      defaultStockpile: false,
    });
    try {
      const state = sim.takeSnapshot().state;
      const bytes = serializeSnapshot(state);
      const header = unframeSave(bytes).header;
      const decoded = deserializeSnapshotSave(bytes);

      expect(header.legacyByteLength).toBeGreaterThan(0);
      expect(header.byteLength / (header.legacyByteLength ?? 1)).toBeLessThanOrEqual(0.6);
      expect(decoded.snapshot.width).toBe(384);
      expect(decoded.snapshot.citizens).toHaveLength(1500);
      expect(checksumBytes(decoded.snapshot.terrain)).toBe(checksumBytes(state.terrain));
      expect(stableStringify(decoded.snapshot.runtime.resourceNodes)).toBe(
        stableStringify(state.runtime.resourceNodes),
      );
    } finally {
      sim.dispose();
    }
  }, 60_000);

  it("loads diff autosaves by applying them to the retained full autosave", async () => {
    const adapter = createAdapter();
    const sim = createSim({ seed: 63n, autonomousJobs: false });
    try {
      const full = await writeAutosave(adapter, sim.takeSnapshot(), AUTOSAVE_INTERVAL_TICKS, 1);
      sim.tickOnce();
      const diff = await writeAutosave(adapter, sim.takeSnapshot(), AUTOSAVE_INTERVAL_TICKS * 2, 2);

      expect(full.kind).toBe("full");
      expect(diff.kind).toBe("diff");
      const decoded = await loadAutosavedSnapshot(adapter, { sequence: diff.sequence });
      expect(decoded.snapshot.tick).toBe(sim.takeSnapshot().state.tick);
    } finally {
      sim.dispose();
    }
  });
});

function legacyPakoSave(state: SnapshotState): Uint8Array {
  const body = snapshotToSaveBody(state);
  const bodyBytes = new TextEncoder().encode(stableStringify(body));
  const compressed = deflate(bodyBytes, { level: 6 });
  return frameSave(
    {
      saveSchemaVersion: 10,
      contentVersion: state.contentVersion,
      engineVersion: "test",
      codecVersion: LEGACY_PAKO_CODEC_VERSION,
      packs: [],
      tick: state.tick,
      seed: state.seed.toString(),
      checksum: checksumBytes(compressed),
      byteLength: compressed.byteLength,
    },
    compressed,
  );
}

function createAdapter(): ReturnType<typeof createIndexedDbPersistenceAdapter> {
  const adapter = createIndexedDbPersistenceAdapter({
    name: `unsettled-codec-diff-${dbCounter++}`,
  });
  adapters.push(adapter);
  return adapter;
}
