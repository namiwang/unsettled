import { describe, expect, it } from "vitest";

import { createRng, STREAM_NAMES } from "../../../src/engine/rng";

describe("7-stream RNG", () => {
  it("is deterministic per seed across re-creates", () => {
    const a = createRng(42n);
    const b = createRng(42n);
    for (const name of STREAM_NAMES) {
      const seqA = Array.from({ length: 32 }, () => a[name].nextU32());
      const seqB = Array.from({ length: 32 }, () => b[name].nextU32());
      expect(seqA).toEqual(seqB);
    }
  });

  it("streams are independent — drawing from `world` does not perturb `weather`", () => {
    const a = createRng(1n);
    const b = createRng(1n);
    // exhaust 1000 calls from `world` only on `a`
    for (let i = 0; i < 1000; i++) a.world.nextU32();
    // both `weather` streams should still match
    for (let i = 0; i < 32; i++) {
      expect(a.weather.nextU32()).toBe(b.weather.nextU32());
    }
  });

  it("freezes the streams object so accidental reassignment fails", () => {
    const r = createRng(7n);
    expect(Object.isFrozen(r)).toBe(true);
  });

  it("emits the documented stream names in order", () => {
    expect([...STREAM_NAMES]).toEqual([
      "world",
      "weather",
      "births",
      "events",
      "jobs",
      "ai",
      "cosmetic",
    ]);
  });

  it("range / pick / nextFloat01 are deterministic", () => {
    const a = createRng(9n);
    const b = createRng(9n);
    const items = ["a", "b", "c", "d", "e"] as const;
    for (let i = 0; i < 16; i++) {
      expect(a.events.range(0, 1000)).toBe(b.events.range(0, 1000));
      expect(a.events.pick(items)).toBe(b.events.pick(items));
      expect(a.events.nextFloat01()).toBe(b.events.nextFloat01());
    }
  });

  it("produces > 100 distinct u32 values in 1024 draws (smoke check)", () => {
    const r = createRng(42n);
    const set = new Set<number>();
    for (let i = 0; i < 1024; i++) set.add(r.world.nextU32());
    expect(set.size).toBeGreaterThan(100);
  });
});
