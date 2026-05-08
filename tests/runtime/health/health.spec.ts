import { describe, expect, it } from "vitest";

import { computeHealthBreakdown } from "../../../src/runtime/health";

describe("health breakdown", () => {
  it("recomputes from food, warmth, age, and sickness drivers", () => {
    const breakdown = computeHealthBreakdown({
      hunger: 24,
      cold: 20,
      lifeStage: "elder",
      sick: true,
      treated: false,
    });

    expect(breakdown.health).toBe(0);
    expect(breakdown.drivers.map((driver) => [driver.kind, driver.value])).toEqual([
      ["food", -2],
      ["warmth", -2],
      ["age", -1],
      ["sickness", -3],
    ]);
  });

  it("shows treatment as a positive driver while sick and clamps high values", () => {
    const breakdown = computeHealthBreakdown({
      hunger: 0,
      cold: 0,
      lifeStage: "adult",
      sick: true,
      treated: true,
    });

    expect(breakdown.health).toBe(10);
    expect(breakdown.drivers.map((driver) => [driver.kind, driver.value])).toEqual([
      ["food", 2],
      ["warmth", 2],
      ["sickness", -3],
      ["treatment", 1],
    ]);
  });
});