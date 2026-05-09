import { inflate } from "pako";

import { normalizeWeatherStateSnapshot } from "../../runtime/calendar/weather-events";
import { normalizeFireStateSnapshot } from "../../runtime/disasters/fire";
import { normalizeFloodStateSnapshot } from "../../runtime/disasters/flood";
import { normalizeOutbreakStateSnapshot } from "../../runtime/disasters/outbreak";
import { normalizeTornadoStateSnapshot } from "../../runtime/disasters/tornado";
import { normalizeQuarantineStateSnapshot } from "../../runtime/policies/quarantine";
import { normalizeClimateRegion } from "../../runtime/world";
import {
  EMPTY_RUNTIME_STATE,
  type SnapshotCitizen,
  type SnapshotRuntimeState,
  type SnapshotState,
} from "../snapshot";
import { checksumBytes, checksumsEqual } from "./checksum";
import { runMigrations } from "./migrations";
import { readSavePackReferences } from "./packCompatibility";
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
  const header = validateSaveHeader(framed.header);
  if (header.codecVersion !== CURRENT_CODEC_VERSION) {
    throw new PersistenceError(
      "unsupported-codec",
      `codec version ${header.codecVersion} is not supported`,
    );
  }
  const checksum = checksumBytes(framed.compressedPayload);
  if (!checksumsEqual(checksum, header.checksum)) {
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
  try {
    const migrated = runMigrations(header, normalizeBody(body));
    return {
      header: migrated.header,
      snapshot: saveBodyToSnapshot(migrated.header, migrated.body),
      migrationSteps: migrated.steps,
    };
  } catch (error) {
    if (error instanceof PersistenceError) throw error;
    throw new PersistenceError("decode", "save migration or snapshot reconstruction failed", {
      cause: error,
    });
  }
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

function validateSaveHeader(header: SaveFileHeader): SaveFileHeader {
  if (!Number.isInteger(header.saveSchemaVersion) || header.saveSchemaVersion < 1) {
    throw new PersistenceError("decode", "save header has an invalid schema version");
  }
  if (!Number.isInteger(header.codecVersion) || header.codecVersion < 1) {
    throw new PersistenceError("decode", "save header has an invalid codec version");
  }
  if (!Number.isInteger(header.tick) || header.tick < 0) {
    throw new PersistenceError("decode", "save header has an invalid tick");
  }
  if (!Number.isInteger(header.byteLength) || header.byteLength < 0) {
    throw new PersistenceError("decode", "save header has an invalid byte length");
  }
  if (typeof header.contentVersion !== "string" || header.contentVersion.length === 0) {
    throw new PersistenceError("decode", "save header has an invalid content version");
  }
  if (typeof header.engineVersion !== "string" || header.engineVersion.length === 0) {
    throw new PersistenceError("decode", "save header has an invalid engine version");
  }
  if (typeof header.seed !== "string" || !/^-?\d+$/.test(header.seed)) {
    throw new PersistenceError("decode", "save header has an invalid seed");
  }
  if (typeof header.checksum !== "string" || header.checksum.length === 0) {
    throw new PersistenceError("decode", "save header has an invalid checksum");
  }
  return {
    ...header,
    packs: readSavePackReferences((header as { readonly packs?: unknown }).packs),
  };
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
    fishStocks: [...(body.fishStocks ?? [])].sort((left, right) => left.id - right.id),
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
    weather: normalizeWeatherStateSnapshot(body.weather),
    fires: normalizeFireStateSnapshot(body.fires),
    tornadoes: normalizeTornadoStateSnapshot(body.tornadoes),
    floods: normalizeFloodStateSnapshot(body.floods),
    outbreak: normalizeOutbreakStateSnapshot(body.outbreak),
    quarantine: normalizeQuarantineStateSnapshot(body.quarantine),
    resourceLimits: body.resourceLimits ?? EMPTY_RUNTIME_STATE.resourceLimits,
    scenario: normalizeScenarioRuntime(body.scenario),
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
    fishStocks: body.fishStocks ?? [],
    looseItems: body.looseItems ?? [],
    zones: body.zones ?? [],
    buildings: body.buildings ?? [],
    households: body.households ?? [],
    rngDraws: body.rngDraws ?? 0,
    jobs: body.jobs ?? [],
    reservations: body.reservations ?? [],
    calendar: body.calendar ?? null,
    environment: body.environment ?? null,
    scenario: normalizeScenarioRuntime(body.scenario),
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
    weather: normalizeWeatherStateSnapshot(body.weather),
    fires: normalizeFireStateSnapshot(body.fires),
    tornadoes: normalizeTornadoStateSnapshot(body.tornadoes),
    floods: normalizeFloodStateSnapshot(body.floods),
    outbreak: normalizeOutbreakStateSnapshot(body.outbreak),
    quarantine: normalizeQuarantineStateSnapshot(body.quarantine),
    resourceLimits: body.resourceLimits ?? { limits: [] },
    notifications: body.notifications ?? [],
    notificationSnoozes: body.notificationSnoozes ?? [],
    populationStats: body.populationStats ?? null,
    graphStats: body.graphStats ?? null,
  };
}

function normalizeScenarioRuntime(value: unknown): SnapshotRuntimeState["scenario"] {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  return {
    id: typeof input.id === "string" && input.id.length > 0 ? input.id : "scenario.unknown",
    name: typeof input.name === "string" && input.name.length > 0 ? input.name : "Unknown scenario",
    seed: typeof input.seed === "string" && input.seed.length > 0 ? input.seed : "0",
    climate: normalizeClimateRegion(input.climate),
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
