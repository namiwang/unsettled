import { deflate } from "pako";

import type { SnapshotCitizen, SnapshotRuntimeState, SnapshotState } from "../snapshot";
import { checksumBytes } from "./checksum";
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

export interface SerializedCitizen {
  readonly id: number;
  readonly name?: string;
  readonly ageYears?: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly prevTileX: number;
  readonly prevTileY: number;
  readonly state: number;
  readonly facing: number;
  readonly pathStep: number;
  readonly targetTileX: number;
  readonly targetTileY: number;
  readonly stuckCount: number;
  readonly ticksAtLastTile: number;
  readonly path: readonly number[];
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
    readonly terrain: readonly number[];
  };
  readonly citizens: readonly SerializedCitizen[];
  readonly resourceNodes: SnapshotRuntimeState["resourceNodes"];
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
  const body = snapshotToSaveBody(state);
  const bodyBytes = TEXT_ENCODER.encode(stableStringify(body));
  const compressed = deflate(bodyBytes, { level: 6 });
  const header: SaveFileHeader = {
    saveSchemaVersion,
    contentVersion: state.contentVersion,
    engineVersion,
    codecVersion,
    packs,
    tick: state.tick,
    seed: state.seed.toString(),
    checksum: checksumBytes(compressed),
    byteLength: compressed.byteLength,
  };
  return frameSave(header, compressed);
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

export function snapshotToSaveBody(state: SnapshotState): SerializedSaveBody {
  const runtime = state.runtime;
  const identities = runtime.citizenIdentities ?? [];
  const carry = runtime.citizenCarry ?? [];
  const work = runtime.citizenWork ?? [];
  const homes = runtime.citizenHomes ?? [];
  const needs = runtime.citizenNeeds ?? [];
  const fishStocks = runtime.fishStocks ?? [];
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
      terrain: Array.from(state.terrain),
    },
    citizens: [...state.citizens]
      .sort((left, right) => left.id - right.id)
      .map((citizen) =>
        serializeCitizen(citizen, {
          ...(identityByCitizen.has(citizen.id)
            ? { identity: identityByCitizen.get(citizen.id)! }
            : {}),
          ...(carryByCitizen.has(citizen.id) ? { carry: carryByCitizen.get(citizen.id)! } : {}),
          ...(workByCitizen.has(citizen.id) ? { work: workByCitizen.get(citizen.id)! } : {}),
          ...(homeByCitizen.has(citizen.id) ? { home: homeByCitizen.get(citizen.id)! } : {}),
          ...(needsByCitizen.has(citizen.id) ? { needs: needsByCitizen.get(citizen.id)! } : {}),
        }),
      ),
    resourceNodes: [...runtime.resourceNodes].sort((left, right) => left.id - right.id),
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
    citizenHomes: [...homes].sort((left, right) => left.citizenId - right.citizenId),
    citizenNeeds: [...needs].sort((left, right) => left.citizenId - right.citizenId),
    citizenIdentities: [...identities].sort((left, right) => left.citizenId - right.citizenId),
    citizenCarry: [...carry].sort((left, right) => left.citizenId - right.citizenId),
    citizenWork: [...work].sort((left, right) => left.citizenId - right.citizenId),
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

function serializeCitizen(
  citizen: SnapshotCitizen,
  extra: {
    readonly identity?: SnapshotRuntimeState["citizenIdentities"][number];
    readonly carry?: SnapshotRuntimeState["citizenCarry"][number];
    readonly work?: SnapshotRuntimeState["citizenWork"][number];
    readonly home?: SnapshotRuntimeState["citizenHomes"][number];
    readonly needs?: SnapshotRuntimeState["citizenNeeds"][number];
  },
): SerializedCitizen {
  return {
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
    path: Array.from(citizen.path),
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
