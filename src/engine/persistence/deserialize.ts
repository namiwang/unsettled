import { inflate } from "pako";

import {
  EMPTY_RUNTIME_STATE,
  type SnapshotCitizen,
  type SnapshotRuntimeState,
  type SnapshotState,
} from "../snapshot";
import { checksumBytes, checksumsEqual } from "./checksum";
import { runMigrations } from "./migrations";
import { SAVE_MAGIC, type SerializedSaveBody } from "./serialize";
import {
  CURRENT_CODEC_VERSION,
  type DecodedSave,
  PersistenceError,
  type SaveFileHeader,
} from "./types";

const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

export function deserializeSnapshotSave(bytes: Uint8Array): DecodedSave {
  const framed = unframeSave(bytes);
  if (framed.header.codecVersion !== CURRENT_CODEC_VERSION) {
    throw new PersistenceError(
      "unsupported-codec",
      `codec version ${framed.header.codecVersion} is not supported`,
    );
  }
  const checksum = checksumBytes(framed.compressedPayload);
  if (!checksumsEqual(checksum, framed.header.checksum)) {
    throw new PersistenceError("checksum-mismatch", "save checksum does not match payload");
  }
  let body: SerializedSaveBody;
  try {
    body = JSON.parse(TEXT_DECODER.decode(inflate(framed.compressedPayload))) as SerializedSaveBody;
  } catch (error) {
    throw new PersistenceError("decode", "save payload could not be inflated or parsed", {
      cause: error,
    });
  }
  const migrated = runMigrations(framed.header, normalizeBody(body));
  return {
    header: migrated.header,
    snapshot: saveBodyToSnapshot(migrated.header, migrated.body),
    migrationSteps: migrated.steps,
  };
}

export function unframeSave(bytes: Uint8Array): {
  readonly header: SaveFileHeader;
  readonly compressedPayload: Uint8Array;
} {
  if (bytes.byteLength < SAVE_MAGIC.byteLength + 4) {
    throw new PersistenceError("decode", "save file is too short for header");
  }
  for (let index = 0; index < SAVE_MAGIC.byteLength; index++) {
    if (bytes[index] !== SAVE_MAGIC[index]) {
      throw new PersistenceError("decode", "bad save magic");
    }
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLength = view.getUint32(SAVE_MAGIC.byteLength, true);
  const headerOffset = SAVE_MAGIC.byteLength + 4;
  const payloadOffset = headerOffset + headerLength;
  if (headerLength <= 0 || payloadOffset > bytes.byteLength) {
    throw new PersistenceError("decode", "save header length is invalid");
  }
  let header: SaveFileHeader;
  try {
    header = JSON.parse(
      TEXT_DECODER.decode(bytes.subarray(headerOffset, payloadOffset)),
    ) as SaveFileHeader;
  } catch (error) {
    throw new PersistenceError("decode", "save header could not be parsed", { cause: error });
  }
  const compressedPayload = new Uint8Array(bytes.subarray(payloadOffset));
  if (header.byteLength !== compressedPayload.byteLength) {
    throw new PersistenceError("decode", "save payload length does not match header");
  }
  return { header, compressedPayload };
}

export function saveBodyToSnapshot(
  header: SaveFileHeader,
  body: SerializedSaveBody,
): SnapshotState {
  const citizens = body.citizens
    .map<SnapshotCitizen>((citizen) => ({
      id: citizen.id,
      tileX: citizen.tileX,
      tileY: citizen.tileY,
      prevTileX: citizen.prevTileX,
      prevTileY: citizen.prevTileY,
      state: citizen.state,
      facing: citizen.facing,
      pathStep: citizen.pathStep,
      targetTileX: citizen.targetTileX,
      targetTileY: citizen.targetTileY,
      stuckCount: citizen.stuckCount,
      ticksAtLastTile: citizen.ticksAtLastTile,
      path: Uint8Array.from(citizen.path),
    }))
    .sort((left, right) => left.id - right.id);
  const runtime: SnapshotRuntimeState = {
    calendar: body.calendar,
    environment: body.environment,
    resourceNodes: [...body.resourceNodes].sort((left, right) => left.id - right.id),
    looseItems: [...body.looseItems].sort((left, right) => left.id - right.id),
    stockpiles: [...body.zones].sort((left, right) => left.id - right.id),
    buildings: [...body.buildings].sort(compareById),
    households: [...body.households].sort(compareById),
    rngDraws: body.rngDraws ?? 0,
    citizenHomes: [...body.citizenHomes].sort((left, right) => left.citizenId - right.citizenId),
    citizenNeeds: [...body.citizenNeeds].sort((left, right) => left.citizenId - right.citizenId),
    citizenIdentities: [...body.citizenIdentities].sort(
      (left, right) => left.citizenId - right.citizenId,
    ),
    citizenCarry: [...body.citizenCarry].sort((left, right) => left.citizenId - right.citizenId),
    citizenWork: [...body.citizenWork].sort((left, right) => left.citizenId - right.citizenId),
    jobs: [...body.jobs].sort(compareById),
    reservations: [...body.reservations].sort((left, right) => left.key.localeCompare(right.key)),
    professions: body.professions ?? { quotas: [] },
    trade: body.trade ?? EMPTY_RUNTIME_STATE.trade,
    resourceLimits: body.resourceLimits ?? EMPTY_RUNTIME_STATE.resourceLimits,
    notifications: [...body.notifications].sort(compareById),
    notificationSnoozes: [...body.notificationSnoozes].sort((left, right) =>
      left.warningKind.localeCompare(right.warningKind),
    ),
    populationStats: body.populationStats ?? null,
    graphStats: body.graphStats ?? null,
  };
  return {
    tick: header.tick,
    seed: BigInt(header.seed),
    contentVersion: header.contentVersion,
    width: body.world.width,
    height: body.world.height,
    terrain: Uint8Array.from(body.world.terrain),
    entityCount: citizens.length,
    citizens,
    runtime,
  };
}

function normalizeBody(body: SerializedSaveBody): SerializedSaveBody {
  return {
    tick: body.tick ?? 0,
    contentVersion: body.contentVersion ?? "base@0.0.0",
    world: body.world,
    citizens: body.citizens ?? [],
    resourceNodes: body.resourceNodes ?? [],
    looseItems: body.looseItems ?? [],
    zones: body.zones ?? [],
    buildings: body.buildings ?? [],
    households: body.households ?? [],
    rngDraws: body.rngDraws ?? 0,
    jobs: body.jobs ?? [],
    reservations: body.reservations ?? [],
    calendar: body.calendar ?? null,
    environment: body.environment ?? null,
    citizenHomes: body.citizenHomes ?? [],
    citizenNeeds: body.citizenNeeds ?? [],
    citizenIdentities: body.citizenIdentities ?? [],
    citizenCarry: body.citizenCarry ?? [],
    citizenWork: body.citizenWork ?? [],
    professions: body.professions ?? { quotas: [] },
    trade: body.trade ?? {
      scheduler: [],
      merchants: [],
      unlockedCrops: [],
      lastResult: null,
      nextMerchantId: 1,
      nextResultId: 1,
    },
    resourceLimits: body.resourceLimits ?? { limits: [] },
    notifications: body.notifications ?? [],
    notificationSnoozes: body.notificationSnoozes ?? [],
    populationStats: body.populationStats ?? null,
    graphStats: body.graphStats ?? null,
  };
}

function compareById(left: unknown, right: unknown): number {
  return readId(left) - readId(right);
}

function readId(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  const id = (value as { id?: unknown }).id;
  return typeof id === "number" ? id : 0;
}
