import { describe, expect, it } from "vitest";

import { TICKS_PER_DAY } from "../../../src/runtime/calendar";
import {
  applyTreatment,
  MAX_COLD_HUNGER_SICKNESS_PROBABILITY,
  recoverExpiredSickness,
  SICKNESS_DURATION_TICKS,
  sicknessProbability,
  sickTicksRemaining,
  startSickness,
} from "../../../src/runtime/health";

describe("sickness", () => {
  it("scales quarterly probability up to the cold+hunger cap", () => {
    expect(sicknessProbability({ hunger: 0, cold: 0 })).toBe(0);
    expect(sicknessProbability({ hunger: 25, cold: 20 })).toBe(
      MAX_COLD_HUNGER_SICKNESS_PROBABILITY,
    );
    expect(sicknessProbability({ hunger: 25, cold: 20, nearSick: true })).toBeCloseTo(0.025);
  });

  it("auto-recovers after duration and treatment halves remaining sickness", () => {
    const state = {
      sick: false,
      sickStart: null,
      sickDurationTicks: 0,
      treatedAt: null,
      treatmentsReceived: 0,
    };

    expect(startSickness(state, 100)).toBe(true);
    expect(state.sickDurationTicks).toBe(SICKNESS_DURATION_TICKS);
    expect(applyTreatment(state, 100 + TICKS_PER_DAY * 10)).toBe(true);
    expect(state.treatedAt).toBe(100 + TICKS_PER_DAY * 10);
    expect(state.treatmentsReceived).toBe(1);
    expect(sickTicksRemaining(state, 100 + TICKS_PER_DAY * 10)).toBe(TICKS_PER_DAY * 10);
    expect(recoverExpiredSickness(state, 100 + TICKS_PER_DAY * 20)).toBe(true);
    expect(state.sick).toBe(false);
  });
});