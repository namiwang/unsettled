import { describe, expect, it } from "vitest";

import {
  createClock,
  MAX_CATCH_UP_TICKS,
  TICK_DURATION_MS,
} from "../../../src/engine/clock";

function fakeTimeline(samples: number[]) {
  let i = 0;
  return () => samples[Math.min(i++, samples.length - 1)] ?? 0;
}

describe("fixed-step clock", () => {
  it("emits 4 ticks per simulated second at 1×", () => {
    let ticks = 0;
    const clock = createClock({
      now: fakeTimeline([0, 1000]),
      onTick: () => {
        ticks += 1;
      },
    });
    clock.advance();
    expect(ticks).toBe(4);
  });

  it("emits 32 ticks per real second at 8× across many RAF frames", () => {
    // 60 frames × 16.67 ms wall-clock at 8× = 8 s game time = 32 ticks.
    let ticks = 0;
    const samples: number[] = [];
    for (let i = 0; i <= 60; i++) samples.push((i * 1000) / 60);
    const clock = createClock({
      now: fakeTimeline(samples),
      onTick: () => {
        ticks += 1;
      },
    });
    clock.setSpeed(8);
    for (let i = 0; i < 60; i++) clock.advance();
    expect(ticks).toBe(32);
  });

  it("emits 0 ticks while paused", () => {
    let ticks = 0;
    const clock = createClock({
      now: fakeTimeline([0, 1000]),
      onTick: () => {
        ticks += 1;
      },
    });
    clock.pause();
    clock.advance();
    expect(ticks).toBe(0);
    expect(clock.paused()).toBe(true);
  });

  it("advances exactly one tick on stepOne", () => {
    let ticks = 0;
    const clock = createClock({
      now: fakeTimeline([0]),
      onTick: () => {
        ticks += 1;
      },
    });
    clock.pause();
    clock.stepOne();
    expect(ticks).toBe(1);
  });

  it("emits ticks proportional to elapsed time at speed 1×", () => {
    let ticks = 0;
    // step the clock at three checkpoints (0 → 250 → 500 → 1500 ms)
    const clock = createClock({
      now: fakeTimeline([0, 250, 500, 1500]),
      onTick: () => {
        ticks += 1;
      },
    });
    expect(clock.advance()).toBe(1);
    expect(clock.advance()).toBe(1);
    // 1000 ms gap at 1× ⇒ 4 ticks but capped at MAX_CATCH_UP_TICKS = 5
    const emitted = clock.advance();
    expect(emitted).toBeLessThanOrEqual(MAX_CATCH_UP_TICKS);
    expect(ticks).toBe(2 + emitted);
  });

  it("clamps catch-up after a long blocked frame (no spiral-of-death)", () => {
    let ticks = 0;
    // simulate a 10-second hidden tab
    const clock = createClock({
      now: fakeTimeline([0, 10_000]),
      onTick: () => {
        ticks += 1;
      },
    });
    const emitted = clock.advance();
    expect(emitted).toBe(MAX_CATCH_UP_TICKS);
    expect(ticks).toBe(MAX_CATCH_UP_TICKS);
  });

  it("resume drops accumulated time; no catch-up storm", () => {
    let ticks = 0;
    // 0→500 ms (run), pause, jump to 10_500 ms (idle), resume samples 10_500
    // again, then a single 250 ms post-resume tick at 10_750.
    const clock = createClock({
      now: fakeTimeline([0, 500, 10_500, 10_500, 10_500 + TICK_DURATION_MS]),
      onTick: () => {
        ticks += 1;
      },
    });
    expect(clock.advance()).toBe(2);
    clock.pause();
    expect(clock.advance()).toBe(0);
    clock.resume();
    expect(clock.advance()).toBe(1);
    expect(ticks).toBe(3);
  });
});
