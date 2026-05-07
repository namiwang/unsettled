import {
  type Clock,
  createClock,
  createTpsCounter,
  type Speed,
  type TpsCounter,
} from "../../engine/clock";
import { createSim, type Sim } from "../../engine/ecs";
import type { SimSnapshot } from "../../engine/snapshot";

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
  getTickAlpha(nowMs: number): number;
  /** subscribes to per-tick stat updates; cadence-clamped externally if needed */
  onStats(listener: SimRuntimeStatsListener): () => void;
  /** raw sim handle — used by `window.__sim` in dev */
  readonly sim: Sim;
  dispose(): void;
}

export interface SimRuntimeOptions {
  seed?: bigint;
  contentVersion?: string;
  width?: number;
  height?: number;
  /**
   * Render-cadence scheduler. Default uses `requestAnimationFrame`. Tests
   * pass a manual scheduler so frames are deterministic.
   */
  schedule?: Scheduler;
}

/**
 * Glues the deterministic sim to a wall-clock-driven RAF loop. Owns the
 * `Clock`, `TpsCounter`, and the `Sim` instance. Exposes pause/resume/step
 * hooks for the dev panel and lifecycle management for the React shell.
 *
 * IMPORTANT: this module never reads wall-clock directly — `Clock` is the
 * single allowed consumer. The TPS counter receives the timestamp via the
 * `onTick(atMs)` callback, satisfying the determinism guard.
 */
export function createSimRuntime(options: SimRuntimeOptions = {}): SimRuntime {
  const sim: Sim = createSim({
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
    ...(options.contentVersion !== undefined ? { contentVersion: options.contentVersion } : {}),
    ...(options.width !== undefined ? { width: options.width } : {}),
    ...(options.height !== undefined ? { height: options.height } : {}),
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
      if (listeners.size > 0) {
        const snapshot = readStats();
        for (const listener of listeners) listener(snapshot);
      }
    },
    onTickDuration: (durationMs: number) => {
      simDurations.push(durationMs);
      if (simDurations.length > SIM_DURATION_WINDOW) simDurations.shift();
    },
  });

  const scheduler: Scheduler = options.schedule ?? rafScheduler;
  let cancelLoop: ScheduleCancel | null = null;
  let disposed = false;

  function readStats(): SimRuntimeStats {
    return {
      tick: sim.getTick(),
      tps: tps.read().tps,
      speed: clock.speed(),
      paused: clock.paused(),
      simMs: average(simDurations),
    };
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
    },
    resume(): void {
      clock.resume();
      tps.reset();
    },
    paused(): boolean {
      return clock.paused();
    },
    stepOne(): void {
      clock.stepOne();
    },
    setSpeed(speed: Speed): void {
      clock.setSpeed(speed);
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
    getTickAlpha(nowMs: number): number {
      if (clock.paused()) return 1;
      const elapsed = Math.max(0, nowMs - lastTickAtMs);
      return Math.min(1, Math.max(0, (elapsed * clock.speed()) / 250));
    },
    onStats(listener: SimRuntimeStatsListener): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get sim(): Sim {
      return sim;
    },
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

/**
 * Default scheduler: requestAnimationFrame. The callback runs every
 * frame the host paints. We re-arm at the end of each callback so a
 * paused tab simply produces no calls (browsers throttle RAF on
 * background tabs, which is the desired pause behavior).
 */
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

const SIM_DURATION_WINDOW = 60;

function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
