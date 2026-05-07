import {
  EMPTY_RUNTIME_STATE,
  SNAPSHOT_MAGIC,
  SNAPSHOT_VERSION,
  type SnapshotCitizen,
  type SnapshotState,
} from "./format";

const TEXT_ENCODER = new TextEncoder();
const CITIZEN_FIXED_BYTES = 24;

export function encodeSnapshot(state: SnapshotState): Uint8Array {
  if (state.terrain.length !== state.width * state.height) {
    throw new Error(
      "terrain length (" +
        state.terrain.length +
        ") != width*height (" +
        state.width * state.height +
        ")",
    );
  }
  if (state.tick < 0 || !Number.isInteger(state.tick) || state.tick > 0xffffffff) {
    throw new RangeError("tick must be a u32 (got " + state.tick + ")");
  }
  if (state.entityCount < 0 || !Number.isInteger(state.entityCount)) {
    throw new RangeError("entityCount must be a non-negative integer");
  }
  if (state.entityCount !== state.citizens.length) {
    throw new RangeError("entityCount must match citizens.length");
  }

  const contentBytes = TEXT_ENCODER.encode(state.contentVersion);
  const sortedCitizens = [...state.citizens].sort((left, right) => left.id - right.id);
  const runtimeBytes = TEXT_ENCODER.encode(stableStringify(state.runtime ?? EMPTY_RUNTIME_STATE));
  const citizenBytes = sortedCitizens.reduce(
    (total, citizen) => total + CITIZEN_FIXED_BYTES + citizen.path.length,
    0,
  );

  const headerBytes = 4 + 2 + 4 + 4 + 4 + 2 + contentBytes.length;
  const total =
    headerBytes + 4 + 4 + state.terrain.length + 4 + citizenBytes + 4 + runtimeBytes.length;
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  let offset = 0;
  buf.set(SNAPSHOT_MAGIC, offset);
  offset += SNAPSHOT_MAGIC.length;
  view.setUint16(offset, SNAPSHOT_VERSION, true);
  offset += 2;
  view.setUint32(offset, state.tick >>> 0, true);
  offset += 4;

  const seed = BigInt.asUintN(64, state.seed);
  const seedLo = Number(seed & 0xffffffffn);
  const seedHi = Number((seed >> 32n) & 0xffffffffn);
  view.setUint32(offset, seedLo >>> 0, true);
  offset += 4;
  view.setUint32(offset, seedHi >>> 0, true);
  offset += 4;

  view.setUint16(offset, contentBytes.length, true);
  offset += 2;
  buf.set(contentBytes, offset);
  offset += contentBytes.length;

  view.setUint32(offset, state.width >>> 0, true);
  offset += 4;
  view.setUint32(offset, state.height >>> 0, true);
  offset += 4;
  buf.set(state.terrain, offset);
  offset += state.terrain.length;

  view.setUint32(offset, sortedCitizens.length >>> 0, true);
  offset += 4;

  for (const citizen of sortedCitizens) {
    offset = writeCitizen(view, buf, offset, citizen);
  }

  view.setUint32(offset, runtimeBytes.length >>> 0, true);
  offset += 4;
  buf.set(runtimeBytes, offset);
  offset += runtimeBytes.length;

  if (offset !== total) {
    throw new Error("encode bug: wrote " + offset + " bytes, expected " + total);
  }
  return buf;
}

function writeCitizen(
  view: DataView,
  buf: Uint8Array,
  startOffset: number,
  citizen: SnapshotCitizen,
): number {
  validateCitizen(citizen);
  let offset = startOffset;
  view.setUint32(offset, citizen.id >>> 0, true);
  offset += 4;
  view.setUint16(offset, citizen.tileX, true);
  offset += 2;
  view.setUint16(offset, citizen.tileY, true);
  offset += 2;
  view.setUint16(offset, citizen.prevTileX, true);
  offset += 2;
  view.setUint16(offset, citizen.prevTileY, true);
  offset += 2;
  view.setUint8(offset, citizen.state);
  offset += 1;
  view.setUint8(offset, citizen.facing);
  offset += 1;
  view.setUint16(offset, citizen.pathStep, true);
  offset += 2;
  view.setUint16(offset, citizen.targetTileX, true);
  offset += 2;
  view.setUint16(offset, citizen.targetTileY, true);
  offset += 2;
  view.setUint8(offset, citizen.stuckCount);
  offset += 1;
  view.setUint8(offset, citizen.ticksAtLastTile);
  offset += 1;
  view.setUint16(offset, citizen.path.length, true);
  offset += 2;
  buf.set(citizen.path, offset);
  offset += citizen.path.length;
  return offset;
}

function validateCitizen(citizen: SnapshotCitizen): void {
  const u16Fields = [
    citizen.tileX,
    citizen.tileY,
    citizen.prevTileX,
    citizen.prevTileY,
    citizen.pathStep,
    citizen.targetTileX,
    citizen.targetTileY,
  ];
  for (const value of u16Fields) {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
      throw new RangeError("citizen coordinate/pathStep must fit u16");
    }
  }
  if (citizen.path.length > 0xffff) throw new RangeError("citizen path too long");
}

function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (value instanceof Uint8Array) return Array.from(value);
  if (Array.isArray(value)) return value.map(sortValue);
  if (!value || typeof value !== "object") return value;
  const sorted: Record<string, unknown> = {};
  const input = value as Record<string, unknown>;
  for (const key of Object.keys(input).sort()) {
    const child = input[key];
    if (child !== undefined) sorted[key] = sortValue(child);
  }
  return sorted;
}
