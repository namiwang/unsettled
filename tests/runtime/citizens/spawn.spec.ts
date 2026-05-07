import { describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";

describe("citizen spawning", () => {
  it("spawns five citizens in deterministic id order", () => {
    const first = createSim({ seed: 9n, citizenCount: 5 });
    const second = createSim({ seed: 9n, citizenCount: 5 });
    expect(first.getCitizens().map((citizen) => citizen.id)).toEqual([1, 2, 3, 4, 5]);
    expect(first.getCitizens().map((citizen) => [citizen.tileX, citizen.tileY])).toEqual(
      second.getCitizens().map((citizen) => [citizen.tileX, citizen.tileY]),
    );
    expect(first.takeSnapshot().state.entityCount).toBe(5);
    first.dispose();
    second.dispose();
  });

  it("sorts citizen snapshots by stable id", () => {
    const sim = createSim({ seed: 3n, citizenCount: 5 });
    expect(sim.getCitizens().map((citizen) => citizen.id)).toEqual([1, 2, 3, 4, 5]);
    sim.dispose();
  });
});
