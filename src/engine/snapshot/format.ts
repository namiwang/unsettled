/**
 * Snapshot binary layout (little-endian throughout):
 *
 *   magic         : 4 bytes ASCII "USIM"
 *   snapshotVer   : u16
 *   tick          : u32
 *   seed          : u64 (low u32 then high u32)
 *   contentVer    : u16 length + utf8 bytes
 *   width         : u32
 *   height        : u32
 *   terrainBytes  : width x height x u8
 *   entityCount   : u32
 *   citizens      : repeated entityCount records:
 *     id          : u32
 *     tile        : u16 x, u16 y
 *     prevTile    : u16 x, u16 y
 *     state       : u8 (0 idle, 1 moving, 2 stuck)
 *     facing      : u8 direction code
 *     pathStep    : u16
 *     targetTile  : u16 x, u16 y
 *     stuck       : u8 count, u8 ticksAtLastTile
 *     pathLen     : u16
 *     pathBytes   : pathLen x u8 direction codes
 *   runtimeJsonLen : u32
 *   runtimeJson    : utf8 JSON for resource/job registries
 *
 * Versioning policy: bump SNAPSHOT_VERSION for any layout change. Phase
 * 2.4 introduces a migration runner; until then, decode rejects any
 * mismatch outright.
 */

import type { CalendarSnapshot } from "../../runtime/calendar";
import type { WeatherStateSnapshot } from "../../runtime/calendar/weather-events";
import type { DeathCause } from "../../runtime/citizens";
import type { FireStateSnapshot } from "../../runtime/disasters/fire";
import type { FloodStateSnapshot } from "../../runtime/disasters/flood";
import type { OutbreakStateSnapshot } from "../../runtime/disasters/outbreak";
import type { TornadoStateSnapshot } from "../../runtime/disasters/tornado";
import type { ResourceLimitStateSnapshot } from "../../runtime/economy";
import type { DietEntrySnapshot, HappinessDriverSnapshot } from "../../runtime/happiness";
import type { HealthDriverSnapshot } from "../../runtime/health";
import type { QuarantineStateSnapshot } from "../../runtime/policies/quarantine";
import type { GraphStatsSnapshot, PopulationStatsSnapshot } from "../../runtime/stats";
import type { TradeStateSnapshot } from "../../runtime/trade";
import type { ClimateRegion, EnvironmentSnapshot, FishStockSnapshot } from "../../runtime/world";

export const SNAPSHOT_MAGIC = new Uint8Array([0x55, 0x53, 0x49, 0x4d]); // "USIM"
export const SNAPSHOT_MAGIC_BYTES = 4;
export const SNAPSHOT_VERSION = 3;

export interface SnapshotCitizen {
  readonly id: number;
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
  readonly path: Uint8Array;
}

export interface ScenarioRuntimeSnapshot {
  readonly id: string;
  readonly name: string;
  readonly seed: string;
  readonly climate: ClimateRegion;
}

export interface SnapshotRuntimeState {
  readonly rngDraws: number;
  readonly calendar: CalendarSnapshot | null;
  readonly environment: EnvironmentSnapshot | null;
  readonly scenario: ScenarioRuntimeSnapshot | null;
  readonly resourceNodes: readonly {
    readonly id: number;
    readonly kind: string;
    readonly tileX: number;
    readonly tileY: number;
    readonly hits: number;
    readonly maxHits: number;
    readonly dropResource: string;
    readonly dropCount: number;
    readonly createdTick?: number;
    readonly matureTick?: number | null;
  }[];
  readonly fishStocks: readonly FishStockSnapshot[];
  readonly looseItems: readonly {
    readonly id: number;
    readonly resourceId: string;
    readonly count: number;
    readonly tileX: number;
    readonly tileY: number;
  }[];
  readonly stockpiles: readonly {
    readonly id: number;
    readonly kind: string;
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
    readonly acceptFlags: readonly string[];
    readonly reservedCount: number;
    readonly occupancy: number;
    readonly slots: readonly { readonly resourceId: string | null; readonly count: number }[];
  }[];
  readonly buildings: readonly unknown[];
  readonly households: readonly {
    readonly id: number;
    readonly address: { readonly buildingId: number };
    readonly memberIds: readonly number[];
    readonly inventory: readonly { readonly resourceId: string; readonly count: number }[];
    readonly happiness: number;
    readonly grief?: readonly {
      readonly citizenId: number;
      readonly startedAt: number;
      readonly remaining: number;
    }[];
    readonly diet?: readonly DietEntrySnapshot[];
    readonly aleHappinessUntil?: number | null;
  }[];
  readonly citizenHomes: readonly {
    readonly citizenId: number;
    readonly homeId: number | null;
    readonly householdId?: number | null;
    readonly atHome: boolean;
    readonly homelessWarningDay?: number;
  }[];
  readonly citizenNeeds: readonly {
    readonly citizenId: number;
    readonly hunger: number;
    readonly cold: number;
    readonly hungerAccumulator?: number;
    readonly starvationQuarters?: number;
    readonly coldQuarters?: number;
    readonly health?: number;
    readonly healthDrivers?: readonly HealthDriverSnapshot[];
    readonly sick?: boolean;
    readonly sickStart?: number | null;
    readonly sickDurationTicks?: number;
    readonly treatedAt?: number | null;
    readonly treatmentsReceived?: number;
    readonly happiness?: number;
    readonly happinessDrivers?: readonly HappinessDriverSnapshot[];
    readonly spiritualSatisfaction?: number;
  }[];
  readonly citizenIdentities: readonly {
    readonly citizenId: number;
    readonly name: string;
    readonly ageYears: number;
    readonly lifeStage?: string;
    readonly professionId?: string | null;
    readonly partnerId?: number | null;
    readonly householdId?: number | null;
    readonly parentIds?: readonly number[] | null;
    readonly bornAt?: number | null;
    readonly lifespanYears?: number | null;
    readonly deceasedAt?: number | null;
    readonly deathCause?: DeathCause | null;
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
  }[];
  readonly citizenCarry: readonly {
    readonly citizenId: number;
    readonly resourceId: string | null;
    readonly count: number;
  }[];
  readonly citizenWork: readonly {
    readonly citizenId: number;
    readonly currentJobId: number | null;
    readonly stage: string;
    readonly workTicksRemaining: number;
    readonly pathTargetX: number;
    readonly pathTargetY: number;
    readonly pathRequestedTick: number;
  }[];
  readonly jobs: readonly Record<string, unknown>[];
  readonly reservations: readonly { readonly key: string; readonly ownerJobId: number }[];
  readonly professions?: {
    readonly quotas: readonly {
      readonly professionId: string;
      readonly target: number;
      readonly current: number;
    }[];
  };
  readonly trade: TradeStateSnapshot;
  readonly weather: WeatherStateSnapshot;
  readonly fires: FireStateSnapshot;
  readonly tornadoes: TornadoStateSnapshot;
  readonly floods: FloodStateSnapshot;
  readonly outbreak: OutbreakStateSnapshot;
  readonly quarantine: QuarantineStateSnapshot;
  readonly resourceLimits: ResourceLimitStateSnapshot;
  readonly notifications: readonly Record<string, unknown>[];
  readonly notificationSnoozes: readonly {
    readonly warningKind: string;
    readonly untilDay: number;
  }[];
  readonly populationStats: PopulationStatsSnapshot | null;
  readonly graphStats?: GraphStatsSnapshot | null;
}

export const EMPTY_RUNTIME_STATE: SnapshotRuntimeState = {
  rngDraws: 0,
  calendar: null,
  environment: null,
  scenario: null,
  resourceNodes: [],
  fishStocks: [],
  looseItems: [],
  stockpiles: [],
  buildings: [],
  households: [],
  citizenHomes: [],
  citizenNeeds: [],
  citizenIdentities: [],
  citizenCarry: [],
  citizenWork: [],
  jobs: [],
  reservations: [],
  professions: { quotas: [] },
  trade: {
    scheduler: [],
    merchants: [],
    unlockedCrops: [],
    lastResult: null,
    nextMerchantId: 1,
    nextResultId: 1,
  },
  weather: {
    scheduler: [],
    activeEvents: [],
    cropDamage: [],
    lastRolledSeasonKey: -1,
  },
  fires: {
    nextFireId: 1,
    activeFires: [],
    wind: { dx: 0, dy: -1, stableUntilTick: 0 },
  },
  tornadoes: {
    nextTornadoId: 1,
    scheduled: [],
    reports: [],
  },
  floods: {
    nextFloodId: 1,
    floodedTiles: [],
    reports: [],
  },
  outbreak: {
    scheduler: [],
    activeOutbreaks: [],
    lastActivatedTick: null,
  },
  quarantine: {
    active: false,
    startedTick: null,
    endedTick: null,
    lastNewSickTick: null,
  },
  resourceLimits: { limits: [] },
  notifications: [],
  notificationSnoozes: [],
  populationStats: null,
  graphStats: null,
};

export interface SnapshotState {
  tick: number;
  seed: bigint;
  contentVersion: string;
  width: number;
  height: number;
  terrain: Uint8Array;
  entityCount: number;
  citizens: readonly SnapshotCitizen[];
  runtime: SnapshotRuntimeState;
}
