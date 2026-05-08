import { describe, expect, it } from "vitest";

import { applyWorkYield, workYieldModifier } from "../../../src/runtime/jobs";

describe("work yield", () => {
  it("keeps children out of work, reduces elder output, and preserves adult output", () => {
    expect(workYieldModifier("child")).toBe(0);
    expect(workYieldModifier("adult")).toBe(1);
    expect(workYieldModifier("elder")).toBe(0.6);
    expect(applyWorkYield(10, "adult")).toBe(10);
    expect(applyWorkYield(10, "elder")).toBe(6);
    expect(applyWorkYield(10, "child")).toBe(0);
  });

  it("applies the Phase 4.4 sickness yield penalty", () => {
    expect(workYieldModifier("adult", "notRequired", true)).toBe(0.5);
    expect(applyWorkYield(10, "adult", "notRequired", true)).toBe(5);
    expect(applyWorkYield(10, "elder", "notRequired", true)).toBe(3);
  });
});