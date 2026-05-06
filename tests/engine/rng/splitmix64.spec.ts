import { describe, expect, it } from "vitest";

import { foldU64ToU32, splitmix64 } from "../../../src/engine/rng/splitmix64";

describe("splitmix64", () => {
  it("produces the canonical first 8 outputs for seed 0", () => {
    // Reference values from the public-domain reference C implementation
    // <https://prng.di.unimi.it/splitmix64.c>.
    const expected = [
      0xe220a8397b1dcdafn,
      0x6e789e6aa1b965f4n,
      0x06c45d188009454fn,
      0xf88bb8a8724c81ecn,
      0x1b39896a51a8749bn,
      0x53cb9f0c747ea2ean,
      0x2c829abe1f4532e1n,
      0xc584133ac916ab3cn,
    ];
    const mix = splitmix64(0n);
    for (const e of expected) {
      expect(mix.next()).toBe(e);
    }
  });

  it("is deterministic for the same seed", () => {
    const a = splitmix64(0xdeadbeefn);
    const b = splitmix64(0xdeadbeefn);
    for (let i = 0; i < 64; i++) {
      expect(a.next()).toBe(b.next());
    }
  });

  it("foldU64ToU32 returns a uint32 within range", () => {
    const v = foldU64ToU32(0xffffffffffffffffn);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(0xffffffff);
    // identical halves XOR to zero
    expect(foldU64ToU32(0x1234567812345678n)).toBe(0);
  });
});
