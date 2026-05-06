import { SNAPSHOT_MAGIC, SNAPSHOT_VERSION, type SnapshotState } from "./format";

const TEXT_ENCODER = new TextEncoder();

/**
 * Serializes `state` to a new `Uint8Array`. Pure: same input → identical
 * bytes (no allocation order, no hash-map traversal). Hashing happens
 * separately in `hash.ts`.
 */
export function encodeSnapshot(state: SnapshotState): Uint8Array {
  if (state.terrain.length !== state.width * state.height) {
    throw new Error(
      `terrain length (${state.terrain.length}) ≠ width*height (${state.width * state.height})`,
    );
  }
  if (state.tick < 0 || !Number.isInteger(state.tick) || state.tick > 0xffffffff) {
    throw new RangeError(`tick must be a u32 (got ${state.tick})`);
  }
  if (state.entityCount < 0 || !Number.isInteger(state.entityCount)) {
    throw new RangeError(`entityCount must be a non-negative integer`);
  }

  const contentBytes = TEXT_ENCODER.encode(state.contentVersion);

  // header bytes: magic(4) + ver(2) + tick(4) + seedLo(4) + seedHi(4)
  //              + contentLen(2) + contentBytes
  //              + width(4) + height(4) + terrainBytes
  //              + entityCount(4)
  const headerBytes = 4 + 2 + 4 + 4 + 4 + 2 + contentBytes.length;
  const total = headerBytes + 4 + 4 + state.terrain.length + 4;
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  let off = 0;
  buf.set(SNAPSHOT_MAGIC, off);
  off += SNAPSHOT_MAGIC.length;
  view.setUint16(off, SNAPSHOT_VERSION, true);
  off += 2;
  view.setUint32(off, state.tick >>> 0, true);
  off += 4;

  const seed = BigInt.asUintN(64, state.seed);
  const seedLo = Number(seed & 0xffffffffn);
  const seedHi = Number((seed >> 32n) & 0xffffffffn);
  view.setUint32(off, seedLo >>> 0, true);
  off += 4;
  view.setUint32(off, seedHi >>> 0, true);
  off += 4;

  view.setUint16(off, contentBytes.length, true);
  off += 2;
  buf.set(contentBytes, off);
  off += contentBytes.length;

  view.setUint32(off, state.width >>> 0, true);
  off += 4;
  view.setUint32(off, state.height >>> 0, true);
  off += 4;
  buf.set(state.terrain, off);
  off += state.terrain.length;

  view.setUint32(off, state.entityCount >>> 0, true);
  off += 4;

  if (off !== total) {
    throw new Error(`encode bug: wrote ${off} bytes, expected ${total}`);
  }
  return buf;
}
