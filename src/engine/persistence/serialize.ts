import { deflate } from "pako";

import type { SnapshotCitizen, SnapshotRuntimeState, SnapshotState } from "../snapshot";
import { checksumBytes } from "./checksum";
import {
  compressSaveBody,
  LEGACY_PAKO_CODEC_VERSION,
  ZSTD_FALLBACK_CODEC_VERSION,
} from "./codec";
import { normalizeSavePackReferences } from "./packCompatibility";
import { stableStringify } from "./stableJson";
import {
  CURRENT_CODEC_VERSION,
  CURRENT_SAVE_SCHEMA_VERSION,
  type SaveFileHeader,
  type SavePackReference,
} from "./types";

const TEXT_ENCODER = new TextEncoder();
export const SAVE_MAGIC = new Uint8Array([0x55, 0x53, 0x41, 0x56]); // "USAV"
export const SAVE_BODY_BINARY_MAGIC = new Uint8Array([0x55, 0x53, 0x42, 0x32]); // "USB2"

export interface SerializedCitizen {
  readonly id: number;
  readonly name?: string;
  readonly ageYears?: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly prevTileX?: number;
  readonly prevTileY?: number;
  readonly state?: number;
  readonly facing?: number;
  readonly pathStep?: number;
  readonly targetTileX?: number;
  readonly targetTileY?: number;
  readonly stuckCount?: number;
  readonly ticksAtLastTile?: number;
  readonly path?: readonly number[];
  readonly hunger?: number;
  readonly cold?: number;
  readonly health?: number;
  readonly healthDrivers?: SnapshotRuntimeState["citizenNeeds"][number]["healthDrivers"];
  readonly sick?: boolean;
  readonly sickStart?: number | null;
  readonly sickDurationTicks?: number;
  readonly treatedAt?: number | null;
  readonly treatmentsReceived?: number;
  readonly happiness?: number;
  readonly happinessDrivers?: SnapshotRuntimeState["citizenNeeds"][number]["happinessDrivers"];
  readonly spiritualSatisfaction?: number;
  readonly carryResourceId?: string | null;
  readonly carryCount?: number;
  readonly currentJobId?: number | null;
  readonly homeId?: number | null;
  readonly householdId?: number | null;
  readonly atHome?: boolean;
  readonly partnerId?: number | null;
  readonly parentIds?: readonly number[] | null;
  readonly bornAt?: number | null;
  readonly lifespanYears?: number | null;
  readonly deceasedAt?: number | null;
  readonly deathCause?: string | null;
  readonly corpseUntil?: number | null;
  readonly pregnant?: boolean;
  readonly gestationStart?: number | null;
  readonly lastBirth?: number | null;
  readonly followCitizenId?: number | null;
  readonly toolDurability?: number;
  readonly clothingDurability?: number;
  readonly schoolAttendanceDays?: number;
  readonly schoolEligibleDays?: number;
  readonly educated?: boolean;
}

export interface SerializedSaveBody {
  readonly tick: number;
  readonly contentVersion: string;
  readonly world: {
    readonly width: number;
    readonly height: number;
    readonly terrain?: readonly number[];
    readonly terrainRle?: readonly (readonly [number, number])[];
  };
  readonly citizens: readonly SerializedCitizen[];
  readonly citizensPacked?: readonly SerializedCitizenTuple[];
  readonly resourceNodes: SnapshotRuntimeState["resourceNodes"];
  readonly resourceNodesPacked?: readonly SerializedResourceNodeTuple[];
  readonly resourceNodesGenerated?: boolean;
  readonly fishStocks?: SnapshotRuntimeState["fishStocks"];
  readonly looseItems: SnapshotRuntimeState["looseItems"];
  readonly zones: SnapshotRuntimeState["stockpiles"];
  readonly buildings: SnapshotRuntimeState["buildings"];
  readonly households: SnapshotRuntimeState["households"];
  readonly rngDraws: SnapshotRuntimeState["rngDraws"];
  readonly jobs: SnapshotRuntimeState["jobs"];
  readonly reservations: SnapshotRuntimeState["reservations"];
  readonly calendar: SnapshotRuntimeState["calendar"];
  readonly environment: SnapshotRuntimeState["environment"];
  readonly scenario?: SnapshotRuntimeState["scenario"];
  readonly citizenHomes: SnapshotRuntimeState["citizenHomes"];
  readonly citizenNeeds: SnapshotRuntimeState["citizenNeeds"];
  readonly citizenIdentities: SnapshotRuntimeState["citizenIdentities"];
  readonly citizenCarry: SnapshotRuntimeState["citizenCarry"];
  readonly citizenWork: SnapshotRuntimeState["citizenWork"];
  readonly professions?: SnapshotRuntimeState["professions"];
  readonly trade?: SnapshotRuntimeState["trade"];
  readonly weather?: SnapshotRuntimeState["weather"];
  readonly fires?: SnapshotRuntimeState["fires"];
  readonly tornadoes?: SnapshotRuntimeState["tornadoes"];
  readonly floods?: SnapshotRuntimeState["floods"];
  readonly outbreak?: SnapshotRuntimeState["outbreak"];
  readonly quarantine?: SnapshotRuntimeState["quarantine"];
  readonly resourceLimits?: SnapshotRuntimeState["resourceLimits"];
  readonly notifications: SnapshotRuntimeState["notifications"];
  readonly notificationSnoozes: SnapshotRuntimeState["notificationSnoozes"];
  readonly populationStats?: SnapshotRuntimeState["populationStats"];
  readonly graphStats?: SnapshotRuntimeState["graphStats"];
}

export type SerializedCitizenTuple = readonly [
  id: number,
  tileX: number,
  tileY: number,
  prevTileX?: number,
  prevTileY?: number,
  state?: number,
  facing?: number,
  pathStep?: number,
  targetTileX?: number,
  targetTileY?: number,
  stuckCount?: number,
  ticksAtLastTile?: number,
  path?: readonly number[],
];

export type SerializedResourceNodeTuple = readonly [
  id: number,
  kind: number,
  tileX: number,
  tileY: number,
  hits?: number,
  maxHits?: number,
  dropResource?: string,
  dropCount?: number,
  createdTick?: number,
  matureTick?: number | null,
];

export interface SerializeOptions {
  readonly engineVersion?: string;
  readonly saveSchemaVersion?: number;
  readonly codecVersion?: number;
  readonly packs?: readonly SavePackReference[];
}

export function serializeSnapshot(
  state: SnapshotState,
  options: SerializeOptions = {},
): Uint8Array {
  const saveSchemaVersion = options.saveSchemaVersion ?? CURRENT_SAVE_SCHEMA_VERSION;
  const codecVersion = options.codecVersion ?? CURRENT_CODEC_VERSION;
  const engineVersion = options.engineVersion ?? currentEngineVersion();
  const packs = normalizeSavePackReferences(options.packs);
  const bodyBytes = saveBodyBytes(state, codecVersion);
  const compressed = compressSaveBody(bodyBytes, codecVersion);
  const legacyByteLength = legacyPakoByteLength(state);
  const header: SaveFileHeader = {
    saveSchemaVersion,
    contentVersion: state.contentVersion,
    engineVersion,
    codecVersion,
    packs,
    tick: state.tick,
    seed: state.seed.toString(),
    checksum: checksumBytes(compressed.bytes),
    byteLength: compressed.bytes.byteLength,
    codecName: compressed.codecName,
    uncompressedByteLength: compressed.uncompressedByteLength,
    legacyByteLength,
  };
  return frameSave(header, compressed.bytes);
}

function saveBodyBytes(state: SnapshotState, codecVersion: number): Uint8Array {
  if (codecVersion === ZSTD_FALLBACK_CODEC_VERSION) {
    return frameBinarySaveBody(
      snapshotToSaveBodyWithoutTerrain(snapshotToSaveBodyWithOptions(state, true, true)),
      state.terrain,
    );
  }
  if (codecVersion === LEGACY_PAKO_CODEC_VERSION) {
    return TEXT_ENCODER.encode(stableStringify(snapshotToSaveBody(state)));
  }
  return TEXT_ENCODER.encode(stableStringify(snapshotToSaveBody(state)));
}

function legacyPakoByteLength(state: SnapshotState): number {
  const legacyBody = snapshotToSaveBodyWithOptions(state, false);
  return deflate(TEXT_ENCODER.encode(stableStringify(legacyBody)), { level: 6 }).byteLength;
}

export function frameSave(header: SaveFileHeader, compressedPayload: Uint8Array): Uint8Array {
  const headerBytes = TEXT_ENCODER.encode(stableStringify(header));
  const total = SAVE_MAGIC.byteLength + 4 + headerBytes.byteLength + compressedPayload.byteLength;
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  bytes.set(SAVE_MAGIC, offset);
  offset += SAVE_MAGIC.byteLength;
  view.setUint32(offset, headerBytes.byteLength, true);
  offset += 4;
  bytes.set(headerBytes, offset);
  offset += headerBytes.byteLength;
  bytes.set(compressedPayload, offset);
  return bytes;
}

export function frameBinarySaveBody(body: SerializedSaveBody, terrain: Uint8Array): Uint8Array {
  const headerBytes = TEXT_ENCODER.encode(stableStringify(body));
  const total = SAVE_BODY_BINARY_MAGIC.byteLength + 4 + headerBytes.byteLength + terrain.byteLength;
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  bytes.set(SAVE_BODY_BINARY_MAGIC, offset);
  offset += SAVE_BODY_BINARY_MAGIC.byteLength;
  view.setUint32(offset, headerBytes.byteLength, true);
  offset += 4;
  bytes.set(headerBytes, offset);
  offset += headerBytes.byteLength;
  bytes.set(terrain, offset);
  return bytes;
}

function snapshotToSaveBodyWithoutTerrain(body: SerializedSaveBody): SerializedSaveBody {
  return {
    ...body,
    world: {
      width: body.world.width,
      height: body.world.height,
    },
  };
}

export function snapshotToSaveBody(state: SnapshotState): SerializedSaveBody {
  return snapshotToSaveBodyWithOptions(state, true, false);
}

function snapshotToSaveBodyWithOptions(
  state: SnapshotState,
  compact: boolean,
  compactRuntime = false,
): SerializedSaveBody {
  const runtime = state.runtime;
  const identities = runtime.citizenIdentities ?? [];
  const carry = runtime.citizenCarry ?? [];
  const work = runtime.citizenWork ?? [];
  const homes = runtime.citizenHomes ?? [];
  const needs = runtime.citizenNeeds ?? [];
  const fishStocks = runtime.fishStocks ?? [];
  const generatedResourceNodes = compactRuntime
    ? generatedResourceNodesForTerrain(state.seed, state.width, state.height, state.terrain)
    : null;
  const useGeneratedResourceNodes =
    generatedResourceNodes !== null &&
    resourceNodesEqual(generatedResourceNodes, runtime.resourceNodes);
  const identityByCitizen = new Map(identities.map((entry) => [entry.citizenId, entry]));
  const carryByCitizen = new Map(carry.map((entry) => [entry.citizenId, entry]));
  const workByCitizen = new Map(work.map((entry) => [entry.citizenId, entry]));
  const homeByCitizen = new Map(homes.map((entry) => [entry.citizenId, entry]));
  const needsByCitizen = new Map(needs.map((entry) => [entry.citizenId, entry]));
  return {
    tick: state.tick,
    contentVersion: state.contentVersion,
    world: {
      width: state.width,
      height: state.height,
      ...(compact
        ? { terrainRle: encodeTerrainRle(state.terrain) }
        : { terrain: Array.from(state.terrain) }),
    },
    citizens: compactRuntime
      ? []
      : [...state.citizens]
          .sort((left, right) => left.id - right.id)
          .map((citizen) =>
            serializeCitizen(
              citizen,
              {
                ...(identityByCitizen.has(citizen.id)
                  ? { identity: identityByCitizen.get(citizen.id)! }
                  : {}),
                ...(carryByCitizen.has(citizen.id)
                  ? { carry: carryByCitizen.get(citizen.id)! }
                  : {}),
                ...(workByCitizen.has(citizen.id) ? { work: workByCitizen.get(citizen.id)! } : {}),
                ...(homeByCitizen.has(citizen.id) ? { home: homeByCitizen.get(citizen.id)! } : {}),
                ...(needsByCitizen.has(citizen.id)
                  ? { needs: needsByCitizen.get(citizen.id)! }
                  : {}),
              },
              compact,
            ),
          ),
    ...(compactRuntime ? { citizensPacked: compactCitizens(state.citizens) } : {}),
    resourceNodes: compactRuntime
      ? []
      : [...runtime.resourceNodes].sort((left, right) => left.id - right.id),
    ...(useGeneratedResourceNodes
      ? { resourceNodesGenerated: true }
      : compactRuntime
        ? { resourceNodesPacked: compactResourceNodes(runtime.resourceNodes) }
        : {}),
    fishStocks: [...fishStocks].sort((left, right) => left.id - right.id),
    looseItems: [...runtime.looseItems].sort((left, right) => left.id - right.id),
    zones: [...runtime.stockpiles].sort((left, right) => left.id - right.id),
    buildings: [...runtime.buildings].sort(compareById),
    households: [...runtime.households].sort(compareById),
    rngDraws: runtime.rngDraws ?? 0,
    jobs: [...runtime.jobs].sort(compareById),
    reservations: [...runtime.reservations].sort((left, right) =>
      left.key.localeCompare(right.key),
    ),
    calendar: runtime.calendar,
    environment: runtime.environment,
    scenario: runtime.scenario,
    citizenHomes: compactRuntime
      ? compactCitizenHomes(homes)
      : [...homes].sort((left, right) => left.citizenId - right.citizenId),
    citizenNeeds: compactRuntime
      ? compactCitizenNeeds(needs)
      : [...needs].sort((left, right) => left.citizenId - right.citizenId),
    citizenIdentities: compactRuntime
      ? compactCitizenIdentities(identities)
      : [...identities].sort((left, right) => left.citizenId - right.citizenId),
    citizenCarry: compactRuntime
      ? compactCitizenCarry(carry)
      : [...carry].sort((left, right) => left.citizenId - right.citizenId),
    citizenWork: compactRuntime
      ? compactCitizenWork(work)
      : [...work].sort((left, right) => left.citizenId - right.citizenId),
    professions: runtime.professions ?? { quotas: [] },
    trade: runtime.trade,
    weather: runtime.weather,
    fires: runtime.fires,
    tornadoes: runtime.tornadoes,
    floods: runtime.floods,
    outbreak: runtime.outbreak,
    quarantine: runtime.quarantine,
    resourceLimits: runtime.resourceLimits,
    notifications: [...runtime.notifications].sort(compareById),
    notificationSnoozes: [...runtime.notificationSnoozes].sort((left, right) =>
      left.warningKind.localeCompare(right.warningKind),
    ),
    populationStats: runtime.populationStats ?? null,
    graphStats: runtime.graphStats ?? null,
  };
}

function encodeTerrainRle(terrain: Uint8Array): readonly (readonly [number, number])[] {
  if (terrain.length === 0) return [];
  const runs: Array<readonly [number, number]> = [];
  let current = terrain[0] ?? 0;
  let count = 0;
  for (const terrainId of terrain) {
    if (terrainId === current && count < 0xffff) {
      count += 1;
      continue;
    }
    runs.push([current, count]);
    current = terrainId;
    count = 1;
  }
  runs.push([current, count]);
  return runs;
}

function compactCitizens(citizens: readonly SnapshotCitizen[]): readonly SerializedCitizenTuple[] {
  return [...citizens]
    .sort((left, right) => left.id - right.id)
    .map((citizen) => {
      const fields: unknown[] = [
        citizen.prevTileX,
        citizen.prevTileY,
        citizen.state,
        citizen.facing,
        citizen.pathStep,
        citizen.targetTileX,
        citizen.targetTileY,
        citizen.stuckCount,
        citizen.ticksAtLastTile,
        citizen.path.length > 0 ? Array.from(citizen.path) : undefined,
      ];
      const defaults: unknown[] = [
        citizen.tileX,
        citizen.tileY,
        0,
        0,
        0,
        citizen.tileX,
        citizen.tileY,
        0,
        0,
        undefined,
      ];
      while (fields.length > 0 && fields[fields.length - 1] === defaults[fields.length - 1]) {
        fields.pop();
      }
      return [citizen.id, citizen.tileX, citizen.tileY, ...fields] as unknown as SerializedCitizenTuple;
    });
}

function compactResourceNodes(
  resourceNodes: SnapshotRuntimeState["resourceNodes"],
): readonly SerializedResourceNodeTuple[] {
  return [...resourceNodes]
    .sort((left, right) => left.id - right.id)
    .map((node) => {
      const defaults = defaultResourceNodeFields(node.kind);
      const fields: unknown[] = [
        node.hits,
        node.maxHits,
        node.dropResource,
        node.dropCount,
        node.createdTick ?? 0,
        node.matureTick ?? null,
      ];
      while (fields.length > 0 && fields[fields.length - 1] === defaults[fields.length - 1]) {
        fields.pop();
      }
      return [
        node.id,
        resourceNodeKindCode(node.kind),
        node.tileX,
        node.tileY,
        ...fields,
      ] as unknown as SerializedResourceNodeTuple;
    });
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

function resourceNodesEqual(
  left: SnapshotRuntimeState["resourceNodes"],
  right: SnapshotRuntimeState["resourceNodes"],
): boolean {
  if (left.length !== right.length) return false;
  const sortedLeft = [...left].sort((a, b) => a.id - b.id);
  const sortedRight = [...right].sort((a, b) => a.id - b.id);
  for (let index = 0; index < sortedLeft.length; index += 1) {
    const a = sortedLeft[index];
    const b = sortedRight[index];
    if (!a || !b) return false;
    if (
      a.id !== b.id ||
      a.kind !== b.kind ||
      a.tileX !== b.tileX ||
      a.tileY !== b.tileY ||
      a.hits !== b.hits ||
      a.maxHits !== b.maxHits ||
      a.dropResource !== b.dropResource ||
      a.dropCount !== b.dropCount ||
      (a.createdTick ?? 0) !== (b.createdTick ?? 0) ||
      (a.matureTick ?? null) !== (b.matureTick ?? null)
    ) {
      return false;
    }
  }
  return true;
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

function defaultResourceNodeFields(kind: string): readonly unknown[] {
  switch (kind) {
    case "berryBush":
      return [3, 3, "resource.berry", 2, 0, null];
    case "sapling":
      return [1, 6, "resource.log", 1, 0, null];
    case "herb":
      return [1, 1, "resource.herbs", 1, 0, null];
    case "tree":
    default:
      return [6, 6, "resource.log", 1, 0, null];
  }
}

function resourceNodeKindCode(kind: string): number {
  switch (kind) {
    case "berryBush":
      return 1;
    case "sapling":
      return 2;
    case "herb":
      return 3;
    case "tree":
    default:
      return 0;
  }
}

function compactCitizenHomes(
  homes: SnapshotRuntimeState["citizenHomes"],
): SnapshotRuntimeState["citizenHomes"] {
  return homes
    .filter(
      (home) =>
        home.homeId !== null ||
        home.householdId !== null ||
        home.atHome ||
        (home.homelessWarningDay ?? -1) !== -1,
    )
    .sort((left, right) => left.citizenId - right.citizenId);
}

function compactCitizenNeeds(
  needs: SnapshotRuntimeState["citizenNeeds"],
): SnapshotRuntimeState["citizenNeeds"] {
  return needs
    .map((need) => dropDefaultNeedFields(need))
    .filter((need) => Object.keys(need).length > 1)
    .sort((left, right) => left.citizenId - right.citizenId) as SnapshotRuntimeState["citizenNeeds"];
}

function compactCitizenIdentities(
  identities: SnapshotRuntimeState["citizenIdentities"],
): SnapshotRuntimeState["citizenIdentities"] {
  return identities
    .map((identity) => dropDefaultIdentityFields(identity))
    .sort((left, right) => left.citizenId - right.citizenId) as SnapshotRuntimeState["citizenIdentities"];
}

function compactCitizenCarry(
  carry: SnapshotRuntimeState["citizenCarry"],
): SnapshotRuntimeState["citizenCarry"] {
  return carry
    .filter((entry) => entry.resourceId !== null || entry.count !== 0)
    .sort((left, right) => left.citizenId - right.citizenId);
}

function compactCitizenWork(
  work: SnapshotRuntimeState["citizenWork"],
): SnapshotRuntimeState["citizenWork"] {
  return work
    .filter(
      (entry) =>
        entry.currentJobId !== null ||
        entry.stage !== "idle" ||
        entry.workTicksRemaining !== 0 ||
        entry.pathTargetX !== -1 ||
        entry.pathTargetY !== -1 ||
        entry.pathRequestedTick !== 0,
    )
    .sort((left, right) => left.citizenId - right.citizenId);
}

function dropDefaultNeedFields(
  need: SnapshotRuntimeState["citizenNeeds"][number],
): Partial<SnapshotRuntimeState["citizenNeeds"][number]> & { citizenId: number } {
  return {
    citizenId: need.citizenId,
    ...(need.hunger !== 17 ? { hunger: need.hunger } : {}),
    ...(need.cold !== 0 ? { cold: need.cold } : {}),
    ...((need.hungerAccumulator ?? 0) !== 0 ? { hungerAccumulator: need.hungerAccumulator } : {}),
    ...((need.starvationQuarters ?? 0) !== 0 ? { starvationQuarters: need.starvationQuarters } : {}),
    ...((need.coldQuarters ?? 0) !== 0 ? { coldQuarters: need.coldQuarters } : {}),
    ...((need.health ?? 8) !== 8 ? { health: need.health } : {}),
    ...(need.healthDrivers && need.healthDrivers.length > 0
      ? { healthDrivers: need.healthDrivers }
      : {}),
    ...(need.sick ? { sick: need.sick } : {}),
    ...(need.sickStart !== null && need.sickStart !== undefined ? { sickStart: need.sickStart } : {}),
    ...((need.sickDurationTicks ?? 0) !== 0 ? { sickDurationTicks: need.sickDurationTicks } : {}),
    ...(need.treatedAt !== null && need.treatedAt !== undefined ? { treatedAt: need.treatedAt } : {}),
    ...((need.treatmentsReceived ?? 0) !== 0
      ? { treatmentsReceived: need.treatmentsReceived }
      : {}),
    ...((need.happiness ?? 7) !== 7 ? { happiness: need.happiness } : {}),
    ...(need.happinessDrivers && need.happinessDrivers.length > 0
      ? { happinessDrivers: need.happinessDrivers }
      : {}),
    ...((need.spiritualSatisfaction ?? 0) !== 0
      ? { spiritualSatisfaction: need.spiritualSatisfaction }
      : {}),
  };
}

function dropDefaultIdentityFields(
  identity: SnapshotRuntimeState["citizenIdentities"][number],
): Partial<SnapshotRuntimeState["citizenIdentities"][number]> & {
  citizenId: number;
  name: string;
  ageYears: number;
} {
  return {
    citizenId: identity.citizenId,
    name: identity.name,
    ageYears: identity.ageYears,
    ...(identity.lifeStage && identity.lifeStage !== "adult" ? { lifeStage: identity.lifeStage } : {}),
    ...(identity.professionId !== null && identity.professionId !== undefined
      ? { professionId: identity.professionId }
      : {}),
    ...(identity.partnerId !== null && identity.partnerId !== undefined
      ? { partnerId: identity.partnerId }
      : {}),
    ...(identity.householdId !== null && identity.householdId !== undefined
      ? { householdId: identity.householdId }
      : {}),
    ...(identity.parentIds !== null && identity.parentIds !== undefined
      ? { parentIds: identity.parentIds }
      : {}),
    ...(identity.bornAt !== null && identity.bornAt !== undefined ? { bornAt: identity.bornAt } : {}),
    ...(identity.lifespanYears !== null && identity.lifespanYears !== undefined
      ? { lifespanYears: identity.lifespanYears }
      : {}),
    ...(identity.deceasedAt !== null && identity.deceasedAt !== undefined
      ? { deceasedAt: identity.deceasedAt }
      : {}),
    ...(identity.deathCause !== null && identity.deathCause !== undefined
      ? { deathCause: identity.deathCause }
      : {}),
    ...(identity.corpseUntil !== null && identity.corpseUntil !== undefined
      ? { corpseUntil: identity.corpseUntil }
      : {}),
    ...(identity.pregnant ? { pregnant: identity.pregnant } : {}),
    ...(identity.gestationStart !== null && identity.gestationStart !== undefined
      ? { gestationStart: identity.gestationStart }
      : {}),
    ...(identity.lastBirth !== null && identity.lastBirth !== undefined
      ? { lastBirth: identity.lastBirth }
      : {}),
    ...(identity.followCitizenId !== null && identity.followCitizenId !== undefined
      ? { followCitizenId: identity.followCitizenId }
      : {}),
    ...(identity.toolDurability !== undefined ? { toolDurability: identity.toolDurability } : {}),
    ...(identity.clothingDurability !== undefined
      ? { clothingDurability: identity.clothingDurability }
      : {}),
    ...((identity.schoolAttendanceDays ?? 0) !== 0
      ? { schoolAttendanceDays: identity.schoolAttendanceDays }
      : {}),
    ...((identity.schoolEligibleDays ?? 0) !== 0
      ? { schoolEligibleDays: identity.schoolEligibleDays }
      : {}),
    ...(identity.educated ? { educated: identity.educated } : {}),
  };
}

function serializeCitizen(
  citizen: SnapshotCitizen,
  extra: {
    readonly identity?: SnapshotRuntimeState["citizenIdentities"][number];
    readonly carry?: SnapshotRuntimeState["citizenCarry"][number];
    readonly work?: SnapshotRuntimeState["citizenWork"][number];
    readonly home?: SnapshotRuntimeState["citizenHomes"][number];
    readonly needs?: SnapshotRuntimeState["citizenNeeds"][number];
  },
  compact = true,
): SerializedCitizen {
  return {
    id: citizen.id,
    tileX: citizen.tileX,
    tileY: citizen.tileY,
    ...(compact && citizen.prevTileX === citizen.tileX ? {} : { prevTileX: citizen.prevTileX }),
    ...(compact && citizen.prevTileY === citizen.tileY ? {} : { prevTileY: citizen.prevTileY }),
    ...(compact && citizen.state === 0 ? {} : { state: citizen.state }),
    ...(compact && citizen.facing === 0 ? {} : { facing: citizen.facing }),
    ...(compact && citizen.pathStep === 0 ? {} : { pathStep: citizen.pathStep }),
    ...(compact && citizen.targetTileX === citizen.tileX
      ? {}
      : { targetTileX: citizen.targetTileX }),
    ...(compact && citizen.targetTileY === citizen.tileY
      ? {}
      : { targetTileY: citizen.targetTileY }),
    ...(compact && citizen.stuckCount === 0 ? {} : { stuckCount: citizen.stuckCount }),
    ...(compact && citizen.ticksAtLastTile === 0
      ? {}
      : { ticksAtLastTile: citizen.ticksAtLastTile }),
    ...(compact && citizen.path.length === 0 ? {} : { path: Array.from(citizen.path) }),
    ...(extra.identity ? { name: extra.identity.name, ageYears: extra.identity.ageYears } : {}),
    ...(extra.needs
      ? {
          hunger: extra.needs.hunger,
          cold: extra.needs.cold,
          health: extra.needs.health,
          healthDrivers: extra.needs.healthDrivers,
          sick: extra.needs.sick,
          sickStart: extra.needs.sickStart,
          sickDurationTicks: extra.needs.sickDurationTicks,
          treatedAt: extra.needs.treatedAt,
          treatmentsReceived: extra.needs.treatmentsReceived,
          happiness: extra.needs.happiness,
          happinessDrivers: extra.needs.happinessDrivers,
          spiritualSatisfaction: extra.needs.spiritualSatisfaction,
        }
      : {}),
    ...(extra.carry
      ? { carryResourceId: extra.carry.resourceId, carryCount: extra.carry.count }
      : {}),
    ...(extra.work ? { currentJobId: extra.work.currentJobId } : {}),
    ...(extra.home
      ? {
          homeId: extra.home.homeId,
          householdId: extra.home.householdId ?? null,
          atHome: extra.home.atHome,
        }
      : {}),
    ...(extra.identity
      ? {
          partnerId: extra.identity.partnerId ?? null,
          parentIds: extra.identity.parentIds ?? null,
          bornAt: extra.identity.bornAt ?? null,
          lifespanYears: extra.identity.lifespanYears ?? null,
          deceasedAt: extra.identity.deceasedAt ?? null,
          deathCause: extra.identity.deathCause ?? null,
          corpseUntil: extra.identity.corpseUntil ?? null,
          pregnant: extra.identity.pregnant ?? false,
          gestationStart: extra.identity.gestationStart ?? null,
          lastBirth: extra.identity.lastBirth ?? null,
          followCitizenId: extra.identity.followCitizenId ?? null,
          toolDurability: extra.identity.toolDurability ?? 0,
          clothingDurability: extra.identity.clothingDurability ?? 0,
          schoolAttendanceDays: extra.identity.schoolAttendanceDays ?? 0,
          schoolEligibleDays: extra.identity.schoolEligibleDays ?? 0,
          educated: extra.identity.educated ?? false,
        }
      : {}),
  };
}

function currentEngineVersion(): string {
  return typeof __ENGINE_VERSION__ !== "undefined" ? __ENGINE_VERSION__ : "unknown";
}

function compareById(left: unknown, right: unknown): number {
  return readId(left) - readId(right);
}

function readId(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  const id = (value as { id?: unknown }).id;
  return typeof id === "number" ? id : 0;
}
