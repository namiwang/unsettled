import { describe, expect, it, vi } from "vitest";

import { createRenderStatsSampler } from "../../src/render/stats";

describe("render stats", () => {
  it("tracks rolling fps and render/sim ms", () => {
    const sampler = createRenderStatsSampler({ warn: vi.fn() });
    let snapshot = sampler.read();
    for (let i = 0; i < 60; i++) {
      snapshot = sampler.record({ now: i * 16.67, frameMs: 16.67, renderMs: 4, simMs: 0.2 });
    }
    expect(snapshot.fps).toBeCloseTo(60, 0);
    expect(snapshot.renderMs).toBeCloseTo(4);
    expect(snapshot.simMs).toBeCloseTo(0.2);
    expect(snapshot.history.length).toBe(60);
    expect(snapshot.history.at(-1)?.renderMs).toBeCloseTo(4);
    expect(snapshot.history.at(-1)?.simMs).toBeCloseTo(0.2);
  });

  it("warns after consecutive over-budget frames and recovers", () => {
    const warn = vi.fn();
    const sampler = createRenderStatsSampler({
      warn,
      windowSize: 3,
      renderBudgetMs: 8,
      overBudgetFrames: 2,
    });
    sampler.record({ now: 0, frameMs: 16, renderMs: 9, simMs: 0 });
    sampler.record({ now: 16, frameMs: 16, renderMs: 9, simMs: 0 });
    expect(warn).toHaveBeenCalledTimes(1);

    sampler.record({ now: 32, frameMs: 16, renderMs: 4, simMs: 0 });
    sampler.record({ now: 48, frameMs: 16, renderMs: 4, simMs: 0 });
    sampler.record({ now: 64, frameMs: 16, renderMs: 4, simMs: 0 });
    sampler.record({ now: 80, frameMs: 16, renderMs: 9, simMs: 0 });
    sampler.record({ now: 96, frameMs: 16, renderMs: 9, simMs: 0 });
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("keeps graph history to the last five seconds", () => {
    const sampler = createRenderStatsSampler({ warn: vi.fn() });
    sampler.record({ now: 0, frameMs: 16, renderMs: 4, simMs: 0 });
    sampler.record({ now: 4_999, frameMs: 16, renderMs: 5, simMs: 1 });
    const snapshot = sampler.record({ now: 5_001, frameMs: 16, renderMs: 6, simMs: 2 });

    expect(snapshot.history.map((point) => point.now)).toEqual([4_999, 5_001]);
  });
});
