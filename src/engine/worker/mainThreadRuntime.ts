import { type Clock, createClock, createTpsCounter, type Speed, type TpsCounter } from "../clock";
import { createSim, type Sim } from "../ecs";
import type { SimSnapshot } from "../snapshot";
import type { SimInput } from "./protocol";
import {
  DISABLED_WORKER_TELEMETRY,
  type ScheduleCancel,
  type Scheduler,
  type SimRuntime,
  type SimRuntimeOptions,
  type SimRuntimeProjection,
  type SimRuntimeStats,
  type SimRuntimeStatsListener,
} from "./runtime";

const SIM_DURATION_WINDOW = 60;

export function createMainThreadSimRuntime(options: SimRuntimeOptions = {}): SimRuntime {
  const sim: Sim = createSim({
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
    ...(options.contentVersion !== undefined ? { contentVersion: options.contentVersion } : {}),
    ...(options.contentBundle !== undefined ? { contentBundle: options.contentBundle } : {}),
    ...(options.width !== undefined ? { width: options.width } : {}),
    ...(options.height !== undefined ? { height: options.height } : {}),
    ...(options.citizenCount !== undefined ? { citizenCount: options.citizenCount } : {}),
    ...(options.snapshot !== undefined ? { snapshot: options.snapshot } : {}),
  });
  const tps: TpsCounter = createTpsCounter();
  const listeners = new Set<SimRuntimeStatsListener>();
  const simDurations: number[] = [];
  let lastTickAtMs = 0;

  const clock: Clock = createClock({
    onTick: (atMs: number) => {
      lastTickAtMs = atMs;
      tps.recordTick(atMs);
      sim.tickOnce();
      emitStats();
    },
    onTickDuration: (durationMs: number) => {
      simDurations.push(durationMs);
      if (simDurations.length > SIM_DURATION_WINDOW) simDurations.shift();
    },
  });

  const scheduler: Scheduler = options.schedule ?? rafScheduler;
  let cancelLoop: ScheduleCancel | null = null;
  let disposed = false;

  const projection: SimRuntimeProjection = {
    getWorld: () => sim.getWorld(),
    getContentVersion: () => sim.getContentVersion(),
    getCalendar: () => sim.getCalendar(),
    getEnvironment: () => sim.getEnvironment(),
    getActiveWeatherEvents: () => sim.getActiveWeatherEvents(),
    getWeatherStatus: () => sim.getWeatherStatus(),
    getOutbreakStatus: () => sim.getOutbreakStatus(),
    getQuarantineStatus: () => sim.getQuarantineStatus(),
    getTileHeat: (tileX, tileY) => sim.getTileHeat(tileX, tileY),
    getCitizens: () => sim.getCitizens(),
    getCitizen: (citizenId) => sim.getCitizen(citizenId),
    getCitizenAtTile: (tileX, tileY) => sim.getCitizenAtTile(tileX, tileY),
    getResourceNodes: () => sim.getResourceNodes(),
    getResourceNode: (nodeId) => sim.getResourceNode(nodeId),
    getResourceNodeAtTile: (tileX, tileY) => sim.getResourceNodeAtTile(tileX, tileY),
    getFires: () => sim.getFires(),
    getFire: (fireId) => sim.getFire(fireId),
    getFireAtTile: (tileX, tileY) => sim.getFireAtTile(tileX, tileY),
    getTornadoReports: () => sim.getTornadoReports(),
    getFloodedTiles: () => sim.getFloodedTiles(),
    getFloodAtTile: (tileX, tileY) => sim.getFloodAtTile(tileX, tileY),
    getFloodStatus: () => sim.getFloodStatus(),
    getFloodStatusText: () => sim.getFloodStatusText(),
    getLooseItems: () => sim.getLooseItems(),
    getLooseItemsAtTile: (tileX, tileY) => sim.getLooseItemsAtTile(tileX, tileY),
    getStockpiles: () => sim.getStockpiles(),
    getStockpileAtTile: (tileX, tileY) => sim.getStockpileAtTile(tileX, tileY),
    getBuildings: () => sim.getBuildings(),
    getBuilding: (buildingId) => sim.getBuilding(buildingId),
    getBuildingAtTile: (tileX, tileY) => sim.getBuildingAtTile(tileX, tileY),
    getHouseholds: () => sim.getHouseholds(),
    getHousehold: (householdId) => sim.getHousehold(householdId),
    getPopulationStats: () => sim.getPopulationStats(),
    getGraphStats: () => sim.getGraphStats(),
    validateBuildingPlacement: (input) => sim.validateBuildingPlacement(input),
    getJobs: () => sim.getJobs(),
    commandEnqueueChop: (nodeId) => sim.commandEnqueueChop(nodeId),
    commandEnqueueGather: (nodeId) => sim.commandEnqueueGather(nodeId),
    commandCreateStockpile: (input) => sim.commandCreateStockpile(input),
    commandDeleteStockpile: (zoneId) => sim.commandDeleteStockpile(zoneId),
    commandSetStockpileFlags: (zoneId, acceptFlags) =>
      sim.commandSetStockpileFlags(zoneId, acceptFlags),
    commandPlaceBuilding: (input) => sim.commandPlaceBuilding(input),
    commandDemolishBuilding: (buildingId) => sim.commandDemolishBuilding(buildingId),
    commandIgniteFire: (input) => sim.commandIgniteFire(input),
    commandTriggerTornado: (input) => sim.commandTriggerTornado(input),
    commandTriggerFlood: (input) => sim.commandTriggerFlood(input),
    commandTriggerOutbreak: (input) => sim.commandTriggerOutbreak(input),
    commandSetQuarantine: (active) => sim.commandSetQuarantine(active),
    commandSetBuildingWorkers: (buildingId, workers) =>
      sim.commandSetBuildingWorkers(buildingId, workers),
    commandSnoozeWarning: (warningKind) => sim.commandSnoozeWarning(warningKind),
    commandGoto: (citizenId, target) => sim.commandGoto(citizenId, target),
    commandGotoMany: (citizenIds, target) => sim.commandGotoMany(citizenIds, target),
    getPathfindingDiagnostics: () => sim.getPathfindingDiagnostics(),
    getLatestNotification: () => sim.getLatestNotification(),
    getNotifications: () => sim.getNotifications(),
    getWarnings: () => sim.getWarnings(),
    getProfessionQuotas: () => sim.getProfessionQuotas(),
    commandSetProfessionQuota: (professionId, target) =>
      sim.commandSetProfessionQuota(professionId, target),
    getTradeState: () => sim.getTradeState(),
    commandTrade: (input) => sim.commandTrade(input),
    getCropOptions: () => sim.getCropOptions(),
    getResourceLimits: () => sim.getResourceLimits(),
    commandSetResourceLimit: (resourceId, cap) => sim.commandSetResourceLimit(resourceId, cap),
  };

  function readStats(): SimRuntimeStats {
    return {
      tick: sim.getTick(),
      tps: tps.read().tps,
      speed: clock.speed(),
      paused: clock.paused(),
      simMs: average(simDurations),
    };
  }

  function emitStats(): void {
    if (listeners.size === 0) return;
    const snapshot = readStats();
    for (const listener of listeners) listener(snapshot);
  }

  function applyInputNow(input: SimInput): { assignedTick: number } {
    const assignedTick = (sim.getTick() + 1) >>> 0;
    sim.applyCommand(input);
    return { assignedTick };
  }

  return {
    start(): void {
      if (disposed || cancelLoop !== null) return;
      cancelLoop = scheduler(() => {
        clock.advance();
      });
    },
    stop(): void {
      if (cancelLoop !== null) {
        cancelLoop();
        cancelLoop = null;
      }
    },
    pause(): void {
      clock.pause();
      tps.reset();
      emitStats();
    },
    resume(): void {
      clock.resume();
      tps.reset();
      emitStats();
    },
    paused(): boolean {
      return clock.paused();
    },
    stepOne(): void {
      clock.stepOne();
    },
    setSpeed(speed: Speed): void {
      clock.setSpeed(speed);
      emitStats();
    },
    speed(): Speed {
      return clock.speed();
    },
    getTick(): number {
      return sim.getTick();
    },
    getStats(): SimRuntimeStats {
      return readStats();
    },
    takeSnapshot(): SimSnapshot {
      return sim.takeSnapshot();
    },
    requestSnapshot(): Promise<SimSnapshot> {
      return Promise.resolve(sim.takeSnapshot());
    },
    applyInput(input: SimInput): Promise<{ assignedTick: number }> {
      return Promise.resolve(applyInputNow(input));
    },
    getTickAlpha(nowMs: number): number {
      if (clock.paused()) return 1;
      const elapsed = Math.max(0, nowMs - lastTickAtMs);
      return Math.min(1, Math.max(0, (elapsed * clock.speed()) / 250));
    },
    onStats(listener: SimRuntimeStatsListener): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get sim(): SimRuntimeProjection {
      return projection;
    },
    getWorkerTelemetry: () => DISABLED_WORKER_TELEMETRY,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (cancelLoop !== null) {
        cancelLoop();
        cancelLoop = null;
      }
      listeners.clear();
      sim.dispose();
    },
  };
}

const rafScheduler: Scheduler = (cb) => {
  let cancelled = false;
  let handle = requestAnimationFrame(loop);
  function loop(): void {
    if (cancelled) return;
    cb();
    handle = requestAnimationFrame(loop);
  }
  return () => {
    cancelled = true;
    cancelAnimationFrame(handle);
  };
};

function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
