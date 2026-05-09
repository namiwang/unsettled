import {
  type BuildingSnapshot,
  createBuildingCatalog,
  validateBuildingPlacement,
} from "../../runtime/buildings";
import { calendarFromTick, type CalendarSnapshot } from "../../runtime/calendar";
import {
  type WeatherEventSnapshot,
  weatherEventsStatusText,
} from "../../runtime/calendar/weather-events";
import type { CitizenNotification, CitizenRenderSnapshot } from "../../runtime/citizens";
import type { FireSnapshot } from "../../runtime/disasters/fire";
import {
  type FloodStatusSnapshot,
  floodStatusText,
  type FloodTileSnapshot,
} from "../../runtime/disasters/flood";
import type { OutbreakStatusSnapshot } from "../../runtime/disasters/outbreak";
import type { TornadoDamageReportSnapshot } from "../../runtime/disasters/tornado";
import type { ResourceLimitStatusSnapshot } from "../../runtime/economy";
import type { HouseholdSnapshot } from "../../runtime/households";
import type { LooseItemSnapshot } from "../../runtime/items";
import type { JobSnapshot } from "../../runtime/jobs";
import type { PathfindingDiagnostics } from "../../runtime/pathfinding";
import type { QuarantineStatusSnapshot } from "../../runtime/policies/quarantine";
import type { GraphStatsSnapshot, PopulationStatsSnapshot } from "../../runtime/stats";
import type {
  CropUnlockSnapshot,
  TradeCommandInput,
  TradeStateSnapshot,
} from "../../runtime/trade";
import {
  BiomeMap,
  CostGrid,
  environmentFromTick,
  type EnvironmentSnapshot,
  FishStockMap,
  type ResourceNodeSnapshot,
  Terrain,
} from "../../runtime/world";
import type { StockpileCreateInput, StockpileZoneSnapshot } from "../../runtime/zones";
import { loadSnapshot, type SimSnapshot } from "../snapshot";
import {
  type ApplyInputAck,
  estimatePayloadBytes,
  type MainToWorker,
  MAX_AGENTS,
  type SimInput,
  snapshotHash,
  transferForMainToWorker,
  tryParseWorkerToMainMessage,
  type WorkerReadyMessage,
  type WorkerSnapshotReady,
  type WorkerTerrainChunkDelta,
  type WorkerTickReport,
  type WorkerToMain,
  type WorkerWorldMessage,
} from "./protocol";
import type {
  InterpolatedPositionBuffer,
  SimRuntimeProjection,
  SimRuntimeStats,
  SimRuntimeStatsListener,
  SimWorldProjection,
  WorkerHandle,
  WorkerTelemetrySnapshot,
} from "./runtime";

interface PendingRequest<T extends WorkerToMain = WorkerToMain> {
  readonly expected: readonly T["type"][];
  readonly sentAt: number;
  resolve(message: T): void;
  reject(err: Error): void;
}

export interface SimClientInitOptions {
  seed: bigint;
  contentBundle: MainToWorker extends infer _T
    ? Extract<MainToWorker, { type: "init" }>["contentBundle"]
    : never;
  contentVersion?: string;
  fixtureName?: string;
  width?: number;
  height?: number;
  citizenCount?: number;
  snapshotBytes?: Uint8Array;
}

export interface SimClientOptions {
  worker: WorkerHandle;
  now?: () => number;
}

interface PositionFrame {
  readonly tick: number;
  readonly count: number;
  readonly positions: Float32Array;
}

const EMPTY_STATS: SimRuntimeStats = {
  tick: 0,
  tps: 0,
  speed: 1,
  paused: false,
  simMs: 0,
};

export class SimClient {
  private readonly worker: WorkerHandle;
  private readonly now: () => number;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly statsListeners = new Set<SimRuntimeStatsListener>();
  private readonly sentAtMs: number[] = [];
  private readonly receivedAtMs: number[] = [];
  private readonly interpolatedPositions = new Float32Array(MAX_AGENTS * 2);
  private readonly indexByCitizenId = new Map<number, number>();
  private nextMsgId = 1;
  private stats: SimRuntimeStats = EMPTY_STATS;
  private world: SimWorldProjection = createEmptyWorldProjection();
  private contentVersion = "base@0.0.0";
  private calendar: CalendarSnapshot = calendarFromTick(0);
  private environment: EnvironmentSnapshot = environmentFromTick(0);
  private citizens: readonly CitizenRenderSnapshot[] = [];
  private buildingCatalog = createBuildingCatalog();
  private buildings: readonly BuildingSnapshot[] = [];
  private households: readonly HouseholdSnapshot[] = [];
  private populationStats: PopulationStatsSnapshot = emptyPopulationStats();
  private graphStats: GraphStatsSnapshot = emptyGraphStats();
  private resourceNodes: readonly ResourceNodeSnapshot[] = [];
  private fires: readonly FireSnapshot[] = [];
  private tornadoReports: readonly TornadoDamageReportSnapshot[] = [];
  private floodedTiles: readonly FloodTileSnapshot[] = [];
  private floodStatus: FloodStatusSnapshot = emptyFloodStatus();
  private looseItems: readonly LooseItemSnapshot[] = [];
  private stockpiles: readonly StockpileZoneSnapshot[] = [];
  private jobs: readonly JobSnapshot[] = [];
  private trade: TradeStateSnapshot = emptyTradeState();
  private activeWeatherEvents: readonly WeatherEventSnapshot[] = [];
  private cropOptions: readonly CropUnlockSnapshot[] = [{ id: "crop.grain", name: "Grain" }];
  private resourceLimits: readonly ResourceLimitStatusSnapshot[] = [];
  private outbreakStatus: OutbreakStatusSnapshot = emptyOutbreakStatus();
  private quarantineStatus: QuarantineStatusSnapshot = emptyQuarantineStatus();
  private diagnostics: PathfindingDiagnostics | null = null;
  private latestNotification: CitizenNotification | null = null;
  private notifications: readonly CitizenNotification[] = [];
  private warnings: readonly CitizenNotification[] = [];
  private previousFrame: PositionFrame | null = null;
  private currentFrame: PositionFrame | null = null;
  private latestSnapshot: SimSnapshot | null = null;
  private lastTickReportAtMs = 0;
  private status: WorkerTelemetrySnapshot["status"] = "booting";
  private lastRttMs = 0;
  private lastPayloadBytes = 0;
  private lastError: string | null = null;
  private disposed = false;

  private readonly onMessage = (event: MessageEvent<unknown>) =>
    this.handleWorkerMessage(event.data);
  private readonly onError = (event: ErrorEvent) => {
    this.status = "error";
    this.lastError = event.message || "worker error";
    this.rejectAll(new Error(this.lastError));
  };

  constructor(options: SimClientOptions) {
    this.worker = options.worker;
    this.now = options.now ?? (() => performance.now());
    this.worker.addEventListener("message", this.onMessage);
    this.worker.addEventListener("error", this.onError);
  }

  init(options: SimClientInitOptions): Promise<WorkerReadyMessage> {
    this.status = "booting";
    this.buildingCatalog = createBuildingCatalog(options.contentBundle);
    return this.request<WorkerReadyMessage>(
      {
        type: "init",
        msgId: 0,
        seed: options.seed,
        contentBundle: options.contentBundle,
        ...(options.contentVersion !== undefined ? { contentVersion: options.contentVersion } : {}),
        ...(options.fixtureName !== undefined ? { fixtureName: options.fixtureName } : {}),
        ...(options.width !== undefined ? { width: options.width } : {}),
        ...(options.height !== undefined ? { height: options.height } : {}),
        ...(options.citizenCount !== undefined ? { citizenCount: options.citizenCount } : {}),
        ...(options.snapshotBytes !== undefined ? { snapshotBytes: options.snapshotBytes } : {}),
      },
      ["ready"],
    );
  }

  pause(): Promise<void> {
    return this.request({ type: "pause", msgId: 0 }, ["ack"]).then(() => undefined);
  }

  resume(): Promise<void> {
    return this.request({ type: "resume", msgId: 0 }, ["ack"]).then(() => undefined);
  }

  stepOne(): Promise<void> {
    return this.request({ type: "stepOne", msgId: 0 }, ["ack"]).then(() => undefined);
  }

  setSpeed(multiplier: SimRuntimeStats["speed"]): Promise<void> {
    return this.request({ type: "setSpeed", msgId: 0, multiplier }, ["ack"]).then(() => undefined);
  }

  applyInput(input: SimInput): Promise<ApplyInputAck> {
    return this.request({ type: "applyInput", msgId: 0, input }, ["ack"]).then((ack) => {
      if (ack.type !== "ack" || ack.assignedTick === undefined) {
        throw new Error("worker did not assign an input tick");
      }
      return { assignedTick: ack.assignedTick };
    });
  }

  requestSnapshot(): Promise<SimSnapshot> {
    return this.request<WorkerSnapshotReady>({ type: "requestSnapshot", msgId: 0 }, [
      "snapshotReady",
    ]).then((message) => {
      if (snapshotHash(message.bytes) !== message.hash) {
        throw new Error("worker snapshot hash mismatch");
      }
      const snapshot = { bytes: message.bytes, state: loadSnapshot(message.bytes) };
      this.latestSnapshot = snapshot;
      return snapshot;
    });
  }

  getStats(): SimRuntimeStats {
    return this.stats;
  }

  paused(): boolean {
    return this.stats.paused;
  }

  speed(): SimRuntimeStats["speed"] {
    return this.stats.speed;
  }

  getTick(): number {
    return this.stats.tick;
  }

  getTickAlpha(nowMs: number): number {
    if (this.stats.paused || this.lastTickReportAtMs === 0) return 1;
    const elapsed = Math.max(0, nowMs - this.lastTickReportAtMs);
    return Math.min(1, Math.max(0, (elapsed * this.stats.speed) / 250));
  }

  takeSnapshot(): SimSnapshot {
    if (!this.latestSnapshot) {
      throw new Error("worker snapshot has not been requested yet");
    }
    return this.latestSnapshot;
  }

  onStats(listener: SimRuntimeStatsListener): () => void {
    this.statsListeners.add(listener);
    return () => this.statsListeners.delete(listener);
  }

  getProjection(): SimRuntimeProjection {
    return {
      getWorld: () => this.world,
      getContentVersion: () => this.contentVersion,
      getCalendar: () => this.calendar,
      getEnvironment: () => this.environment,
      getActiveWeatherEvents: () => this.activeWeatherEvents,
      getWeatherStatus: () => weatherEventsStatusText(this.activeWeatherEvents, this.stats.tick),
      getOutbreakStatus: () => this.outbreakStatus,
      getQuarantineStatus: () => this.quarantineStatus,
      getTileHeat: () => this.environment.tileHeatC,
      getCitizens: () => this.citizens,
      getCitizen: (citizenId) => this.citizens.find((citizen) => citizen.id === citizenId) ?? null,
      getCitizenAtTile: (tileX, tileY) =>
        this.citizens.find((citizen) => citizen.tileX === tileX && citizen.tileY === tileY) ?? null,
      getResourceNodes: () => this.resourceNodes,
      getResourceNode: (nodeId) => this.resourceNodes.find((node) => node.id === nodeId) ?? null,
      getResourceNodeAtTile: (tileX, tileY) =>
        this.resourceNodes.find((node) => node.tileX === tileX && node.tileY === tileY) ?? null,
      getFires: () => this.fires,
      getFire: (fireId) => this.fires.find((fire) => fire.id === fireId) ?? null,
      getFireAtTile: (tileX, tileY) =>
        this.fires.find((fire) => fire.tileX === tileX && fire.tileY === tileY) ?? null,
      getTornadoReports: () => this.tornadoReports,
      getFloodedTiles: () => this.floodedTiles,
      getFloodAtTile: (tileX, tileY) =>
        this.floodedTiles.find((tile) => tile.tileX === tileX && tile.tileY === tileY) ?? null,
      getFloodStatus: () => this.floodStatus,
      getFloodStatusText: () => floodStatusText(this.floodStatus),
      getLooseItems: () => this.looseItems,
      getLooseItemsAtTile: (tileX, tileY) =>
        this.looseItems.filter((item) => item.tileX === tileX && item.tileY === tileY),
      getStockpiles: () => this.stockpiles,
      getStockpileAtTile: (tileX, tileY) =>
        this.stockpiles.find(
          (zone) =>
            tileX >= zone.x &&
            tileY >= zone.y &&
            tileX < zone.x + zone.w &&
            tileY < zone.y + zone.h,
        ) ?? null,
      getBuildings: () => this.buildings,
      getBuilding: (buildingId) =>
        this.buildings.find((building) => building.id === buildingId) ?? null,
      getBuildingAtTile: (tileX, tileY) =>
        this.buildings.find((building) =>
          building.footprintTiles.some((tile) => tile.x === tileX && tile.y === tileY),
        ) ?? null,
      getHouseholds: () => this.households,
      getHousehold: (householdId) =>
        this.households.find((household) => household.id === householdId) ?? null,
      getPopulationStats: () => this.populationStats,
      getGraphStats: () => this.graphStats,
      validateBuildingPlacement: (input) =>
        validateBuildingPlacement(input, {
          catalog: this.buildingCatalog,
          terrain: this.world.terrain,
          costGrid: this.world.costGrid,
          buildings: this.buildings,
          stockpiles: this.stockpiles,
          resourceNodes: this.resourceNodes,
        }),
      getJobs: () => this.jobs,
      commandEnqueueChop: (nodeId) => this.fireAndForget({ kind: "enqueueChop", nodeId }),
      commandEnqueueGather: (nodeId) => this.fireAndForget({ kind: "enqueueGather", nodeId }),
      commandCreateStockpile: (input: StockpileCreateInput) =>
        this.fireAndForget({ kind: "createStockpile", zone: input }),
      commandDeleteStockpile: (zoneId) => this.fireAndForget({ kind: "deleteStockpile", zoneId }),
      commandSetStockpileFlags: (zoneId, acceptFlags) =>
        this.fireAndForget({ kind: "setStockpileFlags", zoneId, acceptFlags: [...acceptFlags] }),
      commandPlaceBuilding: (input) => this.fireAndForget({ kind: "placeBuilding", ...input }),
      commandDemolishBuilding: (buildingId) =>
        this.fireAndForget({ kind: "demolishBuilding", buildingId }),
      commandIgniteFire: (input) => this.fireAndForget({ kind: "igniteFire", ...input }),
      commandTriggerTornado: (input = {}) =>
        this.fireAndForget({ kind: "triggerTornado", ...input }),
      commandTriggerFlood: (input = {}) => this.fireAndForget({ kind: "triggerFlood", ...input }),
      commandTriggerOutbreak: (input = {}) =>
        this.fireAndForget({ kind: "triggerOutbreak", ...input }),
      commandSetQuarantine: (active) => this.fireAndForget({ kind: "setQuarantine", active }),
      commandSetBuildingWorkers: (buildingId, workers) =>
        this.fireAndForget({ kind: "setBuildingWorkers", buildingId, workers }),
      commandSnoozeWarning: (warningKind) =>
        this.fireAndForget({ kind: "snoozeWarning", warningKind }),
      commandGoto: (citizenId, target) => {
        void this.applyInput({ kind: "goto", citizenIds: [citizenId], target }).catch((err) => {
          this.status = "error";
          this.lastError = errorMessage(err);
        });
        return true;
      },
      commandGotoMany: (citizenIds, target) => {
        if (citizenIds.length === 0) return 0;
        void this.applyInput({ kind: "goto", citizenIds: [...citizenIds], target }).catch((err) => {
          this.status = "error";
          this.lastError = errorMessage(err);
        });
        return citizenIds.length;
      },
      getPathfindingDiagnostics: () => this.diagnostics,
      getLatestNotification: () => this.latestNotification,
      getNotifications: () => this.notifications,
      getWarnings: () => this.warnings,
      getProfessionQuotas: () => {
        // For worker runtime, this would need to be fetched from the worker
        // For now, return empty array as profession UI mainly uses commands
        return [];
      },
      commandSetProfessionQuota: (professionId, target) => {
        void this.applyInput({ kind: "setProfessionQuota", professionId, target }).catch((err) => {
          this.status = "error";
          this.lastError = errorMessage(err);
        });
        return true;
      },
      getTradeState: () => this.trade,
      commandTrade: (input: TradeCommandInput) => this.fireAndForget({ kind: "trade", ...input }),
      getCropOptions: () => this.cropOptions,
      getResourceLimits: () => this.resourceLimits,
      commandSetResourceLimit: (resourceId, cap) =>
        this.fireAndForget({ kind: "setResourceLimit", resourceId, cap }),
    };
  }

  getInterpolatedPositions(alpha: number): InterpolatedPositionBuffer | null {
    const current = this.currentFrame;
    if (!current) return null;
    const previous =
      this.previousFrame && this.previousFrame.count === current.count
        ? this.previousFrame
        : current;
    const clamped = Math.min(1, Math.max(0, alpha));
    for (let index = 0; index < current.count; index++) {
      const offset = index * 2;
      const prevX = previous.positions[offset] ?? current.positions[offset] ?? 0;
      const prevY = previous.positions[offset + 1] ?? current.positions[offset + 1] ?? 0;
      const currX = current.positions[offset] ?? prevX;
      const currY = current.positions[offset + 1] ?? prevY;
      this.interpolatedPositions[offset] = prevX * (1 - clamped) + currX * clamped;
      this.interpolatedPositions[offset + 1] = prevY * (1 - clamped) + currY * clamped;
    }
    return {
      tick: current.tick,
      count: current.count,
      positions: this.interpolatedPositions,
      indexByCitizenId: this.indexByCitizenId,
    };
  }

  getTelemetry(): WorkerTelemetrySnapshot {
    const current = this.now();
    pruneRecent(this.sentAtMs, current);
    pruneRecent(this.receivedAtMs, current);
    return {
      status: this.status,
      messagesPerSecond: this.sentAtMs.length + this.receivedAtMs.length,
      queueDepth: this.pending.size,
      lastRttMs: this.lastRttMs,
      workerTps: this.stats.tps,
      lastPayloadBytes: this.lastPayloadBytes,
      lastError: this.lastError,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.status = "terminated";
    this.rejectAll(new Error("SimClient disposed"));
    this.worker.removeEventListener("message", this.onMessage);
    this.worker.removeEventListener("error", this.onError);
    this.worker.terminate();
    this.statsListeners.clear();
    this.sentAtMs.length = 0;
    this.receivedAtMs.length = 0;
  }

  private fireAndForget(input: SimInput): boolean {
    void this.applyInput(input).catch((err) => {
      this.status = "error";
      this.lastError = errorMessage(err);
    });
    return true;
  }

  private request<T extends WorkerToMain>(
    message: MainToWorker,
    expected: readonly T["type"][],
  ): Promise<T> {
    if (this.disposed) return Promise.reject(new Error("SimClient disposed"));
    const msgId = this.nextMessageId();
    const outbound = { ...message, msgId } as MainToWorker;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(msgId, {
        expected,
        sentAt: this.now(),
        resolve: resolve as (message: WorkerToMain) => void,
        reject,
      });
      this.post(outbound);
    });
  }

  private send(message: MainToWorker): void {
    this.post({ ...message, msgId: this.nextMessageId() } as MainToWorker);
  }

  private post(message: MainToWorker): void {
    const current = this.now();
    this.sentAtMs.push(current);
    pruneRecent(this.sentAtMs, current);
    this.lastPayloadBytes = estimatePayloadBytes(message);
    this.worker.postMessage(message, transferForMainToWorker(message));
  }

  private handleWorkerMessage(raw: unknown): void {
    const parsed = tryParseWorkerToMainMessage(raw);
    const current = this.now();
    this.receivedAtMs.push(current);
    pruneRecent(this.receivedAtMs, current);
    if (!parsed.ok) {
      this.status = "error";
      this.lastError = parsed.error;
      const pending = this.pending.get(parsed.msgId);
      if (pending) {
        this.pending.delete(parsed.msgId);
        pending.reject(new Error(parsed.error));
      }
      return;
    }
    const message = parsed.message;
    this.lastPayloadBytes = estimatePayloadBytes(message);
    switch (message.type) {
      case "ready":
        this.status = "ready";
        this.contentVersion = message.contentVersion;
        this.world = worldFromMessage(message.world);
        this.stats = { ...this.stats, tick: message.tick };
        this.settle(message);
        return;
      case "tickReport":
        this.acceptTickReport(message);
        return;
      case "ack":
      case "snapshotReady":
        this.settle(message);
        return;
      case "error":
        this.status = "error";
        this.lastError = message.message;
        this.reject(message.msgId, new Error(`${message.code}: ${message.message}`));
        return;
    }
  }

  private acceptTickReport(message: WorkerTickReport): void {
    this.stats = {
      tick: message.tick,
      tps: message.tps,
      speed: message.speed,
      paused: message.paused,
      simMs: message.simMs,
    };
    this.lastTickReportAtMs = this.now();
    this.calendar = message.calendar;
    this.environment = message.environment;
    this.citizens = message.citizens;
    this.resourceNodes = message.resourceNodes;
    this.acceptTerrainDeltas(message.terrainDeltas ?? []);
    this.fires = message.fires;
    this.tornadoReports = message.tornadoReports;
    this.floodedTiles = message.floodedTiles;
    this.floodStatus = message.floodStatus;
    this.world.fishStocks.restore(message.fishStocks);
    this.looseItems = message.looseItems;
    this.stockpiles = message.stockpiles;
    this.buildings = message.buildings;
    this.households = message.households.map((household) => ({
      ...household,
      diet: household.diet ?? [],
      aleHappinessUntil: household.aleHappinessUntil ?? null,
    }));
    this.populationStats = message.populationStats;
    this.graphStats = message.graphStats;
    this.jobs = message.jobs;
    this.trade = message.trade;
    this.activeWeatherEvents = message.activeWeatherEvents;
    this.cropOptions = message.cropOptions;
    this.resourceLimits = message.resourceLimits;
    this.outbreakStatus = message.outbreakStatus;
    this.quarantineStatus = message.quarantineStatus;
    this.diagnostics = message.diagnostics;
    this.latestNotification = message.latestNotification;
    this.notifications = message.notifications;
    this.warnings = message.warnings;
    this.acceptPositions(message);
    for (const listener of this.statsListeners) listener(this.stats);
  }

  private acceptPositions(message: WorkerTickReport): void {
    const oldPrevious = this.previousFrame;
    this.previousFrame = this.currentFrame;
    this.currentFrame = {
      tick: message.tick,
      count: message.count,
      positions: message.positions,
    };
    this.indexByCitizenId.clear();
    for (let index = 0; index < message.count; index++) {
      const citizen = message.citizens[index];
      if (citizen) this.indexByCitizenId.set(citizen.id, index);
    }
    if (oldPrevious) {
      this.send({ type: "returnBuffer", msgId: 0, buffer: oldPrevious.positions });
    }
  }

  private acceptTerrainDeltas(terrainDeltas: readonly WorkerTerrainChunkDelta[]): void {
    if (terrainDeltas.length === 0) return;
    const terrain = this.world.terrain;
    for (const delta of terrainDeltas) {
      if (
        delta.minX < 0 ||
        delta.minY < 0 ||
        delta.maxX > terrain.width ||
        delta.maxY > terrain.height ||
        delta.maxX < delta.minX ||
        delta.maxY < delta.minY
      ) {
        this.status = "error";
        this.lastError = "worker terrain delta bounds do not match projection terrain";
        continue;
      }
      try {
        terrain.applyChunkCells(delta, delta.cells);
      } catch (err) {
        this.status = "error";
        this.lastError = errorMessage(err);
      }
    }
  }

  private settle(message: WorkerToMain): void {
    const pending = this.pending.get(message.msgId);
    if (!pending) return;
    this.pending.delete(message.msgId);
    this.lastRttMs = Math.max(0, this.now() - pending.sentAt);
    if (!pending.expected.includes(message.type)) {
      pending.reject(new Error(`unexpected worker reply ${message.type}`));
      return;
    }
    pending.resolve(message);
  }

  private reject(msgId: number, err: Error): void {
    const pending = this.pending.get(msgId);
    if (!pending) return;
    this.pending.delete(msgId);
    this.lastRttMs = Math.max(0, this.now() - pending.sentAt);
    pending.reject(err);
  }

  private rejectAll(err: Error): void {
    for (const [msgId, pending] of this.pending) {
      this.pending.delete(msgId);
      pending.reject(err);
    }
  }

  private nextMessageId(): number {
    const id = this.nextMsgId >>> 0;
    this.nextMsgId = (this.nextMsgId + 1) >>> 0;
    if (this.nextMsgId === 0) this.nextMsgId = 1;
    return id;
  }
}

function emptyPopulationStats(): PopulationStatsSnapshot {
  return {
    samples: [],
    currentMonthBirths: 0,
    currentMonthDeaths: 0,
    totalBirths: 0,
    totalDeaths: 0,
    deathsByCause: { oldAge: 0, cold: 0, starvation: 0, sickness: 0, accident: 0 },
    lastSampleMonth: -1,
  };
}

function emptyGraphStats(): GraphStatsSnapshot {
  return { samples: [], lastSampleMonth: -1, lastGoodsByResource: null, lastDeathsByCause: null };
}

function emptyTradeState(): TradeStateSnapshot {
  return {
    scheduler: [],
    merchants: [],
    unlockedCrops: [],
    lastResult: null,
    nextMerchantId: 1,
    nextResultId: 1,
  };
}

function emptyOutbreakStatus(): OutbreakStatusSnapshot {
  return {
    active: false,
    activeCount: 0,
    scheduledCount: 0,
    startTick: null,
    endTick: null,
    daysRemaining: 0,
    contagionRadiusMultiplier: 1,
    lastActivatedTick: null,
  };
}

function emptyQuarantineStatus(): QuarantineStatusSnapshot {
  return {
    active: false,
    startedTick: null,
    endedTick: null,
    lastNewSickTick: null,
    autoEndTick: null,
    daysUntilAutoEnd: 0,
  };
}

function emptyFloodStatus(): FloodStatusSnapshot {
  return {
    active: false,
    floodedTiles: 0,
    endTick: null,
    daysRemaining: 0,
  };
}

function worldFromMessage(world: WorkerWorldMessage): SimWorldProjection {
  const terrain = new Terrain(
    { width: world.width, height: world.height },
    new Uint8Array(world.terrain),
  );
  return {
    seed: world.seed,
    terrain,
    biome: new BiomeMap(
      { width: world.width, height: world.height },
      {
        climateBands: new Uint8Array(world.biomeClimateBands),
        fertility: new Uint8Array(world.biomeFertility),
        fauna: new Uint8Array(world.biomeFauna),
      },
    ),
    fishStocks: new FishStockMap(terrain, world.fishStocks),
    costGrid: new CostGrid(
      { width: world.width, height: world.height },
      new Uint8Array(world.cost),
    ),
  };
}

function createEmptyWorldProjection(): SimWorldProjection {
  const terrain = new Terrain({ width: 1, height: 1 });
  return {
    seed: 0n,
    terrain,
    biome: new BiomeMap({ width: 1, height: 1 }),
    fishStocks: new FishStockMap(terrain),
    costGrid: new CostGrid({ width: 1, height: 1 }),
  };
}

function pruneRecent(values: number[], nowMs: number): void {
  const cutoff = nowMs - 1000;
  while (values.length > 0 && (values[0] ?? 0) < cutoff) values.shift();
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
