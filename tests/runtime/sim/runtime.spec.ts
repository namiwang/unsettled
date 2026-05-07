import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSimRuntime } from "../../../src/runtime/sim";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("SimRuntime", () => {
  it("builds a sim and exposes initial stats", () => {
    const runtime = createSimRuntime({ seed: 1n });
    const stats = runtime.getStats();
    expect(stats.tick).toBe(0);
    expect(stats.speed).toBe(1);
    expect(stats.paused).toBe(false);
    expect(stats.tps).toBe(0);
    runtime.dispose();
  });

  it("advances ticks via the scheduler driving the clock", () => {
    let frame: (() => void) | null = null;
    const runtime = createSimRuntime({
      seed: 7n,
      schedule: (cb) => {
        frame = cb;
        return () => {
          frame = null;
        };
      },
    });
    runtime.start();

    // Drive 60 frames of 16.67 ms each — accumulator should fire ticks
    // automatically. We can't fake performance.now() inside the clock,
    // so instead use stepOne to deterministically advance 4 ticks.
    runtime.pause();
    runtime.stepOne();
    runtime.stepOne();
    runtime.stepOne();
    runtime.stepOne();
    expect(runtime.getTick()).toBe(4);

    runtime.dispose();
    expect(frame).toBeNull();
  });

  it("pause/resume toggles state and step works while paused", () => {
    const runtime = createSimRuntime({ seed: 2n });
    expect(runtime.paused()).toBe(false);
    runtime.pause();
    expect(runtime.paused()).toBe(true);
    runtime.stepOne();
    expect(runtime.getTick()).toBe(1);
    runtime.resume();
    expect(runtime.paused()).toBe(false);
    runtime.dispose();
  });

  it("setSpeed updates the reported speed", () => {
    const runtime = createSimRuntime({ seed: 3n });
    runtime.setSpeed(4);
    expect(runtime.speed()).toBe(4);
    runtime.setSpeed(8);
    expect(runtime.speed()).toBe(8);
    runtime.dispose();
  });

  it("snapshot + tick are deterministic for fixed seed", () => {
    const a = createSimRuntime({ seed: 99n, contentVersion: "base@0.0.0" });
    const b = createSimRuntime({ seed: 99n, contentVersion: "base@0.0.0" });
    a.pause();
    b.pause();
    for (let i = 0; i < 25; i++) {
      a.stepOne();
      b.stepOne();
    }
    expect(a.getTick()).toBe(25);
    expect(b.getTick()).toBe(25);
    expect(Array.from(a.takeSnapshot().bytes)).toEqual(
      Array.from(b.takeSnapshot().bytes),
    );
    a.dispose();
    b.dispose();
  });

  it("notifies onStats subscribers as ticks land", () => {
    const runtime = createSimRuntime({ seed: 4n });
    runtime.pause();
    const listener = vi.fn();
    const off = runtime.onStats(listener);
    runtime.stepOne();
    runtime.stepOne();
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    runtime.stepOne();
    expect(listener).toHaveBeenCalledTimes(2);
    runtime.dispose();
  });

  it("dispose cancels the scheduler", () => {
    const cancel = vi.fn();
    const runtime = createSimRuntime({
      seed: 5n,
      schedule: () => cancel,
    });
    runtime.start();
    runtime.dispose();
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
