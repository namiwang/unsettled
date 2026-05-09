import type {
  BuildingPlacementInput,
  BuildingPlacementValidation,
  BuildingSnapshot,
} from "../../runtime/buildings";
import type { CalendarSnapshot } from "../../runtime/calendar";
import type { WeatherEventSnapshot } from "../../runtime/calendar/weather-events";
import type { CitizenNotification, CitizenRenderSnapshot } from "../../runtime/citizens";
import type { FireIgnitionCause, FireSnapshot } from "../../runtime/disasters/fire";
import type {
  FloodStatusSnapshot,
  FloodTileSnapshot,
  FloodTriggerInput,
} from "../../runtime/disasters/flood";
import type { OutbreakStatusSnapshot } from "../../runtime/disasters/outbreak";
import type {
  TornadoDamageReportSnapshot,
  TornadoTriggerInput,
} from "../../runtime/disasters/tornado";
import type { ResourceLimitStatusSnapshot } from "../../runtime/economy";
import type { HouseholdSnapshot } from "../../runtime/households";
import type { LooseItemSnapshot } from "../../runtime/items";
import type { JobSnapshot } from "../../runtime/jobs";
import type { PathfindingDiagnostics } from "../../runtime/pathfinding";
import type { QuarantineStatusSnapshot } from "../../runtime/policies/quarantine";
import type { ProfessionQuota } from "../../runtime/professions";
import type { GraphStatsSnapshot, PopulationStatsSnapshot } from "../../runtime/stats";
import type { WarningKind } from "../../runtime/survival";
import type {
  CropUnlockSnapshot,
  TradeCommandInput,
  TradeStateSnapshot,
} from "../../runtime/trade";
import type { EnvironmentSnapshot, ResourceNodeSnapshot } from "../../runtime/world";
import type { BiomeMap, CostGrid, FishStockMap, Terrain } from "../../runtime/world";
import type { StockpileCreateInput, StockpileZoneSnapshot } from "../../runtime/zones";
import { type Speed, SPEEDS } from "../clock";
import type { ContentBundle, RawMaterialFlag } from "../content/schema";
import type { SimSnapshot, SnapshotState } from "../snapshot";
import type { SimInput } from "./protocol";

export { SPEEDS };
export type { Speed };

export interface SimRuntimeStats {
  tick: number;
  tps: number;
  speed: Speed;
  paused: boolean;
  /** display-only rolling duration of fixed-step sim ticks */
  simMs: number;
}

export type SimRuntimeStatsListener = (stats: SimRuntimeStats) => void;

/** Cancels the running scheduled callback. */
export type ScheduleCancel = () => void;
/** Schedules `cb` to run on a render cadence; returns a cancel function. */
export type Scheduler = (cb: () => void) => ScheduleCancel;

export type WorkerStatus = "booting" | "ready" | "error" | "terminated" | "disabled";

export interface WorkerTelemetrySnapshot {
  status: WorkerStatus;
  messagesPerSecond: number;
  queueDepth: number;
  lastRttMs: number;
  workerTps: number;
  lastPayloadBytes: number;
  lastError: string | null;
}

export interface SimWorldProjection {
  readonly seed: bigint;
  readonly terrain: Terrain;
  readonly biome: BiomeMap;
  readonly fishStocks: FishStockMap;
  readonly costGrid: CostGrid;
}

export interface FireIgnitionProjectionInput {
  readonly tileX: number;
  readonly tileY: number;
  readonly intensity?: number | undefined;
  readonly cause?: FireIgnitionCause | undefined;
}

export interface OutbreakTriggerProjectionInput {
  readonly citizenId?: number | undefined;
  readonly targetTick?: number | undefined;
}

export type TornadoTriggerProjectionInput = TornadoTriggerInput;
export type FloodTriggerProjectionInput = FloodTriggerInput;

export interface SimRuntimeProjection {
  getWorld(): SimWorldProjection;
  getContentVersion(): string;
  getCalendar(): CalendarSnapshot;
  getEnvironment(): EnvironmentSnapshot;
  getActiveWeatherEvents(): readonly WeatherEventSnapshot[];
  getWeatherStatus(): string | null;
  getOutbreakStatus(): OutbreakStatusSnapshot;
  getQuarantineStatus(): QuarantineStatusSnapshot;
  getTileHeat(tileX: number, tileY: number): number;
  getCitizens(): readonly CitizenRenderSnapshot[];
  getCitizen(citizenId: number): CitizenRenderSnapshot | null;
  getCitizenAtTile(tileX: number, tileY: number): CitizenRenderSnapshot | null;
  getResourceNodes(): readonly ResourceNodeSnapshot[];
  getResourceNode(nodeId: number): ResourceNodeSnapshot | null;
  getResourceNodeAtTile(tileX: number, tileY: number): ResourceNodeSnapshot | null;
  getFires(): readonly FireSnapshot[];
  getFire(fireId: number): FireSnapshot | null;
  getFireAtTile(tileX: number, tileY: number): FireSnapshot | null;
  getTornadoReports(): readonly TornadoDamageReportSnapshot[];
  getFloodedTiles(): readonly FloodTileSnapshot[];
  getFloodAtTile(tileX: number, tileY: number): FloodTileSnapshot | null;
  getFloodStatus(): FloodStatusSnapshot;
  getFloodStatusText(): string | null;
  getLooseItems(): readonly LooseItemSnapshot[];
  getLooseItemsAtTile(tileX: number, tileY: number): readonly LooseItemSnapshot[];
  getStockpiles(): readonly StockpileZoneSnapshot[];
  getStockpileAtTile(tileX: number, tileY: number): StockpileZoneSnapshot | null;
  getBuildings(): readonly BuildingSnapshot[];
  getBuilding(buildingId: number): BuildingSnapshot | null;
  getBuildingAtTile(tileX: number, tileY: number): BuildingSnapshot | null;
  getHouseholds(): readonly HouseholdSnapshot[];
  getHousehold(householdId: number): HouseholdSnapshot | null;
  getPopulationStats(): PopulationStatsSnapshot;
  getGraphStats(): GraphStatsSnapshot;
  validateBuildingPlacement(input: BuildingPlacementInput): BuildingPlacementValidation;
  getJobs(): readonly JobSnapshot[];
  commandEnqueueChop(nodeId: number): boolean;
  commandEnqueueGather(nodeId: number): boolean;
  commandCreateStockpile(input: StockpileCreateInput): boolean;
  commandDeleteStockpile(zoneId: number): boolean;
  commandSetStockpileFlags(zoneId: number, acceptFlags: readonly RawMaterialFlag[]): boolean;
  commandPlaceBuilding(input: BuildingPlacementInput): boolean;
  commandDemolishBuilding(buildingId: number): boolean;
  commandIgniteFire(input: FireIgnitionProjectionInput): boolean;
  commandTriggerTornado(input?: TornadoTriggerProjectionInput): boolean;
  commandTriggerFlood(input?: FloodTriggerProjectionInput): boolean;
  commandTriggerOutbreak(input?: OutbreakTriggerProjectionInput): boolean;
  commandSetQuarantine(active: boolean): boolean;
  commandSetBuildingWorkers(buildingId: number, workers: number): boolean;
  commandSnoozeWarning(warningKind: WarningKind): boolean;
  commandGoto(citizenId: number, target: { readonly x: number; readonly y: number }): boolean;
  commandGotoMany(
    citizenIds: readonly number[],
    target: { readonly x: number; readonly y: number },
  ): number;
  getPathfindingDiagnostics(): PathfindingDiagnostics | null;
  getLatestNotification(): CitizenNotification | null;
  getNotifications(): readonly CitizenNotification[];
  getWarnings(): readonly CitizenNotification[];
  getProfessionQuotas(): readonly ProfessionQuota[];
  commandSetProfessionQuota(professionId: string, target: number): boolean;
  getTradeState(): TradeStateSnapshot;
  commandTrade(input: TradeCommandInput): boolean;
  getCropOptions(): readonly CropUnlockSnapshot[];
  getResourceLimits(): readonly ResourceLimitStatusSnapshot[];
  commandSetResourceLimit(resourceId: string, cap: number | null): boolean;
}

export interface InterpolatedPositionBuffer {
  tick: number;
  count: number;
  positions: Float32Array;
  indexByCitizenId: ReadonlyMap<number, number>;
}

export interface SimRuntime {
  start(): void;
  stop(): void;
  pause(): void;
  resume(): void;
  paused(): boolean;
  stepOne(): void;
  setSpeed(speed: Speed): void;
  speed(): Speed;
  getTick(): number;
  getStats(): SimRuntimeStats;
  takeSnapshot(): SimSnapshot;
  requestSnapshot(): Promise<SimSnapshot>;
  applyInput(input: SimInput): Promise<{ assignedTick: number }>;
  getTickAlpha(nowMs: number): number;
  getInterpolatedPositions?(alpha: number): InterpolatedPositionBuffer | null;
  /** subscribes to per-tick stat updates; cadence-clamped externally if needed */
  onStats(listener: SimRuntimeStatsListener): () => void;
  /** projection used by renderer, input, and dev overlays */
  readonly sim: SimRuntimeProjection;
  getWorkerTelemetry(): WorkerTelemetrySnapshot;
  dispose(): void;
}

export interface SimRuntimeOptions {
  seed?: bigint;
  contentVersion?: string;
  contentBundle?: ContentBundle;
  width?: number;
  height?: number;
  citizenCount?: number;
  snapshot?: SnapshotState;
  useWorker?: boolean;
  workerFactory?: WorkerFactory;
  /**
   * Render-cadence scheduler. Main-thread fallback uses it directly. The
   * worker runtime accepts it only for tests that keep the old surface alive.
   */
  schedule?: Scheduler;
}

export interface WorkerHandle {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  removeEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
}

export type WorkerFactory = () => WorkerHandle;

export const DISABLED_WORKER_TELEMETRY: WorkerTelemetrySnapshot = {
  status: "disabled",
  messagesPerSecond: 0,
  queueDepth: 0,
  lastRttMs: 0,

  workerTps: 0,
  lastPayloadBytes: 0,
  lastError: null,
};
