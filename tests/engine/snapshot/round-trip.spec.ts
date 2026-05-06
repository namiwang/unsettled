import { describe, expect, it } from "vitest";

import {
  decodeSnapshot,
  encodeSnapshot,
  hashSnapshot,
  loadSnapshot,
  SNAPSHOT_MAGIC,
  SNAPSHOT_MAGIC_BYTES,
  SNAPSHOT_VERSION,
  SnapshotDecodeError,
  type SnapshotState,
  takeSnapshot,
} from "../../../src/engine/snapshot";
import { createWorld } from "../../../src/runtime/world";

function emptyState(overrides: Partial<SnapshotState> = {}): SnapshotState {
  return {
    tick: 0,
    seed: 0n,
    contentVersion: "base@0.0.0",
    width: 4,
    height: 4,
    terrain: new Uint8Array(16),
    entityCount: 0,
    ...overrides,
  };
}

describe("snapshot codec", () => {
  it("magic + version are at the start of every encoded snapshot", () => {
    const bytes = encodeSnapshot(emptyState());
    for (let i = 0; i < SNAPSHOT_MAGIC.length; i++) {
      expect(bytes[i]).toBe(SNAPSHOT_MAGIC[i]);
    }
    const view = new DataView(bytes.buffer);
    expect(view.getUint16(SNAPSHOT_MAGIC_BYTES, true)).toBe(SNAPSHOT_VERSION);
  });

  it("round-trips an empty world", () => {
    const state = emptyState();
    const decoded = decodeSnapshot(encodeSnapshot(state));
    expect(decoded.tick).toBe(state.tick);
    expect(decoded.seed).toBe(state.seed);
    expect(decoded.contentVersion).toBe(state.contentVersion);
    expect(decoded.width).toBe(state.width);
    expect(decoded.height).toBe(state.height);
    expect(Array.from(decoded.terrain)).toEqual(Array.from(state.terrain));
    expect(decoded.entityCount).toBe(0);
  });

  it("round-trips a non-zero tick + seed + populated terrain", () => {
    const terrain = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
    const state = emptyState({
      tick: 1234,
      seed: 0xfeedfacecafebeefn,
      terrain,
    });
    const decoded = decodeSnapshot(encodeSnapshot(state));
    expect(decoded.tick).toBe(1234);
    expect(decoded.seed).toBe(0xfeedfacecafebeefn);
    expect(Array.from(decoded.terrain)).toEqual(Array.from(terrain));
  });

  it("decode rejects bad magic", () => {
    const bytes = encodeSnapshot(emptyState());
    bytes[0] = 0x00;
    expect(() => decodeSnapshot(bytes)).toThrow(SnapshotDecodeError);
  });

  it("decode rejects version mismatch", () => {
    const bytes = encodeSnapshot(emptyState());
    const view = new DataView(bytes.buffer);
    view.setUint16(SNAPSHOT_MAGIC_BYTES, SNAPSHOT_VERSION + 1, true);
    expect(() => decodeSnapshot(bytes)).toThrow(SnapshotDecodeError);
  });

  it("encode rejects mismatched terrain length", () => {
    expect(() =>
      encodeSnapshot(emptyState({ terrain: new Uint8Array(8) })),
    ).toThrow();
  });

  it("encode rejects out-of-range tick", () => {
    expect(() => encodeSnapshot(emptyState({ tick: -1 }))).toThrow();
    expect(() => encodeSnapshot(emptyState({ tick: 0xffffffff + 1 }))).toThrow();
  });

  it("loadSnapshot is decodeSnapshot's public alias", () => {
    const state = emptyState({ tick: 7 });
    expect(loadSnapshot(encodeSnapshot(state)).tick).toBe(7);
  });
});

describe("snapshot determinism + hash", () => {
  it("same state ⇒ identical bytes byte-by-byte", () => {
    const a = encodeSnapshot(emptyState());
    const b = encodeSnapshot(emptyState());
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it("hash is stable for identical input", () => {
    const bytes = encodeSnapshot(emptyState());
    expect(hashSnapshot(bytes)).toBe(hashSnapshot(bytes));
  });

  it("hash differs after one byte of state changes", () => {
    const baseline = hashSnapshot(encodeSnapshot(emptyState()));
    const changed = hashSnapshot(
      encodeSnapshot(
        emptyState({ terrain: new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) }),
      ),
    );
    expect(changed).not.toBe(baseline);
  });

  it("hash differs when only the tick changes", () => {
    expect(hashSnapshot(encodeSnapshot(emptyState({ tick: 1 })))).not.toBe(
      hashSnapshot(encodeSnapshot(emptyState({ tick: 2 }))),
    );
  });

  it("takeSnapshot binds world + tick + content into deterministic bytes", () => {
    const world = createWorld({ seed: 42n });
    const a = takeSnapshot({ tick: 0, contentVersion: "base@0.0.0", world });
    const b = takeSnapshot({ tick: 0, contentVersion: "base@0.0.0", world });
    expect(Array.from(a.bytes)).toEqual(Array.from(b.bytes));
    expect(a.hash).toBe(b.hash);
  });

  it("takeSnapshot bundle stays under 6 KB at 64×64", () => {
    const world = createWorld({ seed: 42n });
    const snap = takeSnapshot({ tick: 0, contentVersion: "base@0.0.0", world });
    expect(snap.bytes.byteLength).toBeLessThan(6 * 1024);
  });
});
