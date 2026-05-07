import {
  SNAPSHOT_MAGIC,
  SNAPSHOT_MAGIC_BYTES,
  SNAPSHOT_VERSION,
  type SnapshotCitizen,
  type SnapshotState,
} from "./format";

const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

export class SnapshotDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotDecodeError";
  }
}

export function decodeSnapshot(bytes: Uint8Array): SnapshotState {
  if (bytes.byteLength < SNAPSHOT_MAGIC_BYTES + 2) {
    throw new SnapshotDecodeError("snapshot too short for header");
  }
  for (let magicIndex = 0; magicIndex < SNAPSHOT_MAGIC.length; magicIndex++) {
    if (bytes[magicIndex] !== SNAPSHOT_MAGIC[magicIndex]) {
      throw new SnapshotDecodeError("bad magic - not an unsettled snapshot");
    }
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = SNAPSHOT_MAGIC_BYTES;

  const version = view.getUint16(offset, true);
  offset += 2;
  if (version !== SNAPSHOT_VERSION) {
    throw new SnapshotDecodeError(
      "snapshot version mismatch: expected " + SNAPSHOT_VERSION + ", got " + version,
    );
  }

  const tick = view.getUint32(offset, true);
  offset += 4;
  const seedLo = BigInt(view.getUint32(offset, true));
  offset += 4;
  const seedHi = BigInt(view.getUint32(offset, true));
  offset += 4;
  const seed = (seedHi << 32n) | seedLo;

  const contentLen = view.getUint16(offset, true);
  offset += 2;
  const contentBytes = bytes.subarray(offset, offset + contentLen);
  offset += contentLen;
  const contentVersion = TEXT_DECODER.decode(contentBytes);

  const width = view.getUint32(offset, true);
  offset += 4;
  const height = view.getUint32(offset, true);
  offset += 4;
  const terrainLen = width * height;
  if (offset + terrainLen + 4 > bytes.byteLength) {
    throw new SnapshotDecodeError("snapshot truncated in terrain block");
  }
  const terrain = new Uint8Array(bytes.subarray(offset, offset + terrainLen));
  offset += terrainLen;

  const entityCount = view.getUint32(offset, true);
  offset += 4;
  const citizens: SnapshotCitizen[] = [];
  for (let citizenIndex = 0; citizenIndex < entityCount; citizenIndex++) {
    const read = readCitizen(view, bytes, offset);
    citizens.push(read.citizen);
    offset = read.offset;
  }

  if (offset !== bytes.byteLength) {
    throw new SnapshotDecodeError(
      "decode bug: " + (bytes.byteLength - offset) + " trailing bytes after entity table",
    );
  }

  return { tick, seed, contentVersion, width, height, terrain, entityCount, citizens };
}

function readCitizen(
  view: DataView,
  bytes: Uint8Array,
  startOffset: number,
): { citizen: SnapshotCitizen; offset: number } {
  let offset = startOffset;
  if (offset + 24 > bytes.byteLength)
    throw new SnapshotDecodeError("snapshot truncated in citizen block");
  const id = view.getUint32(offset, true);
  offset += 4;
  const tileX = view.getUint16(offset, true);
  offset += 2;
  const tileY = view.getUint16(offset, true);
  offset += 2;
  const prevTileX = view.getUint16(offset, true);
  offset += 2;
  const prevTileY = view.getUint16(offset, true);
  offset += 2;
  const state = view.getUint8(offset);
  offset += 1;
  const facing = view.getUint8(offset);
  offset += 1;
  const pathStep = view.getUint16(offset, true);
  offset += 2;
  const targetTileX = view.getUint16(offset, true);
  offset += 2;
  const targetTileY = view.getUint16(offset, true);
  offset += 2;
  const stuckCount = view.getUint8(offset);
  offset += 1;
  const ticksAtLastTile = view.getUint8(offset);
  offset += 1;
  const pathLength = view.getUint16(offset, true);
  offset += 2;
  if (offset + pathLength > bytes.byteLength) {
    throw new SnapshotDecodeError("snapshot truncated in citizen path block");
  }
  const path = new Uint8Array(bytes.subarray(offset, offset + pathLength));
  offset += pathLength;
  return {
    citizen: {
      id,
      tileX,
      tileY,
      prevTileX,
      prevTileY,
      state,
      facing,
      pathStep,
      targetTileX,
      targetTileY,
      stuckCount,
      ticksAtLastTile,
      path,
    },
    offset,
  };
}
