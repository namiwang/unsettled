import { describe, expect, it } from "vitest";

import { computeHappinessBreakdown } from "../../../src/runtime/happiness";
import { workYieldModifier } from "../../../src/runtime/jobs";

describe("happiness services", () => {
  it("smooths monthly citizen happiness toward service drivers", () => {
    const poor = computeHappinessBreakdown({
      previous: 6,
      foodGroupCount: 1,
      housed: false,
      overcrowded: false,
      hasHealthService: false,
      hasEducationService: false,
      educated: false,
      spiritualSatisfaction: 0,
      hasWorshipService: false,
      griefPenalty: 2,
      noWinterClothing: true,
      aleBonusActive: false,
    });
    const served = computeHappinessBreakdown({
      previous: 6,
      foodGroupCount: 4,
      housed: true,
      overcrowded: false,
      hasHealthService: true,
      hasEducationService: true,
      educated: true,
      spiritualSatisfaction: 5,
      hasWorshipService: true,
      griefPenalty: 0,
      noWinterClothing: false,
      aleBonusActive: true,
    });

    expect(poor.happiness).toBeLessThan(6);
    expect(served.happiness).toBeGreaterThan(6);
    expect(served.target).toBe(10);
    expect(served.drivers.map((driver) => driver.kind)).toContain("food_variety");
  });

  it("maps happiness and education into deterministic work yield modifiers", () => {
    expect(workYieldModifier("adult", "notRequired", false, 0)).toBeCloseTo(0.8);
    expect(workYieldModifier("adult", "notRequired", false, 10)).toBeCloseTo(1.1);
    expect(workYieldModifier("adult", "notRequired", false, 10, true)).toBeCloseTo(1.21);
  });
});
