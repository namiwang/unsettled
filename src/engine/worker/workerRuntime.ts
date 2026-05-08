import type { ContentBundle } from "../content/schema";
import { encodeSnapshot, type SimSnapshot } from "../snapshot";
import { createWorkerSim } from "./factory";
import type { SimInput } from "./protocol";
import type {
  SimRuntime,
  SimRuntimeOptions,
  SimRuntimeProjection,
  SimRuntimeStats,
  SimRuntimeStatsListener,
  WorkerFactory,
  WorkerTelemetrySnapshot,
} from "./runtime";
import { SimClient } from "./SimClient";

export function createWorkerSimRuntime(options: SimRuntimeOptions = {}): SimRuntime {
  const factory: WorkerFactory = options.workerFactory ?? createWorkerSim;
  const client = new SimClient({ worker: factory() });
  const projection = client.getProjection();
  const seed = options.seed ?? 0n;
  const contentBundle = options.contentBundle ?? fallbackContentBundle(options.contentVersion);
  const snapshotBytes = options.snapshot ? encodeSnapshot(options.snapshot) : undefined;
  let started = false;
  let disposed = false;

  function start(): void {
    if (started || disposed) return;
    started = true;
    void client
      .init({
        seed,
        contentBundle,
        ...(options.contentVersion !== undefined ? { contentVersion: options.contentVersion } : {}),
        ...(options.width !== undefined ? { width: options.width } : {}),
        ...(options.height !== undefined ? { height: options.height } : {}),
        ...(options.citizenCount !== undefined ? { citizenCount: options.citizenCount } : {}),
        ...(snapshotBytes !== undefined ? { snapshotBytes } : {}),
      })
      .catch(() => undefined);
  }

  return {
    start,
    stop(): void {
      void client.pause().catch(() => undefined);
    },
    pause(): void {
      void client.pause().catch(() => undefined);
    },
    resume(): void {
      void client.resume().catch(() => undefined);
    },
    paused(): boolean {
      return client.paused();
    },
    stepOne(): void {
      void client.stepOne().catch(() => undefined);
    },
    setSpeed(speed): void {
      void client.setSpeed(speed).catch(() => undefined);
    },
    speed: () => client.speed(),
    getTick: () => client.getTick(),
    getStats: (): SimRuntimeStats => client.getStats(),
    takeSnapshot(): SimSnapshot {
      return client.takeSnapshot();
    },
    requestSnapshot: () => client.requestSnapshot(),
    applyInput(input: SimInput): Promise<{ assignedTick: number }> {
      return client.applyInput(input);
    },
    getTickAlpha: (nowMs: number) => client.getTickAlpha(nowMs),
    getInterpolatedPositions: (alpha: number) => client.getInterpolatedPositions(alpha),
    onStats(listener: SimRuntimeStatsListener): () => void {
      return client.onStats(listener);
    },
    get sim(): SimRuntimeProjection {
      return projection;
    },
    getWorkerTelemetry: (): WorkerTelemetrySnapshot => client.getTelemetry(),
    dispose(): void {
      if (disposed) return;
      disposed = true;
      client.dispose();
    },
  };
}

function fallbackContentBundle(contentVersion = "base@0.0.0"): ContentBundle {
  const normalized = contentVersion.startsWith("base@") ? contentVersion.slice(5) : contentVersion;
  return {
    contentVersion: normalized,
    resources: [],
    buildings: [],
    professions: [],
    traders: [],
  };
}
