/**
 * Fixed-step clock. Drives `Core.update(0.25)` per sim tick on a real-time
 * accumulator. Wall-clock reads are confined to this module so the rest of
 * the runtime stays deterministic (see notes/tech/runtime/seeded-rng.md).
 */

/** ticks per real second at 1× speed */
export const TICKS_PER_SECOND = 4;
/** 250 ms per tick */
export const TICK_DURATION_MS = 1000 / TICKS_PER_SECOND;
/** seconds per tick — passed to Core.update */
export const TICK_DURATION_S = TICK_DURATION_MS / 1000;
/** clamp catch-up to avoid spiral-of-death after long blocked frames */
export const MAX_CATCH_UP_TICKS = 5;
/** allowed speed multipliers */
export const SPEEDS = [1, 2, 4, 8] as const;
export type Speed = (typeof SPEEDS)[number];

export interface ClockOptions {
  /** test-only — defaults to performance.now */
  now?: () => number;
  /** test-only timing source for non-deterministic duration measurements */
  measureNow?: () => number;
  /** receives the wall-clock at emit time so consumers (TPS) avoid wall-clock reads */
  onTick: (atMs: number) => void;
  /** receives the wall-clock duration of the tick callback; display-only */
  onTickDuration?: (durationMs: number) => void;
}

export interface Clock {
  /** advance the clock by elapsed wall-time; emits 0..MAX_CATCH_UP_TICKS ticks */
  advance(): number;
  /** force one tick now, ignoring accumulator and pause */
  stepOne(): void;
  /** stop tick emission */
  pause(): void;
  /** resume tick emission and reset accumulator (no catch-up storm) */
  resume(): void;
  paused(): boolean;
  /** speed multiplier — 1×, 2×, 4×, 8× */
  setSpeed(speed: Speed): void;
  speed(): Speed;
}

export function createClock(opts: ClockOptions): Clock {
  const now = opts.now ?? defaultNow;
  const measureNow = opts.measureNow ?? defaultNow;
  let last = now();
  let acc = 0;
  let paused = false;
  let speed: Speed = 1;

  const emitTick = (atMs: number): void => {
    if (!opts.onTickDuration) {
      opts.onTick(atMs);
      return;
    }
    const start = measureNow();
    opts.onTick(atMs);
    opts.onTickDuration(Math.max(0, measureNow() - start));
  };

  return {
    advance(): number {
      const current = now();
      const dt = Math.max(0, current - last);
      last = current;
      if (paused) {
        acc = 0;
        return 0;
      }
      acc += dt * speed;
      let emitted = 0;
      while (acc >= TICK_DURATION_MS && emitted < MAX_CATCH_UP_TICKS) {
        acc -= TICK_DURATION_MS;
        emitTick(current);
        emitted += 1;
      }
      // drop residual to avoid storm after catching up
      if (acc >= TICK_DURATION_MS) acc = 0;
      return emitted;
    },
    stepOne(): void {
      emitTick(now());
    },
    pause(): void {
      paused = true;
      acc = 0;
    },
    resume(): void {
      paused = false;
      acc = 0;
      last = now();
    },
    paused(): boolean {
      return paused;
    },
    setSpeed(next: Speed): void {
      speed = next;
    },
    speed(): Speed {
      return speed;
    },
  };
}

// Wall-clock policy: every other module reads time only via the clock.
// Lint scopes (eslint.config.js) ban performance.now / Date.now elsewhere.
function defaultNow(): number {
  return performance.now();
}
