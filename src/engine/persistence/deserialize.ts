import { normalizeWeatherStateSnapshot } from "../../runtime/calendar/weather-events";
import { normalizeFireStateSnapshot } from "../../runtime/disasters/fire";
import { normalizeFloodStateSnapshot } from "../../runtime/disasters/flood";
import { normalizeOutbreakStateSnapshot } from "../../runtime/disasters/outbreak";
import { normalizeTornadoStateSnapshot } from "../../runtime/disasters/tornado";
import { normalizeQuarantineStateSnapshot } from "../../runtime/policies/quarantine";
import { normalizeClimateRegion } from "../../runtime/world";
import {
  EMPTY_RUNTIME_STATE,
  SNAPSHOT_MAGIC,
  type SnapshotCitizen,
  type SnapshotRuntimeState,
  type SnapshotState,
} from "../snapshot";
import { decodeSnapshot } from "../snapshot/decode";
import { checksumBytes, checksumsEqual } from "./checksum";
import {
  decompressSaveBody,
  LEGACY_PAKO_CODEC_VERSION,
  ZSTD_FALLBACK_CODEC_VERSION,
} from "./codec";
import { runMigrations } from "./migrations";
import { readSavePackReferences } from "./packCompatibility";
import { SAVE_BODY_BINARY_MAGIC, SAVE_MAGIC, type SerializedSaveBody } from "./serialize";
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
  if (
    header.codecVersion !== CURRENT_CODEC_VERSION &&
    header.codecVersion !== LEGACY_PAKO_CODEC_VERSION &&
    header.codecVersion !== ZSTD_FALLBACK_CODEC_VERSION
  ) {
    throw new PersistenceError(
      "unsupported-codec",
      `codec version ${header.codecVersion} is not supported`,
    );
  }
  const checksum = checksumBytes(framed.compressedPayload);
  if (!checksumsEqual(checksum, header.checksum)) {
    throw new PersistenceError("checksum-mismatch", "save checksum does not match payload");
  }
  const inflated = inflateSavePayload(framed.compressedPayload, header.codecVersion);
  if (header.codecVersion === ZSTD_FALLBACK_CODEC_VERSION && isBinarySnapshotPayload(inflated)) {
    try {
      return {
        header,
        snapshot: decodeSnapshot(inflated),
        migrationSteps: [],
      };
    } catch (error) {
      throw new PersistenceError("decode", "binary save snapshot could not be decoded", {
        cause: error,
      });
    }
  }
  if (header.codecVersion === ZSTD_FALLBACK_CODEC_VERSION && isBinarySaveBodyPayload(inflated)) {
    try {
      const binaryBody = unframeBinarySaveBody(inflated);
      const migrated = runMigrations(header, normalizeBody(binaryBody.body));
      return {
        header: migrated.header,
        snapshot: saveBodyToSnapshot(migrated.header, migrated.body, binaryBody.terrain),
        migrationSteps: migrated.steps,
      };
    } catch (error) {
      if (error instanceof PersistenceError) throw error;
      throw new PersistenceError("decode", "binary save body could not be decoded", {
        cause: error,
      });
    }
  }

  let body: SerializedSaveBody;
  try {
    body = JSON.parse(TEXT_DECODER.decode(inflated)) as SerializedSaveBody;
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

function inflateSavePayload(compressedPayload: Uint8Array, codecVersion: number): Uint8Array {
  try {
    return decompressSaveBody(compressedPayload, codecVersion);
  } catch (error) {
    throw new PersistenceError("decode", "save payload could not be inflated", { cause: error });
  }
}

function isBinarySnapshotPayload(bytes: Uint8Array): boolean {
  if (bytes.byteLength < SNAPSHOT_MAGIC.byteLength) return false;
  for (let index = 0; index < SNAPSHOT_MAGIC.byteLength; index += 1) {
    if (bytes[index] !== SNAPSHOT_MAGIC[index]) return false;
  }
  return true;
}

function isBinarySaveBodyPayload(bytes: Uint8Array): boolean {
  if (bytes.byteLength < SAVE_BODY_BINARY_MAGIC.byteLength) return false;
  for (let index = 0; index < SAVE_BODY_BINARY_MAGIC.byteLength; index += 1) {
    if (bytes[index] !== SAVE_BODY_BINARY_MAGIC[index]) return false;
  }
  return true;
}

function unframeBinarySaveBody(bytes: Uint8Array): {
  readonly body: SerializedSaveBody;
  readonly terrain: Uint8Array;
} {
  if (bytes.byteLength < SAVE_BODY_BINARY_MAGIC.byteLength + 4) {
    throw new PersistenceError("decode", "binary save body is too short");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLength = view.getUint32(SAVE_BODY_BINARY_MAGIC.byteLength, true);
  const headerOffset = SAVE_BODY_BINARY_MAGIC.byteLength + 4;
  const terrainOffset = headerOffset + headerLength;
  if (headerLength <= 0 || terrainOffset > bytes.byteLength) {
    throw new PersistenceError("decode", "binary save body header length is invalid");
  }
  const body = JSON.parse(
    TEXT_DECODER.decode(bytes.subarray(headerOffset, terrainOffset)),
  ) as SerializedSaveBody;
  const terrain = new Uint8Array(bytes.subarray(terrainOffset));
  return { body, terrain };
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
  terrainOverride?: Uint8Array,
): SnapshotState {
  const citizens = decodeCitizens(body);
  const terrain = decodeTerrainForBody(body, terrainOverride);
  const runtime: SnapshotRuntimeState = {
    calendar: body.calendar,
    environment: body.environment,
    resourceNodes: decodeResourceNodes(body, header.seed, terrain),
    fishStocks: [...(body.fishStocks ?? [])].sort((left, right) => left.id - right.id),
    looseItems: [...body.looseItems].sort((left, right) => left.id - right.id),
    stockpiles: [...body.zones].sort((left, right) => left.id - right.id),
    buildings: [...body.buildings].sort(compareById),
    households: [...body.households].sort(compareById),
    rngDraws: body.rngDraws ?? 0,
    citizenHomes: normalizeCitizenHomes(body.citizenHomes, citizens),
    citizenNeeds: normalizeCitizenNeeds(body.citizenNeeds, citizens),
    citizenIdentities: normalizeCitizenIdentities(body.citizenIdentities, citizens),
    citizenCarry: normalizeCitizenCarry(body.citizenCarry, citizens),
    citizenWork: normalizeCitizenWork(body.citizenWork, citizens),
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
    terrain,
    entityCount: citizens.length,
    citizens,
    runtime,
  };
}

function normalizeCitizenHomes(
  homes: SerializedSaveBody["citizenHomes"],
  citizens: readonly SnapshotCitizen[],
): SnapshotRuntimeState["citizenHomes"] {
  const normalized = new Map<number, SnapshotRuntimeState["citizenHomes"][number]>(
    homes.map((home) => [
      home.citizenId,
      {
        citizenId: home.citizenId,
        homeId: home.homeId ?? null,
        householdId: home.householdId ?? null,
        atHome: home.atHome ?? false,
        homelessWarningDay: home.homelessWarningDay ?? -1,
      },
    ]),
  );
  for (const citizen of citizens) {
    if (!normalized.has(citizen.id)) normalized.set(citizen.id, defaultCitizenHome(citizen.id));
  }
  return [...normalized.values()].sort((left, right) => left.citizenId - right.citizenId);
}

function decodeCitizens(body: SerializedSaveBody): SnapshotCitizen[] {
  if (body.citizensPacked) {
    return body.citizensPacked
      .map<SnapshotCitizen>((citizen) => ({
        id: citizen[0] ?? 0,
        tileX: citizen[1] ?? 0,
        tileY: citizen[2] ?? 0,
        prevTileX: citizen[3] ?? citizen[1] ?? 0,
        prevTileY: citizen[4] ?? citizen[2] ?? 0,
        state: citizen[5] ?? 0,
        facing: citizen[6] ?? 0,
        pathStep: citizen[7] ?? 0,
        targetTileX: citizen[8] ?? citizen[1] ?? 0,
        targetTileY: citizen[9] ?? citizen[2] ?? 0,
        stuckCount: citizen[10] ?? 0,
        ticksAtLastTile: citizen[11] ?? 0,
        path: Uint8Array.from(citizen[12] ?? []),
      }))
      .sort((left, right) => left.id - right.id);
  }
  return body.citizens
    .map<SnapshotCitizen>((citizen) => ({
      id: citizen.id,
      tileX: citizen.tileX,
      tileY: citizen.tileY,
      prevTileX: citizen.prevTileX ?? citizen.tileX,
      prevTileY: citizen.prevTileY ?? citizen.tileY,
      state: citizen.state ?? 0,
      facing: citizen.facing ?? 0,
      pathStep: citizen.pathStep ?? 0,
      targetTileX: citizen.targetTileX ?? citizen.tileX,
      targetTileY: citizen.targetTileY ?? citizen.tileY,
      stuckCount: citizen.stuckCount ?? 0,
      ticksAtLastTile: citizen.ticksAtLastTile ?? 0,
      path: Uint8Array.from(citizen.path ?? []),
    }))
    .sort((left, right) => left.id - right.id);
}

function decodeResourceNodes(
  body: SerializedSaveBody,
  seed: string,
  terrain: Uint8Array,
): SnapshotRuntimeState["resourceNodes"] {
  if (body.resourceNodesGenerated === true) {
    return generatedResourceNodesForTerrain(
      BigInt(seed),
      body.world.width,
      body.world.height,
      terrain,
    );
  }
  if (body.resourceNodesPacked) {
    return body.resourceNodesPacked
      .map((node) => {
        const kind = resourceNodeKindFromCode(node[1] ?? 0);
        const defaults = defaultResourceNodeFields(kind);
        return {
          id: node[0] ?? 0,
          kind,
          tileX: node[2] ?? 0,
          tileY: node[3] ?? 0,
          hits: node[4] ?? defaults.hits,
          maxHits: node[5] ?? defaults.maxHits,
          dropResource: node[6] ?? defaults.dropResource,
          dropCount: node[7] ?? defaults.dropCount,
          createdTick: node[8] ?? 0,
          matureTick: node[9] ?? null,
        };
      })
      .sort((left, right) => left.id - right.id);
  }
  return [...body.resourceNodes].sort((left, right) => left.id - right.id);
}

function resourceNodeKindFromCode(code: number): SnapshotRuntimeState["resourceNodes"][number]["kind"] {
  switch (code) {
    case 1:
      return "berryBush";
    case 2:
      return "sapling";
    case 3:
      return "herb";
    case 0:
    default:
      return "tree";
  }
}

function defaultResourceNodeFields(
  kind: SnapshotRuntimeState["resourceNodes"][number]["kind"],
): {
  readonly hits: number;
  readonly maxHits: number;
  readonly dropResource: string;
  readonly dropCount: number;
} {
  switch (kind) {
    case "berryBush":
      return { hits: 3, maxHits: 3, dropResource: "resource.berry", dropCount: 2 };
    case "sapling":
      return { hits: 1, maxHits: 6, dropResource: "resource.log", dropCount: 1 };
    case "herb":
      return { hits: 1, maxHits: 1, dropResource: "resource.herbs", dropCount: 1 };
    case "tree":
    default:
      return { hits: 6, maxHits: 6, dropResource: "resource.log", dropCount: 1 };
  }
}

function normalizeCitizenNeeds(
  needs: SerializedSaveBody["citizenNeeds"],
  citizens: readonly SnapshotCitizen[],
): SnapshotRuntimeState["citizenNeeds"] {
  const normalized = new Map<number, SnapshotRuntimeState["citizenNeeds"][number]>(
    needs.map((need) => [
      need.citizenId,
      {
        citizenId: need.citizenId,
        hunger: need.hunger ?? 17,
        cold: need.cold ?? 0,
        hungerAccumulator: need.hungerAccumulator ?? 0,
        starvationQuarters: need.starvationQuarters ?? 0,
        coldQuarters: need.coldQuarters ?? 0,
        health: need.health ?? 8,
        healthDrivers: need.healthDrivers ?? [],
        sick: need.sick ?? false,
        sickStart: need.sickStart ?? null,
        sickDurationTicks: need.sickDurationTicks ?? 0,
        treatedAt: need.treatedAt ?? null,
        treatmentsReceived: need.treatmentsReceived ?? 0,
        happiness: need.happiness ?? 7,
        happinessDrivers: need.happinessDrivers ?? [],
        spiritualSatisfaction: need.spiritualSatisfaction ?? 0,
      },
    ]),
  );
  for (const citizen of citizens) {
    if (!normalized.has(citizen.id)) normalized.set(citizen.id, defaultCitizenNeeds(citizen.id));
  }
  return [...normalized.values()].sort((left, right) => left.citizenId - right.citizenId);
}

function normalizeCitizenIdentities(
  identities: SerializedSaveBody["citizenIdentities"],
  citizens: readonly SnapshotCitizen[],
): SnapshotRuntimeState["citizenIdentities"] {
  const normalized = new Map<number, SnapshotRuntimeState["citizenIdentities"][number]>(
    identities.map((identity) => {
      const base = defaultCitizenIdentity(identity.citizenId);
      const normalizedIdentity: SnapshotRuntimeState["citizenIdentities"][number] = {
        ...base,
        name: identity.name ?? base.name,
        ageYears: identity.ageYears ?? base.ageYears,
        lifeStage: identity.lifeStage ?? "adult",
        professionId: identity.professionId ?? null,
        partnerId: identity.partnerId ?? null,
        householdId: identity.householdId ?? null,
        parentIds: identity.parentIds ?? null,
        bornAt: identity.bornAt ?? null,
        lifespanYears: identity.lifespanYears ?? null,
        deceasedAt: identity.deceasedAt ?? null,
        deathCause: identity.deathCause ?? null,
        corpseUntil: identity.corpseUntil ?? null,
        pregnant: identity.pregnant ?? false,
        gestationStart: identity.gestationStart ?? null,
        lastBirth: identity.lastBirth ?? null,
        followCitizenId: identity.followCitizenId ?? null,
        toolDurability: identity.toolDurability ?? 24,
        clothingDurability: identity.clothingDurability ?? 48,
        schoolAttendanceDays: identity.schoolAttendanceDays ?? 0,
        schoolEligibleDays: identity.schoolEligibleDays ?? 0,
        educated: identity.educated ?? false,
      };
      return [
        identity.citizenId,
        normalizedIdentity,
      ];
    }),
  );
  for (const citizen of citizens) {
    if (!normalized.has(citizen.id)) normalized.set(citizen.id, defaultCitizenIdentity(citizen.id));
  }
  return [...normalized.values()].sort((left, right) => left.citizenId - right.citizenId);
}

function normalizeCitizenCarry(
  carry: SerializedSaveBody["citizenCarry"],
  citizens: readonly SnapshotCitizen[],
): SnapshotRuntimeState["citizenCarry"] {
  const normalized = new Map<number, SnapshotRuntimeState["citizenCarry"][number]>(
    carry.map((entry) => [
      entry.citizenId,
      {
        citizenId: entry.citizenId,
        resourceId: entry.resourceId ?? null,
        count: entry.count ?? 0,
      },
    ]),
  );
  for (const citizen of citizens) {
    if (!normalized.has(citizen.id)) normalized.set(citizen.id, defaultCitizenCarry(citizen.id));
  }
  return [...normalized.values()].sort((left, right) => left.citizenId - right.citizenId);
}

function normalizeCitizenWork(
  work: SerializedSaveBody["citizenWork"],
  citizens: readonly SnapshotCitizen[],
): SnapshotRuntimeState["citizenWork"] {
  const normalized = new Map<number, SnapshotRuntimeState["citizenWork"][number]>(
    work.map((entry) => [
      entry.citizenId,
      {
        citizenId: entry.citizenId,
        currentJobId: entry.currentJobId ?? null,
        stage: entry.stage ?? "idle",
        workTicksRemaining: entry.workTicksRemaining ?? 0,
        pathTargetX: entry.pathTargetX ?? -1,
        pathTargetY: entry.pathTargetY ?? -1,
        pathRequestedTick: entry.pathRequestedTick ?? 0,
      },
    ]),
  );
  for (const citizen of citizens) {
    if (!normalized.has(citizen.id)) normalized.set(citizen.id, defaultCitizenWork(citizen.id));
  }
  return [...normalized.values()].sort((left, right) => left.citizenId - right.citizenId);
}

function defaultCitizenHome(citizenId: number): SnapshotRuntimeState["citizenHomes"][number] {
  return {
    citizenId,
    homeId: null,
    householdId: null,
    atHome: false,
    homelessWarningDay: -1,
  };
}

function defaultCitizenNeeds(citizenId: number): SnapshotRuntimeState["citizenNeeds"][number] {
  return {
    citizenId,
    hunger: 17,
    cold: 0,
    hungerAccumulator: 0,
    starvationQuarters: 0,
    coldQuarters: 0,
    health: 8,
    healthDrivers: [],
    sick: false,
    sickStart: null,
    sickDurationTicks: 0,
    treatedAt: null,
    treatmentsReceived: 0,
    happiness: 7,
    happinessDrivers: [],
    spiritualSatisfaction: 0,
  };
}

function defaultCitizenIdentity(
  citizenId: number,
): SnapshotRuntimeState["citizenIdentities"][number] {
  return {
    citizenId,
    name: `Citizen ${citizenId}`,
    ageYears: 2,
    lifeStage: "adult",
    professionId: null,
    partnerId: null,
    householdId: null,
    parentIds: null,
    bornAt: null,
    lifespanYears: null,
    deceasedAt: null,
    deathCause: null,
    corpseUntil: null,
    pregnant: false,
    gestationStart: null,
    lastBirth: null,
    followCitizenId: null,
    toolDurability: 24,
    clothingDurability: 48,
    schoolAttendanceDays: 0,
    schoolEligibleDays: 0,
    educated: false,
  };
}

function defaultCitizenCarry(citizenId: number): SnapshotRuntimeState["citizenCarry"][number] {
  return {
    citizenId,
    resourceId: null,
    count: 0,
  };
}

function defaultCitizenWork(citizenId: number): SnapshotRuntimeState["citizenWork"][number] {
  return {
    citizenId,
    currentJobId: null,
    stage: "idle",
    workTicksRemaining: 0,
    pathTargetX: -1,
    pathTargetY: -1,
    pathRequestedTick: 0,
  };
}

function normalizeBody(body: SerializedSaveBody): SerializedSaveBody {
  return {
    tick: body.tick ?? 0,
    contentVersion: body.contentVersion ?? "base@0.0.0",
    world: body.world,
    citizens: body.citizens ?? [],
    ...(body.citizensPacked !== undefined ? { citizensPacked: body.citizensPacked } : {}),
    resourceNodes: body.resourceNodes ?? [],
    ...(body.resourceNodesPacked !== undefined
      ? { resourceNodesPacked: body.resourceNodesPacked }
      : {}),
    ...(body.resourceNodesGenerated === true ? { resourceNodesGenerated: true } : {}),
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

function decodeTerrainForBody(
  body: SerializedSaveBody,
  terrainOverride: Uint8Array | undefined,
): Uint8Array {
  const expectedLength = body.world.width * body.world.height;
  if (terrainOverride) {
    if (terrainOverride.length !== expectedLength) {
      throw new PersistenceError("decode", "binary terrain length does not match world dimensions");
    }
    return terrainOverride;
  }
  return decodeTerrain(body.world, body.world.width, body.world.height);
}

function decodeTerrain(
  world: SerializedSaveBody["world"],
  width: number,
  height: number,
): Uint8Array {
  const expectedLength = width * height;
  if (world.terrainRle) {
    const terrain = new Uint8Array(expectedLength);
    let offset = 0;
    for (const run of world.terrainRle) {
      const terrainId = run[0] ?? 0;
      const count = run[1] ?? 0;
      if (!Number.isInteger(terrainId) || terrainId < 0 || terrainId > 0xff) {
        throw new PersistenceError("decode", "terrain RLE contains an invalid tile id");
      }
      if (!Number.isInteger(count) || count < 0 || offset + count > terrain.length) {
        throw new PersistenceError("decode", "terrain RLE contains an invalid run length");
      }
      terrain.fill(terrainId, offset, offset + count);
      offset += count;
    }
    if (offset !== terrain.length) {
      throw new PersistenceError("decode", "terrain RLE length does not match world dimensions");
    }
    return terrain;
  }
  const legacyTerrain = world.terrain ?? [];
  if (legacyTerrain.length !== expectedLength) {
    throw new PersistenceError("decode", "terrain length does not match world dimensions");
  }
  return Uint8Array.from(legacyTerrain);
}

function generatedResourceNodesForTerrain(
  seed: bigint,
  width: number,
  height: number,
  terrain: Uint8Array,
): SnapshotRuntimeState["resourceNodes"] {
  const nodes: SnapshotRuntimeState["resourceNodes"][number][] = [];
  let nextId = 1;
  for (let tileY = 0; tileY < height; tileY += 1) {
    for (let tileX = 0; tileX < width; tileX += 1) {
      const terrainId = terrain[tileY * width + tileX] ?? 0;
      if (terrainId === 3) {
        nodes.push({
          id: nextId,
          kind: "tree",
          tileX,
          tileY,
          hits: 6,
          maxHits: 6,
          dropResource: "resource.log",
          dropCount: 1,
          createdTick: 0,
          matureTick: null,
        });
        nextId += 1;
        continue;
      }
      if (terrainId === 0 && shouldSpawnBerryBush(seed, tileX, tileY)) {
        nodes.push({
          id: nextId,
          kind: "berryBush",
          tileX,
          tileY,
          hits: 3,
          maxHits: 3,
          dropResource: "resource.berry",
          dropCount: 2,
          createdTick: 0,
          matureTick: null,
        });
        nextId += 1;
        continue;
      }
      if (terrainId === 0 && shouldSpawnHerb(seed, tileX, tileY, width, height, terrain)) {
        nodes.push({
          id: nextId,
          kind: "herb",
          tileX,
          tileY,
          hits: 1,
          maxHits: 1,
          dropResource: "resource.herbs",
          dropCount: 1,
          createdTick: 0,
          matureTick: null,
        });
        nextId += 1;
      }
    }
  }
  return nodes;
}

function shouldSpawnBerryBush(seed: bigint, tileX: number, tileY: number): boolean {
  return tileHash(seed, tileX, tileY) % 100 < 1;
}

function shouldSpawnHerb(
  seed: bigint,
  tileX: number,
  tileY: number,
  width: number,
  height: number,
  terrain: Uint8Array,
): boolean {
  return (
    tileHash(seed ^ 0x9d8a7n, tileX, tileY) % 100 < 2 &&
    hasForestNeighbor(tileX, tileY, width, height, terrain)
  );
}

function hasForestNeighbor(
  tileX: number,
  tileY: number,
  width: number,
  height: number,
  terrain: Uint8Array,
): boolean {
  for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      if (offsetX === 0 && offsetY === 0) continue;
      const neighborX = tileX + offsetX;
      const neighborY = tileY + offsetY;
      if (neighborX < 0 || neighborY < 0 || neighborX >= width || neighborY >= height) continue;
      if (terrain[neighborY * width + neighborX] === 3) return true;
    }
  }
  return false;
}

function tileHash(seed: bigint, tileX: number, tileY: number): number {
  let value = Number(BigInt.asUintN(32, seed));
  value ^= Math.imul(tileX + 0x9e3779b9, 0x85ebca6b);
  value ^= Math.imul(tileY + 0xc2b2ae35, 0x27d4eb2f);
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b);
  value ^= value >>> 16;
  return value >>> 0;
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
