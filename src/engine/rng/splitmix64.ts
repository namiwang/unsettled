/**
 * SplitMix64 — small, well-tested mixer used to derive named stream seeds
 * from one world seed. BigInt arithmetic keeps the upper bits identical
 * across V8 / SpiderMonkey / JSC; lossless emulation of u64.
 *
 * Reference: <https://prng.di.unimi.it/splitmix64.c>
 */

const MASK_64 = 0xffffffffffffffffn;
const STEP = 0x9e3779b97f4a7c15n;
const MIX1 = 0xbf58476d1ce4e5b9n;
const MIX2 = 0x94d049bb133111ebn;

export interface SplitMix64 {
  /** advance the state and return the next u64 as a BigInt */
  next(): bigint;
}

export function splitmix64(seed: bigint): SplitMix64 {
  let state = BigInt.asUintN(64, seed);
  return {
    next(): bigint {
      state = (state + STEP) & MASK_64;
      let z = state;
      z = ((z ^ (z >> 30n)) * MIX1) & MASK_64;
      z = ((z ^ (z >> 27n)) * MIX2) & MASK_64;
      z = z ^ (z >> 31n);
      return z;
    },
  };
}

/**
 * Folds a u64 BigInt into a u32 number suitable for seeding procgen's
 * `SeededRandom`. Folding (xor of high/low halves) is reversible enough to
 * keep stream entropy useful while staying inside `Number.MAX_SAFE_INTEGER`.
 */
export function foldU64ToU32(value: bigint): number {
  const v = BigInt.asUintN(64, value);
  const lo = Number(v & 0xffffffffn);
  const hi = Number((v >> 32n) & 0xffffffffn);
  return (lo ^ hi) >>> 0;
}
