import { createWorld, type World } from "../../runtime/world";
import { TICK_DURATION_S } from "../clock";
import { type SimSnapshot, takeSnapshot } from "../snapshot";
import { installCore,type InstalledCore } from "./core";
import {
  createPhaseTrace,
  FirstPhaseSystem,
  FourthPhaseSystem,
  type PhaseTrace,
  SecondPhaseSystem,
  ThirdPhaseSystem,
} from "./systems";

/**
 * Sim instance — one per game session. Owns the ESEngine `Core` lifecycle,
 * the four phase systems, the deterministic world, and the monotonic tick
 * counter. The clock is provided externally so headless runs (tests, replay)
 * can drive ticks directly without a RAF loop.
 */
export interface Sim {
  /** advance the world by one fixed-step tick */
  tickOnce(): void;
  /** monotonic uint32 tick counter; saved with the snapshot in phase 2.4 */
  getTick(): number;
  /** read execution trace — only meaningful in tests */
  getTrace(): PhaseTrace;
  /** the world (seed, RNG streams, terrain, spatial) */
  getWorld(): World;
  /** content bundle version this sim was started against */
  getContentVersion(): string;
  /** capture a deterministic snapshot of the current sim state */
  takeSnapshot(): SimSnapshot;
  /** release all framework state */
  dispose(): void;
}

export interface SimOptions {
  /** world seed; same value reproduces the same world + tick stream */
  seed?: bigint;
  /** content bundle version captured into snapshot bytes */
  contentVersion?: string;
  /** square-map dimensions (defaults set by `createWorld`) */
  width?: number;
  height?: number;
  /** optional sink for system order / tick instrumentation */
  trace?: PhaseTrace;
}

const DEFAULT_SEED = 0n;
const DEFAULT_CONTENT_VERSION = "base@0.0.0";

export function createSim(options: SimOptions = {}): Sim {
  const trace = options.trace ?? createPhaseTrace();
  const seed = options.seed ?? DEFAULT_SEED;
  const contentVersion = options.contentVersion ?? DEFAULT_CONTENT_VERSION;
  const world = createWorld({
    seed,
    ...(options.width !== undefined ? { width: options.width } : {}),
    ...(options.height !== undefined ? { height: options.height } : {}),
  });

  const installed: InstalledCore = installCore();
  installed.scene.addSystem(new FirstPhaseSystem(trace));
  installed.scene.addSystem(new SecondPhaseSystem(trace));
  installed.scene.addSystem(new ThirdPhaseSystem(trace));
  installed.scene.addSystem(new FourthPhaseSystem(trace));

  let tick = 0;
  let disposed = false;

  return {
    tickOnce(): void {
      if (disposed) return;
      installed.update(TICK_DURATION_S);
      // wrap-safe uint32; replay/save guard against overflow in phase 2.4
      tick = (tick + 1) >>> 0;
      trace.ticks = tick;
    },
    getTick(): number {
      return tick;
    },
    getTrace(): PhaseTrace {
      return trace;
    },
    getWorld(): World {
      return world;
    },
    getContentVersion(): string {
      return contentVersion;
    },
    takeSnapshot(): SimSnapshot {
      return takeSnapshot({ tick, contentVersion, world });
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      installed.dispose();
    },
  };
}
