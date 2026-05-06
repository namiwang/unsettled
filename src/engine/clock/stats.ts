/**
 * TPS (ticks-per-second) counter. Reads tick deltas, not wall-clock samples,
 * so we don't add another wall-clock dependency. The exponential moving
 * average smooths display-rate jitter without lagging speed changes badly.
 */

import { TICK_DURATION_MS } from "./clock";

export interface TpsStats {
  /** rolling estimate of ticks per real second */
  tps: number;
  /** integer total of ticks observed so far */
  ticks: number;
}

const ALPHA = 0.2;

export interface TpsCounter {
  /** call once per emitted tick with the wall-clock at emit time (ms) */
  recordTick(nowMs: number): void;
  /** read current rolling rate */
  read(): TpsStats;
  /** clear the smoothing window — used after pause/resume */
  reset(): void;
}

export function createTpsCounter(): TpsCounter {
  let lastMs: number | null = null;
  let smoothed = 0;
  let ticks = 0;

  return {
    recordTick(nowMs: number): void {
      ticks += 1;
      if (lastMs === null) {
        lastMs = nowMs;
        // seed with nominal at 1×; first observed delta replaces it
        smoothed = 1000 / TICK_DURATION_MS;
        return;
      }
      const delta = Math.max(1, nowMs - lastMs);
      lastMs = nowMs;
      const sample = 1000 / delta;
      smoothed = ALPHA * sample + (1 - ALPHA) * smoothed;
    },
    read(): TpsStats {
      return { tps: smoothed, ticks };
    },
    reset(): void {
      lastMs = null;
      smoothed = 0;
    },
  };
}
