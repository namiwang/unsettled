import { SeededRandom } from "@esengine/procgen";

/**
 * Single PRNG stream wrapping `@esengine/procgen` `SeededRandom`. Audit
 * checklist (see notes/tech/runtime/libraries.md): we wrap procgen's API so
 * the underlying generator can be swapped without changing call sites.
 *
 * Determinism gates:
 *  - identical seed produces identical call sequence
 *  - streams are independent (one stream's draws never affect another)
 */
export interface RngStream {
  /** uniform integer in [0, 2^32) */
  nextU32(): number;
  /** uniform float in [0, 1) */
  nextFloat01(): number;
  /** uniform integer in [min, max], inclusive — `min` ≤ `max` */
  range(min: number, max: number): number;
  /** uniform sample of `arr`; `arr` must be non-empty */
  pick<T>(arr: readonly T[]): T;
}

const U32 = 0x100000000;

export function createRngStream(seed: number): RngStream {
  const rng = new SeededRandom(seed >>> 0);
  return {
    nextU32(): number {
      return Math.floor(rng.next() * U32) >>> 0;
    },
    nextFloat01(): number {
      return rng.next();
    },
    range(min: number, max: number): number {
      if (max < min) {
        throw new Error(`range: max (${max}) < min (${min})`);
      }
      return rng.nextInt(min, max);
    },
    pick<T>(arr: readonly T[]): T {
      if (arr.length === 0) {
        throw new Error("pick: array is empty");
      }
      const idx = Math.floor(rng.next() * arr.length);
      // procgen's next() is < 1 but pin to a safe index in case of float edge cases
      const safe = idx >= arr.length ? arr.length - 1 : idx;
      return arr[safe] as T;
    },
  };
}
