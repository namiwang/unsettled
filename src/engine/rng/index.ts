import { SeededRandom } from "@esengine/procgen";

/**
 * Tiny seeded RNG facade around `@esengine/procgen` `SeededRandom`. One
 * stream per sim — passing the same seed reproduces the same output. We
 * keep the wrapper thin so the underlying generator can be swapped without
 * touching call sites.
 *
 * Determinism is a goal, not a gate: same seed + same code → same
 * output. There is no replay harness, no golden fixtures, and no
 * multi-stream derivation. See [seeded-rng.md](../../../../notes/tech/runtime/seeded-rng.md).
 */
export interface Rng {
  /** uniform float in `[0, 1)` */
  nextFloat01(): number;
  /** uniform integer in `[0, 2^32)` */
  nextU32(): number;
  /** uniform integer in `[min, max]` (inclusive); `min` ≤ `max` */
  range(min: number, max: number): number;
  /** uniform sample of `arr`; `arr` must be non-empty */
  pick<T>(arr: readonly T[]): T;
  /** boolean with probability `p` of being `true`; `p` is clamped to `[0, 1]` */
  chance(p: number): boolean;
  /** count of draws consumed from this stream */
  drawCount(): number;
  /** consumes `count` draws without using their values */
  advance(count: number): void;
}

const U32 = 0x100000000;
const U32_MASK = 0xffffffffn;

/**
 * `SeededRandom` takes a `number` seed. We accept `bigint` for ergonomic
 * world-seed values and fold to a u32 via the low 32 bits xor'd with the
 * high 32 bits — same input always produces the same int.
 */
function toU32Seed(seed: number | bigint): number {
  if (typeof seed === "number") return seed | 0;
  const v = BigInt.asUintN(64, seed);
  const lo = Number(v & U32_MASK);
  const hi = Number((v >> 32n) & U32_MASK);
  return (lo ^ hi) | 0;
}

export function createRng(seed: number | bigint): Rng {
  const rng = new SeededRandom(toU32Seed(seed));
  let draws = 0;
  const next = (): number => {
    draws += 1;
    return rng.next();
  };
  return {
    nextFloat01(): number {
      return next();
    },
    nextU32(): number {
      return Math.floor(next() * U32) >>> 0;
    },
    range(min: number, max: number): number {
      if (max < min) {
        throw new Error(`range: max (${max}) < min (${min})`);
      }
      return Math.floor(next() * (max - min + 1)) + min;
    },
    pick<T>(arr: readonly T[]): T {
      if (arr.length === 0) {
        throw new Error("pick: array is empty");
      }
      const idx = Math.floor(next() * arr.length);
      // procgen's next() is < 1 but pin to a safe index in case of float edges
      const safe = idx >= arr.length ? arr.length - 1 : idx;
      return arr[safe] as T;
    },
    chance(p: number): boolean {
      if (p <= 0) return false;
      if (p >= 1) return true;
      return next() < p;
    },
    drawCount(): number {
      return draws;
    },
    advance(count: number): void {
      const drawsToSkip = Math.max(0, Math.trunc(count));
      for (let skipped = 0; skipped < drawsToSkip; skipped += 1) next();
    },
  };
}
