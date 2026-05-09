import type { CitizenRenderSnapshot } from "../../runtime/citizens";
import type { PathfindingDiagnostics } from "../../runtime/pathfinding";
import {
  createTpsCounter,
  MAX_CATCH_UP_TICKS,
  type Speed,
  TICK_DURATION_MS,
  type TpsCounter,
} from "../clock";
import { createSim, type Sim } from "../ecs";
import { loadSnapshot } from "../snapshot";
import {
  type MainToWorker,
  MAX_AGENTS,
  MAX_WORKER_POSITION_BUFFERS,
  type SimInput,
  snapshotHash,
  transferForWorkerToMain,
  tryParseMainToWorkerMessage,
  type WorkerTerrainChunkDelta,
  type WorkerToMain,
} from "./protocol";

interface QueuedInput {
  readonly msgId: number;
  readonly input: SimInput;
  readonly assignedTick: number;
}

export interface SimWorkerHostOptions {
  postMessage(message: WorkerToMain, transfer: Transferable[]): void;
  now?: () => number;
  setTimer?: (cb: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
  autoLoop?: boolean;
}

export interface SimWorkerHost {
  receive(message: unknown): void;
  tickOnceForTest(): void;
  dispose(): void;
}

const STREAM_MSG_ID = 0;
const DEFAULT_CONTENT_VERSION = "base@0.0.0";

export function createSimWorkerHost(options: SimWorkerHostOptions): SimWorkerHost {
  const now = options.now ?? (() => performance.now());
  const setTimer = options.setTimer ?? ((cb, delayMs) => setTimeout(cb, delayMs));
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle));
  const autoLoop = options.autoLoop ?? true;

  let sim: Sim | null = null;
  let contentVersion = DEFAULT_CONTENT_VERSION;
  let tps: TpsCounter = createTpsCounter();
  let speed: Speed = 1;
  let paused = false;
  let disposed = false;
  let running = false;
  let lastLoopMs = now();
  let accumulatorMs = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let positionBuffers: Float32Array[] = [
    new Float32Array(MAX_AGENTS * 2),
    new Float32Array(MAX_AGENTS * 2),
  ];
  let allocatedPositionBuffers = positionBuffers.length;
  const simDurations: number[] = [];
  const inputQueue: QueuedInput[] = [];
  const inputLog: QueuedInput[] = [];

  function receive(raw: unknown): void {
    if (disposed) return;
    const parsed = tryParseMainToWorkerMessage(raw);
    if (!parsed.ok) {
      postError(parsed.msgId, "protocol.decode", parsed.error, "main-to-worker");
      return;
    }
    handle(parsed.message);
  }

  function handle(message: MainToWorker): void {
    try {
      switch (message.type) {
        case "init":
          handleInit(message);
          return;
        case "pause":
          paused = true;
          tps.reset();
          postAck(message.msgId);
          emitTickReport();
          return;
        case "resume":
          paused = false;
          accumulatorMs = 0;
          lastLoopMs = now();
          tps.reset();
          if (autoLoop) startLoop();
          postAck(message.msgId);
          emitTickReport();
          return;
        case "stepOne":
          processOneTick(now());
          postAck(message.msgId);
          return;
        case "setSpeed":
          speed = message.multiplier;
          postAck(message.msgId);
          emitTickReport();
          return;
        case "applyInput":
          handleApplyInput(message);
          return;
        case "requestSnapshot":
          handleSnapshotRequest(message.msgId);
          return;
        case "returnBuffer":
          returnPositionBuffer(message.buffer);
          return;
        case "terminate":
          postAck(message.msgId);
          dispose();
          return;
      }
    } catch (err) {
      postError(message.msgId, "worker.exception", errorMessage(err), "worker-host");
    }
  }

  function handleInit(message: Extract<MainToWorker, { type: "init" }>): void {
    sim?.dispose();
    contentVersion = message.contentVersion ?? message.contentBundle.contentVersion;
    sim = createSim({
      seed: message.seed,
      contentVersion,
      contentBundle: message.contentBundle,
      ...(message.width !== undefined ? { width: message.width } : {}),
      ...(message.height !== undefined ? { height: message.height } : {}),
      ...(message.citizenCount !== undefined ? { citizenCount: message.citizenCount } : {}),
      ...(message.snapshotBytes !== undefined
        ? { snapshot: loadSnapshot(message.snapshotBytes) }
        : {}),
    });
    tps = createTpsCounter();
    speed = 1;
    paused = false;
    accumulatorMs = 0;
    lastLoopMs = now();
    simDurations.length = 0;
    inputQueue.length = 0;
    inputLog.length = 0;
    positionBuffers = [new Float32Array(MAX_AGENTS * 2), new Float32Array(MAX_AGENTS * 2)];
    allocatedPositionBuffers = positionBuffers.length;

    const world = sim.getWorld();
    post({
      type: "ready",
      msgId: message.msgId,
      engineVersion: typeof __ENGINE_VERSION__ !== "undefined" ? __ENGINE_VERSION__ : "unknown",
      contentVersion,
      tick: sim.getTick(),
      world: {
        seed: world.seed,
        width: world.terrain.width,
        height: world.terrain.height,
        terrain: new Uint8Array(world.terrain.cells),
        biomeClimateBands: new Uint8Array(world.biome.climateBands),
        biomeFertility: new Uint8Array(world.biome.fertility),
        biomeFauna: new Uint8Array(world.biome.fauna),
        fishStocks: world.fishStocks.all(),
        cost: new Uint8Array(world.costGrid.cells),
      },
    });
    emitTickReport();
    if (autoLoop) startLoop();
  }

  function handleApplyInput(message: Extract<MainToWorker, { type: "applyInput" }>): void {
    const assignedTick = ((sim?.getTick() ?? 0) + 1) >>> 0;
    inputQueue.push({ msgId: message.msgId, input: message.input, assignedTick });
    inputQueue.sort(compareQueuedInput);
    postAck(message.msgId, assignedTick);
  }

  function handleSnapshotRequest(msgId: number): void {
    if (!sim) {
      postError(msgId, "sim.not-ready", "requestSnapshot before init", "worker-host");
      return;
    }
    const bytes = sim.takeSnapshot().bytes;
    post({ type: "snapshotReady", msgId, bytes, hash: snapshotHash(bytes) });
  }

  function startLoop(): void {
    if (running || disposed) return;
    running = true;
    scheduleLoop();
  }

  function scheduleLoop(): void {
    if (!running || disposed) return;
    timer = setTimer(loop, 0);
  }

  function loop(): void {
    timer = null;
    if (!running || disposed) return;
    const current = now();
    const elapsed = Math.max(0, current - lastLoopMs);
    lastLoopMs = current;
    if (!paused) {
      accumulatorMs += elapsed * speed;
      let emitted = 0;
      while (accumulatorMs >= TICK_DURATION_MS && emitted < MAX_CATCH_UP_TICKS) {
        accumulatorMs -= TICK_DURATION_MS;
        processOneTick(current);
        emitted += 1;
      }
      if (accumulatorMs >= TICK_DURATION_MS) accumulatorMs = 0;
    }
    scheduleLoop();
  }

  function tickOnceForTest(): void {
    processOneTick(now());
  }

  function processOneTick(atMs: number): void {
    if (!sim) return;
    const started = now();
    drainInputsForTick((sim.getTick() + 1) >>> 0);
    sim.tickOnce();
    simDurations.push(Math.max(0, now() - started));
    if (simDurations.length > 60) simDurations.shift();
    tps.recordTick(atMs);
    emitTickReport();
  }

  function drainInputsForTick(tick: number): void {
    if (!sim) return;
    inputQueue.sort(compareQueuedInput);
    while (inputQueue.length > 0) {
      const next = inputQueue[0];
      if (!next || next.assignedTick > tick) return;
      inputQueue.shift();
      applyInput(sim, next.input);
      inputLog.push(next);
    }
  }

  function emitTickReport(): void {
    if (!sim) return;
    const citizens = sim.getCitizens();
    if (citizens.length > MAX_AGENTS) {
      postError(
        STREAM_MSG_ID,
        "positions.over-cap",
        `agent count ${citizens.length} exceeds ${MAX_AGENTS}`,
        "positions",
      );
      return;
    }
    const positions = acquirePositionBuffer();
    if (!positions) return;
    writePositions(positions, citizens);
    const terrainDeltas = takeTerrainDeltas(sim);
    post({
      type: "tickReport",
      msgId: STREAM_MSG_ID,
      tick: sim.getTick(),
      tps: tps.read().tps,
      paused,
      speed,
      simMs: average(simDurations),
      calendar: sim.getCalendar(),
      environment: sim.getEnvironment(),
      positions,
      count: citizens.length,
      citizens,
      resourceNodes: sim.getResourceNodes(),
      terrainDeltas,
      fires: sim.getFires(),
      fishStocks: sim.getFishStocks(),
      looseItems: sim.getLooseItems(),
      stockpiles: sim.getStockpiles(),
      buildings: sim.getBuildings(),
      households: sim.getHouseholds(),
      populationStats: sim.getPopulationStats(),
      graphStats: sim.getGraphStats(),
      jobs: sim.getJobs(),
      trade: sim.getTradeState(),
      activeWeatherEvents: sim.getActiveWeatherEvents(),
      tornadoReports: sim.getTornadoReports(),
      floodedTiles: sim.getFloodedTiles(),
      floodStatus: sim.getFloodStatus(),
      cropOptions: sim.getCropOptions(),
      resourceLimits: sim.getResourceLimits(),
      outbreakStatus: sim.getOutbreakStatus(),
      quarantineStatus: sim.getQuarantineStatus(),
      diagnostics: sim.getPathfindingDiagnostics(),
      latestNotification: sim.getLatestNotification(),
      notifications: sim.getNotifications(),
      warnings: sim.getWarnings(),
    });
  }

  function acquirePositionBuffer(): Float32Array | null {
    const existing = positionBuffers.pop();
    if (existing) return existing;
    if (allocatedPositionBuffers < MAX_WORKER_POSITION_BUFFERS) {
      allocatedPositionBuffers += 1;
      return new Float32Array(MAX_AGENTS * 2);
    }
    postError(
      STREAM_MSG_ID,
      "positions.pool-exhausted",
      "position buffer pool exhausted",
      "positions",
    );
    return null;
  }

  function returnPositionBuffer(buffer: Float32Array): void {
    if (buffer.length !== MAX_AGENTS * 2) return;
    if (positionBuffers.length >= MAX_WORKER_POSITION_BUFFERS) return;
    positionBuffers.push(buffer);
  }

  function postAck(msgId: number, assignedTick?: number): void {
    post({
      type: "ack",
      msgId,
      ...(assignedTick !== undefined ? { assignedTick } : {}),
    });
  }

  function postError(msgId: number, code: string, message: string, where: string): void {
    post({ type: "error", msgId, code, message, where });
  }

  function post(message: WorkerToMain): void {
    options.postMessage(message, transferForWorkerToMain(message));
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    running = false;
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
    sim?.dispose();
    sim = null;
    positionBuffers.length = 0;
    inputQueue.length = 0;
    inputLog.length = 0;
  }

  return { receive, tickOnceForTest, dispose };
}

function applyInput(sim: Sim, input: SimInput): void {
  sim.applyCommand(input);
}

function writePositions(buffer: Float32Array, citizens: readonly CitizenRenderSnapshot[]): void {
  for (let index = 0; index < citizens.length; index++) {
    const citizen = citizens[index];
    if (!citizen) continue;
    buffer[index * 2] = citizen.tileX;
    buffer[index * 2 + 1] = citizen.tileY;
  }
}

function takeTerrainDeltas(sim: Sim): WorkerTerrainChunkDelta[] {
  const world = sim.getWorld();
  const dirtyChunks = world.drainDirtyTerrainChunks();
  return dirtyChunks.map((chunk) => ({
    ...chunk,
    cells: copyChunkCells(world.terrain.cells, world.terrain.width, chunk),
  }));
}

function copyChunkCells(
  terrain: Uint8Array,
  terrainWidth: number,
  chunk: Omit<WorkerTerrainChunkDelta, "cells">,
): Uint8Array {
  const chunkWidth = chunk.maxX - chunk.minX;
  const chunkHeight = chunk.maxY - chunk.minY;
  const cells = new Uint8Array(chunkWidth * chunkHeight);
  let targetOffset = 0;
  for (let tileY = chunk.minY; tileY < chunk.maxY; tileY += 1) {
    const sourceOffset = tileY * terrainWidth + chunk.minX;
    cells.set(terrain.subarray(sourceOffset, sourceOffset + chunkWidth), targetOffset);
    targetOffset += chunkWidth;
  }
  return cells;
}

function compareQueuedInput(left: QueuedInput, right: QueuedInput): number {
  return left.assignedTick - right.assignedTick || left.msgId - right.msgId;
}

function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export type WorkerHostDiagnostics = PathfindingDiagnostics;
