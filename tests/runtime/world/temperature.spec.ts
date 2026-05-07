import { describe, expect, it } from "vitest";

import { createSim, type Sim } from "../../../src/engine/ecs";
import { TICKS_PER_MONTH, TICKS_PER_YEAR } from "../../../src/runtime/calendar";
import {
  environmentFromTick,
  firstTickBelowTemperatureC,
  temperatureAtTick,
  tileHeatAtTick,
} from "../../../src/runtime/world";

describe("temperature", () => {
  it("interpolates deterministic monthly anchors across the seasonal year", () => {
    expect(temperatureAtTick(0)).toBe(8);
    expect(temperatureAtTick(TICKS_PER_MONTH * 2)).toBe(14);
    expect(temperatureAtTick(TICKS_PER_MONTH * 3)).toBe(16);
    expect(temperatureAtTick(TICKS_PER_MONTH * 5)).toBe(22);
    expect(temperatureAtTick(TICKS_PER_MONTH * 6)).toBe(12);
    expect(temperatureAtTick(TICKS_PER_MONTH * 8)).toBe(2);
    expect(temperatureAtTick(TICKS_PER_MONTH * 10)).toBe(-2);
    expect(temperatureAtTick(TICKS_PER_MONTH * 11)).toBe(-12);
    expect(temperatureAtTick(TICKS_PER_YEAR)).toBe(8);
  });

  it("stays continuous at month and season boundaries", () => {
    for (let month = 1; month <= 12; month++) {
      const boundary = month * TICKS_PER_MONTH;
      expect(Math.abs(temperatureAtTick(boundary - 1) - temperatureAtTick(boundary))).toBeLessThanOrEqual(0.1);
    }
  });

  it("uses global temperature as the reserved tile heat field", () => {
    const tick = TICKS_PER_MONTH * 10;
    expect(tileHeatAtTick(tick, 4, 8)).toBe(temperatureAtTick(tick));
    expect(environmentFromTick(tick)).toMatchObject({
      temperatureC: temperatureAtTick(tick),
      tileHeatC: temperatureAtTick(tick),
      coldWarningEmitted: false,
    });
  });

  it("emits the cold event once at the first sub-freezing winter tick", () => {
    const firstColdTick = firstTickBelowTemperatureC(0);
    expect(firstColdTick).not.toBeNull();
    expect(firstColdTick ?? 0).toBeGreaterThan(TICKS_PER_MONTH * 9);
    expect(firstColdTick ?? 0).toBeLessThan(TICKS_PER_MONTH * 10);

    const sim = createSim({ seed: 1n, citizenCount: 0 });
    try {
      advanceToTick(sim, firstColdTick ?? 0);
      const notification = sim.getLatestNotification();
      expect(notification).toMatchObject({
        kind: "cold",
        citizenId: null,
        tick: firstColdTick,
      });
      expect(notification?.message).toContain("temperature below freezing");

      for (let tick = 0; tick < 90; tick++) sim.tickOnce();
      expect(sim.getLatestNotification()?.tick).toBe(firstColdTick);
    } finally {
      sim.dispose();
    }
  });
});

function advanceToTick(sim: Sim, targetTick: number): void {
  while (sim.getTick() < targetTick) sim.tickOnce();
}
