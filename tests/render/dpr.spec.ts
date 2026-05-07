import { describe, expect, it } from "vitest";

import { effectiveDpr, resolveCanvasSize } from "../../src/render/types";

describe("render DPR sizing", () => {
  it("caps effective DPR at 2", () => {
    expect(effectiveDpr(3)).toBe(2);
    expect(effectiveDpr(2)).toBe(2);
    expect(effectiveDpr(1.5)).toBe(1.5);
  });

  it("falls back to DPR 1 for invalid values", () => {
    expect(effectiveDpr(0)).toBe(1);
    expect(effectiveDpr(Number.NaN)).toBe(1);
  });

  it("resolves CSS and backing-buffer sizes", () => {
    expect(resolveCanvasSize(320.8, 200.2, 2.5)).toEqual({
      width: 320,
      height: 200,
      dpr: 2,
      bufferWidth: 640,
      bufferHeight: 400,
    });
  });
});
