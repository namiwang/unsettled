// xxhashjs has no default export and stale @types — its `h64(data, seed)`
// returns a `UINT` whose `toString(16)` is the canonical hex digest.
// We pin the seed at 0 so the same bytes always produce the same hash.
import XXH from "xxhashjs";

const HASH_SEED = 0x00000000;

/**
 * Returns a deterministic 64-bit hash of `bytes` as a 16-char lowercase
 * hex string. Stable across runs in the same browser/Node + xxhashjs
 * version. Replay (phase 1.4) treats this as the snapshot identity.
 */
export function hashSnapshot(bytes: Uint8Array): string {
  // xxhashjs accepts ArrayBuffer; pass a tightly-bound view to avoid
  // hashing buffer regions outside the snapshot.
  const view = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer
    : bytes.slice().buffer;
  const digest = XXH.h64(view as ArrayBuffer, HASH_SEED).toString(16);
  // pad to 16 chars so equality checks aren't surprised by leading zeros
  return digest.padStart(16, "0");
}
