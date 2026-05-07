import { describe, expect, it } from "vitest";

import { createRng } from "../../../src/engine/rng";

describe("createRng", () => {
  it("is deterministic per seed across re-creates", () => {
    const a = createRng(42n);
    const b = createRng(42n);
    const seqA = Array.from({ length: 64 }, () => a.nextU32());
    const seqB = Array.from({ length: 64 }, () => b.nextU32());
    expect(seqA).toEqual(seqB);
  });

  it("produces distinct sequences for distinct seeds", () => {
    const a = createRng(1n);
    const b = createRng(2n);
    const seqA = Array.from({ length: 32 }, () => a.nextU32());
    const seqB = Array.from({ length: 32 }, () => b.nextU32());
    expect(seqA).not.toEqual(seqB);
  });

  it("accepts both number and bigint seeds with the same fold for matching bits", () => {
    const a = createRng(42);
    const b = createRng(42n);
    expect(a.nextU32()).toBe(b.nextU32());
  });

  it("nextFloat01 stays in [0, 1)", () => {
    const r = createRng(7n);
    for (let i = 0; i < 256; i++) {
      const v = r.nextFloat01();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("range(min, max) returns inclusive integers", () => {
    const r = createRng(11n);
    for (let i = 0; i < 256; i++) {
      const v = r.range(3, 7);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
    }
  });

  it("range throws when max < min", () => {
    const r = createRng(0n);
    expect(() => r.range(5, 1)).toThrow();
  });

  it("pick returns the only element of a singleton; throws on empty", () => {
    const r = createRng(0n);
    expect(r.pick(["only"])).toBe("only");
    expect(() => r.pick([])).toThrow();
  });

  it("pick is uniform across a small set (rough smoke check)", () => {
    const r = createRng(123n);
    const items = ["a", "b", "c", "d"] as const;
    const counts: Record<string, number> = { a: 0, b: 0, c: 0, d: 0 };
    for (let i = 0; i < 4000; i++) counts[r.pick(items)]! += 1;
    for (const k of Object.keys(counts)) {
      expect(counts[k]).toBeGreaterThan(800);
    }
  });

  it("chance(0) is always false; chance(1) is always true", () => {
    const r = createRng(0n);
    for (let i = 0; i < 32; i++) {
      expect(r.chance(0)).toBe(false);
      expect(r.chance(1)).toBe(true);
    }
  });

  it("chance(0.5) lands roughly half the time", () => {
    const r = createRng(99n);
    let trues = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) if (r.chance(0.5)) trues += 1;
    // wide tolerance — pure smoke
    expect(trues).toBeGreaterThan(N * 0.4);
    expect(trues).toBeLessThan(N * 0.6);
  });

  it("emits > 100 distinct u32 values in 1024 draws (variety smoke)", () => {
    const r = createRng(42n);
    const set = new Set<number>();
    for (let i = 0; i < 1024; i++) set.add(r.nextU32());
    expect(set.size).toBeGreaterThan(100);
  });
});
