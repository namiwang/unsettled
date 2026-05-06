import { afterEach, describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";

describe("sim system order", () => {
  let sim: ReturnType<typeof createSim> | null = null;

  afterEach(() => {
    sim?.dispose();
    sim = null;
  });

  it("runs the four phase systems in declared priority order each tick", () => {
    sim = createSim();
    const trace = sim.getTrace();

    sim.tickOnce();
    expect(trace.steps).toEqual(["first", "second", "third", "fourth"]);
    expect(sim.getTick()).toBe(1);

    sim.tickOnce();
    expect(trace.steps).toEqual([
      "first",
      "second",
      "third",
      "fourth",
      "first",
      "second",
      "third",
      "fourth",
    ]);
    expect(sim.getTick()).toBe(2);
  });

  it("dispose clears global Core state so a fresh sim restarts at tick 0", () => {
    sim = createSim();
    sim.tickOnce();
    sim.tickOnce();
    expect(sim.getTick()).toBe(2);
    sim.dispose();

    sim = createSim();
    expect(sim.getTick()).toBe(0);
    sim.tickOnce();
    expect(sim.getTrace().steps).toEqual(["first", "second", "third", "fourth"]);
  });
});
