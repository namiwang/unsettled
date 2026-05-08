import { describe, expect, it } from "vitest";

import { createSim } from "../../../src/engine/ecs";
import {
  deserializeSnapshotSave,
  isPersistenceError,
  serializeSnapshot,
} from "../../../src/engine/persistence";

const FUZZ_ITERATIONS = 10_000;

describe("save fuzzing", () => {
  it("handles fixed-seed single-byte flips with either success or typed errors", () => {
    const source = createFixtureSave();
    const rng = createFuzzRng(0x6205_f00d);
    let successes = 0;
    let typedErrors = 0;
    const untypedErrors: string[] = [];

    for (let iteration = 0; iteration < FUZZ_ITERATIONS; iteration += 1) {
      const mutated = new Uint8Array(source);
      const index = rng() % mutated.length;
      const bit = 1 << (rng() % 8);
      mutated[index] = (mutated[index] ?? 0) ^ bit;
      try {
        deserializeSnapshotSave(mutated);
        successes += 1;
      } catch (error) {
        if (isPersistenceError(error)) {
          typedErrors += 1;
        } else {
          untypedErrors.push(error instanceof Error ? error.message : String(error));
        }
      }
    }

    expect(untypedErrors).toEqual([]);
    expect(successes + typedErrors).toBe(FUZZ_ITERATIONS);
    expect(typedErrors).toBeGreaterThan(0);
  });
});

function createFixtureSave(): Uint8Array {
  const sim = createSim({
    seed: 6205n,
    width: 64,
    height: 64,
    citizenCount: 8,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  try {
    for (let tick = 0; tick < 24; tick += 1) sim.tickOnce();
    return serializeSnapshot(sim.takeSnapshot().state, { engineVersion: "fuzz" });
  } finally {
    sim.dispose();
  }
}

function createFuzzRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };
}
