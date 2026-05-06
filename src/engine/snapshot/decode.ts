import {
  SNAPSHOT_MAGIC,
  SNAPSHOT_MAGIC_BYTES,
  SNAPSHOT_VERSION,
  type SnapshotState,
} from "./format";

const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

export class SnapshotDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotDecodeError";
  }
}

/**
 * Round-trip companion to `encodeSnapshot`. Rejects byte streams whose
 * magic or version do not match. Phase 2.4 layers a migration runner on
 * top — until then, decode is strict.
 */
export function decodeSnapshot(bytes: Uint8Array): SnapshotState {
  if (bytes.byteLength < SNAPSHOT_MAGIC_BYTES + 2) {
    throw new SnapshotDecodeError("snapshot too short for header");
  }
  for (let i = 0; i < SNAPSHOT_MAGIC.length; i++) {
    if (bytes[i] !== SNAPSHOT_MAGIC[i]) {
      throw new SnapshotDecodeError("bad magic — not an unsettled snapshot");
    }
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = SNAPSHOT_MAGIC_BYTES;

  const version = view.getUint16(off, true);
  off += 2;
  if (version !== SNAPSHOT_VERSION) {
    throw new SnapshotDecodeError(
      `snapshot version mismatch: expected ${SNAPSHOT_VERSION}, got ${version}`,
    );
  }

  const tick = view.getUint32(off, true);
  off += 4;
  const seedLo = BigInt(view.getUint32(off, true));
  off += 4;
  const seedHi = BigInt(view.getUint32(off, true));
  off += 4;
  const seed = (seedHi << 32n) | seedLo;

  const contentLen = view.getUint16(off, true);
  off += 2;
  const contentBytes = bytes.subarray(off, off + contentLen);
  off += contentLen;
  const contentVersion = TEXT_DECODER.decode(contentBytes);

  const width = view.getUint32(off, true);
  off += 4;
  const height = view.getUint32(off, true);
  off += 4;
  const terrainLen = width * height;
  if (off + terrainLen + 4 > bytes.byteLength) {
    throw new SnapshotDecodeError("snapshot truncated in terrain block");
  }
  // copy into a fresh Uint8Array so the snapshot isn't aliased to the
  // decode buffer (which the caller may mutate or release).
  const terrain = new Uint8Array(bytes.subarray(off, off + terrainLen));
  off += terrainLen;

  const entityCount = view.getUint32(off, true);
  off += 4;

  if (off !== bytes.byteLength) {
    throw new SnapshotDecodeError(
      `decode bug: ${bytes.byteLength - off} trailing bytes after entity table`,
    );
  }

  return { tick, seed, contentVersion, width, height, terrain, entityCount };
}
