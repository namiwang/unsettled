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
});